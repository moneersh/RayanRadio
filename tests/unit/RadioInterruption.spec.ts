import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRadioMediaSession } from '../../src/features/radio/services/media-session';
import * as shakaAudio from '../../src/features/radio/services/shaka-audio';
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
const advanceMedia = (audio: InterruptedAudio) => {
  audio.currentTime += 0.25;
  audio.dispatchEvent(new Event('timeupdate'));
};

async function start() {
  controller = createShoutstreamPlayer({ meta: '' }, { onState: state => { latest = state; } });
  await controller.play();
  session.change('active');
  return { player: controller, audio: InterruptedAudio.instances[0] };
}

async function startWithoutInterruptionState(nativeSession: { type: string }) {
  Object.defineProperty(navigator, 'audioSession', { configurable: true, value: nativeSession });
  controller = createShoutstreamPlayer({ meta: '' }, { onState: state => { latest = state; } });
  await controller.play();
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
  it.each(['statechange', 'deadline'] as const)('retains a hidden native pause until delayed interruption confirmation through %s', async confirmation => {
    const { audio } = await start();
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    audio.pause();
    expect(session.state).toBe('active');
    expect(latest).toMatchObject({ isPlaying: false, hasPlayIntent: true, status: 'paused' });
    expect(session.type).toBe('playback');

    await vi.advanceTimersByTimeAsync(STREAM_RECOVERY.nativePauseGraceMs - 1);
    session.state = 'interrupted';
    if (confirmation === 'statechange') session.dispatchEvent(new Event('statechange'));
    await vi.advanceTimersByTimeAsync(2 * 60000);
    expect(latest.hasPlayIntent).toBe(true);
    expect(audio.play).toHaveBeenCalledOnce();
    expect(audio.load).not.toHaveBeenCalled();
    expect(session.type).toBe('playback');

    session.change('active');
    await vi.advanceTimersByTimeAsync(0);
    expect(audio.play).toHaveBeenCalledTimes(2);
    expect(audio.load).toHaveBeenCalledOnce();
    advanceMedia(audio);
    expect(latest.isPlaying).toBe(true);
    expect(InterruptedAudio.instances).toEqual([audio]);
  });

  it('retains recovery intent after an unconfirmed native pause without guessing that playback may resume', async () => {
    const { player, audio } = await start();
    // The old progress clock must not cause a reconnect during classification.
    vi.setSystemTime(Date.now() + STREAM_RECOVERY.stallTimeoutMs + 1);
    audio.pause();
    for (const event of ['focus', 'online', 'pageshow']) window.dispatchEvent(new Event(event));
    document.dispatchEvent(new Event('resume'));
    await vi.advanceTimersByTimeAsync(STREAM_RECOVERY.nativePauseGraceMs - 1);
    expect(latest.hasPlayIntent).toBe(true);
    expect(audio.play).toHaveBeenCalledOnce();
    expect(audio.load).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(latest.hasPlayIntent).toBe(true);
    expect(session.type).toBe('playback');
    expect(player.getPlaybackSnapshot().recovering).toBe(true);
    expect(player.getDiagnostics().filter(event => event.event === 'recovery-scheduled').at(-1)?.details)
      .toMatchObject({ reason: 'native-pause', waitingForNativeResume: true, delayMs: null });
    for (const event of ['focus', 'online', 'pageshow']) window.dispatchEvent(new Event(event));
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(60000);
    expect(audio.play).toHaveBeenCalledOnce();
    expect(audio.load).not.toHaveBeenCalled();

    // Browser-owned resumption can proceed without a website playback request.
    await audio.play();
    expect(latest.isPlaying).toBe(false);
    await vi.advanceTimersByTimeAsync(0);
    expect(audio.load).toHaveBeenCalledOnce();
    advanceMedia(audio);
    expect(latest.isPlaying).toBe(true);
    expect(latest.hasPlayIntent).toBe(true);
    expect(player.getDiagnostics().filter(event => event.event === 'recovery-succeeded')).toHaveLength(1);
  });

  it('keeps the owned playback category through two native pause and resume cycles without interruption state', async () => {
    let type = 'auto';
    const writes: string[] = [];
    const nativeSession = {
      get type() { return type; },
      set type(value: string) { writes.push(value); type = value; },
    };
    const { player, audio } = await startWithoutInterruptionState(nativeSession);
    expect(writes).toEqual(['playback']);
    for (let cycle = 0; cycle < 2; cycle++) {
      audio.pause();
      expect(latest).toMatchObject({ hasPlayIntent: true, isPlaying: false });
      expect(nativeSession.type).toBe('playback');
      for (const event of ['focus', 'online', 'pageshow']) window.dispatchEvent(new Event(event));
      document.dispatchEvent(new Event('visibilitychange'));
      await vi.advanceTimersByTimeAsync(60000);
      expect(audio.play).toHaveBeenCalledTimes(1 + cycle * 2);
      expect(audio.load).toHaveBeenCalledTimes(cycle);
      // A native resume always replaces the old resource before the new
      // connection's clock can confirm recovery.
      await audio.play();
      expect(latest.isPlaying).toBe(false);
      await vi.advanceTimersByTimeAsync(0);
      expect(audio.load).toHaveBeenCalledTimes(cycle + 1);
      advanceMedia(audio);
      expect(latest).toMatchObject({ hasPlayIntent: true, isPlaying: true });
      expect(nativeSession.type).toBe('playback');
      expect(writes).toEqual(['playback']);
    }
    player.pause();
    expect(nativeSession.type).toBe('auto');
    expect(writes).toEqual(['playback', 'auto']);
  });

  it('buffers a fresh connection for every hidden native pause and resume even with healthy buffered audio', async () => {
    const nativeSession = { type: 'auto' };
    const { player, audio } = await startWithoutInterruptionState(nativeSession);
    player.setVolume(0.37);
    player.setMuted(true);
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    audio.currentTime = 42;
    advanceMedia(audio);

    for (const pauseMs of [2708, 3541, 6094, 15206]) {
      audio.pause();
      expect(latest).toMatchObject({ hasPlayIntent: true, isPlaying: false });
      expect(player.getPlaybackSnapshot().recovering).toBe(true);
      await vi.advanceTimersByTimeAsync(pauseMs);
      const completedBeforeResume = player.getDiagnostics().filter(event => event.event === 'recovery-succeeded').length;
      const eventsBeforeResume = player.getDiagnostics().length;
      await audio.play();
      expect(audio.readyState).toBe(4);
      expect(latest.isPlaying).toBe(false);
      // Queued events and progress on the old buffered resource cannot cancel
      // the required fresh connection or create multiple reload requests.
      audio.dispatchEvent(new Event('play'));
      audio.dispatchEvent(new Event('playing'));
      advanceMedia(audio);
      expect(player.getDiagnostics().filter(event => event.event === 'recovery-succeeded')).toHaveLength(completedBeforeResume);
      await vi.advanceTimersByTimeAsync(0);
      const pendingEvents = player.getDiagnostics().slice(eventsBeforeResume);
      const buffered = pendingEvents.findIndex(event => event.event === 'buffering');
      const scheduled = pendingEvents.findIndex(event => event.event === 'recovery-scheduled' && event.details.delayMs === 0);
      expect(buffered).toBeGreaterThanOrEqual(0);
      expect(scheduled).toBeGreaterThan(buffered);
      expect(pendingEvents.some(event => event.event === 'playback-started' || event.event === 'recovery-succeeded')).toBe(false);
      expect(audio.currentTime).toBe(0);
      advanceMedia(audio);
      expect(latest).toMatchObject({ hasPlayIntent: true, isPlaying: true, volume: 0.37, isMuted: true });
      expect(player.getPlaybackSnapshot().recovering).toBe(false);
      const completedEvents = player.getDiagnostics().slice(eventsBeforeResume);
      const recovered = completedEvents.findIndex(event => event.event === 'recovery-succeeded');
      const started = completedEvents.findIndex(event => event.event === 'playback-started');
      expect(recovered).toBeGreaterThan(scheduled);
      expect(started).toBeGreaterThan(recovered);
    }

    expect(player.getDiagnostics().filter(event => event.event === 'recovery-scheduled'
      && event.details.waitingForNativeResume === true)).toHaveLength(4);
    expect(player.getDiagnostics().filter(event => event.event === 'recovery-succeeded')).toHaveLength(4);
    expect(player.getDiagnostics().filter(event => event.event === 'playback-started')).toHaveLength(5);
    expect(audio.play).toHaveBeenCalledTimes(9);
    expect(audio.load).toHaveBeenCalledTimes(4);
    expect(InterruptedAudio.instances).toEqual([audio]);
    expect(nativeSession.type).toBe('playback');
  });

  it('retries a stationary ready native resume after its fill deadline and succeeds only after progress', async () => {
    const { player, audio } = await startWithoutInterruptionState({ type: 'auto' });
    audio.pause();
    await vi.advanceTimersByTimeAsync(3000);
    await audio.play();
    expect(latest).toMatchObject({ hasPlayIntent: true, isPlaying: false });
    await vi.advanceTimersByTimeAsync(0);
    expect(audio.load).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(STREAM_RECOVERY.bufferingTimeoutMs - 1);
    expect(audio.load).toHaveBeenCalledOnce();
    expect(player.getDiagnostics().some(event => event.event === 'recovery-succeeded')).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(audio.load).toHaveBeenCalledTimes(2);
    expect(audio.play).toHaveBeenCalledTimes(4);
    expect(latest.isPlaying).toBe(false);
    advanceMedia(audio);
    expect(latest.isPlaying).toBe(true);
    expect(player.getDiagnostics().filter(event => event.event === 'recovery-succeeded')).toHaveLength(1);
  });

  it.each(['user', 'media-session'] as const)('restores the category on an explicit %s Pause after an unclassified native pause', async source => {
    const nativeSession = { type: 'auto' };
    const { player, audio } = await startWithoutInterruptionState(nativeSession);
    audio.pause();
    expect(nativeSession.type).toBe('playback');
    player.pause(source);
    expect(nativeSession.type).toBe('auto');
    expect(latest.hasPlayIntent).toBe(false);
    await vi.advanceTimersByTimeAsync(60000);
    expect(audio.play).toHaveBeenCalledOnce();
    expect(audio.load).not.toHaveBeenCalled();
  });

  it('restores the owned category when a player paused natively is destroyed', async () => {
    const nativeSession = { type: 'auto' };
    const { player, audio } = await startWithoutInterruptionState(nativeSession);
    audio.pause();
    expect(nativeSession.type).toBe('playback');
    player.destroy();
    controller = undefined;
    expect(nativeSession.type).toBe('auto');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('restores the category on a terminal retry rejection after an unclassified native pause', async () => {
    const nativeSession = { type: 'auto' };
    const { player, audio } = await startWithoutInterruptionState(nativeSession);
    audio.pause();
    expect(nativeSession.type).toBe('playback');
    audio.play.mockRejectedValueOnce(new DOMException('A listener action is required', 'NotAllowedError'));
    await player.play();
    expect(nativeSession.type).toBe('auto');
    expect(latest).toMatchObject({ hasPlayIntent: false, isPlaying: false, status: 'pressPlay' });
  });

  it('restores the category for an initial aborted play rather than treating it as a native interruption pause', async () => {
    class AbortedStartAudio extends InterruptedAudio {
      play = vi.fn(async () => { throw new DOMException('Initial playback aborted', 'AbortError'); });
    }
    vi.stubGlobal('Audio', AbortedStartAudio);
    const nativeSession = { type: 'auto' };
    const { audio } = await startWithoutInterruptionState(nativeSession);
    expect(nativeSession.type).toBe('auto');
    expect(latest).toMatchObject({ hasPlayIntent: false, isPlaying: false, status: 'paused' });
    await vi.advanceTimersByTimeAsync(60000);
    expect(audio.play).toHaveBeenCalledOnce();
    expect(audio.load).not.toHaveBeenCalled();
  });

  it.each(['controller', 'media-session'] as const)('honors an explicit %s Pause during classification and blocks a queued interruption resume', async source => {
    const { player, audio } = await start();
    const handlers = new Map<MediaSessionAction, MediaSessionActionHandler | null>();
    const bridge = createRadioMediaSession({ play: () => player.play(), pause: () => player.pause() }, {
      mediaSession: { metadata: null, playbackState: 'none', setActionHandler: (action, handler) => { handlers.set(action, handler); } },
      MediaMetadata: null,
    });
    bridge.update({ playbackState: 'playing' });
    try {
      audio.pause();
      await vi.advanceTimersByTimeAsync(100);
      if (source === 'controller') player.pause();
      else handlers.get('pause')?.({ action: 'pause' });
      expect(latest.hasPlayIntent).toBe(false);
      expect(session.type).toBe('auto');
      session.change('interrupted');
      session.change('active');
      audio.paused = false;
      audio.dispatchEvent(new Event('play'));
      audio.dispatchEvent(new Event('playing'));
      await vi.advanceTimersByTimeAsync(STREAM_RECOVERY.nativePauseGraceMs + 1);
      expect(audio.paused).toBe(true);
      expect(latest.hasPlayIntent).toBe(false);
      expect(audio.play).toHaveBeenCalledOnce();
      expect(audio.load).not.toHaveBeenCalled();

      await player.play();
      expect(audio.play).toHaveBeenCalledTimes(2);
      expect(audio.load).toHaveBeenCalledOnce();
      expect(latest.isPlaying).toBe(false);
      advanceMedia(audio);
      expect(latest.isPlaying).toBe(true);
    } finally { bridge.destroy(); }
  });

  it.each(['native', 'controller'] as const)('cancels native-pause classification when a valid %s Play arrives', async source => {
    const { player, audio } = await start();
    audio.pause();
    await vi.advanceTimersByTimeAsync(100);
    if (source === 'native') await audio.play();
    else await player.play();
    await vi.advanceTimersByTimeAsync(0);
    advanceMedia(audio);
    await vi.advanceTimersByTimeAsync(STREAM_RECOVERY.nativePauseGraceMs + 1);
    expect(latest.isPlaying).toBe(true);
    expect(latest.hasPlayIntent).toBe(true);
    expect(audio.paused).toBe(false);
    expect(audio.play).toHaveBeenCalledTimes(source === 'native' ? 3 : 2);
    expect(audio.load).toHaveBeenCalledOnce();
    expect(InterruptedAudio.instances).toEqual([audio]);
  });

  it('checks recovery progress when native output resumes during classification without media events', async () => {
    const { player, audio } = await start();
    audio.pause();
    await vi.advanceTimersByTimeAsync(100);
    // Safari can restore output before its queued play/playing/timeupdate events.
    audio.paused = false;
    audio.currentTime += 1;
    await vi.advanceTimersByTimeAsync(STREAM_RECOVERY.nativePauseGraceMs);
    expect(latest.isPlaying).toBe(false);
    expect(player.getDiagnostics().some(event => event.event === 'recovery-succeeded')).toBe(false);
    advanceMedia(audio);
    expect(latest.isPlaying).toBe(true);
    expect(latest.hasPlayIntent).toBe(true);
    expect(session.type).toBe('playback');
    expect(audio.play).toHaveBeenCalledTimes(2);
    expect(audio.load).toHaveBeenCalledOnce();
    expect(InterruptedAudio.instances).toEqual([audio]);
  });

  it('waits for native resume when the browser has no Audio Session state', async () => {
    Object.defineProperty(navigator, 'audioSession', { configurable: true, value: undefined });
    const { audio } = await start();
    audio.pause();
    expect(latest.hasPlayIntent).toBe(true);
    expect(latest.isPlaying).toBe(false);
    window.dispatchEvent(new Event('online'));
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(60000);
    expect(audio.play).toHaveBeenCalledOnce();
    expect(audio.load).not.toHaveBeenCalled();
  });

  it('cancels pending native-pause classification on destruction', async () => {
    const { player, audio } = await start();
    audio.pause();
    expect(latest.hasPlayIntent).toBe(true);
    player.destroy();
    controller = undefined;
    const calls = audio.play.mock.calls.length;
    session.change('interrupted');
    session.change('active');
    await vi.advanceTimersByTimeAsync(60000);
    expect(audio.play).toHaveBeenCalledTimes(calls);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('retains normal stream-error recovery when a native pause is followed by a media error', async () => {
    const { audio } = await start();
    audio.pause();
    audio.error = { code: 2 } as MediaError;
    audio.dispatchEvent(new Event('error'));
    await vi.advanceTimersByTimeAsync(STREAM_RECOVERY.retryDelayMs);
    expect(audio.play).toHaveBeenCalledTimes(2);
    expect(audio.load).toHaveBeenCalledOnce();
    expect(latest.hasPlayIntent).toBe(true);
    advanceMedia(audio);
    expect(latest.isPlaying).toBe(true);
  });

  it('immediately replaces an unready native resume during classification before filling the fresh connection', async () => {
    const { player, audio } = await start();
    audio.pause();
    audio.paused = false;
    audio.readyState = 2;
    await vi.advanceTimersByTimeAsync(STREAM_RECOVERY.nativePauseGraceMs);
    expect(player.getDiagnostics().some(event => event.event === 'recovery-scheduled'
      && event.details.reason === 'native-pause' && event.details.delayMs === 0)).toBe(true);
    // Fake timers defer a zero-delay task created inside the grace callback to
    // the next millisecond, matching a subsequent event-loop turn.
    await vi.advanceTimersByTimeAsync(1);
    expect(audio.load).toHaveBeenCalledOnce();
    expect(audio.play).toHaveBeenCalledTimes(2);
    expect(latest).toMatchObject({ hasPlayIntent: true, isPlaying: false });
    audio.readyState = 4;
    advanceMedia(audio);
    expect(latest.isPlaying).toBe(true);
    expect(player.getDiagnostics().filter(event => event.event === 'recovery-succeeded')).toHaveLength(1);
  });

  it.each(['focus', 'online'])('reconciles a missed native Play on %s and waits for new clock progress', async event => {
    const { player, audio } = await startWithoutInterruptionState({ type: 'auto' });
    audio.pause();
    expect(latest.isAwaitingNativeResume).toBe(true);
    audio.paused = false;
    window.dispatchEvent(new Event(event));
    expect(latest).toMatchObject({ isAwaitingNativeResume: false, isPlaying: false, hasPlayIntent: true });
    expect(player.getPlaybackSnapshot().recovering).toBe(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(audio.load).toHaveBeenCalledOnce();
    expect(audio.play).toHaveBeenCalledTimes(2);
    expect(player.getDiagnostics().some(entry => entry.event === 'recovery-succeeded')).toBe(false);
    advanceMedia(audio);
    expect(latest.isPlaying).toBe(true);
    expect(player.getDiagnostics().filter(entry => entry.event === 'recovery-succeeded')).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(2);
    expect(audio.load).toHaveBeenCalledOnce();
  });

  it('retries a stationary native connection after audio focus returns without a waiting event', async () => {
    const { player, audio } = await start();
    session.change('interrupted');
    // Native output remains unpaused and ready, but its clock never resumes.
    session.change('active');
    expect(latest).toMatchObject({ hasPlayIntent: true, isPlaying: false });
    await vi.advanceTimersByTimeAsync(STREAM_RECOVERY.bufferingTimeoutMs - 1);
    expect(audio.play).toHaveBeenCalledOnce();
    expect(audio.load).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(audio.play).toHaveBeenCalledTimes(2);
    expect(audio.load).toHaveBeenCalledOnce();
    expect(player.getDiagnostics().some(event => event.event === 'recovery-succeeded')).toBe(false);
    advanceMedia(audio);
    expect(player.getDiagnostics().filter(event => event.event === 'recovery-succeeded')).toHaveLength(1);
    expect(latest.isPlaying).toBe(true);
  });

  it('retains engine-error recovery when the engine reports a failure during classification', async () => {
    let reportError!: (code: number) => void;
    const createEngine = shakaAudio.createShakaAudio;
    vi.spyOn(shakaAudio, 'createShakaAudio').mockImplementation(options => {
      reportError = options.onError;
      return createEngine(options);
    });
    const { audio } = await start();
    audio.pause();
    reportError(1001);
    await vi.advanceTimersByTimeAsync(STREAM_RECOVERY.retryDelayMs);
    expect(audio.play).toHaveBeenCalledTimes(2);
    expect(audio.load).toHaveBeenCalledOnce();
    expect(latest.hasPlayIntent).toBe(true);
    advanceMedia(audio);
    expect(latest.isPlaying).toBe(true);
  });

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
    advanceMedia(audio);
    expect(latest.isPlaying).toBe(true);
    expect(InterruptedAudio.instances).toEqual([audio]);
  });

  it('replaces healthy buffered native playback after a pause even when it resumes before the active session event', async () => {
    const { player, audio } = await start();
    session.change('interrupted');
    audio.pause();
    audio.paused = false;
    audio.currentTime += 1;
    session.change('active');
    audio.dispatchEvent(new Event('play'));
    audio.dispatchEvent(new Event('playing'));
    await vi.advanceTimersByTimeAsync(0);
    expect(audio.play).toHaveBeenCalledTimes(2);
    expect(audio.load).toHaveBeenCalledOnce();
    expect(audio.currentTime).toBe(0);
    expect(player.getDiagnostics().some(event => event.event === 'buffering')).toBe(true);
    expect(player.getDiagnostics().some(event => event.event === 'recovery-succeeded')).toBe(false);
    advanceMedia(audio);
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
    expect(latest.isPlaying).toBe(false);
    advanceMedia(audio);
    expect(latest.isPlaying).toBe(true);
    expect(InterruptedAudio.instances).toEqual([audio]);
  });

  it.each(['user', 'media-session'] as const)('blocks a late native resume after %s Pause before the native pause event arrives', async source => {
    const nativeSession = { type: 'auto' };
    const { player, audio } = await startWithoutInterruptionState(nativeSession);
    const stream = audio.src;
    // The platform changed the native property, but its pause event is queued.
    audio.paused = true;
    player.pause(source);
    expect(latest.hasPlayIntent).toBe(false);
    expect(nativeSession.type).toBe('auto');
    audio.paused = false;
    audio.dispatchEvent(new Event('play'));
    audio.dispatchEvent(new Event('playing'));
    await vi.advanceTimersByTimeAsync(STREAM_RECOVERY.nativePauseGraceMs + 1);
    expect(audio.paused).toBe(true);
    expect(latest).toMatchObject({ hasPlayIntent: false, isPlaying: false });
    expect(audio.play).toHaveBeenCalledOnce();
    expect(audio.load).not.toHaveBeenCalled();

    await player.play();
    expect(audio.play).toHaveBeenCalledTimes(2);
    expect(audio.load).toHaveBeenCalledOnce();
    expect(latest.isPlaying).toBe(false);
    advanceMedia(audio);
    expect(latest.isPlaying).toBe(true);
    expect(audio.src).toBe(stream);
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

  it('keeps native-pause recovery pending when inactive and active states do not confirm an interruption', async () => {
    const { player, audio } = await start();
    audio.pause();
    session.change('inactive');
    session.change('active');
    await vi.advanceTimersByTimeAsync(60000);
    expect(latest.hasPlayIntent).toBe(true);
    expect(player.getPlaybackSnapshot().recovering).toBe(true);
    expect(audio.play).toHaveBeenCalledOnce();
    expect(audio.load).not.toHaveBeenCalled();
  });

  it('reopens the live connection on an explicit resume after a long pause and confirms progress', async () => {
    const { player, audio } = await start();
    player.pause();
    await vi.advanceTimersByTimeAsync(31 * 60000);
    await player.play();
    expect(audio.load).toHaveBeenCalledOnce();
    expect(audio.play).toHaveBeenCalledTimes(2);
    expect(latest.isPlaying).toBe(false);
    advanceMedia(audio);
    expect(latest.isPlaying).toBe(true);
    expect(InterruptedAudio.instances).toEqual([audio]);
  });

  it('recovers on listener Play after a delayed native pause notification and waits for progress', async () => {
    const { player, audio } = await start();
    // iOS can change native playback while background event delivery is delayed.
    audio.paused = true;
    expect(latest.isPlaying).toBe(true);
    await player.play();
    expect(audio.load).toHaveBeenCalledOnce();
    expect(audio.play).toHaveBeenCalledTimes(2);
    expect(audio.paused).toBe(false);
    expect(latest.isPlaying).toBe(false);
    advanceMedia(audio);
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
    advanceMedia(audio);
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
