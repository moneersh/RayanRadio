import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createShoutstreamPlayer,
  STREAM_RECOVERY,
  type ShoutstreamPlaybackState,
  type ShoutstreamPlayerController,
} from '../../src/features/radio/services/shoutstream-player';

class PhoneAudioSession extends EventTarget {
  type = 'auto';
  state: 'active' | 'inactive' | 'interrupted' = 'inactive';
  change(state: PhoneAudioSession['state']) {
    this.state = state;
    this.dispatchEvent(new Event('statechange'));
  }
}

class InterruptedAudio extends EventTarget {
  static instances: InterruptedAudio[] = [];
  src = '';
  preload = '';
  volume = 1;
  muted = false;
  paused = true;
  currentTime = 0;
  readyState = 4;
  ended = false;
  error: MediaError | null = null;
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
  load = vi.fn(() => {
    this.pause();
    this.currentTime = 0;
    this.error = null;
    this.ended = false;
    this.dispatchEvent(new Event('emptied'));
  });
  removeAttribute(name: string) { if (name === 'src') this.src = ''; }
  constructor() { super(); InterruptedAudio.instances.push(this); }
}

let controller: ShoutstreamPlayerController | undefined;
let latest: ShoutstreamPlaybackState;
let session: PhoneAudioSession;
let restoreSession: (() => void) | undefined;

async function start() {
  controller = createShoutstreamPlayer({ meta: '' }, { onState: state => { latest = state; } });
  await controller.play();
  session.change('active');
  return { player: controller, audio: InterruptedAudio.instances[0] };
}

beforeEach(() => {
  vi.useFakeTimers();
  InterruptedAudio.instances = [];
  session = new PhoneAudioSession();
  const original = Object.getOwnPropertyDescriptor(navigator, 'audioSession');
  Object.defineProperty(navigator, 'audioSession', { configurable: true, value: session });
  restoreSession = () => {
    if (original) Object.defineProperty(navigator, 'audioSession', original);
    else delete (navigator as Navigator & { audioSession?: PhoneAudioSession }).audioSession;
  };
  vi.stubGlobal('Audio', InterruptedAudio);
  vi.stubGlobal('requestAnimationFrame', vi.fn(() => 1));
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
});

