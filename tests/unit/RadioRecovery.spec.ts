import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createShoutstreamPlayer,
  STREAM_RECOVERY,
  type ShoutstreamPlaybackState,
  type ShoutstreamPlayerController,
} from '../../src/features/radio/services/shoutstream-player';
import { SHOUTSTREAM_LINKS } from '../../src/features/radio/config/shoutstream';

class RecoveryAudio extends EventTarget {
  static instances: RecoveryAudio[] = [];
  static playResult: () => Promise<void> = () => Promise.resolve();
  static playTimes: number[] = [];
  src = '';
  preload = '';
  volume = 1;
  muted = false;
  paused = true;
  currentTime = 0;
  readyState = 4;
  networkState = 2;
  ended = false;
  error: MediaError | null = null;
  play = vi.fn(() => {
    RecoveryAudio.playTimes.push(Date.now());
    this.paused = false;
    this.ended = false;
    // A successful native play promise normally settles after loading enough
    // media. Individual race tests override this before resolving instead.
    this.readyState = 4;
    return RecoveryAudio.playResult();
  });
  pause = vi.fn(() => {
    const changed = !this.paused;
    this.paused = true;
    if (changed) this.dispatchEvent(new Event('pause'));
  });
  load = vi.fn(() => {
    const wasPlaying = !this.paused;
    this.paused = true;
    this.currentTime = 0;
    this.readyState = 0;
    this.error = null;
    this.ended = false;
    // Native resource reloads can deliver these events; they must not erase
    // listening intent or be mistaken for a headset/OS pause.
    if (wasPlaying) this.dispatchEvent(new Event('pause'));
    this.dispatchEvent(new Event('emptied'));
  });
  removeAttribute = vi.fn((name: string) => { if (name === 'src') this.src = ''; });
  constructor() { super(); RecoveryAudio.instances.push(this); }
}

let controller: ShoutstreamPlayerController | undefined;
let latest: ShoutstreamPlaybackState;
let visible: DocumentVisibilityState;
let online: boolean;

function setup(meta = '') {
  controller = createShoutstreamPlayer({ meta }, {
    volume: 0.37,
    muted: true,
    onState: state => { latest = state; },
  });
  return controller;
}

async function start() {
  const player = setup();
  await player.play();
  return { player, audio: RecoveryAudio.instances[0] };
}

function advancePlaybackClock(audio: RecoveryAudio) {
  audio.currentTime += 0.25;
  audio.dispatchEvent(new Event('timeupdate'));
}

function advanceAudio(audio: RecoveryAudio) {
  return setInterval(() => {
    if (!audio.paused) {
      audio.currentTime += 1;
      audio.readyState = 4;
      audio.dispatchEvent(new Event('timeupdate'));
    }
  }, 1000);
}

function useFixedDeviceVolume() {
  // Mobile Safari accepts volume writes without attenuating native output.
  vi.stubGlobal('Audio', function FixedDeviceVolumeAudio() {
    const element = new RecoveryAudio();
    Object.defineProperty(element, 'volume', { get: () => 1, set: () => {} });
    return element;
  });
}

const recoveryWindow = STREAM_RECOVERY.stallTimeoutMs
  + STREAM_RECOVERY.watchdogIntervalMs + STREAM_RECOVERY.retryDelayMs;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-08T12:00:00Z'));
  RecoveryAudio.instances = [];
  RecoveryAudio.playTimes = [];
  RecoveryAudio.playResult = () => Promise.resolve();
  visible = 'visible';
  online = true;
  vi.stubGlobal('Audio', RecoveryAudio);
  vi.stubGlobal('requestAnimationFrame', vi.fn(() => 1));
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visible);
  vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => online);
});

