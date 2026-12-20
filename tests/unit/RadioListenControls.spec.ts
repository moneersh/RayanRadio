import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { createPinia } from 'pinia';
import { createI18n } from 'vue-i18n';
import { createMemoryHistory, createRouter } from 'vue-router';
import Home from '../../src/pages/home/main.vue';
import { radioVisualization } from '../../src/features/radio/stores/radioVisualization';
import { IDLE_VISUALIZER_BARS } from '../../src/features/radio/services/shoutstream-player';
import { STATION_DIAL_WAVE } from '../../shared/station-hero.mjs';
import { usePlayerStore, type PlayerController } from '../../src/features/radio/stores/usePlayerStore';
import platformData from '../../src/features/radio/config/BroadcastingPlatforms.json';
import ar from '../../src/i18n/ar.json';
import en from '../../src/i18n/en.json';

vi.mock('../../src/composables/useSeo', () => ({ useSeo: vi.fn() }));
vi.mock('../../src/composables/useRandomBackground', () => ({ useRandomBackground: () => ({ currentBackground: '' }) }));

let wrapper: VueWrapper | undefined;
afterEach(() => { wrapper?.unmount(); wrapper = undefined; radioVisualization.value = IDLE_VISUALIZER_BARS; vi.unstubAllGlobals(); });

async function setup(locale: 'ar' | 'en', pending = false) {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => platformData }));
  const pinia = createPinia();
  const store = usePlayerStore(pinia);
  let completeConnection: (() => void) | undefined;
  let pendingConnection: Promise<void> | undefined;
  const start = () => {
    if (store.isPlaying) return Promise.resolve();
    if (pendingConnection) return pendingConnection;
    store.updatePlayback({ isPlaying: !pending, isLoading: pending, hasPlayIntent: true });
    if (!pending) return Promise.resolve();
    pendingConnection = new Promise<void>(resolve => {
      completeConnection = () => { pendingConnection = undefined; resolve(); };
    });
    return pendingConnection;
  };
  const controller: PlayerController = {
    play: vi.fn(start),
    pause: vi.fn(() => {
      store.updatePlayback({ isPlaying: false, isLoading: false, hasPlayIntent: false });
      completeConnection?.();
    }),
    togglePlay: vi.fn(() => {
      if (store.hasPlayIntent || store.isPlaying || store.isLoading) {
        controller.pause();
        return Promise.resolve();
      }
      return start();
    }),
    setVolume: vi.fn(), setMuted: vi.fn(), destroy: vi.fn(),
  };
  const router = createRouter({ history: createMemoryHistory(), routes: [
    { path: '/', component: { template: '<p>Home</p>' } },
    { path: '/live/', component: { template: '<p>Live</p>' } },
    { path: '/en/live/', component: { template: '<p>Live</p>' } },
  ] });
  await router.push('/');
  await router.isReady();
  store.registerController(controller);
  wrapper = mount(Home, { global: {
    plugins: [pinia, createI18n({ legacy: false, locale, messages: { ar, en } }), router],
    stubs: { StationPrograms: true, ListenerVoices: true, NewsFeature: true },
  } });
  await flushPromises();
  const hero = wrapper.get('.hero-actions button');
  const destination = locale === 'ar' ? '/live/' : '/en/live/';
  const local = wrapper.get(`.home-platforms a[href="${destination}"]`);
  return { store, controller, hero, local, router, destination };
}

describe('shared radio controls on Home', () => {
  it('updates the dial from the player visualization and restores the idle artwork', async () => {
    await setup('en');
    const path = () => wrapper!.get('.dial-wave path').attributes('d');
    expect(path()).toBe(STATION_DIAL_WAVE);
    radioVisualization.value = [{ height: 5, opacity: 0.5 }, { height: 30, opacity: 0.9 }];
    await flushPromises();
    expect(path()).not.toBe(STATION_DIAL_WAVE);
    expect(path()).toContain('M4 34.13v11.75');
    const previous = path();
    radioVisualization.value = [{ height: 30, opacity: 0.9 }, { height: 5, opacity: 0.5 }];
    await flushPromises();
    expect(path()).not.toBe(previous);
    radioVisualization.value = IDLE_VISUALIZER_BARS;
    await flushPromises();
    expect(path()).toBe(STATION_DIAL_WAVE);
  });
  it.each(['ar', 'en'] as const)('opens the localized Rayan Player without pausing existing playback (%s)', async locale => {
    const { store, controller, hero, local, router, destination } = await setup(locale);
    expect(wrapper?.find('station-programs-stub').exists()).toBe(false);
    const messages = locale === 'ar' ? ar : en;
    expect(local.element.closest('.card')?.querySelector('h3')?.textContent?.trim()).toBe(locale === 'ar' ? 'مشغّل الريان' : 'Rayan Player');
    expect(local.text()).toBe(messages.player.openPlayer);
    expect(local.attributes('aria-pressed')).toBeUndefined();
    await local.trigger('click');
    await flushPromises();
    expect(router.currentRoute.value.fullPath).toBe(destination);
    expect(store.isPlaying).toBe(true);
    expect(controller.play).toHaveBeenCalledOnce();
    expect(controller.togglePlay).not.toHaveBeenCalled();
    await local.trigger('click');
    await flushPromises();
    expect(store.isPlaying).toBe(true);
    expect(controller.pause).not.toHaveBeenCalled();
    expect(controller.play).toHaveBeenCalledTimes(2);
    await hero.trigger('click');
    expect(controller.togglePlay).toHaveBeenCalledOnce();
    expect(hero.text()).toBe(messages.hero.listenLive);
    expect(local.text()).toBe(messages.player.openPlayer);
  });

  it.each(['ar', 'en'] as const)('preserves a pending connection when opening the player and lets the hero cancel it (%s)', async locale => {
    const { store, controller, hero, local, router, destination } = await setup(locale, true);
    await hero.trigger('click');
    expect(store.isLoading).toBe(true);
    expect(local.text()).toBe((locale === 'ar' ? ar : en).player.openPlayer);
    expect(local.attributes('disabled')).toBeUndefined();
    await local.trigger('click');
    await flushPromises();
    expect(router.currentRoute.value.fullPath).toBe(destination);
    expect(controller.play).toHaveBeenCalledOnce();
    expect(controller.togglePlay).toHaveBeenCalledOnce();
    expect(controller.pause).not.toHaveBeenCalled();
    expect(store.isLoading).toBe(true);
    expect(store.hasPlayIntent).toBe(true);
    await hero.trigger('click');
    expect(store.isLoading).toBe(false);
    expect(store.hasPlayIntent).toBe(false);
    expect(hero.attributes('aria-pressed')).toBe('false');
  });

  it('keeps modified card clicks as navigation-only browser actions', async () => {
    const { controller, local, router } = await setup('en');
    local.element.addEventListener('click', event => event.preventDefault());
    for (const modifiers of [{ ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { altKey: true }, { button: 1 }]) {
      await local.trigger('click', modifiers);
      await flushPromises();
      expect(router.currentRoute.value.fullPath).toBe('/');
    }
    expect(controller.play).not.toHaveBeenCalled();
    expect(controller.togglePlay).not.toHaveBeenCalled();
  });
});
