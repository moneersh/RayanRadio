import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { createPinia } from 'pinia';
import { createI18n } from 'vue-i18n';
import ShoutstreamPlayer from '../../src/components/player/ShoutstreamPlayer.vue';
import { usePlayerStore } from '../../src/store/usePlayerStore';
import ar from '../../src/i18n/ar.json';
import en from '../../src/i18n/en.json';

class PhoneAudio extends EventTarget {
  static instances: PhoneAudio[] = [];
  src = '';
  preload = '';
  volume = 1;
  muted = false;
  paused = true;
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

describe('radio lock-screen integration', () => {
  let wrapper: VueWrapper | undefined;
  let handlers: Map<MediaSessionAction, MediaSessionActionHandler | null>;
  let session: { metadata: PhoneMetadata | null; playbackState: MediaSessionPlaybackState; setActionHandler: ReturnType<typeof vi.fn>; setPositionState: ReturnType<typeof vi.fn> };
  let hidden: boolean;
  let song: { title: string; artist: string; art?: string } | null;
  let publicSong: string | null;
  let activeSource: 'autodj' | 'live-dj' | null;

  beforeEach(() => {
    vi.useFakeTimers();
    hidden = false;
    song = { title: 'Live programme', artist: 'Presenter name' };
    publicSong = 'Stream server programme';
    activeSource = null;
    handlers = new Map();
    session = { metadata: null, playbackState: 'none', setActionHandler: vi.fn((action, handler) => handlers.set(action, handler)), setPositionState: vi.fn() };
    PhoneAudio.instances = [];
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
    handlers.get('pause')?.({ action: 'pause' }); await flushPromises();
    expect(audio.paused).toBe(true);
    expect(session.playbackState).toBe('paused');
    handlers.get('play')?.({ action: 'play' }); await flushPromises();
    expect(audio.paused).toBe(false);
    expect(session.playbackState).toBe('playing');
    expect(PhoneAudio.instances).toHaveLength(1);
    wrapper!.unmount(); wrapper = undefined;
    expect(session.metadata).toBeNull();
    expect(session.playbackState).toBe('none');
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
    expect(store.isPlaying).toBe(true);
    expect(session.playbackState).toBe('playing');
    expect(PhoneAudio.instances).toEqual([audio]);
  });
});
