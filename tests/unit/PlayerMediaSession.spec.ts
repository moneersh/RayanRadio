import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { createPinia } from 'pinia';
import { createI18n } from 'vue-i18n';
import ShoutstreamPlayer from '../../src/features/radio/components/ShoutstreamPlayer.vue';
import { usePlayerStore } from '../../src/features/radio/stores/usePlayerStore';
import ar from '../../src/i18n/ar.json';
import en from '../../src/i18n/en.json';
import { STREAM_RECOVERY } from '../../src/features/radio/services/shoutstream-player';

class PhoneAudio extends EventTarget {
  static instances: PhoneAudio[] = [];
  static nativePlaybackChanged: (state: MediaSessionPlaybackState) => void = () => {};
  src = '';
  preload = '';
  volume = 1;
  muted = false;
  private nativePaused = true;
  get paused() { return this.nativePaused; }
  set paused(value: boolean) {
    this.nativePaused = value;
    // The browser mirrors native media internally without using the JS setter.
    PhoneAudio.nativePlaybackChanged(value ? 'paused' : 'playing');
  }
  error: { code: number } | null = null;
  play = vi.fn(async () => {
    this.paused = false;
    this.dispatchEvent(new Event('play'));
    this.dispatchEvent(new Event('playing'));
  });
  pause = vi.fn(() => {
    this.paused = true;
    this.dispatchEvent(new Event('pause'));
  });
  load = vi.fn(() => {
    this.error = null;
    this.paused = true;
  });
  removeAttribute(name: string) { if (name === 'src') this.src = ''; }
  constructor() { super(); PhoneAudio.instances.push(this); }
}
class PhoneMetadata {
  title = '';
  artist = '';
  album = '';
  artwork: MediaImage[] = [];
  constructor(init: MediaMetadataInit = {}) { Object.assign(this, init); }
}

function advanceMedia(audio: PhoneAudio) {
  const media = audio as PhoneAudio & { currentTime: number; readyState: number; ended: boolean };
  Object.assign(media, { readyState: 4, ended: false });
  if (!Number.isFinite(media.currentTime)) {
    media.currentTime = 0;
    media.dispatchEvent(new Event('timeupdate'));
  }
  media.currentTime += 0.25;
  media.dispatchEvent(new Event('timeupdate'));
}

