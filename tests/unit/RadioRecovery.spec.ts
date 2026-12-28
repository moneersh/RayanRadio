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
    expect(latest).toMatchObject({ isPlaying: true, isBuffering: false });
    expect(player.getDiagnostics().filter(event => event.event === 'recovery-succeeded')).toHaveLength(1);
    expect(audio.play).toHaveBeenCalledTimes(2);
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

  it.each(['waiting', 'stalled'])('recovers after a prolonged %s event without reloading for a brief buffer', async event => {
    const { audio } = await start();
    audio.readyState = 2;
    audio.dispatchEvent(new Event(event));
    expect(latest.isLoading).toBe(true);
    await vi.advanceTimersByTimeAsync(STREAM_RECOVERY.retryDelayMs);
    expect(audio.load).not.toHaveBeenCalled();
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
    expect(latest.isPlaying).toBe(true);
    expect(RecoveryAudio.instances).toEqual([audio]);
  });

  it('honors a subsequent native pause while an ended-stream retry is pending', async () => {
    const { audio } = await start();
    audio.ended = true;
    audio.paused = true;
    audio.dispatchEvent(new Event('pause'));
    audio.dispatchEvent(new Event('ended'));
    audio.dispatchEvent(new Event('pause'));
    await vi.advanceTimersByTimeAsync(10 * 60000);
    expect(audio.play).toHaveBeenCalledOnce();
    expect(audio.load).not.toHaveBeenCalled();
    expect(latest.hasPlayIntent).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('stops after five failed automatic requests and gives explicit Play a fresh recovery budget', async () => {
    const { player, audio } = await start();
    RecoveryAudio.playResult = () => Promise.reject(new DOMException('Temporary network failure', 'NetworkError'));
    const failedAt = Date.now();
    audio.error = { code: 2 } as MediaError;
    audio.dispatchEvent(new Event('error'));
    expect(latest.reconnectAttempts).toBe(0);
    await vi.advanceTimersByTimeAsync(3 * 60000);
    const retries = RecoveryAudio.playTimes.slice(1);
    const previous = [failedAt, ...retries];
    expect(retries).toHaveLength(STREAM_RECOVERY.maxReconnectAttempts);
    expect(retries.map((at, index) => at - previous[index])).toEqual([1000, 2000, 4000, 8000, 15000]);
    expect(RecoveryAudio.instances).toEqual([audio]);
    expect(latest).toMatchObject({ reconnectAttempts: 5, status: 'pressPlay', hasPlayIntent: false, isLoading: false, isBuffering: false });
    expect(vi.getTimerCount()).toBe(0);
    expect(player.getDiagnostics().find(event => event.event === 'recovery-exhausted')?.details)
      .toMatchObject({ attempts: 5, online: true });

    window.dispatchEvent(new Event('online'));
    window.dispatchEvent(new Event('focus'));
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(60000);
    expect(audio.play).toHaveBeenCalledTimes(6);

    RecoveryAudio.playResult = () => Promise.resolve();
    await player.play();
    expect(audio.play).toHaveBeenCalledTimes(7);
    expect(latest).toMatchObject({ reconnectAttempts: 0, hasPlayIntent: true, isPlaying: true });
    audio.error = { code: 2 } as MediaError;
    audio.dispatchEvent(new Event('error'));
    await vi.advanceTimersByTimeAsync(STREAM_RECOVERY.retryDelayMs);
    expect(audio.play).toHaveBeenCalledTimes(8);
    expect(latest.reconnectAttempts).toBe(1);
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

  it('does not replenish the retry budget when play promises resolve without sustained media progress', async () => {
    const { audio } = await start();
    for (const [index, delay] of [1000, 2000, 4000, 8000, 15000].entries()) {
      audio.error = { code: 2 } as MediaError;
      audio.dispatchEvent(new Event('error'));
      await vi.advanceTimersByTimeAsync(delay);
      expect(latest).toMatchObject({ reconnectAttempts: index + 1, isPlaying: true });
    }
    audio.error = { code: 2 } as MediaError;
    audio.dispatchEvent(new Event('error'));
    await vi.advanceTimersByTimeAsync(60000);
    expect(audio.play).toHaveBeenCalledTimes(6);
    expect(latest).toMatchObject({ reconnectAttempts: 5, status: 'pressPlay', hasPlayIntent: false });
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

  it.each(['button', 'os'])('cancels pending recovery after a %s pause', async origin => {
    const { player, audio } = await start();
    audio.error = { code: 2 } as MediaError;
    audio.dispatchEvent(new Event('error'));
    if (origin === 'button') player.pause();
    else audio.pause();
    const calls = audio.play.mock.calls.length;
    await vi.advanceTimersByTimeAsync(10 * 60000);
    expect(audio.play).toHaveBeenCalledTimes(calls);
    expect(audio.load).not.toHaveBeenCalled();
    expect(latest.hasPlayIntent).toBe(false);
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
    expect(latest.isPlaying).toBe(true);
    expect(RecoveryAudio.instances).toEqual([audio]);
  });
});
