import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { createPinia } from 'pinia';
import { createI18n } from 'vue-i18n';
import { createMemoryHistory, createRouter } from 'vue-router';
import { createHead } from '@unhead/vue';
import App from '../../src/app/App.vue';
import { routes as siteRoutes } from '../../src/app/router/routes';
import ShoutstreamPlayer from '../../src/features/radio/components/ShoutstreamPlayer.vue';
import { isLiveBroadcastTitle, STREAM_RECOVERY } from '../../src/features/radio/services/shoutstream-player';
import { usePlayerStore } from '../../src/features/radio/stores/usePlayerStore';
import { useSiteStore } from '../../src/stores/useSiteStore';
import { SHOUTSTREAM_LINKS } from '../../src/features/radio/config/shoutstream';
import { radioConfig } from '../../src/features/radio/config/radio';
import { PLAYER_PREFERENCES_KEY } from '../../src/features/radio/composables/usePlayerPreferences';
import platformData from '../../src/features/radio/config/BroadcastingPlatforms.json';
import ar from '../../src/i18n/ar.json';
import en from '../../src/i18n/en.json';

class RadioAudio extends EventTarget {
  static instances: RadioAudio[] = [];
  static playResult: () => Promise<void> = () => Promise.resolve();
  src = '';
  preload = '';
  crossOrigin = '';
  volume = 1;
  muted = false;
  paused = true;
  error: MediaError | null = null;
  play = vi.fn(() => { this.paused = false; return RadioAudio.playResult(); });
  pause = vi.fn(() => {
    const changed = !this.paused;
    this.paused = true;
    if (changed) this.dispatchEvent(new Event('pause'));
  });
  load = vi.fn(() => { this.error = null; });
  removeAttribute = vi.fn((name: string) => { if (name === 'src') this.src = ''; });
  constructor() { super(); RadioAudio.instances.push(this); }
}

let wrapper: VueWrapper | undefined;
let restoreAudioSession: (() => void) | undefined;
const fetchMetadata = vi.fn();
const removeMotionListener = vi.fn();
function advanceMedia(audio: RadioAudio) {
  // These UI fixtures expose a native clock only when the test models output.
  Object.assign(audio, { currentTime: 0, readyState: 4, ended: false });
  audio.dispatchEvent(new Event('timeupdate'));
  Object.assign(audio, { currentTime: 0.25 });
  audio.dispatchEvent(new Event('timeupdate'));
}

function setup(initialMuted = false) {
  const pinia = createPinia();
  const store = usePlayerStore(pinia);
  store.volume = 0.35;
  store.isMuted = initialMuted;
  const i18n = createI18n({ legacy: false, locale: 'en', messages: { ar, en } });
  wrapper = mount(ShoutstreamPlayer, { global: { plugins: [pinia, i18n] } });
  return { store, i18n, player: wrapper };
}