describe('radio lock-screen integration', () => {
  let wrapper: VueWrapper | undefined;
  let handlers: Map<MediaSessionAction, MediaSessionActionHandler | null>;
  let session: { metadata: PhoneMetadata | null; playbackState: MediaSessionPlaybackState; setActionHandler: ReturnType<typeof vi.fn>; setPositionState: ReturnType<typeof vi.fn> };
  let nativePlaybackState: MediaSessionPlaybackState;
  let setPlaybackState: ReturnType<typeof vi.fn>;
  let hidden: boolean;
  let song: { title: string; artist: string; art?: string } | null;
  let publicSong: string | null;
  let activeSource: 'autodj' | 'live-dj' | null;

  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers();
    hidden = false;
    song = { title: 'Live programme', artist: 'Presenter name' };
    publicSong = 'Stream server programme';
    activeSource = null;
    handlers = new Map();
    nativePlaybackState = 'none';
    setPlaybackState = vi.fn((value: MediaSessionPlaybackState) => { nativePlaybackState = value; });
    session = {
      metadata: null,
      get playbackState() { return nativePlaybackState; },
      set playbackState(value) { setPlaybackState(value); },
      setActionHandler: vi.fn((action, handler) => handlers.set(action, handler)), setPositionState: vi.fn(),
    };
    PhoneAudio.instances = [];
    PhoneAudio.nativePlaybackChanged = value => { nativePlaybackState = value; };
    vi.stubGlobal('Audio', PhoneAudio);
    vi.stubGlobal('MediaMetadata', PhoneMetadata);
    vi.stubGlobal('navigator', { mediaSession: session, userAgent: navigator.userAgent, onLine: true });
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => hidden ? 'hidden' : 'visible');
    vi.stubGlobal('requestAnimationFrame', vi.fn(() => 1));
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
    vi.stubGlobal('fetch', vi.fn(async (url: string) => url.endsWith('/api/radio/status')
      ? { ok: true, json: async () => ({ station: 'Rayan FM', online: true, currentListeners: 1, currentSong: publicSong, activeSource, updatedAt: new Date().toISOString(), stale: false }) }
      : { ok: true, text: async () => JSON.stringify(song ? { now_playing: { song } } : {}) }));
  });
  afterEach(() => { wrapper?.unmount(); wrapper = undefined; vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  async function open() {
    const pinia = createPinia();
    const i18n = createI18n({ legacy: false, locale: 'en', messages: { ar, en } });
    wrapper = mount(ShoutstreamPlayer, { global: { plugins: [pinia, i18n] } });
    await flushPromises();
    return { store: usePlayerStore(pinia), i18n };
  }

  function systemPause(audio: PhoneAudio) {
    const handler = handlers.get('pause');
    if (handler) handler({ action: 'pause' });
    else audio.pause();
  }

  it('publishes the visible programme and station artwork only after playback begins', async () => {
    const { store } = await open();
    expect(session.metadata).toBeNull();
    expect(PhoneAudio.instances).toHaveLength(0);
    await store.playLiveStream(); await flushPromises();
    expect(session.playbackState).toBe('playing');
    expect(session.metadata).toMatchObject({ title: 'Live programme', artist: 'Presenter name', album: 'Rayan FM 90.2' });
    expect(session.metadata?.artwork).toContainEqual(expect.objectContaining({ src: expect.stringContaining('/assets/logos/rayan-icon-512.png'), sizes: '512x512', type: 'image/png' }));
    song = { title: 'Next programme', artist: 'Next presenter' };
    await vi.advanceTimersByTimeAsync(15000); await flushPromises();
    expect(session.metadata?.title).toBe(wrapper!.get('.player-title').text());
    expect(session.metadata?.title).toBe('Next programme');
    expect(setPlaybackState).not.toHaveBeenCalled();
  });

  it('uses live-title artwork in Media Session and restores song art when the marker clears', async () => {
    song = { title: 'Morning Show | مباشر الآن | LIVE NOW', artist: 'Current artist', art: 'https://covers.example/current.webp' };
    activeSource = null;
    const { store } = await open();
    await store.playLiveStream(); await flushPromises();
    expect(session.metadata?.artwork[0].src).toContain('/assets/images/live-studio.webp');

    song = { title: 'Current song', artist: 'Current artist', art: 'https://covers.example/current.webp' };
    await vi.advanceTimersByTimeAsync(15000); await flushPromises();
    expect(session.metadata?.artwork[0].src).toBe('https://covers.example/current.webp');
  });

  it('uses current public song data and localized live fallback without replacing the audio', async () => {
    song = null;
    const { store, i18n } = await open();
    await store.playLiveStream(); await flushPromises();
    expect(session.metadata?.title).toBe('Stream server programme');
    publicSong = null;
    await vi.advanceTimersByTimeAsync(30000); await flushPromises();
    expect(session.metadata?.title).toBe(en.player.liveStream);
    i18n.global.locale.value = 'ar'; await flushPromises();
    expect(session.metadata?.title).toBe(ar.player.liveStream);
    expect(session.metadata?.album).toContain('راديو الريان');
    expect(PhoneAudio.instances).toHaveLength(1);
  });

  it('keeps background audio alive and routes headset pause/play to that same element', async () => {
    const { store } = await open();
    await store.playLiveStream(); await flushPromises();
    const audio = PhoneAudio.instances[0];
    hidden = true; document.dispatchEvent(new Event('visibilitychange')); await flushPromises();
    expect(audio.pause).not.toHaveBeenCalled();
    expect(store.isPlaying).toBe(true);
    expect(handlers.get('pause')).toBeNull();
    systemPause(audio); await flushPromises();
    expect(audio.paused).toBe(true);
    expect(session.playbackState).toBe('paused');
    handlers.get('play')?.({ action: 'play' }); await flushPromises();
    expect(audio.paused).toBe(false);
    expect(store.isPlaying).toBe(false);
    advanceMedia(audio);
    expect(store.isPlaying).toBe(true);
    expect(session.playbackState).toBe('playing');
    expect(PhoneAudio.instances).toHaveLength(1);
    wrapper!.unmount(); wrapper = undefined;
    expect(session.metadata).toBeNull();
    expect(session.playbackState).toBe('none');
  });

  it('reloads each foreground native resume while retaining browser-owned state and system Play and Stop', async () => {
    const { store } = await open();
    await store.playLiveStream(); await flushPromises();
    const audio = PhoneAudio.instances[0];
    expect(document.visibilityState).toBe('visible');
    expect(handlers.get('pause')).toBeNull();
    expect(audio.pause).not.toHaveBeenCalled();

    for (let interruption = 0; interruption < 2; interruption++) {
      // The platform changes its native state; the website may observe it but
      // must not write a second state transition into the system session.
      audio.paused = true;
      audio.dispatchEvent(new Event('pause'));
      await flushPromises();
      expect(audio.pause).not.toHaveBeenCalled();
      expect(store.isPlaying).toBe(false);
      expect(session.playbackState).toBe('paused');
      expect(setPlaybackState).not.toHaveBeenCalled();
      expect(handlers.get('pause')).toBeTypeOf('function');
      window.dispatchEvent(new Event('focus'));
      window.dispatchEvent(new Event('online'));
      document.dispatchEvent(new Event('visibilitychange'));
      await vi.advanceTimersByTimeAsync(2000);
      expect(audio.play).toHaveBeenCalledTimes(1 + interruption);
      expect(store.isPlaying).toBe(false);

      // Only a real native resume changes website playback back to playing.
      audio.paused = false;
      audio.dispatchEvent(new Event('play'));
      audio.dispatchEvent(new Event('playing'));
      await flushPromises();
      expect(document.visibilityState).toBe('visible');
      expect(store.isPlaying).toBe(false);
      await vi.advanceTimersByTimeAsync(0);
      expect(audio.play).toHaveBeenCalledTimes(2 + interruption);
      expect(audio.load).toHaveBeenCalledTimes(1 + interruption);
      expect(audio.src).toBe('https://broadcast.shoutstream.co.uk/stream/8078');
      advanceMedia(audio);
      expect(store.isPlaying).toBe(true);
      expect(session.playbackState).toBe('playing');
      expect(setPlaybackState).not.toHaveBeenCalled();
      expect(handlers.get('pause')).toBeNull();
      expect(audio.pause).not.toHaveBeenCalled();
      expect(PhoneAudio.instances).toEqual([audio]);
    }

    handlers.get('stop')?.({ action: 'stop' });
    await flushPromises();
    expect(audio.paused).toBe(true);
    expect(store.hasPlayIntent).toBe(false);
    expect(audio.pause).toHaveBeenCalledOnce();
    handlers.get('play')?.({ action: 'play' });
    await flushPromises();
    expect(store.isPlaying).toBe(false);
    advanceMedia(audio);
    expect(store.isPlaying).toBe(true);
    expect(audio.play).toHaveBeenCalledTimes(4);
    expect(audio.load).toHaveBeenCalledTimes(3);
    expect(setPlaybackState).not.toHaveBeenCalled();
    expect(PhoneAudio.instances).toEqual([audio]);
  });

  it('keeps a custom system Pause available to cancel recovery while native audio is already paused', async () => {
    const { store } = await open();
    await store.playLiveStream(); await flushPromises();
    const audio = PhoneAudio.instances[0];
    audio.paused = true;
    audio.error = { code: 2 };
    audio.dispatchEvent(new Event('error'));
    await flushPromises();
    expect(store.hasPlayIntent).toBe(true);
    expect(store.isPlaying).toBe(false);
    expect(handlers.get('pause')).toBeTypeOf('function');

    systemPause(audio);
    window.dispatchEvent(new Event('focus'));
    window.dispatchEvent(new Event('online'));
    await vi.advanceTimersByTimeAsync(60000); await flushPromises();
    expect(store.hasPlayIntent).toBe(false);
    expect(store.isPlaying).toBe(false);
    expect(session.playbackState).toBe('paused');
    expect(audio.play).toHaveBeenCalledOnce();
    expect(audio.load).not.toHaveBeenCalled();
    expect(PhoneAudio.instances).toEqual([audio]);
  });

  it('keeps an explicit system Pause stopped when an older unknown interruption resumes late', async () => {
    const { store } = await open();
    await store.playLiveStream(); await flushPromises();
    const audio = PhoneAudio.instances[0];
    audio.pause();
    await flushPromises();
    expect(store.hasPlayIntent).toBe(true);
    expect(handlers.get('pause')).toBeTypeOf('function');
    systemPause(audio);
    expect(store.hasPlayIntent).toBe(false);

    audio.paused = false;
    audio.dispatchEvent(new Event('play'));
    audio.dispatchEvent(new Event('playing'));
    await flushPromises();
    expect(audio.paused).toBe(true);
    expect(store.hasPlayIntent).toBe(false);
    expect(store.isPlaying).toBe(false);
    expect(audio.load).not.toHaveBeenCalled();

    handlers.get('play')?.({ action: 'play' });
    await flushPromises();
    advanceMedia(audio);
    expect(store.isPlaying).toBe(true);
    expect(audio.play).toHaveBeenCalledTimes(2);
  });

  it('retains the last reported title when the hidden page suspends public status polling', async () => {
    song = null;
    const { store } = await open();
    await store.playLiveStream(); await flushPromises();
    expect(session.metadata?.title).toBe('Stream server programme');
    hidden = true; document.dispatchEvent(new Event('visibilitychange')); await flushPromises();
    expect(session.metadata?.title).toBe('Stream server programme');
    expect(session.playbackState).toBe('playing');
    expect(store.isPlaying).toBe(true);
  });

  it('keeps a failed background reconnect resumable from the lock screen', async () => {
    const { store } = await open();
    await store.playLiveStream(); await flushPromises();
    const audio = PhoneAudio.instances[0];
    hidden = true; document.dispatchEvent(new Event('visibilitychange')); await flushPromises();
    audio.play.mockRejectedValueOnce(new DOMException('A new Play action is required', 'NotAllowedError'));
    audio.paused = true;
    audio.error = { code: 2 };
    audio.dispatchEvent(new Event('error'));
    await vi.advanceTimersByTimeAsync(1000); await flushPromises();
    expect(store.isPlaying).toBe(false);
    expect(session.playbackState).toBe('paused');
    expect(session.metadata?.title).toBe('Live programme');
    expect(handlers.get('play')).toBeTypeOf('function');

    handlers.get('play')?.({ action: 'play' });
    expect(audio.play).toHaveBeenCalledTimes(3);
    await flushPromises();
    expect(store.isPlaying).toBe(false);
    advanceMedia(audio);
    expect(store.isPlaying).toBe(true);
    expect(session.playbackState).toBe('playing');
    expect(PhoneAudio.instances).toEqual([audio]);
  });

  it('opens a fresh connection on Android native call resumption without the optional Audio Session API', async () => {
    expect('audioSession' in navigator).toBe(false);
    const { store } = await open();
    await store.playLiveStream(); await flushPromises();
    const audio = PhoneAudio.instances[0];
    hidden = true; document.dispatchEvent(new Event('visibilitychange'));
    // Android's browser owns transient audio focus and pauses native media.
    audio.pause();
    await vi.advanceTimersByTimeAsync(2 * 60000);
    expect(audio.play).toHaveBeenCalledOnce();
    expect(audio.load).not.toHaveBeenCalled();
    expect(store.isPlaying).toBe(false);
    expect(session.playbackState).toBe('paused');

    // When audio focus returns, the browser can resume the native element
    // directly, without sending our custom Media Session Play action.
    audio.paused = false;
    audio.dispatchEvent(new Event('play'));
    audio.dispatchEvent(new Event('playing'));
    await flushPromises();
    expect(store.isPlaying).toBe(false);
    await vi.advanceTimersByTimeAsync(0);
    expect(audio.play).toHaveBeenCalledTimes(2);
    expect(audio.load).toHaveBeenCalledOnce();
    expect(audio.src).toBe('https://broadcast.shoutstream.co.uk/stream/8078');
    advanceMedia(audio);
    expect(store.isPlaying).toBe(true);
    expect(session.playbackState).toBe('playing');
    expect(audio.play).toHaveBeenCalledTimes(2);
    expect(audio.load).toHaveBeenCalledOnce();
    expect(PhoneAudio.instances).toEqual([audio]);
  });

  it('reconnects an Android notification Play after a long interruption while the page stays hidden', async () => {
    expect('audioSession' in navigator).toBe(false);
    const { store } = await open();
    await store.playLiveStream(); await flushPromises();
    const audio = PhoneAudio.instances[0];
    hidden = true; document.dispatchEvent(new Event('visibilitychange'));
    audio.pause();
    await vi.advanceTimersByTimeAsync(31 * 60000);
    nativePlaybackState = 'none';

    handlers.get('play')?.({ action: 'play' });
    // Reopen the stream during the notification action itself, preserving
    // its playback activation instead of waiting for foreground JavaScript.
    expect(audio.load).toHaveBeenCalledOnce();
    expect(audio.play).toHaveBeenCalledTimes(2);
    await flushPromises();
    expect(hidden).toBe(true);
    expect(audio.paused).toBe(false);
    expect(store.isPlaying).toBe(false);
    advanceMedia(audio);
    expect(store.isPlaying).toBe(true);
    expect(session.playbackState).toBe('playing');
    expect(PhoneAudio.instances).toEqual([audio]);
  });

  it('recovers an Android background stream when connectivity returns without Audio Session support', async () => {
    expect('audioSession' in navigator).toBe(false);
    const { store } = await open();
    await store.playLiveStream(); await flushPromises();
    const audio = PhoneAudio.instances[0];
    hidden = true; document.dispatchEvent(new Event('visibilitychange'));
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });
    window.dispatchEvent(new Event('offline'));
    audio.error = { code: 4 };
    audio.paused = true;
    audio.dispatchEvent(new Event('error'));
    await vi.advanceTimersByTimeAsync(STREAM_RECOVERY.maxRetryDelayMs / 2);
    expect(audio.play).toHaveBeenCalledOnce();
    expect(audio.load).not.toHaveBeenCalled();

    Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
    window.dispatchEvent(new Event('online'));
    await vi.advanceTimersByTimeAsync(0); await flushPromises();
    expect(hidden).toBe(true);
    expect(audio.load).toHaveBeenCalledOnce();
    expect(audio.play).toHaveBeenCalledTimes(2);
    Object.assign(audio, { currentTime: 0, readyState: 4, ended: false });
    audio.dispatchEvent(new Event('timeupdate'));
    Object.assign(audio, { currentTime: 0.25 });
    audio.dispatchEvent(new Event('timeupdate'));
    expect(store.isPlaying).toBe(true);
    expect(session.playbackState).toBe('playing');
    expect(PhoneAudio.instances).toEqual([audio]);
  });

  it('keeps a native notification Pause stopped across foreground and online events', async () => {
    expect('audioSession' in navigator).toBe(false);
    const { store } = await open();
    await store.playLiveStream(); await flushPromises();
    const audio = PhoneAudio.instances[0];
    hidden = true; document.dispatchEvent(new Event('visibilitychange'));
    expect(handlers.get('pause')).toBeNull();
    systemPause(audio);
    hidden = false; document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('online'));
    await vi.advanceTimersByTimeAsync(60000); await flushPromises();
    expect(audio.play).toHaveBeenCalledOnce();
    expect(audio.load).not.toHaveBeenCalled();
    expect(audio.paused).toBe(true);
    expect(store.isPlaying).toBe(false);
    expect(session.playbackState).toBe('paused');
    expect(PhoneAudio.instances).toEqual([audio]);
  });
});
