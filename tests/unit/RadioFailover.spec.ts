import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createShoutstreamPlayer,
  STREAM_RECOVERY,
  type ShoutstreamPlaybackState,
  type ShoutstreamPlayerConfig,
  type ShoutstreamPlayerController,
} from '../../src/features/radio/services/shoutstream-player';

const primary = 'https://broadcast.shoutstream.co.uk:8078/stream';
const proxy = 'https://broadcast.shoutstream.co.uk/stream/8078';

class FailoverAudio extends EventTarget {
  static instances: FailoverAudio[] = [];
  static result: (src: string) => Promise<void> = () => Promise.resolve();
  src = '';
  preload = '';
  volume = 1;
  muted = false;
  paused = true;
  ended = false;
  currentTime = 0;
  readyState = 4;
  error: MediaError | null = null;
  play = vi.fn(() => {
    this.paused = false;
    return FailoverAudio.result(this.src);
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
    this.dispatchEvent(new Event('pause'));
    this.dispatchEvent(new Event('emptied'));
  });
  removeAttribute(name: string) { if (name === 'src') this.src = ''; }
  constructor() { super(); FailoverAudio.instances.push(this); }
}

let controller: ShoutstreamPlayerController | undefined;
let state: ShoutstreamPlaybackState;
let online: boolean;

const setup = (config: ShoutstreamPlayerConfig = {}) => {
  controller = createShoutstreamPlayer({ src: primary, fallbackSrcs: [proxy], meta: '', ...config }, {
    volume: 0.43, muted: true, onState: next => { state = next; },
  });
  return controller;
};

