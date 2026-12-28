import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createShoutstreamPlayer,
  type ShoutstreamPlaybackState,
  type ShoutstreamPlayerController,
} from '../../src/features/radio/services/shoutstream-player';

type EventDelivery = 'sync' | 'queued';

class NativeVolumeAudio extends EventTarget {
  static instances: NativeVolumeAudio[] = [];
  static delivery: EventDelivery = 'queued';
  static fixedVolume = false;
  private nativeVolume = 1;
  private nativeMuted = false;
  src = '';
  preload = '';
  paused = true;
  ended = false;
  currentTime = 0;
  readyState = 4;
  error: MediaError | null = null;
  get volume() { return this.nativeVolume; }
  set volume(value: number) {
    if (NativeVolumeAudio.fixedVolume || value === this.nativeVolume) return;
    this.nativeVolume = value;
    this.volumeChanged();
  }
  get muted() { return this.nativeMuted; }
  set muted(value: boolean) {
    if (value === this.nativeMuted) return;
    this.nativeMuted = value;
    this.volumeChanged();
  }
  private volumeChanged() {
    const dispatch = () => this.dispatchEvent(new Event('volumechange'));
    if (NativeVolumeAudio.delivery === 'sync') dispatch();
    else setTimeout(dispatch, 0);
  }
  play = vi.fn(async () => {
    this.paused = false;
    this.dispatchEvent(new Event('play'));
    this.dispatchEvent(new Event('playing'));
  });
  pause = vi.fn(() => {
    const changed = !this.paused;
    this.paused = true;
    if (changed) this.dispatchEvent(new Event('pause'));
  });
  load = vi.fn();
  removeAttribute(name: string) { if (name === 'src') this.src = ''; }
  constructor() { super(); NativeVolumeAudio.instances.push(this); }
}

let player: ShoutstreamPlayerController | undefined;
let latest: ShoutstreamPlaybackState;
let onState: ReturnType<typeof vi.fn>;

const flushVolumeEvents = () => vi.advanceTimersByTimeAsync(0);

async function start(volume = 0.6, muted = false) {
  player = createShoutstreamPlayer({ meta: '' }, { volume, muted, logDiagnostics: false, onState });
  await player.play();
  await flushVolumeEvents();
  return { controller: player, audio: NativeVolumeAudio.instances[0] };
}

function expectUninterrupted(audio: NativeVolumeAudio) {
  expect(audio.play).toHaveBeenCalledOnce();
  expect(audio.pause).not.toHaveBeenCalled();
  expect(audio.load).not.toHaveBeenCalled();
  expect(audio.paused).toBe(false);
  expect(latest.isPlaying).toBe(true);
  expect(NativeVolumeAudio.instances).toEqual([audio]);
}

beforeEach(() => {
  vi.useFakeTimers();
  NativeVolumeAudio.instances = [];
  NativeVolumeAudio.delivery = 'queued';
  NativeVolumeAudio.fixedVolume = false;
  onState = vi.fn((state: ShoutstreamPlaybackState) => { latest = state; });
  vi.stubGlobal('Audio', NativeVolumeAudio);
  vi.stubGlobal('requestAnimationFrame', vi.fn(() => 1));
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
});