function installAudioSession(session: { type: string }) {
  const original = Object.getOwnPropertyDescriptor(navigator, 'audioSession');
  Object.defineProperty(navigator, 'audioSession', { configurable: true, value: session });
  restoreAudioSession = () => {
    if (original) Object.defineProperty(navigator, 'audioSession', original);
    else delete (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
  };
}

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers();
  RadioAudio.instances = [];
  RadioAudio.playResult = () => Promise.resolve();
  vi.stubGlobal('Audio', RadioAudio);
  vi.stubGlobal('AudioContext', vi.fn());
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
  vi.stubGlobal('requestAnimationFrame', vi.fn(() => 1));
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: removeMotionListener })));
  fetchMetadata.mockReset().mockResolvedValue({ ok: true, text: async () => JSON.stringify({ now_playing: { song: { artist: 'Live artist', title: 'Live song' } } }) });
  vi.stubGlobal('fetch', fetchMetadata);
});
afterEach(() => {
  wrapper?.unmount();
  wrapper = undefined;
  restoreAudioSession?.();
  restoreAudioSession = undefined;
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('native radio player', () => {
  it('recognizes Arabic and English live-title markers despite whitespace and direction marks', () => {
    expect(isLiveBroadcastTitle('\u200fراديو\u200f   الريان 90.2\tFM')).toBe(true);
    expect(isLiveBroadcastTitle('مُباشر\tالآن | LIVE   NOW')).toBe(true);
    expect(isLiveBroadcastTitle('راديو الريان - أغنية جديدة')).toBe(false);
    expect(isLiveBroadcastTitle(null)).toBe(false);
  });

  it('does not start audio or create a Web Audio context when the page or metadata loads', async () => {
    const { player } = setup();
    expect(player.find('.player-listener-count').exists()).toBe(false);
    await flushPromises();
    expect(player.find('.player-listener-count').exists()).toBe(false);
    expect(RadioAudio.instances).toHaveLength(0);
    expect(window.AudioContext).not.toHaveBeenCalled();
    expect(requestAnimationFrame).not.toHaveBeenCalled();
  });

  it('renders Vue controls and metadata and updates Arabic labels without remounting audio', async () => {
    const { store, i18n, player } = setup();
    await flushPromises();
    expect(player.element.shadowRoot).toBeNull();
    expect(player.get('.player-title').text()).toBe('Live song');
    expect(player.get('.player-artist').text()).toBe('Live artist');
    expect(store.currentTrack?.title).toBe('Live song');
    await store.playLiveStream();
    i18n.global.locale.value = 'ar';
    await flushPromises();
    expect(player.attributes('dir')).toBe('rtl');
    expect(player.get('.player-play').attributes('aria-label')).toBe(ar.player.pause);
    expect(player.get('.player-station').text()).toContain('راديو الريان');
    expect(RadioAudio.instances).toHaveLength(1);
  });

  it('shares one audio instance with site controls and ignores a late play resolution after pause', async () => {
    let finish!: () => void;
    RadioAudio.playResult = () => new Promise<void>(resolve => { finish = resolve; });
    const { store, player } = setup();
    const first = store.playLiveStream();
    const second = store.playLiveStream();
    expect(RadioAudio.instances).toHaveLength(1);
    expect(RadioAudio.instances[0].play).toHaveBeenCalledTimes(1);
    await player.get('.player-play').trigger('click');
    finish();
    await Promise.all([first, second]);
    expect(store.isPlaying).toBe(false);
    expect(player.get('.player-play').attributes('aria-pressed')).toBe('false');
  });

  it('recovers a site Listen action after a delayed native pause notification and waits for progress', async () => {
    const { store } = setup();
    await store.playLiveStream();
    const audio = RadioAudio.instances[0];
    audio.paused = true;
    expect(store.isPlaying).toBe(true);
    await store.playLiveStream();
    expect(audio.load).toHaveBeenCalledOnce();
    expect(audio.play).toHaveBeenCalledTimes(2);
    expect(audio.paused).toBe(false);
    expect(store.isPlaying).toBe(false);
    advanceMedia(audio);
    expect(store.isPlaying).toBe(true);
    expect(RadioAudio.instances).toEqual([audio]);
  });

  it('reconnects the selected HTTPS service without switching to the legacy stream port', async () => {
    const { store } = setup();
    await store.playLiveStream();
    const audio = RadioAudio.instances[0];
    const source = 'https://broadcast.shoutstream.co.uk/stream/8078';
    expect(audio.src).toBe(source);

    audio.error = { code: 2 } as MediaError;
    audio.dispatchEvent(new Event('error'));
    await vi.advanceTimersByTimeAsync(STREAM_RECOVERY.retryDelayMs);

    expect(audio.src).toBe(source);
    expect(audio.load).toHaveBeenCalledOnce();
    expect(audio.play).toHaveBeenCalledTimes(2);
    expect(RadioAudio.instances).toEqual([audio]);
  });

  it('opens Rayan Player on Live while preserving one configured audio session', async () => {
    fetchMetadata.mockImplementation((url: string) => Promise.resolve(url === radioConfig.jsonUrl
      ? { ok: true, text: async () => JSON.stringify({ songtitle: 'Rayan FM live' }) }
      : url.endsWith('/api/radio/status')
        ? { ok: true, json: async () => ({ station: 'Rayan FM', online: true, currentListeners: null, currentSong: null, updatedAt: new Date().toISOString(), stale: false }) }
        : { ok: true, json: async () => platformData }));
    const pinia = createPinia();
    const store = usePlayerStore(pinia);
    const i18n = createI18n({ legacy: false, locale: 'en', messages: { ar, en } });
    const router = createRouter({ history: createMemoryHistory(), routes: siteRoutes });
    await router.push('/en/');
    await router.isReady();
    wrapper = mount(App, { global: {
      plugins: [pinia, i18n, router, createHead()],
      stubs: { AppHeader: true, AppFooter: true, StationPrograms: true, ListenerVoices: true,
        RadioSchedule: true, ListenerCountries: true, ShoutstreamListenerMap: true, ShoutstreamStatus: true },
    } });
    await flushPromises();
    expect(RadioAudio.instances).toHaveLength(0);
    expect(fetchMetadata).toHaveBeenCalledWith(radioConfig.jsonUrl, expect.objectContaining({ credentials: 'omit' }));
    expect(wrapper.get('.player-title').text()).toBe('Rayan FM live');

    await wrapper.get('.hero-actions button').trigger('click');
    await flushPromises();
    const audio = RadioAudio.instances[0];
    expect(audio.src).toBe('https://broadcast.shoutstream.co.uk/stream/8078');
    expect(audio.src).toBe(useSiteStore(pinia).settings.radioStream.liveUrl);
    expect(store.isPlaying).toBe(true);

    const openPlayer = async () => {
      const navigation = new Promise<void>((resolve, reject) => {
        const stop = router.afterEach((_to, _from, failure) => {
          stop();
          if (failure) reject(failure);
          else resolve();
        });
      });
      await wrapper!.get('.home-platforms a[href="/en/live/"]').trigger('click');
      await navigation;
      await flushPromises();
    };
    await wrapper.get('.player-play').trigger('click');
    expect(store.isPlaying).toBe(false);
    const playerLink = wrapper.get('.home-platforms a[href="/en/live/"]');
    expect(playerLink.element.closest('.card')?.querySelector('h3')?.textContent?.trim()).toBe('Rayan Player');
    expect(playerLink.text()).toBe(en.player.openPlayer);
    await openPlayer();
    expect(store.isPlaying).toBe(false);
    advanceMedia(audio);
    expect(store.isPlaying).toBe(true);
    expect(RadioAudio.instances).toEqual([audio]);
    expect(audio.src).toBe(SHOUTSTREAM_LINKS.stream);
    expect(audio.play).toHaveBeenCalledTimes(2);
    expect(router.currentRoute.value.path).toBe('/en/live/');
    expect(audio.pause).toHaveBeenCalledOnce();
    await router.push('/en/');
    await flushPromises();
    await openPlayer();
    expect(router.currentRoute.value.path).toBe('/en/live/');
    expect(RadioAudio.instances).toEqual([audio]);
    expect(store.isPlaying).toBe(true);
    expect(audio.play).toHaveBeenCalledTimes(2);
    expect(audio.pause).toHaveBeenCalledOnce();
  });

  it('uses Shoutstream live-title markers without source API data and restores song artwork', async () => {
    let title = 'Morning Show | مباشر الآن | LIVE NOW';
    let online = true;
    fetchMetadata.mockImplementation((url: string) => Promise.resolve(url.endsWith('/api/radio/status')
      ? { ok: true, json: async () => ({ station: 'Rayan FM', online, currentListeners: 0, currentSong: title, activeSource: null, updatedAt: new Date().toISOString(), stale: false }) }
      : { ok: true, text: async () => JSON.stringify({ now_playing: { song: {
        artist: 'Studio host',
        title,
        art: 'https://covers.example/album.webp',
      } } }) }));
    const { player } = setup();
    await flushPromises();
    expect(player.get('.player-artwork img').attributes('src')).toBe('/assets/images/live-studio.webp');
    expect(player.get('.player-title').text()).toBe(title);
    expect(player.get('.player-artist').text()).toBe('Studio host');

    title = 'Morning Show';
    await vi.advanceTimersByTimeAsync(15000);
    expect(player.get('.player-artwork img').attributes('src')).toBe('https://covers.example/album.webp');

    title = 'راديو الريان 90.2 FM';
    await vi.advanceTimersByTimeAsync(15000);
    expect(player.get('.player-artwork img').attributes('src')).toBe('/assets/images/live-studio.webp');

    online = false;
    await vi.advanceTimersByTimeAsync(30000);
    expect(player.get('.player-artwork img').attributes('src')).toContain('/assets/logos/');
  });

  it('uses native audio from the first attempt and retries an explicit user request on the same element after failure', async () => {
    let attempts = 0;
    RadioAudio.playResult = () => ++attempts === 1 ? Promise.reject(new Error('CORS unavailable')) : Promise.resolve();
    const { store } = setup();
    await store.playLiveStream();
    expect(RadioAudio.instances).toHaveLength(1);
    const audio = RadioAudio.instances[0];
    expect(audio.crossOrigin).toBe('');
    expect(store.isPlaying).toBe(false);
    expect(audio.play).toHaveBeenCalledTimes(1);
    expect(window.AudioContext).not.toHaveBeenCalled();
    await store.playLiveStream();
    advanceMedia(audio);
    expect(store.isPlaying).toBe(true);
    expect(audio.play).toHaveBeenCalledTimes(2);
    expect(RadioAudio.instances).toHaveLength(1);
  });

  it('shows blocked playback without retrying it as a CORS error', async () => {
    RadioAudio.playResult = () => Promise.reject(new DOMException('User gesture required', 'NotAllowedError'));
    const { store, player } = setup();
    await store.playLiveStream();
    await flushPromises();
    expect(RadioAudio.instances).toHaveLength(1);
    expect(store.isPlaying).toBe(false);
    expect(player.get('[role="status"]').text()).toBe(en.player.pressPlay);
  });

  it('suspends only decoration in the background and keeps the same native stream through visibility changes', async () => {
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    const { store } = setup();
    await store.playLiveStream();
    const audio = RadioAudio.instances[0];
    const stream = audio.src;
    const frames = vi.mocked(requestAnimationFrame).mock.calls.length;
    visibility.mockReturnValue('hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(30000);
    expect(cancelAnimationFrame).toHaveBeenCalled();
    expect(vi.mocked(requestAnimationFrame).mock.calls.length).toBe(frames);
    expect(audio.pause).not.toHaveBeenCalled();
    expect(audio.play).toHaveBeenCalledTimes(1);
    expect(audio.src).toBe(stream);
    expect(store.isPlaying).toBe(true);
    visibility.mockReturnValue('visible');
    document.dispatchEvent(new Event('visibilitychange'));
    expect(vi.mocked(requestAnimationFrame).mock.calls.length).toBeGreaterThan(frames);
    expect(audio.play).toHaveBeenCalledTimes(1);
    expect(RadioAudio.instances).toHaveLength(1);
  });

  it('keeps recovery intent through an OS pause and waits for native resume instead of foreground events', async () => {
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    const { store, player } = setup();
    await store.playLiveStream();
    const audio = RadioAudio.instances[0];
    audio.pause();
    await flushPromises();
    expect(store.isPlaying).toBe(false);
    expect(store.hasPlayIntent).toBe(true);
    expect(player.get('.player-play').attributes('aria-pressed')).toBe('false');
    expect(player.get('.player-play').attributes('aria-label')).toBe(en.player.play);
    visibility.mockReturnValue('hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    visibility.mockReturnValue('visible');
    document.dispatchEvent(new Event('visibilitychange'));
    audio.dispatchEvent(new Event('playing'));
    await flushPromises();
    expect(store.isPlaying).toBe(false);
    expect(audio.play).toHaveBeenCalledTimes(1);
    // Browsers can deliver native lock-screen resume without custom actions.
    audio.paused = false;
    audio.dispatchEvent(new Event('play'));
    audio.dispatchEvent(new Event('playing'));
    await flushPromises();
    expect(store.isPlaying).toBe(false);
    await vi.advanceTimersByTimeAsync(0);
    expect(audio.load).toHaveBeenCalledOnce();
    expect(audio.play).toHaveBeenCalledTimes(2);
    expect(audio.src).toBe('https://broadcast.shoutstream.co.uk/stream/8078');
    advanceMedia(audio);
    expect(store.isPlaying).toBe(true);
  });

  it('does not let an obsolete play completion pause a newer user-initiated resume', async () => {
    const finish: (() => void)[] = [];
    RadioAudio.playResult = () => new Promise<void>(resolve => finish.push(resolve));
    const { store } = setup();
    const first = store.playLiveStream();
    const audio = RadioAudio.instances[0];
    store.stop();
    const second = store.playLiveStream();
    expect(audio.play).toHaveBeenCalledTimes(2);
    finish[0]();
    await first;
    expect(audio.pause).toHaveBeenCalledTimes(1);
    expect(store.isPlaying).toBe(false);
    finish[1]();
    await second;
    expect(store.isPlaying).toBe(true);
    expect(RadioAudio.instances).toHaveLength(1);
  });

  it('retains recovery intent on an OS pause while play is pending and ignores obsolete pause events after resume', async () => {
    let finish!: () => void;
    RadioAudio.playResult = () => new Promise<void>(resolve => { finish = resolve; });
    const { store, player } = setup();
    const pending = store.playLiveStream();
    const audio = RadioAudio.instances[0];
    audio.pause();
    finish();
    await pending;
    expect(store.isLoading).toBe(false);
    expect(store.hasPlayIntent).toBe(true);
    expect(player.get('.player-play').attributes('aria-pressed')).toBe('false');
    RadioAudio.playResult = () => Promise.resolve();
    await store.playLiveStream();
    audio.dispatchEvent(new Event('pause'));
    advanceMedia(audio);
    expect(store.isPlaying).toBe(true);
    expect(audio.paused).toBe(false);
  });

  it('keeps one native element and lets an explicit retry replace pending automatic recovery', async () => {
    const { store, player } = setup();
    await store.playLiveStream();
    const audio = RadioAudio.instances[0];
    const stream = audio.src;
    audio.error = { code: 2 } as MediaError;
    audio.dispatchEvent(new Event('error'));
    await flushPromises();
    expect(store.isPlaying).toBe(false);
    expect(player.get('[role="status"]').text()).toBe(en.player.reconnecting);
    expect(store.isLoading).toBe(true);
    expect(audio.load).not.toHaveBeenCalled();
    await store.playLiveStream();
    expect(audio.load).toHaveBeenCalledOnce();
    expect(audio.src).toBe(stream);
    expect(RadioAudio.instances).toHaveLength(1);
    advanceMedia(audio);
    expect(store.isPlaying).toBe(true);
  });

  it('requests a supported playback audio session and restores only its own unchanged setting', async () => {
    const session = { type: 'auto' };
    installAudioSession(session);
    const { store, player } = setup();
    expect(session.type).toBe('auto');
    await store.playLiveStream();
    expect(session.type).toBe('playback');
    store.stop();
    expect(session.type).toBe('auto');
    await store.playLiveStream();
    session.type = 'ambient';
    player.unmount();
    wrapper = undefined;
    expect(session.type).toBe('ambient');
  });

  it('preserves the playback category during an unclassified native pause until an explicit stop', async () => {
    const session = { type: 'auto' };
    installAudioSession(session);
    const { store } = setup();
    await store.playLiveStream();
    const audio = Object.assign(RadioAudio.instances[0], { currentTime: 12, readyState: 4, ended: false });
    audio.pause();
    expect(store.isPlaying).toBe(false);
    expect(store.hasPlayIntent).toBe(true);
    expect(session.type).toBe('playback');
    await vi.advanceTimersByTimeAsync(60000);
    expect(audio.play).toHaveBeenCalledOnce();
    expect(audio.load).not.toHaveBeenCalled();
    audio.paused = false;
    audio.dispatchEvent(new Event('play'));
    audio.dispatchEvent(new Event('playing'));
    await flushPromises();
    expect(store.isPlaying).toBe(false);
    await vi.advanceTimersByTimeAsync(0);
    expect(audio.load).toHaveBeenCalledOnce();
    expect(audio.play).toHaveBeenCalledTimes(2);
    expect(audio.src).toBe('https://broadcast.shoutstream.co.uk/stream/8078');
    advanceMedia(audio);
    expect(store.isPlaying).toBe(true);
    expect(session.type).toBe('playback');
    store.stop();
    expect(session.type).toBe('auto');
  });

  it('restores the owned category on unmount after an unclassified native pause', async () => {
    const session = { type: 'auto' };
    installAudioSession(session);
    const { store, player } = setup();
    await store.playLiveStream();
    RadioAudio.instances[0].pause();
    expect(session.type).toBe('playback');
    player.unmount();
    wrapper = undefined;
    expect(session.type).toBe('auto');
  });

  it('continues native playback when the optional audio-session API rejects writes', async () => {
    const session = Object.defineProperty({}, 'type', { get: () => 'auto', set: () => { throw new Error('Unsupported session type'); } }) as { type: string };
    installAudioSession(session);
    const { store } = setup();
    await store.playLiveStream();
    expect(store.isPlaying).toBe(true);
    expect(RadioAudio.instances[0].play).toHaveBeenCalledOnce();
    store.stop();
    expect(store.isPlaying).toBe(false);
  });

  it('restores a claimed audio session on final destruction and leaves a pre-existing playback session alone', async () => {
    const session = { type: 'auto' };
    installAudioSession(session);
    const first = setup();
    await first.store.playLiveStream();
    expect(session.type).toBe('playback');
    first.player.unmount();
    wrapper = undefined;
    expect(session.type).toBe('auto');
    session.type = 'playback';
    const second = setup();
    await second.store.playLiveStream();
    second.store.stop();
    expect(session.type).toBe('playback');
  });

  it('keeps playing through real application route changes because the player lives outside RouterView', async () => {
    const router = createRouter({ history: createMemoryHistory(), routes: [
      { path: '/', component: { template: '<p>Home route</p>' } },
      { path: '/about', component: { template: '<p>About route</p>' } },
    ] });
    await router.push('/');
    await router.isReady();
    const pinia = createPinia();
    const store = usePlayerStore(pinia);
    const i18n = createI18n({ legacy: false, locale: 'en', messages: { ar, en } });
    wrapper = mount(App, { global: { plugins: [pinia, i18n, router], stubs: { AppHeader: true, AppFooter: true } } });
    await store.playLiveStream();
    const audio = RadioAudio.instances[0];
    await router.push('/about');
    await flushPromises();
    expect(wrapper.text()).toContain('About route');
    expect(RadioAudio.instances).toHaveLength(1);
    expect(audio.pause).not.toHaveBeenCalled();
    expect(store.isPlaying).toBe(true);
  });

  it('preserves mute and volume through registration and native volume controls', async () => {
    const { store, player } = setup(true);
    expect(store.isMuted).toBe(true);
    expect(store.volume).toBe(0.35);
    await store.playLiveStream();
    expect(RadioAudio.instances[0].muted).toBe(true);
    await player.get('.player-mute').trigger('click');
    expect(store.isMuted).toBe(false);
    expect((player.get('.player-range').element as HTMLInputElement).value).toBe('0.35');
    await player.get('.player-range').setValue('0.25');
    expect(store.volume).toBe(0.25);
    expect(RadioAudio.instances[0].volume).toBe(0.25);
  });

  it('keeps Live and floating volume controls and saved preferences synchronized with native changes', async () => {
    fetchMetadata.mockImplementation((url: string) => Promise.resolve(url === radioConfig.jsonUrl
      ? { ok: true, text: async () => JSON.stringify({ songtitle: 'Rayan FM live' }) }
      : url.endsWith('/api/radio/status')
        ? { ok: true, json: async () => ({ station: 'Rayan FM', online: true, currentListeners: null, currentSong: null, updatedAt: new Date().toISOString(), stale: false }) }
        : { ok: true, json: async () => platformData }));
    const pinia = createPinia();
    const store = usePlayerStore(pinia);
    const router = createRouter({ history: createMemoryHistory(), routes: siteRoutes });
    await router.push('/en/live/');
    await router.isReady();
    wrapper = mount(App, { global: {
      plugins: [pinia, createI18n({ legacy: false, locale: 'en', messages: { ar, en } }), router, createHead()],
      stubs: { AppHeader: true, AppFooter: true, RadioSchedule: true, ListenerCountries: true,
        ShoutstreamListenerMap: true, ShoutstreamStatus: true },
    } });
    await flushPromises();
    await store.playLiveStream();
    const audio = RadioAudio.instances[0];
    const ranges = () => wrapper!.findAll<HTMLInputElement>('.player-range, .live-volume input');
    const checkRanges = (value: string, fill: string) => {
      expect(ranges()).toHaveLength(2);
      for (const range of ranges()) {
        expect(range.element.value).toBe(value);
        expect(range.element.style.getPropertyValue('--volume')).toBe(fill);
      }
    };

    audio.volume = 0.27;
    audio.dispatchEvent(new Event('volumechange'));
    await flushPromises();
    checkRanges('0.27', '27%');
    expect(store.volume).toBe(0.27);
    expect(JSON.parse(localStorage.getItem(PLAYER_PREFERENCES_KEY)!)).toEqual({ volume: 0.27, isMuted: false });

    audio.muted = true;
    audio.dispatchEvent(new Event('volumechange'));
    await flushPromises();
    checkRanges('0', '0%');
    expect(store.isMuted).toBe(true);
    expect(wrapper.get('.player-mute').attributes('aria-label')).toBe(en.player.unmute);
    expect(wrapper.get('.live-volume button').attributes('aria-label')).toBe(en.player.unmute);
    expect(JSON.parse(localStorage.getItem(PLAYER_PREFERENCES_KEY)!)).toEqual({ volume: 0.27, isMuted: true });

    audio.muted = false;
    audio.dispatchEvent(new Event('volumechange'));
    await flushPromises();
    checkRanges('0.27', '27%');
    expect(store.isMuted).toBe(false);
    await wrapper.get('.live-volume input').setValue('0.63');
    checkRanges('0.63', '63%');
    expect(audio.volume).toBe(0.63);
    await wrapper.get('.player-range').setValue('0.41');
    checkRanges('0.41', '41%');
    expect(audio.volume).toBe(0.41);
    expect(JSON.parse(localStorage.getItem(PLAYER_PREFERENCES_KEY)!)).toEqual({ volume: 0.41, isMuted: false });
    expect(store.isPlaying).toBe(true);
    expect(audio.play).toHaveBeenCalledOnce();
    expect(audio.pause).not.toHaveBeenCalled();
    expect(audio.load).not.toHaveBeenCalled();
    expect(RadioAudio.instances).toEqual([audio]);
  });

  it('restores saved volume and mute on reload without restoring playback intent', async () => {
    const first = setup(true);
    await first.store.playLiveStream();
    first.store.setVolume(0.24);
    first.store.setMuted(true);
    await flushPromises();
    first.player.unmount();
    wrapper = undefined;
    RadioAudio.instances = [];

    const { store } = setup();
    await flushPromises();
    expect(store.volume).toBe(0.24);
    expect(store.isMuted).toBe(true);
    expect(store.hasPlayIntent).toBe(false);
    expect(RadioAudio.instances).toHaveLength(0);
    await store.playLiveStream();
    expect(RadioAudio.instances[0].volume).toBe(0.24);
    expect(RadioAudio.instances[0].muted).toBe(true);
  });

  it('releases audio, aborts metadata and stops scheduled work on unmount', async () => {
    fetchMetadata.mockImplementation(() => new Promise(() => {}));
    const { store, player } = setup();
    const request = fetchMetadata.mock.calls[0][1];
    await store.playLiveStream();
    const audio = RadioAudio.instances[0];
    player.unmount();
    wrapper = undefined;
    expect(request.signal.aborted).toBe(true);
    expect(audio.src).toBe('');
    expect(audio.load).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
    audio.dispatchEvent(new Event('playing'));
    expect(store.isPlaying).toBe(false);
    await store.togglePlay();
    expect(RadioAudio.instances).toHaveLength(1);
  });

  it('cannot revive destroyed audio when an outstanding native play promise later resolves', async () => {
    let finish!: () => void;
    RadioAudio.playResult = () => new Promise<void>(resolve => { finish = resolve; });
    const { store, player } = setup();
    const pending = store.playLiveStream();
    const audio = RadioAudio.instances[0];
    player.unmount();
    wrapper = undefined;
    finish();
    await pending;
    expect(store.isPlaying).toBe(false);
    expect(audio.src).toBe('');
    expect(audio.paused).toBe(true);
    expect(audio.load).toHaveBeenCalledOnce();
    expect(RadioAudio.instances).toHaveLength(1);
  });

  it('shows a fresh zero listener count and Arabic labels while using public song data only as a fallback', async () => {
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    fetchMetadata.mockImplementation((url: string) => Promise.resolve(url.endsWith('/api/radio/status')
      ? { ok: true, json: async () => ({ station: 'Rayan FM', online: true, currentListeners: 0, currentSong: 'Public song', updatedAt: new Date().toISOString(), stale: false }) }
      : { ok: true, text: async () => '{}' }));
    const { player, store, i18n } = setup();
    await flushPromises();
    expect(player.get('.player-title').text()).toBe('Public song');
    expect(player.get('.player-listener-count').text()).toBe('0');
    expect(player.get('.player-connection').text()).toBe('On air');
    expect(player.get('.player-live-stats').attributes('title')).toBe('On air · 0 estimated listeners');
    expect(store.currentTrack?.title).toBe(en.player.liveStream);
    await store.playLiveStream();
    i18n.global.locale.value = 'ar';
    await flushPromises();
    expect(player.attributes('dir')).toBe('rtl');
    expect(player.get('.player-connection').text()).toBe('مباشر');
    expect(player.get('.player-listener-count').text()).toBe('٠');
    expect(player.get('.player-live-stats').text()).toContain('مستمع');
    expect(player.get('.player-live-stats').attributes('title')).toBe('مباشر · ٠ مستمعًا تقديريًا');
    expect(player.get('.player-title').text()).toBe('Public song');
    expect(RadioAudio.instances).toHaveLength(1);
    expect(store.isPlaying).toBe(true);
  });

  it('omits hidden listener counts from English and Arabic text and tooltips while retaining radio status and song', async () => {
    fetchMetadata.mockImplementation((url: string) => Promise.resolve(url.endsWith('/api/radio/status')
      ? { ok: true, json: async () => ({ station: 'Rayan FM', online: true, currentListeners: null, currentSong: 'Public song', updatedAt: new Date().toISOString(), stale: false }) }
      : { ok: true, text: async () => '{}' }));
    const { player, store, i18n } = setup();
    await flushPromises();
    for (const [locale, status] of [['en', 'On air'], ['ar', 'مباشر']] as const) {
      i18n.global.locale.value = locale;
      await flushPromises();
      expect(player.find('.player-listener-count').exists()).toBe(false);
      expect(player.get('.player-live-stats').text()).toBe(status);
      expect(player.get('.player-live-stats').attributes('title')).toBe(status);
      expect(player.get('.player-live-stats').find('[aria-hidden="true"]').exists()).toBe(false);
      expect(player.get('.player-title').text()).toBe('Public song');
    }
    await store.playLiveStream();
    expect(store.isPlaying).toBe(true);
    expect(RadioAudio.instances).toHaveLength(1);
  });

  it('applies website visibility changes on the next public poll without interrupting playback', async () => {
    let currentListeners: number | null = 7;
    fetchMetadata.mockImplementation((url: string) => Promise.resolve(url.endsWith('/api/radio/status')
      ? { ok: true, json: async () => ({ station: 'Rayan FM', online: true, currentListeners, currentSong: 'Public song', updatedAt: new Date().toISOString(), stale: false }) }
      : { ok: true, text: async () => '{}' }));
    const { player, store, i18n } = setup();
    await flushPromises();
    await store.playLiveStream();
    expect(player.get('.player-listener-count').text()).toBe('7');
    expect(player.get('.player-live-stats').attributes('title')).toBe('On air · 7 estimated listeners');
    i18n.global.locale.value = 'ar';
    await flushPromises();
    expect(player.get('.player-listener-count').text()).toBe('٧');
    expect(player.get('.player-live-stats').attributes('title')).toBe('مباشر · ٧ مستمعًا تقديريًا');
    i18n.global.locale.value = 'en';
    await flushPromises();
    currentListeners = null;
    await vi.advanceTimersByTimeAsync(30000);
    expect(player.find('.player-listener-count').exists()).toBe(false);
    expect(player.get('.player-live-stats').text()).toBe('On air');
    expect(player.get('.player-live-stats').attributes('title')).toBe('On air');
    expect(player.get('.player-title').text()).toBe('Public song');
    expect(store.isPlaying).toBe(true);
    expect(RadioAudio.instances).toHaveLength(1);
    currentListeners = 0;
    await vi.advanceTimersByTimeAsync(30000);
    expect(player.get('.player-listener-count').text()).toBe('0');
    expect(player.get('.player-live-stats').attributes('title')).toBe('On air · 0 estimated listeners');
    expect(store.isPlaying).toBe(true);
    expect(RadioAudio.instances).toHaveLength(1);
  });

  it('preserves actual playback metadata and playback when the public stats request later fails', async () => {
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    let unavailable = false;
    fetchMetadata.mockImplementation((url: string) => {
      if (url.endsWith('/api/radio/status')) {
        return unavailable ? Promise.reject(new Error('unavailable')) : Promise.resolve({ ok: true, json: async () => ({ station: 'Rayan FM', online: true, currentListeners: 12, currentSong: 'Another reported song', updatedAt: new Date().toISOString(), stale: false }) });
      }
      return Promise.resolve({ ok: true, text: async () => JSON.stringify({ now_playing: { song: { artist: 'Live artist', title: 'Live song' } } }) });
    });
    const { store, player } = setup();
    await flushPromises();
    await store.playLiveStream();
    expect(player.get('.player-title').text()).toBe('Live song');
    expect(player.get('.player-listener-count').text()).toBe('12');
    unavailable = true;
    await vi.advanceTimersByTimeAsync(30000);
    expect(player.find('.player-listener-count').exists()).toBe(false);
    expect(player.get('.player-connection').text()).toBe('Unavailable');
    expect(player.get('.player-live-stats').text()).toBe('Unavailable');
    expect(player.get('.player-live-stats').attributes('title')).toBe('Unavailable');
    expect(player.get('.player-title').text()).toBe('Live song');
    expect(player.get('.player-artist').text()).toBe('Live artist');
    expect(store.isPlaying).toBe(true);
    expect(RadioAudio.instances).toHaveLength(1);
  });

  it('does not present delayed listener totals as fresh or let an offline status stop local audio', async () => {
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    let stale = true;
    fetchMetadata.mockImplementation((url: string) => Promise.resolve(url.endsWith('/api/radio/status')
      ? { ok: true, json: async () => ({ station: 'Rayan FM', online: false, currentListeners: 42, currentSong: 'Stale song', updatedAt: new Date().toISOString(), stale }) }
      : { ok: true, text: async () => '{}' }));
    const { player, store } = setup();
    await flushPromises();
    expect(player.get('.player-connection').text()).toBe('Delayed');
    expect(player.get('.player-listener-count').text()).toBe('—');
    expect(player.get('.player-title').text()).toBe(en.player.liveStream);
    await store.playLiveStream();
    stale = false;
    await vi.advanceTimersByTimeAsync(30000);
    expect(player.get('.player-connection').text()).toBe('Offline');
    expect(store.isPlaying).toBe(true);
    expect(player.get('.player-play').attributes('aria-pressed')).toBe('true');
  });
});