const fail = (audio: FailoverAudio, code = 2) => {
  audio.error = { code } as MediaError;
  audio.dispatchEvent(new Event('error'));
};
const advanceMedia = (audio: FailoverAudio) => {
  audio.currentTime += 0.25;
  audio.dispatchEvent(new Event('timeupdate'));
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-19T12:00:00Z'));
  FailoverAudio.instances = [];
  FailoverAudio.result = () => Promise.resolve();
  online = true;
  vi.stubGlobal('Audio', FailoverAudio);
  vi.stubGlobal('requestAnimationFrame', vi.fn(() => 1));
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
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

describe('native radio route failover', () => {
  it('switches a failed primary to the HTTPS proxy using the same audio element and preferences', async () => {
    const player = setup();
    await player.play();
    const audio = FailoverAudio.instances[0];
    expect(audio.src).toBe(primary);
    fail(audio);
    await vi.advanceTimersByTimeAsync(STREAM_RECOVERY.retryDelayMs);
    expect(audio.src).toBe(proxy);
    expect(FailoverAudio.instances).toEqual([audio]);
    expect(audio).toMatchObject({ volume: 0.43, muted: true });
    expect(state.isPlaying).toBe(false);
    advanceMedia(audio);
    expect(state).toMatchObject({ isPlaying: true, hasPlayIntent: true, reconnectAttempts: 1 });

    const progress = setInterval(() => {
      audio.currentTime += 1;
      audio.dispatchEvent(new Event('timeupdate'));
    }, 1000);
    await vi.advanceTimersByTimeAsync(STREAM_RECOVERY.stablePlaybackMs + STREAM_RECOVERY.watchdogIntervalMs);
    clearInterval(progress);
    expect(audio.src).toBe(proxy);
    expect(audio.play).toHaveBeenCalledTimes(2);
    expect(state.reconnectAttempts).toBe(0);
    player.pause();
    await player.play();
    expect(audio.src).toBe(proxy);
  });

  it('fails over when an initially blocked port is reported as unsupported media', async () => {
    FailoverAudio.result = src => src === primary
      ? Promise.reject(new DOMException('Unable to load this route', 'NotSupportedError'))
      : Promise.resolve();
    await setup().play();
    expect(state.hasPlayIntent).toBe(true);
    await vi.advanceTimersByTimeAsync(STREAM_RECOVERY.retryDelayMs);
    expect(FailoverAudio.instances[0].src).toBe(proxy);
    advanceMedia(FailoverAudio.instances[0]);
    expect(state).toMatchObject({ isPlaying: true, status: 'onAir' });
  });

  it('tries each initially unsupported route once, then requires an explicit Play', async () => {
    FailoverAudio.result = () => Promise.reject(new DOMException('Unsupported media', 'NotSupportedError'));
    const player = setup();
    await player.play();
    await vi.advanceTimersByTimeAsync(60000);
    const audio = FailoverAudio.instances[0];
    expect(audio.play).toHaveBeenCalledTimes(2);
    expect(state).toMatchObject({ status: 'streamError', hasPlayIntent: false });
    expect(vi.getTimerCount()).toBe(0);

    FailoverAudio.result = () => Promise.resolve();
    await player.play();
    expect(audio.src).toBe(primary);
    expect(state).toMatchObject({ isPlaying: true, reconnectAttempts: 0 });
  });

  it('continues retrying both routes with capped delays until the listener pauses', async () => {
    const routes: string[] = [];
    const attemptsAt: number[] = [];
    FailoverAudio.result = src => {
      routes.push(src);
      attemptsAt.push(Date.now());
      return Promise.reject(new DOMException('Network failure', 'NetworkError'));
    };
    const player = setup();
    await player.play();
    await vi.advanceTimersByTimeAsync(120000);
    expect(routes.length).toBeGreaterThan(6);
    expect(routes.every((route, index) => route === (index % 2 ? proxy : primary))).toBe(true);
    expect(attemptsAt.slice(-3).map((time, index, times) => index ? time - times[index - 1] : 0).slice(1))
      .toEqual([STREAM_RECOVERY.maxRetryDelayMs, STREAM_RECOVERY.maxRetryDelayMs]);
    expect(state).toMatchObject({ status: 'reconnecting', hasPlayIntent: true, isPlaying: false });
    expect(state.reconnectAttempts).toBeGreaterThan(5);
    expect(FailoverAudio.instances).toHaveLength(1);
    const requestsBeforePause = routes.length;
    player.pause();
    await vi.advanceTimersByTimeAsync(120000);
    expect(routes).toHaveLength(requestsBeforePause);
    expect(state).toMatchObject({ status: 'paused', hasPlayIntent: false });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('cancels pending failover on Pause and ignores a late primary play promise', async () => {
    let finish!: () => void;
    FailoverAudio.result = () => new Promise<void>(resolve => { finish = resolve; });
    const player = setup();
    const pending = player.play();
    const audio = FailoverAudio.instances[0];
    fail(audio);
    player.pause();
    finish();
    await pending;
    await vi.advanceTimersByTimeAsync(60000);
    expect(audio.src).toBe(primary);
    expect(audio.play).toHaveBeenCalledOnce();
    expect(state).toMatchObject({ isPlaying: false, hasPlayIntent: false, status: 'paused' });
  });

  it('fails over after a hung initial request and ignores its eventual resolution', async () => {
    let finish!: () => void;
    FailoverAudio.result = src => src === primary
      ? new Promise<void>(resolve => { finish = resolve; }) : Promise.resolve();
    const pending = setup().play();
    await vi.advanceTimersByTimeAsync(STREAM_RECOVERY.playAttemptTimeoutMs + STREAM_RECOVERY.retryDelayMs);
    const audio = FailoverAudio.instances[0];
    expect(audio.src).toBe(proxy);
    advanceMedia(audio);
    expect(state.isPlaying).toBe(true);
    finish();
    await pending;
    expect(audio.src).toBe(proxy);
    expect(audio.play).toHaveBeenCalledTimes(2);
    expect(state.isPlaying).toBe(true);
  });

  it('does not switch routes or retry a browser permission denial', async () => {
    FailoverAudio.result = () => Promise.reject(new DOMException('Gesture required', 'NotAllowedError'));
    await setup().play();
    await vi.advanceTimersByTimeAsync(60000);
    const audio = FailoverAudio.instances[0];
    expect(audio.src).toBe(primary);
    expect(audio.play).toHaveBeenCalledOnce();
    expect(state).toMatchObject({ status: 'pressPlay', hasPlayIntent: false });
  });

  it('keeps the same route while offline and tries the proxy when connectivity returns', async () => {
    const player = setup();
    await player.play();
    const audio = FailoverAudio.instances[0];
    online = false;
    window.dispatchEvent(new Event('offline'));
    FailoverAudio.result = () => Promise.reject(new DOMException('Offline', 'NetworkError'));
    fail(audio);
    await vi.advanceTimersByTimeAsync(STREAM_RECOVERY.maxRetryDelayMs);
    expect(audio.src).toBe(primary);
    expect(audio.play).toHaveBeenCalledTimes(2);
    FailoverAudio.result = () => Promise.resolve();
    online = true;
    window.dispatchEvent(new Event('online'));
    await vi.advanceTimersByTimeAsync(0);
    expect(audio.src).toBe(proxy);
    advanceMedia(audio);
    expect(state.isPlaying).toBe(true);
  });

  it('deduplicates valid routes and discards credentialed, malformed and non-media URLs', async () => {
    const routes: string[] = [];
    FailoverAudio.result = src => {
      routes.push(src);
      return Promise.reject(new DOMException('Network failure', 'NetworkError'));
    };
    await setup({ fallbackSrcs: [
      primary, proxy, proxy, 'javascript:alert(1)', 'https://user:secret@example.com/stream',
      '//example.com/stream', 'https://example.com/stream#fragment', 'https://example.com/stream with space',
    ] }).play();
    await vi.advanceTimersByTimeAsync(120000);
    expect(routes.length).toBeGreaterThan(6);
    expect(routes.every((route, index) => route === (index % 2 ? proxy : primary))).toBe(true);
  });

  it('keeps a custom stream isolated when no fallback was explicitly configured', async () => {
    const custom = 'https://custom.example/stream';
    const routes: string[] = [];
    FailoverAudio.result = src => {
      routes.push(src);
      return Promise.reject(new DOMException('Network failure', 'NetworkError'));
    };
    await setup({ src: custom, fallbackSrcs: undefined }).play();
    await vi.advanceTimersByTimeAsync(120000);
    expect(routes.length).toBeGreaterThan(6);
    expect(new Set(routes)).toEqual(new Set([custom]));
  });
});

describe('normalized Worker metadata', () => {
  it('accepts the normalized song, station, artwork and online fields and clears stale metadata', async () => {
    let payload = {
      currentSong: 'Evening programme', station: 'Rayan FM', online: true,
      coverArt: 'https://broadcast.shoutstream.co.uk/cover.jpg', stale: false,
      updatedAt: new Date().toISOString(),
    };
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(payload), { status: 200 })));
    setup({ meta: 'https://admin.rayanfm.net/api/radio/metadata' });
    await vi.advanceTimersByTimeAsync(0);
    expect(state).toMatchObject({
      currentTrack: { title: 'Evening programme' }, stationName: 'Rayan FM',
      artwork: 'https://broadcast.shoutstream.co.uk/cover.jpg',
    });
    payload = { ...payload, currentSong: 'Outdated programme', stale: true };
    await vi.advanceTimersByTimeAsync(15000);
    expect(state.currentTrack?.title).toBe('Live radio');
    expect(state.artwork).not.toBe(payload.coverArt);
    payload = { ...payload, currentSong: 'Last offline programme', stale: false, online: false };
    await vi.advanceTimersByTimeAsync(15000);
    expect(state.status).toBe('offline');
    expect(state.currentTrack?.title).toBe('Live radio');
    expect(state.artwork).not.toBe(payload.coverArt);
  });

  it('expires normalized titles during prolonged metadata failures while native audio continues', async () => {
    const payload = {
      currentSong: 'Evening programme', station: 'Rayan FM', online: true,
      coverArt: 'https://broadcast.shoutstream.co.uk/cover.jpg', stale: false,
      updatedAt: new Date().toISOString(),
    };
    const fetcher = vi.fn(async () => new Response(JSON.stringify(payload), { status: 200 }));
    vi.stubGlobal('fetch', fetcher);
    const player = setup({ meta: 'https://admin.rayanfm.net/api/radio/metadata' });
    await player.play();
    await vi.advanceTimersByTimeAsync(0);
    const audio = FailoverAudio.instances[0];
    expect(state.currentTrack?.title).toBe(payload.currentSong);
    fetcher.mockRejectedValue(new Error('Metadata unavailable'));
    const progress = setInterval(() => {
      audio.currentTime += 1;
      audio.dispatchEvent(new Event('timeupdate'));
    }, 1000);
    await vi.advanceTimersByTimeAsync(120000);
    clearInterval(progress);
    expect(state.currentTrack?.title).toBe('Live radio');
    expect(state.artwork).not.toBe(payload.coverArt);
    expect(state).toMatchObject({ isPlaying: true, hasPlayIntent: true, status: 'onAir' });
    expect(audio.play).toHaveBeenCalledOnce();
    expect(audio.load).not.toHaveBeenCalled();
  });

  it('discards already aged or offline Worker snapshots without interrupting healthy playback', async () => {
    let payload = {
      currentSong: 'Outdated programme', station: 'Rayan FM', online: true,
      coverArt: 'https://broadcast.shoutstream.co.uk/cover.jpg', stale: false,
      updatedAt: new Date(Date.now() - 120001).toISOString(),
    };
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(payload), { status: 200 })));
    const player = setup({ meta: 'https://admin.rayanfm.net/api/radio/metadata' });
    await player.play();
    await vi.advanceTimersByTimeAsync(0);
    const audio = FailoverAudio.instances[0];
    expect(state.currentTrack?.title).toBe('Live radio');
    payload = { ...payload, online: false, updatedAt: new Date().toISOString() };
    await vi.advanceTimersByTimeAsync(15000);
    expect(state.currentTrack?.title).toBe('Live radio');
    expect(state).toMatchObject({ isPlaying: true, hasPlayIntent: true, status: 'onAir' });
    expect(audio.play).toHaveBeenCalledOnce();
    expect(audio.load).not.toHaveBeenCalled();
  });
});
