import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises } from '@vue/test-utils';
import { createRadioMediaSession } from '../../src/features/radio/services/media-session';
import {
  createShoutstreamPlayer,
  type ShoutstreamPlaybackState,
  type ShoutstreamPlayerController,
} from '../../src/features/radio/services/shoutstream-player';

class BackgroundAudio extends EventTarget {
  static instances: BackgroundAudio[] = [];
  src = '';
  preload = '';
  volume = 1;
  muted = false;
  paused = true;
  ended = false;
  error: MediaError | null = null;
  currentTime = 0;
  readyState = 4;
  nextPlay: Promise<void> | null = null;
  play = vi.fn(() => {
    const result = this.nextPlay || Promise.resolve();
    this.nextPlay = null;
    this.paused = false;
    this.ended = false;
    this.dispatchEvent(new Event('play'));
    return result;
  });
  pause = vi.fn(() => {
    const changed = !this.paused;
    this.paused = true;
    if (changed) this.dispatchEvent(new Event('pause'));
  });
  load = vi.fn(() => {
    this.paused = true;
    this.currentTime = 0;
    this.error = null;
    this.ended = false;
    this.dispatchEvent(new Event('emptied'));
  });
  removeAttribute(name: string) { if (name === 'src') this.src = ''; }
  constructor() { super(); BackgroundAudio.instances.push(this); }
}

class BackgroundMetadata implements MediaMetadata {
  title: string;
  artist: string;
  album: string;
  artwork: ReadonlyArray<MediaImage>;
  constructor(init: MediaMetadataInit = {}) {
    this.title = init.title || '';
    this.artist = init.artist || '';
    this.album = init.album || '';
    this.artwork = init.artwork || [];
  }
}

class ActiveAudioSession extends EventTarget {
  type = 'auto';
  state: 'active' | 'inactive' | 'interrupted' = 'active';
  change(state: ActiveAudioSession['state']) {
    this.state = state;
    this.dispatchEvent(new Event('statechange'));
  }
}

let player: ShoutstreamPlayerController | undefined;
let bridge: ReturnType<typeof createRadioMediaSession> | undefined;
let latest: ShoutstreamPlaybackState;
let hidden: boolean;
const advanceMedia = (audio: BackgroundAudio) => {
  audio.currentTime += 0.25;
  audio.dispatchEvent(new Event('timeupdate'));
};
let handlers: Map<MediaSessionAction, MediaSessionActionHandler | null>;
let session: {
  metadata: MediaMetadata | null;
  playbackState: MediaSessionPlaybackState;
  setActionHandler: (action: MediaSessionAction, handler: MediaSessionActionHandler | null) => void;
  setPositionState: () => void;
};

async function start() {
  bridge = createRadioMediaSession({
    play: () => player?.play(),
    pause: () => player?.pause(),
  });
  player = createShoutstreamPlayer({ meta: '' }, {
    onState: state => {
      latest = state;
      bridge?.update({ title: 'Rayan live radio', playbackState: state.isPlaying ? 'playing' : 'paused' });
    },
  });
  await player.play();
  expect(session.playbackState).toBe('playing');
  expect(handlers.get('play')).toBeTypeOf('function');
  hidden = true;
  document.dispatchEvent(new Event('visibilitychange'));
  return { controller: player, audio: BackgroundAudio.instances[0] };
}