afterEach(() => {
  controller?.destroy();
  controller = undefined;
  restoreSession?.();
  restoreSession = undefined;
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('phone-call interruption recovery', () => {
  it.each(['pause-first', 'statechange-first'])('preserves listening intent for %s ordering and waits until the call finishes', async order => {
    const { audio } = await start();
    session.state = 'interrupted';
    if (order === 'pause-first') audio.pause();
    session.dispatchEvent(new Event('statechange'));
    if (order === 'statechange-first') audio.pause();
    expect(latest.hasPlayIntent).toBe(true);
    expect(latest.isPlaying).toBe(false);
    expect(session.type).toBe('playback');

    await vi.advanceTimersByTimeAsync(2 * 60000);
    expect(audio.play).toHaveBeenCalledOnce();
    expect(audio.load).not.toHaveBeenCalled();
    expect(latest.hasPlayIntent).toBe(true);

    session.change('active');
    await vi.advanceTimersByTimeAsync(0);
    expect(audio.play).toHaveBeenCalledTimes(2);
    expect(audio.load).toHaveBeenCalledOnce();
    expect(latest.isPlaying).toBe(true);
    expect(InterruptedAudio.instances).toEqual([audio]);
  });

  it('preserves healthy native playback when the browser resumes before reporting the active session', async () => {
    const { audio } = await start();
    session.change('interrupted');
    audio.pause();
    audio.paused = false;
    audio.currentTime += 1;
    session.change('active');
    audio.dispatchEvent(new Event('play'));
    audio.dispatchEvent(new Event('playing'));
    await vi.advanceTimersByTimeAsync(0);
    expect(audio.play).toHaveBeenCalledOnce();
    expect(audio.load).not.toHaveBeenCalled();
    expect(latest.isPlaying).toBe(true);
  });

  it('cancels automatic resumption when the listener presses Pause during a call', async () => {
    const { player, audio } = await start();
    session.change('interrupted');
    audio.pause();
    player.pause();
    session.change('active');
    await vi.advanceTimersByTimeAsync(2 * 60000);
    expect(latest.hasPlayIntent).toBe(false);
    expect(latest.isPlaying).toBe(false);
    expect(audio.play).toHaveBeenCalledOnce();
    expect(audio.load).not.toHaveBeenCalled();
  });

  it('rejects a delayed native call resume after an explicit Pause and still accepts a later listener Play', async () => {
    const { player, audio } = await start();
    session.change('interrupted');
    audio.pause();
    player.pause();
    session.change('active');
    // AudioSession can queue its own internal play after returning audio focus.
    // That obsolete native resume must not undo the listener's newer Pause.
    audio.paused = false;
    audio.dispatchEvent(new Event('play'));
    audio.dispatchEvent(new Event('playing'));
    await vi.advanceTimersByTimeAsync(0);
    expect(latest.hasPlayIntent).toBe(false);
    expect(latest.isPlaying).toBe(false);
    expect(audio.paused).toBe(true);
    expect(audio.load).not.toHaveBeenCalled();

    await player.play();
    expect(audio.load).toHaveBeenCalledOnce();
    expect(audio.play).toHaveBeenCalledTimes(2);
    expect(audio.paused).toBe(false);
    expect(latest.isPlaying).toBe(true);
    expect(InterruptedAudio.instances).toEqual([audio]);
  });

  it('does not resume on an inactive session while exclusive audio focus has not returned', async () => {
    const { audio } = await start();
    session.change('interrupted');
    audio.pause();
    session.change('inactive');
    await vi.advanceTimersByTimeAsync(60000);
    expect(audio.play).toHaveBeenCalledOnce();
    expect(audio.load).not.toHaveBeenCalled();
    expect(latest.isPlaying).toBe(false);
  });

  it('honors an ordinary native pause when no phone interruption is reported', async () => {
    const { audio } = await start();
    audio.pause();
    session.change('inactive');
    session.change('active');
    await vi.advanceTimersByTimeAsync(60000);
    expect(latest.hasPlayIntent).toBe(false);
    expect(audio.play).toHaveBeenCalledOnce();
    expect(audio.load).not.toHaveBeenCalled();
  });

  it('reopens the live connection on an explicit resume after a long pause', async () => {
    const { player, audio } = await start();
    player.pause();
    await vi.advanceTimersByTimeAsync(31 * 60000);
    await player.play();
    expect(audio.load).toHaveBeenCalledOnce();
    expect(audio.play).toHaveBeenCalledTimes(2);
    expect(latest.isPlaying).toBe(true);
    expect(InterruptedAudio.instances).toEqual([audio]);
  });

  it('reconnects on listener Play when the native pause notification has not reached JavaScript', async () => {
    const { player, audio } = await start();
    // iOS can change native playback while background event delivery is delayed.
    audio.paused = true;
    expect(latest.isPlaying).toBe(true);
    await player.play();
    expect(audio.load).toHaveBeenCalledOnce();
    expect(audio.play).toHaveBeenCalledTimes(2);
    expect(audio.paused).toBe(false);
    expect(latest.isPlaying).toBe(true);
    expect(InterruptedAudio.instances).toEqual([audio]);
  });

  it('suspends an already pending reconnect while a call holds audio focus', async () => {
    const { audio } = await start();
    audio.error = { code: 2 } as MediaError;
    audio.dispatchEvent(new Event('error'));
    session.change('interrupted');
    audio.pause();
    await vi.advanceTimersByTimeAsync(STREAM_RECOVERY.maxRetryDelayMs * 3);
    expect(audio.play).toHaveBeenCalledOnce();
    expect(audio.load).not.toHaveBeenCalled();
    expect(latest.hasPlayIntent).toBe(true);
    session.change('active');
    await vi.advanceTimersByTimeAsync(0);
    expect(audio.load).toHaveBeenCalledOnce();
    expect(latest.isPlaying).toBe(true);
  });

  it('removes its session listener and cannot resume after destruction', async () => {
    const addListener = vi.spyOn(session, 'addEventListener');
    const removeListener = vi.spyOn(session, 'removeEventListener');
    const { player, audio } = await start();
    session.change('interrupted');
    audio.pause();
    const registration = addListener.mock.calls.find(([event]) => event === 'statechange');
    expect(registration).toBeDefined();
    player.destroy();
    controller = undefined;
    expect(removeListener).toHaveBeenCalledWith('statechange', registration![1]);
    session.change('active');
    await vi.advanceTimersByTimeAsync(60000);
    expect(audio.play).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('keeps native audio usable when optional AudioSession event methods throw', async () => {
    vi.spyOn(session, 'addEventListener').mockImplementation(() => { throw new Error('Unsupported session listener'); });
    vi.spyOn(session, 'removeEventListener').mockImplementation(() => { throw new Error('Unsupported session cleanup'); });
    expect(() => {
      controller = createShoutstreamPlayer({ meta: '' }, { onState: state => { latest = state; } });
    }).not.toThrow();
    await controller!.play();
    expect(latest.isPlaying).toBe(true);
    expect(InterruptedAudio.instances).toHaveLength(1);
    expect(() => controller!.destroy()).not.toThrow();
    controller = undefined;
    expect(vi.getTimerCount()).toBe(0);
  });
});