afterEach(() => {
  controller?.destroy();
  controller = undefined;
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('long-running live radio recovery', () => {
  it('runs buffering, scheduled recovery and confirmed started events on every manual Restart', async () => {
    const { player, audio } = await start();
    const source = audio.src;
    for (let cycle = 1; cycle <= 2; cycle++) {
      const eventCount = player.getDiagnostics().length;
      await player.restart();
      const pending = player.getDiagnostics().slice(eventCount);
      const bufferIndex = pending.findIndex(event => event.event === 'buffering');
      const scheduledIndex = pending.findIndex(event => event.event === 'recovery-scheduled');
      expect(bufferIndex).toBeGreaterThanOrEqual(0);
      expect(scheduledIndex).toBeGreaterThan(bufferIndex);
      expect(pending.some(event => event.event === 'playback-started' || event.event === 'recovery-succeeded')).toBe(false);
      expect(latest).toMatchObject({ isPlaying: false, isBuffering: true, hasPlayIntent: true });
      expect(audio.load).toHaveBeenCalledTimes(cycle);
      expect(audio).toMatchObject({ src: source, volume: 0.37, muted: true, currentTime: 0 });

      audio.dispatchEvent(new Event('playing'));
      expect(latest.isPlaying).toBe(false);
      advancePlaybackClock(audio);
      const completed = player.getDiagnostics().slice(eventCount);
      expect(completed.filter(event => event.event === 'playback-started')).toHaveLength(1);
      expect(completed.filter(event => event.event === 'recovery-succeeded')).toHaveLength(1);
      expect(completed.find(event => event.event === 'recovery-succeeded')?.details).toMatchObject({ reason: 'restart' });
      expect(latest).toMatchObject({ isPlaying: true, isBuffering: false });
    }
    expect(RecoveryAudio.instances).toEqual([audio]);
  });

  it('forces one fresh connection for every fully buffered native resume before confirming started', async () => {
    const { player, audio } = await start();
    const source = audio.src;
    for (let cycle = 1; cycle <= 2; cycle++) {
      advancePlaybackClock(audio);
      audio.pause();
      const eventCount = player.getDiagnostics().length;
      audio.paused = false;
      audio.readyState = 4;
      audio.dispatchEvent(new Event('play'));
      // Old buffered-clock progress cannot cancel the required new connection.
      advancePlaybackClock(audio);
      audio.dispatchEvent(new Event('playing'));
      expect(latest.isPlaying).toBe(false);
      await vi.advanceTimersByTimeAsync(0);
      expect(audio.load).toHaveBeenCalledTimes(cycle);
      expect(audio.play).toHaveBeenCalledTimes(cycle + 1);
      expect(audio.currentTime).toBe(0);
      expect(audio.src).toBe(source);
      const pending = player.getDiagnostics().slice(eventCount);
      const bufferIndex = pending.findIndex(event => event.event === 'buffering');
      const scheduledIndex = pending.findIndex(event => event.event === 'recovery-scheduled' && typeof event.details.delayMs === 'number');
      expect(bufferIndex).toBeGreaterThanOrEqual(0);
      expect(scheduledIndex).toBeGreaterThan(bufferIndex);
      expect(pending.some(event => event.event === 'playback-started' || event.event === 'recovery-succeeded')).toBe(false);

      advancePlaybackClock(audio);
      const completed = player.getDiagnostics().slice(eventCount);
      expect(completed.filter(event => event.event === 'playback-started')).toHaveLength(1);
      expect(completed.filter(event => event.event === 'recovery-succeeded')).toHaveLength(1);
      expect(latest).toMatchObject({ isPlaying: true, isBuffering: false });
    }
    expect(RecoveryAudio.instances).toEqual([audio]);
  });

  it('cancels a native-resume reload and rejects a late native Play when Pause arrives before its timer', async () => {
    const { player, audio } = await start();
    const source = audio.src;
    audio.pause();
    audio.paused = false;
    audio.dispatchEvent(new Event('play'));
    expect(player.getDiagnostics().filter(event => event.event === 'recovery-scheduled').at(-1)?.details)
      .toMatchObject({ reason: 'native-pause', delayMs: 0 });
    expect(audio.load).not.toHaveBeenCalled();

    player.pause();
    audio.paused = false;
    audio.dispatchEvent(new Event('play'));
    await vi.advanceTimersByTimeAsync(60000);
    expect(audio.paused).toBe(true);
    expect(latest).toMatchObject({ isPlaying: false, hasPlayIntent: false, isBuffering: false });
    expect(audio.load).not.toHaveBeenCalled();
    expect(audio.play).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);

    await player.play();
    expect(audio.load).toHaveBeenCalledOnce();
    expect(audio.play).toHaveBeenCalledTimes(2);
    expect(audio.src).toBe(source);
    expect(latest.isPlaying).toBe(false);
    advancePlaybackClock(audio);
    expect(latest.isPlaying).toBe(true);
    expect(RecoveryAudio.instances).toEqual([audio]);
  });

  it('restarts a healthy advancing connection synchronously on the same audio element with its volume and mute', async () => {
    const { player, audio } = await start();
    audio.currentTime = 12;
    audio.dispatchEvent(new Event('timeupdate'));
    const source = audio.src;

    const restarted = player.restart();
    // The native request must stay inside the listener's button gesture.
    expect(audio.load).toHaveBeenCalledOnce();
    expect(audio.play).toHaveBeenCalledTimes(2);
    expect(RecoveryAudio.instances).toEqual([audio]);
    expect(audio).toMatchObject({ src: source, volume: 0.37, muted: true });
    await restarted;
    expect(latest).toMatchObject({ isPlaying: false, hasPlayIntent: true, isBuffering: true });
    expect(player.getDiagnostics().some(event => event.event === 'recovery-succeeded')).toBe(false);
    advancePlaybackClock(audio);
    expect(latest).toMatchObject({ isPlaying: true, hasPlayIntent: true, reconnectAttempts: 0, volume: 0.37, isMuted: true });
    expect(player.getDiagnostics().filter(event => event.event === 'playback-attempt').at(-1)?.details)
      .toMatchObject({ reload: true, explicit: true, trigger: 'restart' });
  });

  it('keeps the currently working fallback route and resets its retry backoff when restarted', async () => {
    controller = createShoutstreamPlayer({
      src: SHOUTSTREAM_LINKS.directStream,
      fallbackSrcs: [SHOUTSTREAM_LINKS.stream],
      meta: '',
    }, {
      volume: 0.31, muted: true,
      onState: state => { latest = state; },
    });
    const player = controller;
    await player.play();
    const audio = RecoveryAudio.instances[0];
    audio.error = { code: 2 } as MediaError;
    audio.dispatchEvent(new Event('error'));
    await vi.advanceTimersByTimeAsync(STREAM_RECOVERY.retryDelayMs);
    expect(audio.src).toBe(SHOUTSTREAM_LINKS.stream);
    expect(latest.reconnectAttempts).toBe(1);
    audio.currentTime = 4;
    audio.dispatchEvent(new Event('timeupdate'));

    const restarted = player.restart();
    expect(audio.src).toBe(SHOUTSTREAM_LINKS.stream);
    expect(audio.play).toHaveBeenCalledTimes(3);
    expect(audio.load).toHaveBeenCalledTimes(2);
    await restarted;
    expect(latest.isPlaying).toBe(false);
    advancePlaybackClock(audio);
    expect(latest).toMatchObject({ reconnectAttempts: 0, isPlaying: true, volume: 0.31, isMuted: true });
    expect(RecoveryAudio.instances).toEqual([audio]);

    // A fresh failure receives the initial retry delay rather than the old backoff.
    audio.error = { code: 2 } as MediaError;
    audio.dispatchEvent(new Event('error'));
    await vi.advanceTimersByTimeAsync(STREAM_RECOVERY.retryDelayMs);
    expect(audio.play).toHaveBeenCalledTimes(4);
    expect(latest.reconnectAttempts).toBe(1);
  });

  it('replaces a hung play immediately and prevents its old completion from reviving a paused restart', async () => {
    let finishOld!: () => void;
    RecoveryAudio.playResult = () => new Promise<void>(resolve => { finishOld = resolve; });
    const player = setup();
    const obsolete = player.play();
    const audio = RecoveryAudio.instances[0];
    RecoveryAudio.playResult = () => Promise.resolve();

    const restarted = player.restart();
    expect(audio.load).toHaveBeenCalledOnce();
    expect(audio.play).toHaveBeenCalledTimes(2);
    await restarted;
    await obsolete;
    expect(latest.isPlaying).toBe(false);
    advancePlaybackClock(audio);
    expect(latest.isPlaying).toBe(true);
    player.pause();
    finishOld();
    await vi.advanceTimersByTimeAsync(0);
    expect(latest).toMatchObject({ isPlaying: false, hasPlayIntent: false });
    expect(audio.paused).toBe(true);
    expect(RecoveryAudio.instances).toEqual([audio]);
  });

  it('cancels a pending retry when an immediate restart is requested', async () => {
    const { player, audio } = await start();
    audio.error = { code: 2 } as MediaError;
    audio.dispatchEvent(new Event('error'));
    expect(latest.isBuffering).toBe(true);

    await player.restart();
    expect(latest.isPlaying).toBe(false);
    advancePlaybackClock(audio);
    await vi.advanceTimersByTimeAsync(2 * STREAM_RECOVERY.retryDelayMs);
    expect(audio.play).toHaveBeenCalledTimes(2);
    expect(audio.load).toHaveBeenCalledOnce();
    expect(latest).toMatchObject({ isPlaying: true, reconnectAttempts: 0 });
  });

  it('cancels a hung restart and all delayed recovery when the listener presses Pause', async () => {
    const { player, audio } = await start();
    let finish!: () => void;
    RecoveryAudio.playResult = () => new Promise<void>(resolve => { finish = resolve; });
    const restarted = player.restart();
    expect(audio.play).toHaveBeenCalledTimes(2);
    expect(audio.load).toHaveBeenCalledOnce();
    player.pause();
    finish();
    await restarted;
    await vi.advanceTimersByTimeAsync(10 * 60000);
    expect(latest).toMatchObject({ isPlaying: false, hasPlayIntent: false });
    expect(audio.paused).toBe(true);
    expect(audio.play).toHaveBeenCalledTimes(2);
    expect(audio.load).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('allows one explicit restart while audio focus remains interrupted and still honors Pause', async () => {
    class RestartAudioSession extends EventTarget {
      type = 'auto';
      state: 'active' | 'interrupted' = 'active';
    }
    const original = Object.getOwnPropertyDescriptor(navigator, 'audioSession');
    const session = new RestartAudioSession();
    Object.defineProperty(navigator, 'audioSession', { configurable: true, value: session });
    try {
      const { player, audio } = await start();
      session.state = 'interrupted';
      session.dispatchEvent(new Event('statechange'));
      audio.pause();
      const restarted = player.restart();
      expect(audio.load).toHaveBeenCalledOnce();
      expect(audio.play).toHaveBeenCalledTimes(2);
      await restarted;
      await vi.advanceTimersByTimeAsync(2 * STREAM_RECOVERY.playAttemptTimeoutMs);
      expect(audio.play).toHaveBeenCalledTimes(2);
      expect(latest.isPlaying).toBe(false);
      player.pause();
      session.state = 'active';
      session.dispatchEvent(new Event('statechange'));
      await vi.advanceTimersByTimeAsync(60000);
      expect(audio.play).toHaveBeenCalledTimes(2);
      expect(latest.hasPlayIntent).toBe(false);
    } finally {
      if (original) Object.defineProperty(navigator, 'audioSession', original);
      else delete (navigator as Navigator & { audioSession?: RestartAudioSession }).audioSession;
    }
  });

  it('does not revive a destroyed player when Restart is requested', async () => {
    const { player, audio } = await start();
    player.destroy();
    controller = undefined;
    const calls = { play: audio.play.mock.calls.length, pause: audio.pause.mock.calls.length, load: audio.load.mock.calls.length };
    await player.restart();
    await vi.advanceTimersByTimeAsync(60000);
    expect(audio.play).toHaveBeenCalledTimes(calls.play);
    expect(audio.pause).toHaveBeenCalledTimes(calls.pause);
    expect(audio.load).toHaveBeenCalledTimes(calls.load);
    expect(audio.src).toBe('');
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(['paused', 'ended', 'error', 'waiting'])('does not confirm a fulfilled play promise while native output is %s', async state => {
    RecoveryAudio.playResult = () => {
      const audio = RecoveryAudio.instances[0];
      if (state === 'paused') audio.paused = true;
      else if (state === 'ended') audio.ended = true;
      else if (state === 'error') audio.error = { code: 2 } as MediaError;
      else audio.readyState = 2;
      return Promise.resolve();
    };
    const player = setup();
    await player.play();
    const audio = RecoveryAudio.instances[0];
    expect(latest).toMatchObject({ isPlaying: false, hasPlayIntent: true, isLoading: true });
    expect(player.getDiagnostics().some(event => event.event === 'playback-started')).toBe(false);
    await vi.advanceTimersByTimeAsync(STREAM_RECOVERY.stallTimeoutMs - 1);
    expect(audio.play).toHaveBeenCalledOnce();
    expect(audio.load).not.toHaveBeenCalled();
  });

  it('keeps an unready queued playing event from confirming startup or cancelling its deadline', async () => {
    RecoveryAudio.playResult = () => new Promise<void>(() => {});
    const player = setup();
    let settled = false;
    const pending = player.play().then(() => { settled = true; });
    const audio = RecoveryAudio.instances[0];
    // Readiness can fall again before the browser delivers its queued event.
    audio.readyState = 2;
    audio.dispatchEvent(new Event('playing'));
    await vi.advanceTimersByTimeAsync(0);
    expect(settled).toBe(false);
    expect(latest).toMatchObject({ isPlaying: false, hasPlayIntent: true, isLoading: true });
    expect(player.getDiagnostics().some(event => event.event === 'playback-started')).toBe(false);

    await vi.advanceTimersByTimeAsync(STREAM_RECOVERY.playAttemptTimeoutMs + STREAM_RECOVERY.retryDelayMs);
    await pending;
    expect(settled).toBe(true);
    expect(audio.play).toHaveBeenCalledTimes(2);
    expect(audio.load).toHaveBeenCalledOnce();
    expect(player.getDiagnostics().some(event => event.event === 'recovery-scheduled')).toBe(true);
    expect(player.getDiagnostics().some(event => event.event === 'playback-started')).toBe(false);
  });

  it('preserves buffering and recovery intent when residual clock progress arrives without future data', async () => {
    const { player, audio } = await start();
    RecoveryAudio.playResult = () => {
      audio.readyState = 2;
      return new Promise<void>(() => {});
    };
    audio.error = { code: 2 } as MediaError;
    audio.dispatchEvent(new Event('error'));
    await vi.advanceTimersByTimeAsync(STREAM_RECOVERY.retryDelayMs);
    audio.dispatchEvent(new Event('waiting'));
    // The final current frame can move the clock while future data is absent.
    audio.currentTime += 0.25;
    audio.dispatchEvent(new Event('timeupdate'));
    expect(latest).toMatchObject({ isPlaying: false, isBuffering: true, hasPlayIntent: true });
    expect(player.getDiagnostics().some(event => event.event === 'recovery-succeeded')).toBe(false);
    expect(audio.play).toHaveBeenCalledTimes(2);
    expect(audio.load).toHaveBeenCalledOnce();

    audio.readyState = 3;
    audio.dispatchEvent(new Event('playing'));
    await vi.advanceTimersByTimeAsync(0);
    expect(latest.isPlaying).toBe(false);
    advancePlaybackClock(audio);
    expect(latest).toMatchObject({ isPlaying: true, isBuffering: false });
    expect(player.getDiagnostics().filter(event => event.event === 'recovery-succeeded')).toHaveLength(1);
    expect(audio.play).toHaveBeenCalledTimes(2);
  });

  it('keeps a queued readyState3 playing event from cancelling the established buffer restart', async () => {
    const { player, audio } = await start();
    audio.currentTime = 41.25;
    audio.dispatchEvent(new Event('timeupdate'));
    const starts = player.getDiagnostics().filter(event => event.event === 'playback-started').length;
    audio.readyState = 2;
    audio.dispatchEvent(new Event('waiting'));
    expect(latest).toMatchObject({ isPlaying: false, isBuffering: true, hasPlayIntent: true });

    // HAVE_FUTURE_DATA can represent only a tiny refill while output is frozen.
    audio.readyState = 3;
    audio.dispatchEvent(new Event('playing'));
    expect(audio.currentTime).toBe(41.25);
    expect(latest).toMatchObject({ isPlaying: false, isBuffering: true, isLoading: true });
    expect(player.getDiagnostics().filter(event => event.event === 'playback-started')).toHaveLength(starts);
    expect(audio.play).toHaveBeenCalledOnce();
    expect(audio.load).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(0);
    expect(audio.load).toHaveBeenCalledOnce();
    expect(audio.play).toHaveBeenCalledTimes(2);
    advancePlaybackClock(audio);
    expect(latest).toMatchObject({ isPlaying: true, isBuffering: false });
  });

  it('retains the established buffer restart when small readyState3 clock progress returns', async () => {
    const { audio } = await start();
    audio.currentTime = 51.5;
    audio.dispatchEvent(new Event('timeupdate'));
    audio.readyState = 2;
    audio.dispatchEvent(new Event('waiting'));
    audio.readyState = 3;
    audio.dispatchEvent(new Event('playing'));
    audio.currentTime += 0.005;
    audio.dispatchEvent(new Event('timeupdate'));
    expect(latest).toMatchObject({ isPlaying: false, isBuffering: true });

    audio.currentTime += 0.02;
    audio.dispatchEvent(new Event('timeupdate'));
    expect(latest).toMatchObject({ isPlaying: false, isBuffering: true, isLoading: true });
    expect(audio.play).toHaveBeenCalledOnce();
    expect(audio.load).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(0);
    expect(audio.load).toHaveBeenCalledOnce();
    expect(audio.play).toHaveBeenCalledTimes(2);
    advancePlaybackClock(audio);
    expect(latest).toMatchObject({ isPlaying: true, isBuffering: false, isLoading: false });
  });

  it('keeps a queued readyState4 playing event from cancelling an established buffer restart', async () => {
    const { audio } = await start();
    audio.currentTime = 23.75;
    audio.dispatchEvent(new Event('timeupdate'));
    audio.readyState = 2;
    audio.dispatchEvent(new Event('waiting'));
    audio.readyState = 4;
    audio.dispatchEvent(new Event('playing'));

    expect(audio.currentTime).toBe(23.75);
    expect(latest).toMatchObject({ isPlaying: false, isBuffering: true, isLoading: true });
    expect(audio.play).toHaveBeenCalledOnce();
    expect(audio.load).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(0);
    expect(audio.currentTime).toBe(0);
    expect(audio.load).toHaveBeenCalledOnce();
    expect(audio.play).toHaveBeenCalledTimes(2);
    advancePlaybackClock(audio);
    expect(latest).toMatchObject({ isPlaying: true, isBuffering: false });
  });

  it('clears an old buffer baseline for Restart while retaining its fill deadline until new clock progress', async () => {
    const { player, audio } = await start();
    audio.currentTime = 60;
    audio.dispatchEvent(new Event('timeupdate'));
    audio.readyState = 2;
    audio.dispatchEvent(new Event('waiting'));
    let finishRestart!: () => void;
    RecoveryAudio.playResult = () => {
      audio.readyState = 2;
      return new Promise<void>(resolve => { finishRestart = resolve; });
    };
    let settled = false;
    const restarted = player.restart().then(() => { settled = true; });
    expect(audio.currentTime).toBe(0);
    audio.dispatchEvent(new Event('playing'));
    await vi.advanceTimersByTimeAsync(STREAM_RECOVERY.bufferingTimeoutMs - 1);
    expect(settled).toBe(false);
    expect(latest).toMatchObject({ isPlaying: false, isLoading: true });
    expect(audio.play).toHaveBeenCalledTimes(2);
    expect(audio.load).toHaveBeenCalledOnce();

    // Fresh startup must not be compared with media time 60 from the old source.
    audio.readyState = 3;
    audio.dispatchEvent(new Event('playing'));
    await vi.advanceTimersByTimeAsync(0);
    expect(settled).toBe(false);
    expect(audio.currentTime).toBe(0);
    expect(latest).toMatchObject({ isPlaying: false, isBuffering: true });
    advancePlaybackClock(audio);
    await restarted;
    expect(settled).toBe(true);
    expect(latest).toMatchObject({ isPlaying: true, isBuffering: false });
    finishRestart();
    await vi.advanceTimersByTimeAsync(STREAM_RECOVERY.retryDelayMs + 1);
    expect(audio.play).toHaveBeenCalledTimes(2);
    expect(audio.load).toHaveBeenCalledOnce();
  });

  it('waits for native playing after an unready fulfilled promise without issuing another play request', async () => {
    RecoveryAudio.playResult = () => {
      RecoveryAudio.instances[0].readyState = 2;
      return Promise.resolve();
    };
    const player = setup();
    await player.play();
    const audio = RecoveryAudio.instances[0];
    expect(latest.isPlaying).toBe(false);
    audio.readyState = 4;
    audio.dispatchEvent(new Event('playing'));
    expect(latest).toMatchObject({ isPlaying: true, hasPlayIntent: true, isLoading: false });
    expect(player.getDiagnostics().filter(event => event.event === 'playback-started')).toHaveLength(1);
    expect(audio.play).toHaveBeenCalledOnce();
    expect(audio.load).not.toHaveBeenCalled();
  });

  it('retains the initial failure classification when an error follows an unready fulfilled promise', async () => {
    RecoveryAudio.playResult = () => {
      RecoveryAudio.instances[0].readyState = 2;
      return Promise.resolve();
    };
    const player = setup();
    await player.play();
    const audio = RecoveryAudio.instances[0];
    await vi.advanceTimersByTimeAsync(5000);
    audio.error = { code: 4 } as MediaError;
    audio.dispatchEvent(new Event('error'));
    await vi.advanceTimersByTimeAsync(60000);
    expect(latest).toMatchObject({ isPlaying: false, hasPlayIntent: false, status: 'streamError', reconnectAttempts: 0 });
    expect(audio.play).toHaveBeenCalledOnce();
    expect(player.getDiagnostics().some(event => event.event === 'playback-started')).toBe(false);
    expect(player.getDiagnostics().find(event => event.event === 'playback-failed')?.details)
      .toMatchObject({ confirmedPlayback: false });
  });

  it.each(['user', 'media-session', 'native'] as const)('records %s pause origin and native technical state', async source => {
    const { player, audio } = await start();
    if (source === 'native') audio.pause();
    else player.pause(source);
    expect(player.getDiagnostics().find(event => event.event === 'playback-paused')?.details)
      .toMatchObject({ source, readyState: 4, errorCode: null, audioSessionState: null, visibility: 'visible' });
    expect(player.getDiagnostics().find(event => event.event === 'playback-attempt')?.details)
      .toMatchObject({ nativePaused: true, readyState: 4, errorCode: null, audioSessionState: null, visibility: 'visible' });
  });

  it('silences restored zero volume when the device ignores media volume writes', async () => {
    useFixedDeviceVolume();
    controller = createShoutstreamPlayer({ meta: '' }, {
      volume: 0,
      muted: false,
      onState: state => { latest = state; },
    });
    await controller.play();
    const audio = RecoveryAudio.instances[0];
    expect(audio.volume).toBe(1);
    expect(audio.muted).toBe(true);
    expect(latest).toMatchObject({ volume: 0, isMuted: false, isPlaying: true });

    controller.setMuted(false);
    expect(audio.muted).toBe(true);
    controller.setVolume(0.4);
    expect(audio.muted).toBe(false);
    expect(latest).toMatchObject({ volume: 0.4, isMuted: false });
  });

  it('keeps zero-volume output silent through unmute and reconnect without changing requested preferences', async () => {
    useFixedDeviceVolume();
    const { player, audio } = await start();
    player.setMuted(false);
    expect(audio.muted).toBe(false);
    player.setVolume(0);
    expect(audio.volume).toBe(1);
    expect(audio.muted).toBe(true);
    player.setMuted(false);
    expect(audio.muted).toBe(true);
    expect(latest).toMatchObject({ volume: 0, isMuted: false });

    audio.error = { code: 2 } as MediaError;
    audio.dispatchEvent(new Event('error'));
    await vi.advanceTimersByTimeAsync(STREAM_RECOVERY.retryDelayMs);
    expect(audio.load).toHaveBeenCalledOnce();
    expect(audio.muted).toBe(true);
    advancePlaybackClock(audio);
    expect(latest).toMatchObject({ volume: 0, isMuted: false, isPlaying: true });
    expect(RecoveryAudio.instances).toEqual([audio]);

    player.setMuted(true);
    player.setVolume(0.6);
    expect(audio.muted).toBe(false);
    expect(latest).toMatchObject({ volume: 0.6, isMuted: false });
  });

  it('detects a stationary playback clock without waiting, stalled or error events', async () => {
    const { audio } = await start();
    await vi.advanceTimersByTimeAsync(STREAM_RECOVERY.stallTimeoutMs - STREAM_RECOVERY.watchdogIntervalMs);
    expect(audio.load).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(recoveryWindow);
    expect(audio.load).toHaveBeenCalled();
    expect(audio.play.mock.calls.length).toBeGreaterThan(1);
    expect(RecoveryAudio.instances).toEqual([audio]);
    expect(audio.src).toBe(SHOUTSTREAM_LINKS.stream);
    expect(audio.volume).toBe(0.37);
    expect(audio.muted).toBe(true);
    expect(latest.hasPlayIntent).toBe(true);
  });

  it.each(['waiting', 'stalled'])('starts immediate recovery on %s even before the initial clock advances', async event => {
    const { audio } = await start();
    audio.readyState = 2;
    audio.dispatchEvent(new Event(event));
    expect(latest.isLoading).toBe(true);
    await vi.advanceTimersByTimeAsync(STREAM_RECOVERY.retryDelayMs);
    expect(audio.load).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(recoveryWindow);
    expect(audio.load).toHaveBeenCalled();
    expect(audio.play.mock.calls.length).toBeGreaterThan(1);
    expect(RecoveryAudio.instances).toEqual([audio]);
  });

  it('keeps playing when stalled events arrive while the audio clock continues advancing', async () => {
    const { audio } = await start();
    audio.dispatchEvent(new Event('stalled'));
    const progress = advanceAudio(audio);
    await vi.advanceTimersByTimeAsync(2 * STREAM_RECOVERY.stallTimeoutMs);
    clearInterval(progress);
    expect(audio.play).toHaveBeenCalledOnce();
    expect(audio.load).not.toHaveBeenCalled();
    expect(latest.hasPlayIntent).toBe(true);
  });

  it('resumes from brief buffering when real playback progress returns before the stall deadline', async () => {
    const { audio } = await start();
    audio.dispatchEvent(new Event('waiting'));
    await vi.advanceTimersByTimeAsync(STREAM_RECOVERY.stallTimeoutMs / 2);
    expect(audio.load).not.toHaveBeenCalled();
    audio.currentTime += 1;
    audio.dispatchEvent(new Event('timeupdate'));
    expect(latest.isPlaying).toBe(true);
    expect(latest.isLoading).toBe(false);
    const progress = advanceAudio(audio);
    await vi.advanceTimersByTimeAsync(60000);
    clearInterval(progress);
    expect(audio.load).not.toHaveBeenCalled();
    expect(audio.play).toHaveBeenCalledOnce();
    expect(latest.status).toBe('onAir');
  });

  it.each(['error', 'ended'])('reconnects after a transient %s using the existing audio element', async event => {
    const { audio } = await start();
    if (event === 'error') audio.error = { code: 2 } as MediaError;
    else { audio.ended = true; audio.paused = true; }
    audio.dispatchEvent(new Event(event));
    expect(latest.hasPlayIntent).toBe(true);
    expect(latest.isPlaying).toBe(false);
    await vi.advanceTimersByTimeAsync(STREAM_RECOVERY.retryDelayMs - 1);
    expect(audio.play).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(1);
    expect(audio.play).toHaveBeenCalledTimes(2);
    expect(audio.load).toHaveBeenCalledOnce();
    expect(RecoveryAudio.instances).toEqual([audio]);
    advancePlaybackClock(audio);
    expect(latest.isPlaying).toBe(true);
  });

  it('recovers the native end-of-stream sequence when pause is delivered before ended', async () => {
    const { audio } = await start();
    audio.ended = true;
    audio.paused = true;
    audio.dispatchEvent(new Event('pause'));
    audio.dispatchEvent(new Event('ended'));
    expect(latest.hasPlayIntent).toBe(true);
    await vi.advanceTimersByTimeAsync(STREAM_RECOVERY.retryDelayMs);
    expect(audio.load).toHaveBeenCalledOnce();
    expect(audio.play).toHaveBeenCalledTimes(2);
    advancePlaybackClock(audio);
    expect(latest.isPlaying).toBe(true);
    expect(RecoveryAudio.instances).toEqual([audio]);
  });

  it('waits for native Resume when a subsequent native pause arrives during an ended-stream retry', async () => {
    const { player, audio } = await start();
    audio.ended = true;
    audio.paused = true;
    audio.dispatchEvent(new Event('pause'));
    audio.dispatchEvent(new Event('ended'));
    audio.dispatchEvent(new Event('pause'));
    await vi.advanceTimersByTimeAsync(10 * 60000);
    expect(audio.play).toHaveBeenCalledOnce();
    expect(audio.load).not.toHaveBeenCalled();
    expect(latest.hasPlayIntent).toBe(true);
    expect(player.getPlaybackSnapshot().recovering).toBe(true);
    expect(player.getDiagnostics().filter(entry => entry.event === 'recovery-scheduled').at(-1)?.details)
      .toMatchObject({ waitingForNativeResume: true, delayMs: null });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('keeps retrying recoverable failures beyond five requests until real playback returns', async () => {
    const { player, audio } = await start();
    RecoveryAudio.playResult = () => Promise.reject(new DOMException('Temporary network failure', 'NetworkError'));
    const failedAt = Date.now();
    audio.error = { code: 2 } as MediaError;
    audio.dispatchEvent(new Event('error'));
    await vi.advanceTimersByTimeAsync(3 * 60000);
    const retries = RecoveryAudio.playTimes.slice(1);
    const previous = [failedAt, ...retries];
    expect(retries.length).toBeGreaterThan(5);
    expect(retries.slice(0, 5).map((at, index) => at - previous[index])).toEqual([1000, 2000, 4000, 8000, 15000]);
    expect(retries.slice(5).every((at, index) => at - retries[index + 4] === STREAM_RECOVERY.maxRetryDelayMs)).toBe(true);
    expect(RecoveryAudio.instances).toEqual([audio]);
    expect(latest).toMatchObject({ hasPlayIntent: true, isPlaying: false, isLoading: true, isBuffering: true });
    expect(player.getDiagnostics().some(event => event.event === 'recovery-exhausted')).toBe(false);

    RecoveryAudio.playResult = () => Promise.resolve();
    await vi.advanceTimersByTimeAsync(STREAM_RECOVERY.maxRetryDelayMs);
    expect(audio.play).toHaveBeenCalledTimes(retries.length + 2);
    expect(latest.isPlaying).toBe(false);
    expect(player.getDiagnostics().some(event => event.event === 'recovery-succeeded')).toBe(false);
    audio.currentTime += 0.25;
    audio.dispatchEvent(new Event('timeupdate'));
    expect(latest).toMatchObject({ hasPlayIntent: true, isPlaying: true, isBuffering: false });
    expect(player.getDiagnostics().filter(event => event.event === 'recovery-succeeded')).toHaveLength(1);
    player.pause();
    const calls = audio.play.mock.calls.length;
    await vi.advanceTimersByTimeAsync(5 * 60000);
    expect(audio.play).toHaveBeenCalledTimes(calls);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('does not spend the automatic request budget when connectivity only reschedules a pending retry', async () => {
    const { audio } = await start();
    RecoveryAudio.playResult = () => Promise.reject(new DOMException('Temporary network failure', 'NetworkError'));
    audio.error = { code: 2 } as MediaError;
    audio.dispatchEvent(new Event('error'));
    const flapConnection = () => {
      for (let index = 0; index < 8; index++) {
        online = false;
        window.dispatchEvent(new Event('offline'));
        online = true;
        window.dispatchEvent(new Event('online'));
      }
    };
    flapConnection();
    expect(latest.reconnectAttempts).toBe(0);
    expect(audio.play).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(0);
    expect(latest.reconnectAttempts).toBe(1);
    expect(audio.play).toHaveBeenCalledTimes(2);
    flapConnection();
    expect(latest.reconnectAttempts).toBe(1);
    await vi.advanceTimersByTimeAsync(0);
    expect(latest.reconnectAttempts).toBe(2);
    expect(audio.play).toHaveBeenCalledTimes(3);
  });

  it('does not declare recovery from resolved play promises without media progress', async () => {
    const { player, audio } = await start();
    audio.error = { code: 2 } as MediaError;
    audio.dispatchEvent(new Event('error'));
    await vi.advanceTimersByTimeAsync(STREAM_RECOVERY.retryDelayMs);
    expect(latest).toMatchObject({ reconnectAttempts: 1, isPlaying: false, hasPlayIntent: true });
    audio.dispatchEvent(new Event('playing'));
    expect(latest.isPlaying).toBe(false);
    expect(player.getDiagnostics().some(event => event.event === 'recovery-succeeded')).toBe(false);
    await vi.advanceTimersByTimeAsync(2 * 60000);
    expect(audio.play.mock.calls.length).toBeGreaterThan(6);
    expect(latest.hasPlayIntent).toBe(true);
    expect(player.getDiagnostics().some(event => event.event === 'recovery-succeeded')).toBe(false);
    audio.currentTime += 0.25;
    audio.dispatchEvent(new Event('timeupdate'));
    expect(latest.isPlaying).toBe(true);
    expect(player.getDiagnostics().filter(event => event.event === 'recovery-succeeded')).toHaveLength(1);
  });

  it('does not reuse progress from before a stall to confirm a queued playing event', async () => {
    const { player, audio } = await start();
    audio.currentTime = 1;
    audio.dispatchEvent(new Event('timeupdate'));
    await vi.advanceTimersByTimeAsync(STREAM_RECOVERY.stallTimeoutMs);
    expect(player.getPlaybackSnapshot().recovering).toBe(true);
    audio.dispatchEvent(new Event('playing'));
    expect(latest.isPlaying).toBe(false);
    expect(player.getDiagnostics().some(event => event.event === 'recovery-succeeded')).toBe(false);
    await vi.advanceTimersByTimeAsync(STREAM_RECOVERY.retryDelayMs);
    expect(audio.load).toHaveBeenCalledOnce();
    audio.currentTime += 0.25;
    audio.dispatchEvent(new Event('timeupdate'));
    expect(latest.isPlaying).toBe(true);
  });

  it('resets retry backoff only after sustained playback progress', async () => {
    const { audio } = await start();
    for (const delay of [1, 2, 4].map(multiplier => multiplier * STREAM_RECOVERY.retryDelayMs)) {
      audio.error = { code: 2 } as MediaError;
      audio.dispatchEvent(new Event('error'));
      const calls = audio.play.mock.calls.length;
      await vi.advanceTimersByTimeAsync(delay - 1);
      expect(audio.play).toHaveBeenCalledTimes(calls);
      await vi.advanceTimersByTimeAsync(1);
      expect(audio.play).toHaveBeenCalledTimes(calls + 1);
    }
    expect(latest.reconnectAttempts).toBe(3);
    const progress = advanceAudio(audio);
    await vi.advanceTimersByTimeAsync(STREAM_RECOVERY.stablePlaybackMs + STREAM_RECOVERY.watchdogIntervalMs);
    clearInterval(progress);
    expect(latest.reconnectAttempts).toBe(0);
    audio.error = { code: 2 } as MediaError;
    audio.dispatchEvent(new Event('error'));
    const calls = audio.play.mock.calls.length;
    await vi.advanceTimersByTimeAsync(STREAM_RECOVERY.retryDelayMs);
    expect(audio.play).toHaveBeenCalledTimes(calls + 1);
    expect(latest.reconnectAttempts).toBe(1);
  });

  it('times out a hung native play promise and permits a fresh attempt on the same element', async () => {
    let finishFirst!: () => void;
    let attempts = 0;
    RecoveryAudio.playResult = () => ++attempts === 1
      ? new Promise<void>(resolve => { finishFirst = resolve; }) : Promise.resolve();
    const player = setup();
    let settled = false;
    const first = player.play().then(() => { settled = true; });
    const audio = RecoveryAudio.instances[0];
    await vi.advanceTimersByTimeAsync(STREAM_RECOVERY.playAttemptTimeoutMs + STREAM_RECOVERY.retryDelayMs);
    expect(settled).toBe(true);
    expect(audio.play).toHaveBeenCalledTimes(2);
    expect(audio.load).toHaveBeenCalledOnce();
    advancePlaybackClock(audio);
    expect(latest.isPlaying).toBe(true);
    finishFirst();
    await first;
    await Promise.resolve();
    expect(latest.isPlaying).toBe(true);
    expect(audio.paused).toBe(false);
    expect(RecoveryAudio.instances).toEqual([audio]);
  });

  it.each(['playing', 'progress'])('accepts real %s while the native play promise remains unresolved', async evidence => {
    RecoveryAudio.playResult = () => new Promise<void>(() => {});
    const player = setup();
    let settled = false;
    const pending = player.play().then(() => { settled = true; });
    const audio = RecoveryAudio.instances[0];
    if (evidence === 'playing') audio.dispatchEvent(new Event('playing'));
    else {
      audio.currentTime += 1;
      audio.dispatchEvent(new Event('timeupdate'));
    }
    await vi.advanceTimersByTimeAsync(0);
    expect(settled).toBe(true);
    expect(latest.isPlaying).toBe(true);
    const progress = advanceAudio(audio);
    await vi.advanceTimersByTimeAsync(65000);
    clearInterval(progress);
    await pending;
    expect(audio.load).not.toHaveBeenCalled();
    expect(audio.play).toHaveBeenCalledOnce();
    expect(latest.isPlaying).toBe(true);
    expect(RecoveryAudio.instances).toEqual([audio]);
  });

  it.each(['button', 'os'])('suspends requests after a %s pause and retains only native-resume intent', async origin => {
    const { player, audio } = await start();
    audio.error = { code: 2 } as MediaError;
    audio.dispatchEvent(new Event('error'));
    if (origin === 'button') player.pause();
    else audio.pause();
    const calls = audio.play.mock.calls.length;
    await vi.advanceTimersByTimeAsync(10 * 60000);
    expect(audio.play).toHaveBeenCalledTimes(calls);
    expect(audio.load).not.toHaveBeenCalled();
    expect(latest.hasPlayIntent).toBe(origin === 'os');
    expect(player.getPlaybackSnapshot().recovering).toBe(origin === 'os');
    expect(latest.isPlaying).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('cancels a hung attempt and all future recovery when the player is destroyed', async () => {
    let finish!: () => void;
    RecoveryAudio.playResult = () => new Promise<void>(resolve => { finish = resolve; });
    const player = setup();
    let settled = false;
    const pending = player.play().then(() => { settled = true; });
    const audio = RecoveryAudio.instances[0];
    player.destroy();
    const calls = audio.play.mock.calls.length;
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(0);
    expect(settled).toBe(true);
    finish();
    await pending;
    await vi.advanceTimersByTimeAsync(10 * 60000);
    window.dispatchEvent(new Event('online'));
    document.dispatchEvent(new Event('visibilitychange'));
    expect(audio.play).toHaveBeenCalledTimes(calls);
    expect(audio.paused).toBe(true);
    expect(audio.src).toBe('');
    expect(RecoveryAudio.instances).toEqual([audio]);
  });

  it('does not reload or reconnect a healthy stream during more than an hour of progress', async () => {
    const { audio } = await start();
    const progress = advanceAudio(audio);
    await vi.advanceTimersByTimeAsync(65 * 60000);
    clearInterval(progress);
    expect(audio.currentTime).toBe(65 * 60);
    expect(audio.play).toHaveBeenCalledOnce();
    expect(audio.load).not.toHaveBeenCalled();
    expect(latest.isPlaying).toBe(true);
    expect(RecoveryAudio.instances).toEqual([audio]);
  });

  it('preserves healthy background audio and recovers a frozen stream after returning to the page', async () => {
    const { audio } = await start();
    visible = 'hidden';
    document.dispatchEvent(new Event('visibilitychange'));
    const progress = advanceAudio(audio);
    await vi.advanceTimersByTimeAsync(65 * 60000);
    clearInterval(progress);
    expect(audio.load).not.toHaveBeenCalled();
    expect(audio.play).toHaveBeenCalledOnce();

    // Simulate suspended page timers while the network stream stops progressing.
    vi.setSystemTime(Date.now() + 2 * 60000);
    visible = 'visible';
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(recoveryWindow);
    expect(audio.load).toHaveBeenCalled();
    expect(audio.play.mock.calls.length).toBeGreaterThan(1);
    expect(RecoveryAudio.instances).toEqual([audio]);
  });

  it('does not mistake suspended background timers for a stalled stream when the media clock advanced', async () => {
    const { audio } = await start();
    visible = 'hidden';
    document.dispatchEvent(new Event('visibilitychange'));
    // The browser can freeze page timers while native audio keeps playing.
    vi.setSystemTime(Date.now() + 10 * 60000);
    audio.currentTime += 10 * 60;
    visible = 'visible';
    document.dispatchEvent(new Event('visibilitychange'));
    const progress = advanceAudio(audio);
    await vi.advanceTimersByTimeAsync(recoveryWindow);
    clearInterval(progress);
    expect(audio.load).not.toHaveBeenCalled();
    expect(audio.play).toHaveBeenCalledOnce();
    expect(latest.isPlaying).toBe(true);
  });

  it('avoids rapid retries while offline and reconnects promptly when connectivity returns', async () => {
    const { audio } = await start();
    online = false;
    window.dispatchEvent(new Event('offline'));
    audio.error = { code: 2 } as MediaError;
    audio.dispatchEvent(new Event('error'));
    expect(latest).toMatchObject({ isOnline: false, isBuffering: true, status: 'offline', reconnectAttempts: 0 });
    await vi.advanceTimersByTimeAsync(10000);
    expect(audio.play).toHaveBeenCalledOnce();
    expect(audio.load).not.toHaveBeenCalled();
    expect(latest.hasPlayIntent).toBe(true);
    online = true;
    window.dispatchEvent(new Event('online'));
    await vi.advanceTimersByTimeAsync(STREAM_RECOVERY.retryDelayMs);
    expect(audio.play).toHaveBeenCalledTimes(2);
    expect(audio.load).toHaveBeenCalledOnce();
    advancePlaybackClock(audio);
    expect(latest.isPlaying).toBe(true);
    expect(latest).toMatchObject({ isOnline: true, isBuffering: false, reconnectAttempts: 1 });
  });

  it('reports offline connectivity without interrupting healthy advancing buffered playback', async () => {
    const { audio } = await start();
    const progress = advanceAudio(audio);
    online = false;
    window.dispatchEvent(new Event('offline'));
    await vi.advanceTimersByTimeAsync(2 * STREAM_RECOVERY.stallTimeoutMs);
    clearInterval(progress);
    expect(latest).toMatchObject({ isOnline: false, isPlaying: true, isBuffering: false, status: 'onAir', reconnectAttempts: 0 });
    expect(audio.play).toHaveBeenCalledOnce();
    expect(audio.load).not.toHaveBeenCalled();
  });

  it('eventually probes the stream when a browser continues reporting offline', async () => {
    const { audio } = await start();
    online = false;
    window.dispatchEvent(new Event('offline'));
    audio.error = { code: 2 } as MediaError;
    audio.dispatchEvent(new Event('error'));
    await vi.advanceTimersByTimeAsync(STREAM_RECOVERY.maxRetryDelayMs);
    expect(audio.play).toHaveBeenCalledTimes(2);
    expect(audio.load).toHaveBeenCalledOnce();
    expect(latest.hasPlayIntent).toBe(true);
    expect(RecoveryAudio.instances).toEqual([audio]);
  });

  it('refreshes track information immediately on foreground and online events without interrupting healthy audio', async () => {
    let title = 'Initial live programme';
    const fetchMetadata = vi.fn(async () => ({
      ok: true,
      text: async () => JSON.stringify({ songtitle: title }),
    }));
    vi.stubGlobal('fetch', fetchMetadata);
    const player = setup(SHOUTSTREAM_LINKS.metadata);
    await player.play();
    await vi.advanceTimersByTimeAsync(0);
    const audio = RecoveryAudio.instances[0];
    expect(latest.currentTrack?.title).toBe(title);
    expect(fetchMetadata).toHaveBeenCalledOnce();

    visible = 'hidden';
    document.dispatchEvent(new Event('visibilitychange'));
    title = 'Current foreground programme';
    audio.currentTime += 1;
    visible = 'visible';
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMetadata).toHaveBeenCalledTimes(2);
    expect(latest.currentTrack?.title).toBe(title);

    online = false;
    window.dispatchEvent(new Event('offline'));
    title = 'Current reconnected programme';
    audio.currentTime += 1;
    online = true;
    window.dispatchEvent(new Event('online'));
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMetadata).toHaveBeenCalledTimes(3);
    expect(latest.currentTrack?.title).toBe(title);
    expect(audio.play).toHaveBeenCalledOnce();
    expect(audio.load).not.toHaveBeenCalled();
    expect(latest.isPlaying).toBe(true);
    expect(RecoveryAudio.instances).toEqual([audio]);
  });

  it('does not retry a browser permission rejection without a new listener action', async () => {
    RecoveryAudio.playResult = () => Promise.reject(new DOMException('A user gesture is required', 'NotAllowedError'));
    const player = setup();
    await player.play();
    const audio = RecoveryAudio.instances[0];
    await vi.advanceTimersByTimeAsync(10 * 60000);
    expect(audio.play).toHaveBeenCalledOnce();
    expect(audio.load).not.toHaveBeenCalled();
    expect(latest.status).toBe('pressPlay');
    expect(latest.hasPlayIntent).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('does not override a native playback abort with automatic retries', async () => {
    RecoveryAudio.playResult = () => Promise.reject(new DOMException('Playback was interrupted', 'AbortError'));
    const player = setup();
    await player.play();
    const audio = RecoveryAudio.instances[0];
    await vi.advanceTimersByTimeAsync(10 * 60000);
    expect(audio.play).toHaveBeenCalledOnce();
    expect(audio.load).not.toHaveBeenCalled();
    expect(latest.hasPlayIntent).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('stops retrying an initially unsupported media source while the browser is online', async () => {
    RecoveryAudio.playResult = () => {
      RecoveryAudio.instances[0].error = { code: 4 } as MediaError;
      return Promise.reject(new DOMException('The source format is unsupported', 'NotSupportedError'));
    };
    const player = setup();
    await player.play();
    const audio = RecoveryAudio.instances[0];
    await vi.advanceTimersByTimeAsync(10 * 60000);
    expect(audio.play).toHaveBeenCalledOnce();
    expect(audio.load).not.toHaveBeenCalled();
    expect(latest.status).toBe('streamError');
    expect(latest.hasPlayIntent).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(['error4', 'NotSupportedError'])('recovers an initial offline %s failure when the connection returns', async failure => {
    online = false;
    let rejectFirst!: (error: Error) => void;
    let attempts = 0;
    RecoveryAudio.playResult = () => ++attempts === 1
      ? new Promise<void>((_resolve, reject) => { rejectFirst = reject; }) : Promise.resolve();
    const player = setup();
    const pending = player.play();
    const audio = RecoveryAudio.instances[0];
    if (failure === 'error4') {
      audio.error = { code: 4 } as MediaError;
      audio.dispatchEvent(new Event('error'));
    }
    rejectFirst(new DOMException('The connection is offline', 'NotSupportedError'));
    await pending;
    expect(latest.hasPlayIntent).toBe(true);
    expect(latest.isLoading).toBe(true);
    await vi.advanceTimersByTimeAsync(10000);
    expect(audio.play).toHaveBeenCalledOnce();
    expect(audio.load).not.toHaveBeenCalled();

    online = true;
    window.dispatchEvent(new Event('online'));
    await vi.advanceTimersByTimeAsync(STREAM_RECOVERY.retryDelayMs);
    expect(audio.play).toHaveBeenCalledTimes(2);
    expect(audio.load).toHaveBeenCalledOnce();
    advancePlaybackClock(audio);
    expect(latest.isPlaying).toBe(true);
    expect(RecoveryAudio.instances).toEqual([audio]);
  });

  it('reconnects a previously working stream after a temporary code4 media error', async () => {
    const { audio } = await start();
    audio.error = { code: 4 } as MediaError;
    audio.dispatchEvent(new Event('error'));
    expect(latest.hasPlayIntent).toBe(true);
    await vi.advanceTimersByTimeAsync(STREAM_RECOVERY.retryDelayMs);
    expect(audio.play).toHaveBeenCalledTimes(2);
    expect(audio.load).toHaveBeenCalledOnce();
    advancePlaybackClock(audio);
    expect(latest.isPlaying).toBe(true);
    expect(RecoveryAudio.instances).toEqual([audio]);
  });

  it('retains recovery when a failed stream pauses before its error event is delivered', async () => {
    const { audio } = await start();
    audio.error = { code: 2 } as MediaError;
    audio.paused = true;
    audio.dispatchEvent(new Event('pause'));
    audio.dispatchEvent(new Event('error'));
    expect(latest.hasPlayIntent).toBe(true);
    await vi.advanceTimersByTimeAsync(STREAM_RECOVERY.retryDelayMs);
    expect(audio.load).toHaveBeenCalledOnce();
    expect(audio.play).toHaveBeenCalledTimes(2);
    advancePlaybackClock(audio);
    expect(latest.isPlaying).toBe(true);
    expect(RecoveryAudio.instances).toEqual([audio]);
  });

  it('retries an aborted recovery attempt after the stream has previously played', async () => {
    const { audio } = await start();
    let reconnectAttempts = 0;
    RecoveryAudio.playResult = () => ++reconnectAttempts === 1
      ? Promise.reject(new DOMException('The resumed connection was interrupted', 'AbortError'))
      : Promise.resolve();
    audio.error = { code: 2 } as MediaError;
    audio.dispatchEvent(new Event('error'));
    await vi.advanceTimersByTimeAsync(STREAM_RECOVERY.retryDelayMs);
    expect(audio.play).toHaveBeenCalledTimes(2);
    expect(latest.hasPlayIntent).toBe(true);
    expect(latest.isLoading).toBe(true);
    await vi.advanceTimersByTimeAsync(2 * STREAM_RECOVERY.retryDelayMs);
    expect(audio.play).toHaveBeenCalledTimes(3);
    expect(audio.load).toHaveBeenCalledTimes(2);
    advancePlaybackClock(audio);
    expect(latest.isPlaying).toBe(true);
    expect(RecoveryAudio.instances).toEqual([audio]);
  });
});

describe('automatic buffering restart', () => {
  const progress = (audio: RecoveryAudio) => {
    audio.readyState = 4;
    audio.currentTime += 0.25;
    audio.dispatchEvent(new Event('timeupdate'));
  };
  const buffer = (audio: RecoveryAudio, event = 'waiting') => {
    audio.readyState = 2;
    audio.dispatchEvent(new Event(event));
  };

  it.each(['waiting', 'stalled'])('opens one fresh media connection immediately after the first genuine %s underflow', async event => {
    const { player, audio } = await start();
    progress(audio);
    buffer(audio, event);
    expect(latest).toMatchObject({ hasPlayIntent: true, isPlaying: false, isBuffering: true });
    await vi.advanceTimersByTimeAsync(0);

    expect(audio.load).toHaveBeenCalledOnce();
    expect(audio.play).toHaveBeenCalledTimes(2);
    expect(RecoveryAudio.instances).toEqual([audio]);
    expect(audio).toMatchObject({ volume: 0.37, muted: true });
    expect(latest.isPlaying).toBe(false);
    progress(audio);
    expect(latest).toMatchObject({ hasPlayIntent: true, isPlaying: true, reconnectAttempts: 1 });
    expect(player.getDiagnostics().filter(entry => entry.event === 'playback-attempt').at(-1)?.details)
      .toMatchObject({ reload: true, explicit: false, trigger: 'recovery' });
    expect(player.getDiagnostics().find(entry => entry.event === 'recovery-scheduled')?.details)
      .toMatchObject({ reason: 'buffering', delayMs: 0 });
  });

  it('coalesces duplicate waiting, stalled and queued playing events into one restart', async () => {
    const { audio } = await start();
    progress(audio);
    buffer(audio);
    buffer(audio, 'stalled');
    buffer(audio);
    audio.readyState = 3;
    audio.dispatchEvent(new Event('playing'));
    buffer(audio, 'stalled');
    audio.readyState = 4;
    audio.dispatchEvent(new Event('playing'));
    buffer(audio);
    await vi.advanceTimersByTimeAsync(0);
    expect(audio.load).toHaveBeenCalledOnce();
    expect(audio.play).toHaveBeenCalledTimes(2);
    expect(latest.reconnectAttempts).toBe(1);
  });

  it('ignores queued waiting with enough data but restarts if a subsequent event confirms an underflow', async () => {
    const { audio } = await start();
    progress(audio);
    audio.dispatchEvent(new Event('waiting'));
    await vi.advanceTimersByTimeAsync(0);
    expect(audio.load).not.toHaveBeenCalled();
    // The later event can expose the underflow before the clock advances.
    buffer(audio);
    await vi.advanceTimersByTimeAsync(0);
    expect(audio.load).toHaveBeenCalledOnce();
  });

  it('completes the required restart even if queued media progress arrives before its timer', async () => {
    const { audio } = await start();
    progress(audio);
    buffer(audio);
    progress(audio);
    audio.dispatchEvent(new Event('playing'));
    expect(latest.isPlaying).toBe(false);
    await vi.advanceTimersByTimeAsync(0);
    expect(audio.load).toHaveBeenCalledOnce();
    expect(audio.play).toHaveBeenCalledTimes(2);
    expect(latest.isPlaying).toBe(false);
    progress(audio);
    expect(latest).toMatchObject({ isPlaying: true, reconnectAttempts: 1 });
  });

  it.each(['before the underflow', 'after scheduling its restart'])('retains the required reload when connectivity changes %s', async phase => {
    const { audio } = await start();
    progress(audio);
    if (phase === 'after scheduling its restart') buffer(audio);
    online = false;
    window.dispatchEvent(new Event('offline'));
    if (phase === 'before the underflow') buffer(audio);
    // Native progress while offline must not cancel the requested fresh load.
    progress(audio);
    await vi.advanceTimersByTimeAsync(0);
    expect(audio.load).not.toHaveBeenCalled();

    online = true;
    window.dispatchEvent(new Event('online'));
    await vi.advanceTimersByTimeAsync(0);
    expect(audio.load).toHaveBeenCalledOnce();
    expect(audio.play).toHaveBeenCalledTimes(2);
    expect(latest.isPlaying).toBe(false);
    progress(audio);
    expect(latest).toMatchObject({ isPlaying: true, reconnectAttempts: 1 });
    await vi.advanceTimersByTimeAsync(STREAM_RECOVERY.maxRetryDelayMs);
    expect(audio.load).toHaveBeenCalledOnce();
  });

  it.each(['start', 'resume', 'native resume'] as const)('enters recovery on %s before media progress and preserves each fresh attempt\'s fill window', async trigger => {
    const player = setup();
    if (trigger !== 'start') {
      await player.play();
      player.pause();
    }
    RecoveryAudio.playResult = () => {
      const audio = RecoveryAudio.instances[0];
      audio.readyState = 2;
      audio.dispatchEvent(new Event('waiting'));
      audio.dispatchEvent(new Event('waiting'));
      return Promise.resolve();
    };
    if (trigger === 'native resume') {
      const audio = RecoveryAudio.instances[0];
      audio.paused = false;
      audio.readyState = 2;
      audio.dispatchEvent(new Event('play'));
      audio.dispatchEvent(new Event('waiting'));
    } else await player.play();
    const audio = RecoveryAudio.instances[0];
    const loadsBeforeRetry = audio.load.mock.calls.length;
    const playsBeforeRetry = audio.play.mock.calls.length;
    expect(latest).toMatchObject({ isBuffering: true, hasPlayIntent: true, isPlaying: false });
    const delayMs = trigger === 'resume' ? STREAM_RECOVERY.bufferingTimeoutMs : 0;
    const reason = trigger === 'start' ? 'buffering' : trigger === 'resume' ? 'resume' : 'native-pause';
    expect(player.getDiagnostics().find(entry => entry.event === 'recovery-scheduled')?.details)
      .toMatchObject({ reason, delayMs });
    if (delayMs > 0) {
      await vi.advanceTimersByTimeAsync(delayMs - 1);
      expect(audio.load).toHaveBeenCalledTimes(loadsBeforeRetry);
      expect(audio.play).toHaveBeenCalledTimes(playsBeforeRetry);
    }
    await vi.advanceTimersByTimeAsync(delayMs > 0 ? 1 : 0);
    expect(audio.load).toHaveBeenCalledTimes(loadsBeforeRetry + 1);
    expect(audio.play).toHaveBeenCalledTimes(playsBeforeRetry + 1);
    expect(player.getDiagnostics().some(entry => entry.event === 'recovery-succeeded')).toBe(false);
    player.pause();
    await vi.advanceTimersByTimeAsync(60000);
    expect(audio.play).toHaveBeenCalledTimes(playsBeforeRetry + 1);
  });

  it("gives a fresh recovery connection time to buffer instead of reloading on its own waiting events", async () => {
    RecoveryAudio.playResult = () => {
      const audio = RecoveryAudio.instances[0];
      audio.readyState = 2;
      audio.dispatchEvent(new Event('waiting'));
      audio.dispatchEvent(new Event('stalled'));
      audio.dispatchEvent(new Event('waiting'));
      return Promise.resolve();
    };
    const player = setup();
    await player.play();
    const audio = RecoveryAudio.instances[0];
    await vi.advanceTimersByTimeAsync(0);
    expect(audio.load).toHaveBeenCalledOnce();
    expect(audio.play).toHaveBeenCalledTimes(2);
    expect(player.getDiagnostics().filter(entry => entry.event === 'recovery-scheduled').at(-1)?.details)
      .toMatchObject({ reason: 'buffering', delayMs: STREAM_RECOVERY.bufferingTimeoutMs });
    await vi.advanceTimersByTimeAsync(STREAM_RECOVERY.bufferingTimeoutMs - 1);
    expect(audio.load).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(1);
    expect(audio.load).toHaveBeenCalledTimes(2);
    expect(audio.play).toHaveBeenCalledTimes(3);
    expect(latest.hasPlayIntent).toBe(true);
    RecoveryAudio.playResult = () => Promise.resolve();
    progress(audio);
    expect(latest).toMatchObject({ isPlaying: true, isBuffering: false });
    expect(player.getDiagnostics().filter(entry => entry.event === 'recovery-succeeded')).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(STREAM_RECOVERY.bufferingTimeoutMs + 1);
    expect(audio.load).toHaveBeenCalledTimes(2);
  });

  it.each(['pause', 'destroy'])('cancels a queued buffering restart when the listener requests %s', async action => {
    const { player, audio } = await start();
    progress(audio);
    buffer(audio);
    if (action === 'pause') player.pause();
    else player.destroy();
    const loadsAfterAction = audio.load.mock.calls.length;
    await vi.advanceTimersByTimeAsync(10 * 60000);
    expect(audio.play).toHaveBeenCalledOnce();
    expect(audio.load).toHaveBeenCalledTimes(loadsAfterAction);
    expect(player.getPlaybackSnapshot().wantedPlaying).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(['before the underflow', 'after scheduling its restart'])('honors native audio focus interruption %s', async phase => {
    class BufferAudioSession extends EventTarget {
      type = 'auto';
      state: 'active' | 'interrupted' = 'active';
    }
    const original = Object.getOwnPropertyDescriptor(navigator, 'audioSession');
    const session = new BufferAudioSession();
    Object.defineProperty(navigator, 'audioSession', { configurable: true, value: session });
    try {
      const { audio } = await start();
      progress(audio);
      if (phase === 'after scheduling its restart') buffer(audio);
      session.state = 'interrupted';
      session.dispatchEvent(new Event('statechange'));
      buffer(audio);
      buffer(audio, 'stalled');
      await vi.advanceTimersByTimeAsync(60000);
      expect(audio.play).toHaveBeenCalledOnce();
      expect(audio.load).not.toHaveBeenCalled();
      expect(latest).toMatchObject({ isPlaying: false, hasPlayIntent: true });
    } finally {
      controller?.destroy();
      controller = undefined;
      if (original) Object.defineProperty(navigator, 'audioSession', original);
      else Reflect.deleteProperty(navigator, 'audioSession');
    }
  });

  it('confirms a fresh resumed connection from new clock progress and cancels its fill deadline', async () => {
    const { player, audio } = await start();
    progress(audio);
    player.pause();
    await player.play();
    const loadsAfterPlay = audio.load.mock.calls.length;
    buffer(audio);
    await vi.advanceTimersByTimeAsync(0);
    expect(audio.load).toHaveBeenCalledTimes(loadsAfterPlay);
    expect(latest).toMatchObject({ isPlaying: false, hasPlayIntent: true });
    expect(player.getDiagnostics().filter(entry => entry.event === 'recovery-scheduled').at(-1)?.details)
      .toMatchObject({ reason: 'resume', delayMs: STREAM_RECOVERY.bufferingTimeoutMs });
    progress(audio);
    expect(latest.isPlaying).toBe(true);
    expect(player.getDiagnostics().filter(entry => entry.event === 'recovery-succeeded')).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(STREAM_RECOVERY.bufferingTimeoutMs);
    expect(audio.load).toHaveBeenCalledTimes(loadsAfterPlay);
  });

  it('continues buffering recovery beyond five fresh requests while listening intent remains active', async () => {
    const { player, audio } = await start();
    for (let attempt = 1; attempt <= 7; attempt++) {
      progress(audio);
      buffer(audio);
      await vi.advanceTimersByTimeAsync(0);
      expect(audio.load).toHaveBeenCalledTimes(attempt);
      expect(latest).toMatchObject({ isPlaying: false, hasPlayIntent: true, reconnectAttempts: attempt });
    }
    progress(audio);
    expect(latest.isPlaying).toBe(true);
    expect(player.getDiagnostics().some(entry => entry.event === 'recovery-exhausted')).toBe(false);
    player.pause();
    await vi.advanceTimersByTimeAsync(60000);
    expect(audio.play).toHaveBeenCalledTimes(8);
    expect(audio.load).toHaveBeenCalledTimes(7);
    expect(latest.hasPlayIntent).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });
});
