import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPlayerDiagnostics } from '../../src/features/radio/analytics/player-diagnostics';
import {
  createShoutstreamPlayer,
  STREAM_RECOVERY,
  type ShoutstreamPlaybackState,
  type ShoutstreamPlayerController,
} from '../../src/features/radio/services/shoutstream-player';

class DiagnosticAudio extends EventTarget {
  static instances: DiagnosticAudio[] = [];
  src = '';
  preload = '';
  volume = 1;
  muted = false;
  paused = true;
  currentTime = 0;
  readyState = 4;
  networkState = 2;
  buffered = { length: 0, start: (_index: number) => 0, end: (_index: number) => 0 };
  ended = false;
  error: MediaError | null = null;
  play = vi.fn(async () => {
    this.paused = false;
    this.error = null;
    this.ended = false;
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
  constructor() { super(); DiagnosticAudio.instances.push(this); }
}

class DiagnosticAudioSession extends EventTarget {
  type = 'auto';
  state: 'active' | 'inactive' | 'interrupted' = 'active';
  change(state: DiagnosticAudioSession['state']) {
    this.state = state;
    this.dispatchEvent(new Event('statechange'));
  }
}

let controller: ShoutstreamPlayerController | undefined;
let latest: ShoutstreamPlaybackState;
let session: DiagnosticAudioSession;
let restoreSession: (() => void) | undefined;

async function start(logDiagnostics = false) {
  controller = createShoutstreamPlayer({ meta: '' }, {
    logDiagnostics,
    onState: state => { latest = state; },
  });
  await controller.play();
  return { player: controller, audio: DiagnosticAudio.instances[0] };
}
const advanceMedia = (audio: DiagnosticAudio) => {
  audio.currentTime += 0.25;
  audio.dispatchEvent(new Event('timeupdate'));
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-14T12:00:00Z'));
  DiagnosticAudio.instances = [];
  session = new DiagnosticAudioSession();
  const original = Object.getOwnPropertyDescriptor(navigator, 'audioSession');
  Object.defineProperty(navigator, 'audioSession', { configurable: true, value: session });
  restoreSession = () => {
    if (original) Object.defineProperty(navigator, 'audioSession', original);
    else delete (navigator as Navigator & { audioSession?: DiagnosticAudioSession }).audioSession;
  };
  vi.stubGlobal('Audio', DiagnosticAudio);
  vi.stubGlobal('requestAnimationFrame', vi.fn(() => 1));
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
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

describe('structured player diagnostics', () => {
  it('records fresh buffering and confirmed playback for every native resumption while preserving pause timing', async () => {
    let monotonic = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => monotonic);
    Object.defineProperty(navigator, 'audioSession', { configurable: true, value: { type: 'auto' } });
    const { player, audio } = await start();
    audio.buffered = { length: 1, start: () => 0, end: () => 90 };
    for (let cycle = 0; cycle < 3; cycle++) {
      monotonic += 1000;
      audio.currentTime += 10;
      audio.pause();
      expect(player.getPlaybackSnapshot()).toMatchObject({ wantedPlaying: true, recovering: true, paused: true });
      expect(latest).toMatchObject({ isPlaying: false, hasPlayIntent: true, isAwaitingNativeResume: true });
      const pauseDuration = 10000 + cycle * 1000;
      monotonic += pauseDuration;
      const eventOffset = player.getDiagnostics().length;
      // A native Play signal requires a fresh load on the same element.
      await audio.play();
      expect(player.getPlaybackSnapshot().recovering).toBe(true);
      expect(latest.isAwaitingNativeResume).toBe(false);
      expect(player.getDiagnostics().filter(event => event.event === 'recovery-succeeded')).toHaveLength(cycle);
      await vi.advanceTimersByTimeAsync(0);
      expect(audio.currentTime).toBe(0);
      expect(audio.load).toHaveBeenCalledTimes(cycle + 1);
      const pendingEvents = player.getDiagnostics().slice(eventOffset);
      expect(pendingEvents.some(event => event.event === 'buffering')).toBe(true);
      expect(pendingEvents.some(event => event.event === 'playback-started' || event.event === 'recovery-succeeded')).toBe(false);
      advanceMedia(audio);
      const resumed = player.getDiagnostics().filter(event => event.event === 'recovery-succeeded').at(-1)!;
      expect(resumed.details).toMatchObject({
        reason: 'native-pause',
        nativeResumeCount: cycle + 1, nativePauseDurationMs: pauseDuration,
        nativePaused: false, currentTime: audio.currentTime, readyState: 4,
        networkState: 2, bufferedAhead: 90 - audio.currentTime, errorCode: null,
        audioSessionType: 'playback', audioSessionStateSupported: false,
      });
      audio.dispatchEvent(new Event('playing'));
      expect(player.getPlaybackSnapshot().nativeResumeCount).toBe(cycle + 1);
    }
    expect(player.getDiagnostics().filter(event => event.event === 'playback-attempt')).toHaveLength(4);
    expect(player.getDiagnostics().filter(event => event.event === 'playback-started')).toHaveLength(4);
    expect(audio.play).toHaveBeenCalledTimes(7);
    expect(audio.load).toHaveBeenCalledTimes(3);
  });

  it('does not count explicit Play or brief rebuffering as a native resumption', async () => {
    Object.defineProperty(navigator, 'audioSession', { configurable: true, value: { type: 'auto' } });
    const { player, audio } = await start();
    audio.pause();
    await player.play();
    advanceMedia(audio);
    expect(player.getPlaybackSnapshot().nativeResumeCount).toBe(0);
    audio.dispatchEvent(new Event('waiting'));
    audio.currentTime += 1;
    audio.dispatchEvent(new Event('timeupdate'));
    expect(player.getPlaybackSnapshot().nativeResumeCount).toBe(0);
    expect(player.getDiagnostics().filter(event => event.event === 'recovery-succeeded').at(-1)!.details.nativePauseDurationMs).toBeNull();
  });

  it('reads optional decoder statistics and capture support without starting capture', async () => {
    const { player, audio } = await start();
    expect(player.getPlaybackSnapshot()).toMatchObject({ audioDecodedBytes: null, captureStreamSupported: false, visualizerAttached: false });
    const capture = vi.fn();
    Object.assign(audio, { webkitAudioDecodedByteCount: 4096, captureStream: capture });
    expect(player.getPlaybackSnapshot()).toMatchObject({ audioDecodedBytes: 4096, captureStreamSupported: true });
    expect(capture).not.toHaveBeenCalled();
    Object.defineProperty(audio, 'webkitAudioDecodedByteCount', { get: () => { throw new Error('Statistics unavailable'); } });
    expect(player.getPlaybackSnapshot().audioDecodedBytes).toBeNull();
    expect(latest.isPlaying).toBe(true);
    expect(audio.load).not.toHaveBeenCalled();
  });

  it('prints complete native-pause context even without the optional debug query', async () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    const nativeSession = { type: 'auto' };
    Object.defineProperty(navigator, 'audioSession', { configurable: true, value: nativeSession });
    const { audio } = await start(true);
    audio.currentTime = 75;
    audio.pause();
    const paused = info.mock.calls.find(call => call[1] === 'playback-paused');
    expect(typeof paused?.[2]).toBe('string');
    expect(JSON.parse(paused![2])).toMatchObject({
      timestamp: expect.any(String), source: 'native', nativePaused: true, currentTime: 75,
      audioSessionType: 'playback', audioSessionState: null, audioSessionStateSupported: false,
      resumePolicy: 'await-native-resume', recovering: true,
    });
    expect(nativeSession.type).toBe('playback');
    expect(latest.hasPlayIntent).toBe(true);
    expect(controller!.getPlaybackSnapshot().recovering).toBe(true);
    expect(audio.play).toHaveBeenCalledOnce();
  });

  it('distinguishes user, Media Session and recovery play requests', async () => {
    const { player, audio } = await start();
    player.pause();
    await player.play('media-session');
    audio.error = { code: 2 } as MediaError;
    audio.dispatchEvent(new Event('error'));
    await vi.advanceTimersByTimeAsync(STREAM_RECOVERY.retryDelayMs);
    expect(player.getDiagnostics().filter(event => event.event === 'playback-attempt').map(event => ({
      trigger: event.details.trigger, explicit: event.details.explicit,
    }))).toEqual([
      { trigger: 'user', explicit: true },
      { trigger: 'media-session', explicit: true },
      { trigger: 'recovery', explicit: false },
    ]);
  });

  it('inspects the detached element without creating media or changing playback', async () => {
    controller = createShoutstreamPlayer({ meta: '' }, { logDiagnostics: false });
    expect(controller.getPlaybackSnapshot()).toMatchObject({
      currentTime: null, paused: null, readyState: null, networkState: null,
      bufferedAhead: null, bufferedRanges: null, wantedPlaying: false,
    });
    expect(DiagnosticAudio.instances).toHaveLength(0);
    await controller.play();
    const audio = DiagnosticAudio.instances[0];
    audio.currentTime = 12;
    audio.buffered = { length: 2, start: index => [10, 30][index], end: index => [20, 45][index] };
    const snapshot = controller.getPlaybackSnapshot();
    expect(snapshot).toMatchObject({
      currentTime: 12, paused: false, readyState: 4, networkState: 2,
      bufferedAhead: 8, bufferedRanges: [{ start: 10, end: 20 }, { start: 30, end: 45 }],
      wantedPlaying: true, muted: false, volume: 0.8,
    });
    expect(Object.isFrozen(snapshot)).toBe(true);
    expect(Object.isFrozen(snapshot.bufferedRanges)).toBe(true);
    expect(Object.isFrozen(snapshot.bufferedRanges?.[0])).toBe(true);
    expect(document.querySelector('audio')).toBeNull();
    expect(audio.play).toHaveBeenCalledOnce();
    expect(audio.pause).not.toHaveBeenCalled();
    expect(audio.load).not.toHaveBeenCalled();
  });

  it('reports zero contiguous buffer in a gap rather than counting a later range', async () => {
    const { player, audio } = await start();
    audio.currentTime = 7;
    audio.buffered = { length: 2, start: index => [0, 10][index], end: index => [5, 20][index] };
    expect(player.getPlaybackSnapshot().bufferedAhead).toBe(0);
    audio.dispatchEvent(new Event('waiting'));
    expect(player.getDiagnostics().find(event => event.event === 'buffering')?.details)
      .toMatchObject({ currentTime: 7, networkState: 2, bufferedAhead: 0, readyState: 4 });
  });

  it('tolerates unavailable native ranges without cancelling playback', async () => {
    const { player, audio } = await start();
    audio.buffered = { length: 1, start: () => { throw new DOMException('Range changed'); }, end: () => 15 };
    expect(player.getPlaybackSnapshot()).toMatchObject({ bufferedRanges: null, bufferedAhead: null });
    expect(audio.play).toHaveBeenCalledOnce();
    expect(audio.load).not.toHaveBeenCalled();
  });

  it('finds the current buffer beyond the serialized range limit', async () => {
    const { player, audio } = await start();
    audio.currentTime = 102;
    audio.buffered = { length: 40, start: index => index * 3, end: index => index * 3 + 2 };
    const snapshot = player.getPlaybackSnapshot();
    expect(snapshot.bufferedRanges).toHaveLength(32);
    expect(snapshot.bufferedAhead).toBe(2);
  });

  it('snapshot reads do not move the stall deadline or keep a frozen stream alive', async () => {
    const { player, audio } = await start();
    for (let index = 0; index < STREAM_RECOVERY.stallTimeoutMs / 250; index++) {
      player.getPlaybackSnapshot();
      await vi.advanceTimersByTimeAsync(250);
    }
    expect(player.getDiagnostics().some(event => event.event === 'recovery-scheduled')).toBe(true);
    await vi.advanceTimersByTimeAsync(STREAM_RECOVERY.retryDelayMs);
    expect(audio.load).toHaveBeenCalledOnce();
  });

  it('keeps a bounded frozen history, normalizes values and emits structured console entries', () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const received: unknown[] = [];
    const diagnostics = createPlayerDiagnostics({
      limit: 2,
      log: true,
      onRecord: event => { received.push(event); },
    });
    diagnostics.record('playback-attempt', 'info', { reload: false, attempt: 1 });
    diagnostics.record('buffering', 'warn', {
      reason: 'x'.repeat(400),
      readyState: 2,
      online: true,
      badNumber: Number.NaN,
      nested: { secret: 'listener data' } as unknown as string,
    });
    const last = diagnostics.record('playback-failed', 'warn', { reason: 'media-error-2' });
    const entries = diagnostics.getEntries();

    expect(entries).toHaveLength(2);
    expect(entries.map(entry => entry.event)).toEqual(['buffering', 'playback-failed']);
    expect(entries[0].details.reason).toHaveLength(160);
    expect(entries[0].details).toEqual({ reason: 'x'.repeat(160), readyState: 2, online: true });
    expect(Object.isFrozen(last)).toBe(true);
    expect(Object.isFrozen(last.details)).toBe(true);
    expect(info).toHaveBeenCalledWith('[Rayan FM player]', 'playback-attempt', expect.any(String));
    expect(JSON.parse(info.mock.calls[0][2])).toMatchObject({ reload: false, attempt: 1, timestamp: expect.any(String) });
    expect(warn).toHaveBeenCalledWith('[Rayan FM player]', 'buffering', expect.any(String));
    expect(JSON.parse(warn.mock.calls[0][2])).toMatchObject(entries[0].details);
    expect(received).toHaveLength(3);
    (entries as unknown as unknown[]).push(last);
    expect(diagnostics.getEntries()).toHaveLength(2);
  });

  it('does not let a failing external diagnostic sink break playback logging', () => {
    const diagnostics = createPlayerDiagnostics({
      log: false,
      onRecord: () => { throw new Error('diagnostic sink failed'); },
    });
    expect(() => diagnostics.record('playback-started', 'info')).not.toThrow();
    expect(diagnostics.getEntries()).toHaveLength(1);
  });

  it.each([false, true])('measures startup from the listener request to first confirmed playback (initial failure: %s)', async failFirst => {
    let requests = 0;
    class DelayedAudio extends DiagnosticAudio {
      play = vi.fn(() => {
        this.paused = false;
        if (failFirst && ++requests === 1) return Promise.reject(new DOMException('Temporary network failure', 'NetworkError'));
        return new Promise<void>(resolve => {
          setTimeout(() => {
            this.dispatchEvent(new Event('playing'));
            resolve();
          }, 725);
        });
      });
    }
    vi.stubGlobal('Audio', DelayedAudio);
    controller = createShoutstreamPlayer({ meta: '' }, { logDiagnostics: false });
    const pending = controller.play();
    await vi.advanceTimersByTimeAsync((failFirst ? STREAM_RECOVERY.retryDelayMs : 0) + 725);
    await pending;
    if (failFirst) {
      expect(controller.getDiagnostics().filter(event => event.event === 'recovery-succeeded')).toHaveLength(0);
      advanceMedia(DiagnosticAudio.instances[0]);
    }
    const starts = controller.getDiagnostics().filter(event => event.event === 'playback-started');
    expect(starts).toHaveLength(1);
    expect(starts[0].details).toMatchObject({ startupMs: failFirst ? 1725 : 725, confirmedPlayback: true });
  });

  it('records buffering, failures, recovery attempts and manual pauses without track data', async () => {
    const events: string[] = [];
    controller = createShoutstreamPlayer({ meta: '' }, {
      logDiagnostics: false,
      onState: state => { latest = state; },
      onDiagnostic: event => {
        expect(JSON.stringify(event)).not.toContain('Live radio');
        events.push(event.event);
      },
    });
    await controller.play();
    const audio = DiagnosticAudio.instances[0];
    expect(events).toContain('playback-started');

    audio.dispatchEvent(new Event('waiting'));
    expect(controller.getDiagnostics().find(entry => entry.event === 'buffering')?.details)
      .toMatchObject({ reason: 'waiting', readyState: 4, online: true });

    audio.error = { code: 2 } as MediaError;
    audio.dispatchEvent(new Event('error'));
    expect(controller.getDiagnostics().find(entry => entry.event === 'playback-failed')?.details)
      .toMatchObject({ reason: 'media-error-2', confirmedPlayback: true });
    expect(controller.getDiagnostics().find(entry => entry.event === 'recovery-scheduled')?.details)
      .toMatchObject({ reason: 'media-error', attempt: 1, delayMs: STREAM_RECOVERY.retryDelayMs, online: true });

    await vi.advanceTimersByTimeAsync(STREAM_RECOVERY.retryDelayMs);
    expect(controller.getDiagnostics().some(entry => entry.event === 'recovery-succeeded')).toBe(false);
    advanceMedia(audio);
    expect(controller.getDiagnostics().find(entry => entry.event === 'recovery-succeeded')?.details)
      .toMatchObject({ reason: 'media-error', attempts: 1 });
    expect(latest.isPlaying).toBe(true);

    controller.pause();
    const diagnostics = controller.getDiagnostics();
    expect(diagnostics.at(-1)).toMatchObject({
      event: 'playback-paused',
      details: { recovering: false, confirmedPlayback: true },
    });
    expect(diagnostics.every(entry => /^\d{4}-\d{2}-\d{2}T/.test(entry.timestamp))).toBe(true);
  });

  it.each(['error-first', 'pause-first'])('records an initial unsupported native source once for %s event ordering', async order => {
    class UnsupportedAudio extends DiagnosticAudio {
      play = vi.fn(() => {
        this.paused = false;
        return new Promise<void>(() => {});
      });
    }
    vi.stubGlobal('Audio', UnsupportedAudio);
    controller = createShoutstreamPlayer({ meta: '' }, {
      logDiagnostics: false,
      onState: state => { latest = state; },
    });
    const pending = controller.play();
    const audio = DiagnosticAudio.instances[0];
    audio.error = { code: 4 } as MediaError;
    if (order === 'pause-first') audio.pause();
    audio.dispatchEvent(new Event('error'));
    if (order === 'error-first') audio.pause();
    await pending;
    const failures = controller.getDiagnostics().filter(event => event.event === 'playback-failed' && event.details.reason === 'media-error-4');
    expect(failures).toHaveLength(1);
    expect(failures[0].details).toMatchObject({ confirmedPlayback: false, online: true });
    expect(latest).toMatchObject({ hasPlayIntent: false, status: 'streamError', reconnectAttempts: 0 });
  });

  it('records zero recovery requests when native audio resumes a healthy interrupted connection', async () => {
    const { audio } = await start();
    session.change('interrupted');
    session.change('active');
    expect(controller?.getDiagnostics().some(event => event.event === 'recovery-succeeded')).toBe(false);
    advanceMedia(audio);
    expect(controller?.getDiagnostics().find(event => event.event === 'recovery-succeeded')?.details)
      .toMatchObject({ reason: 'interruption', attempts: 0 });
    expect(latest).toMatchObject({ isPlaying: true, reconnectAttempts: 0 });
    expect(audio.play).toHaveBeenCalledOnce();
    expect(audio.load).not.toHaveBeenCalled();
  });

  it('recovers an interrupted session when the window regains focus without a statechange event', async () => {
    const { audio } = await start();
    session.change('interrupted');
    audio.pause();
    expect(latest.hasPlayIntent).toBe(true);
    expect(latest.isPlaying).toBe(false);
    expect(controller?.getDiagnostics().find(entry => entry.event === 'interruption')?.details)
      .toMatchObject({ source: 'audio-session', state: 'interrupted' });

    // A frozen page can miss statechange while native audio focus returns.
    session.state = 'active';
    window.dispatchEvent(new Event('focus'));
    await vi.advanceTimersByTimeAsync(0);
    expect(audio.load).toHaveBeenCalledOnce();
    expect(audio.play).toHaveBeenCalledTimes(2);
    expect(latest.isPlaying).toBe(false);
    advanceMedia(audio);
    expect(latest.isPlaying).toBe(true);
    expect(controller?.getDiagnostics().find(entry => entry.event === 'recovery-succeeded')?.details)
      .toMatchObject({ reason: 'interruption' });
  });

  it('checks a healthy stream on window focus without reloading or starting another request', async () => {
    const { audio } = await start();
    audio.currentTime += 1;
    window.dispatchEvent(new Event('focus'));
    await vi.advanceTimersByTimeAsync(0);
    expect(audio.load).not.toHaveBeenCalled();
    expect(audio.play).toHaveBeenCalledOnce();
    expect(latest.isPlaying).toBe(true);
    expect(controller?.getDiagnostics().some(entry => entry.event === 'recovery-scheduled')).toBe(false);
  });
});
