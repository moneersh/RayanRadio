import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { createPinia } from 'pinia';
import { createI18n } from 'vue-i18n';
import ShoutstreamPlayer from '../../src/components/player/ShoutstreamPlayer.vue';
import { usePlayerStore } from '../../src/store/usePlayerStore';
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
  play = vi.fn(() => RadioAudio.playResult());
  pause = vi.fn(() => this.dispatchEvent(new Event('pause')));
  load = vi.fn();
  removeAttribute = vi.fn((name: string) => { if (name === 'src') this.src = ''; });
  constructor() { super(); RadioAudio.instances.push(this); }
}

let wrapper: VueWrapper | undefined;
const fetchMetadata = vi.fn();
const removeMotionListener = vi.fn();

function setup(initialMuted = false) {
  const pinia = createPinia();
  const store = usePlayerStore(pinia);
  store.volume = 0.35;
  store.isMuted = initialMuted;
  const i18n = createI18n({ legacy: false, locale: 'en', messages: { ar, en } });
  wrapper = mount(ShoutstreamPlayer, { global: { plugins: [pinia, i18n] } });
  return { store, i18n, player: wrapper };
}

beforeEach(() => {
  vi.useFakeTimers();
  RadioAudio.instances = [];
  RadioAudio.playResult = () => Promise.resolve();
  vi.stubGlobal('Audio', RadioAudio);
  vi.stubGlobal('requestAnimationFrame', vi.fn(() => 1));
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: removeMotionListener })));
  fetchMetadata.mockReset().mockResolvedValue({ ok: true, text: async () => JSON.stringify({ now_playing: { song: { artist: 'Live artist', title: 'Live song' } } }) });
  vi.stubGlobal('fetch', fetchMetadata);
});
afterEach(() => {
  wrapper?.unmount();
  wrapper = undefined;
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('native radio player', () => {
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

  it('falls back once to the plain stream and ignores events from the released audio', async () => {
    let attempts = 0;
    RadioAudio.playResult = () => ++attempts === 1 ? Promise.reject(new Error('CORS unavailable')) : Promise.resolve();
    const { store } = setup();
    await store.playLiveStream();
    expect(RadioAudio.instances).toHaveLength(2);
    const [cors, plain] = RadioAudio.instances;
    expect(cors.crossOrigin).toBe('anonymous');
    expect(cors.src).toBe('');
    expect(plain.crossOrigin).toBe('');
    expect(store.isPlaying).toBe(true);
    cors.dispatchEvent(new Event('error'));
    expect(store.isPlaying).toBe(true);
    expect(RadioAudio.instances).toHaveLength(2);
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
    expect(store.currentTrack?.title).toBe(en.player.liveStream);
    await store.playLiveStream();
    i18n.global.locale.value = 'ar';
    await flushPromises();
    expect(player.attributes('dir')).toBe('rtl');
    expect(player.get('.player-connection').text()).toBe('مباشر');
    expect(player.get('.player-listener-count').text()).toBe('٠');
    expect(player.get('.player-live-stats').text()).toContain('مستمع');
    expect(player.get('.player-title').text()).toBe('Public song');
    expect(RadioAudio.instances).toHaveLength(1);
    expect(store.isPlaying).toBe(true);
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
    expect(player.get('.player-listener-count').text()).toBe('—');
    expect(player.get('.player-connection').text()).toBe('Unavailable');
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