describe.each([
  { platform: 'Android without Audio Session', audioSession: false },
  { platform: 'iPhone with an active Audio Session', audioSession: true },
])('background notification actions on $platform', ({ audioSession }) => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-09T12:00:00Z'));
    hidden = false;
    handlers = new Map();
    session = {
      metadata: null,
      playbackState: 'none',
      setActionHandler: (action, handler) => { handlers.set(action, handler); },
      setPositionState: () => {},
    };
    BackgroundAudio.instances = [];
    vi.stubGlobal('navigator', {
      userAgent: navigator.userAgent,
      onLine: true,
      mediaSession: session,
      ...(audioSession ? { audioSession: new ActiveAudioSession() } : {}),
    });
    vi.stubGlobal('Audio', BackgroundAudio);
    vi.stubGlobal('MediaMetadata', BackgroundMetadata);
    vi.stubGlobal('requestAnimationFrame', vi.fn(() => 1));
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => hidden ? 'hidden' : 'visible');
  });

  afterEach(() => {
    player?.destroy();
    bridge?.destroy();
    player = undefined;
    bridge = undefined;
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('replaces an expired hung play during the notification action without waiting for frozen timers', async () => {
    const { controller, audio } = await start();
    controller.pause();
    let finishOldPlay!: () => void;
    audio.nextPlay = new Promise<void>(resolve => { finishOldPlay = resolve; });
    const obsoleteAttempt = controller.play();
    expect(audio.play).toHaveBeenCalledTimes(2);
    expect(audio.load).toHaveBeenCalledOnce();

    // Native audio and wall time continue while the browser freezes page
    // timers. Do not advance timers or deliver media events before Play.
    vi.setSystemTime(Date.now() + 2 * 60000);
    handlers.get('play')?.({ action: 'play' });
    expect(audio.play).toHaveBeenCalledTimes(3);
    expect(audio.load).toHaveBeenCalledTimes(2);
    await flushPromises();
    expect(latest.isPlaying).toBe(false);
    advanceMedia(audio);
    expect(latest.isPlaying).toBe(true);
    expect(session.playbackState).toBe('playing');
    expect(hidden).toBe(true);

    handlers.get('pause')?.({ action: 'pause' });
    finishOldPlay();
    await obsoleteAttempt;
    await flushPromises();
    expect(audio.paused).toBe(true);
    expect(latest.hasPlayIntent).toBe(false);
    expect(latest.isPlaying).toBe(false);
    expect(session.playbackState).toBe('paused');
    expect(BackgroundAudio.instances).toEqual([audio]);
  });

  it('reopens a silently frozen stream from notification Play despite cached Playing state', async () => {
    const { audio } = await start();
    expect(audio.paused).toBe(false);
    expect(latest.isPlaying).toBe(true);
    vi.setSystemTime(Date.now() + 2 * 60000);

    handlers.get('play')?.({ action: 'play' });
    expect(audio.load).toHaveBeenCalledOnce();
    expect(audio.play).toHaveBeenCalledTimes(2);
    await flushPromises();
    expect(latest.isPlaying).toBe(true);
    expect(session.playbackState).toBe('playing');
    expect(hidden).toBe(true);
    expect(BackgroundAudio.instances).toEqual([audio]);
  });

  it('preserves healthy native audio when the media clock advanced while page timers were frozen', async () => {
    const { audio } = await start();
    vi.setSystemTime(Date.now() + 2 * 60000);
    audio.currentTime += 120;

    handlers.get('play')?.({ action: 'play' });
    await flushPromises();
    expect(audio.play).toHaveBeenCalledOnce();
    expect(audio.load).not.toHaveBeenCalled();
    expect(audio.paused).toBe(false);
    expect(latest.isPlaying).toBe(true);
    expect(session.playbackState).toBe('playing');
    expect(hidden).toBe(true);
    expect(BackgroundAudio.instances).toEqual([audio]);
  });

  if (audioSession) {
    it.each(['visibilitychange', 'pageshow', 'online', 'resume'])(
      'recovers returned audio focus on %s when its statechange event was missed while frozen',
      async event => {
        const { audio } = await start();
        const phoneSession = (navigator as Navigator & { audioSession: ActiveAudioSession }).audioSession;
        phoneSession.change('interrupted');
        audio.pause();
        expect(latest.hasPlayIntent).toBe(true);
        // Native focus and wall time can change while page callbacks are frozen.
        vi.setSystemTime(Date.now() + 2 * 60000);
        phoneSession.state = 'active';
        if (event === 'visibilitychange' || event === 'pageshow') hidden = false;
        (event === 'visibilitychange' || event === 'resume' ? document : window).dispatchEvent(new Event(event));
        expect(audio.play).toHaveBeenCalledTimes(2);
        expect(audio.load).toHaveBeenCalledOnce();
        await flushPromises();
        expect(latest.isPlaying).toBe(false);
        advanceMedia(audio);
        expect(latest.isPlaying).toBe(true);
        expect(session.playbackState).toBe('playing');
        expect(BackgroundAudio.instances).toEqual([audio]);
      },
    );

    it('replaces a natively resumed connection when focus returns without a statechange callback', async () => {
      const { audio } = await start();
      const phoneSession = (navigator as Navigator & { audioSession: ActiveAudioSession }).audioSession;
      phoneSession.change('interrupted');
      audio.pause();
      phoneSession.state = 'active';
      audio.paused = false;
      hidden = false;
      document.dispatchEvent(new Event('visibilitychange'));
      await flushPromises();
      expect(latest.isPlaying).toBe(false);
      await vi.advanceTimersByTimeAsync(0);
      expect(audio.play).toHaveBeenCalledTimes(2);
      expect(audio.load).toHaveBeenCalledOnce();
      expect(audio.src).toBe('https://broadcast.shoutstream.co.uk/stream/8078');
      advanceMedia(audio);
      expect(latest.isPlaying).toBe(true);
      expect(BackgroundAudio.instances).toEqual([audio]);
    });

    it('does not resume on page restoration until focus is active, or after the listener cancels', async () => {
      const { controller, audio } = await start();
      const phoneSession = (navigator as Navigator & { audioSession: ActiveAudioSession }).audioSession;
      phoneSession.change('interrupted');
      audio.pause();
      for (const state of ['interrupted', 'inactive'] as const) {
        phoneSession.state = state;
        document.dispatchEvent(new Event('resume'));
        window.dispatchEvent(new Event('online'));
        expect(audio.play).toHaveBeenCalledOnce();
      }
      controller.pause();
      phoneSession.state = 'active';
      hidden = false;
      document.dispatchEvent(new Event('visibilitychange'));
      window.dispatchEvent(new Event('pageshow'));
      document.dispatchEvent(new Event('resume'));
      window.dispatchEvent(new Event('online'));
      await flushPromises();
      expect(audio.play).toHaveBeenCalledOnce();
      expect(audio.paused).toBe(true);
      expect(latest.hasPlayIntent).toBe(false);
    });

    it('lets one explicit notification Play request audio focus while interruption state remains reported', async () => {
      const { audio } = await start();
      const phoneSession = (navigator as Navigator & { audioSession: ActiveAudioSession }).audioSession;
      phoneSession.change('interrupted');
      audio.pause();
      expect(latest.isPlaying).toBe(false);
      expect(session.playbackState).toBe('paused');

      handlers.get('play')?.({ action: 'play' });
      expect(audio.play).toHaveBeenCalledTimes(2);
      expect(audio.load).toHaveBeenCalledOnce();
      await flushPromises();
      // A fulfilled native promise does not establish audible output while
      // the OS still reports exclusive audio focus held elsewhere.
      expect(phoneSession.state).toBe('interrupted');
      expect(latest.isPlaying).toBe(false);
      expect(session.playbackState).toBe('paused');
      await vi.advanceTimersByTimeAsync(2 * 60000);
      expect(audio.play).toHaveBeenCalledTimes(2);
      expect(audio.load).toHaveBeenCalledOnce();
      expect(hidden).toBe(true);
      expect(BackgroundAudio.instances).toEqual([audio]);
    });

    it('resumes directly when notification Play clears a stale interrupted state', async () => {
      const { audio } = await start();
      const phoneSession = (navigator as Navigator & { audioSession: ActiveAudioSession }).audioSession;
      phoneSession.change('interrupted');
      audio.pause();
      audio.play.mockImplementationOnce(() => {
        audio.paused = false;
        audio.ended = false;
        // The explicit native play request acquires focus; no foreground or
        // timer callback is required to clear the stale interruption report.
        phoneSession.change('active');
        audio.dispatchEvent(new Event('play'));
        audio.dispatchEvent(new Event('playing'));
        return Promise.resolve();
      });

      handlers.get('play')?.({ action: 'play' });
      expect(audio.play).toHaveBeenCalledTimes(2);
      expect(audio.load).toHaveBeenCalledOnce();
      expect(audio.paused).toBe(false);
      await flushPromises();
      advanceMedia(audio);
      expect(latest.isPlaying).toBe(true);
      expect(session.playbackState).toBe('playing');
      expect(hidden).toBe(true);
      expect(BackgroundAudio.instances).toEqual([audio]);
    });
  }
});