afterEach(() => {
  player?.destroy();
  player = undefined;
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe.each<EventDelivery>(['sync', 'queued'])('native volume synchronization with %s events', delivery => {
  beforeEach(() => { NativeVolumeAudio.delivery = delivery; });

  it('adopts browser-reported volume and mute changes without interrupting playback', async () => {
    const { audio } = await start();
    audio.volume = 0.24;
    await flushVolumeEvents();
    expect(latest).toMatchObject({ volume: 0.24, isMuted: false });
    audio.muted = true;
    await flushVolumeEvents();
    expect(latest).toMatchObject({ volume: 0.24, isMuted: true });
    audio.muted = false;
    await flushVolumeEvents();
    expect(latest).toMatchObject({ volume: 0.24, isMuted: false });
    expectUninterrupted(audio);
  });

  it('does not let controller volume events restore the previous mute preference', async () => {
    const { controller, audio } = await start(0.6, true);
    controller.setVolume(0.2);
    await flushVolumeEvents();
    expect(latest).toMatchObject({ volume: 0.2, isMuted: false });
    expect(audio.volume).toBe(0.2);
    expect(audio.muted).toBe(false);
    controller.setVolume(0);
    controller.setMuted(false);
    await flushVolumeEvents();
    expect(latest).toMatchObject({ volume: 0, isMuted: false });
    expect(audio.muted).toBe(true);
    controller.setVolume(0.45);
    await flushVolumeEvents();
    expect(latest).toMatchObject({ volume: 0.45, isMuted: false });
    expect(audio.muted).toBe(false);
    expectUninterrupted(audio);
  });

  it('preserves requested volume when the device ignores writes and later reports mute changes', async () => {
    NativeVolumeAudio.fixedVolume = true;
    const { controller, audio } = await start(0.37, true);
    expect(audio.volume).toBe(1);
    expect(latest).toMatchObject({ volume: 0.37, isMuted: true });
    controller.setMuted(false);
    await flushVolumeEvents();
    expect(latest).toMatchObject({ volume: 0.37, isMuted: false });
    audio.muted = true;
    await flushVolumeEvents();
    expect(latest).toMatchObject({ volume: 0.37, isMuted: true });
    audio.muted = false;
    await flushVolumeEvents();
    expect(latest).toMatchObject({ volume: 0.37, isMuted: false });
    controller.setVolume(0.2);
    audio.dispatchEvent(new Event('volumechange'));
    await flushVolumeEvents();
    expect(latest).toMatchObject({ volume: 0.2, isMuted: false });
    expectUninterrupted(audio);
  });

  it.each([false, true])('releases zero-volume safety mute after a native increase only when explicit mute is %s', async explicitMute => {
    const { audio } = await start(0, explicitMute);
    expect(audio.muted).toBe(true);
    expect(latest).toMatchObject({ volume: 0, isMuted: explicitMute });
    audio.volume = 0.5;
    await flushVolumeEvents();
    expect(latest).toMatchObject({ volume: 0.5, isMuted: explicitMute });
    expect(audio.muted).toBe(explicitMute);
    expectUninterrupted(audio);
  });

  it.each([false, true])('keeps a native volume decrease silent without changing explicit mute %s', async explicitMute => {
    const { audio } = await start(0.6, explicitMute);
    audio.volume = 0;
    await flushVolumeEvents();
    expect(latest).toMatchObject({ volume: 0, isMuted: explicitMute });
    expect(audio.muted).toBe(true);
    expectUninterrupted(audio);
  });

  it.each([
    { fixed: false, muted: false },
    { fixed: false, muted: true },
    { fixed: true, muted: false },
    { fixed: true, muted: true },
  ])('reasserts zero-volume safety after native unmute ($fixed fixed volume, $muted explicit mute)', async ({ fixed, muted }) => {
    NativeVolumeAudio.fixedVolume = fixed;
    const { audio } = await start(0, muted);
    expect(audio.muted).toBe(true);
    audio.muted = false;
    await flushVolumeEvents();
    expect(audio.muted).toBe(true);
    expect(latest).toMatchObject({ volume: 0, isMuted: false });
    expectUninterrupted(audio);
  });

  it('ignores unchanged native events without publishing duplicate preference updates', async () => {
    const { audio } = await start();
    onState.mockClear();
    audio.dispatchEvent(new Event('volumechange'));
    audio.dispatchEvent(new Event('volumechange'));
    await flushVolumeEvents();
    expect(onState).not.toHaveBeenCalled();
    expectUninterrupted(audio);
  });

  it('ignores stale native volume events after destruction', async () => {
    const { controller, audio } = await start();
    controller.destroy();
    onState.mockClear();
    const calls = { play: audio.play.mock.calls.length, pause: audio.pause.mock.calls.length, load: audio.load.mock.calls.length };
    audio.volume = 0.15;
    audio.muted = true;
    audio.dispatchEvent(new Event('volumechange'));
    await flushVolumeEvents();
    expect(onState).not.toHaveBeenCalled();
    expect(audio.play).toHaveBeenCalledTimes(calls.play);
    expect(audio.pause).toHaveBeenCalledTimes(calls.pause);
    expect(audio.load).toHaveBeenCalledTimes(calls.load);
  });
});

it('samples the latest native state when an external volume change overtakes queued controller events', async () => {
  const { controller, audio } = await start();
  controller.setVolume(0.7);
  audio.volume = 0.25;
  await flushVolumeEvents();
  expect(latest).toMatchObject({ volume: 0.25, isMuted: false });
  expect(audio.volume).toBe(0.25);
  expectUninterrupted(audio);
});
