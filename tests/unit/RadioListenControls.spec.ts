import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { createPinia } from 'pinia';
import { createI18n } from 'vue-i18n';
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
  const controller: PlayerController = {
    play: vi.fn().mockResolvedValue(undefined), pause: vi.fn(),
    togglePlay: vi.fn(() => {
      if (store.hasPlayIntent || store.isPlaying || store.isLoading) {
        store.updatePlayback({ isPlaying: false, isLoading: false, hasPlayIntent: false });
        completeConnection?.();
        return Promise.resolve();
      }
      store.updatePlayback({ isPlaying: !pending, isLoading: pending, hasPlayIntent: true });
      return pending ? new Promise<void>(resolve => { completeConnection = resolve; }) : Promise.resolve();
    }),
    setVolume: vi.fn(), setMuted: vi.fn(), destroy: vi.fn(),
  };
  store.registerController(controller);
  wrapper = mount(Home, { global: {
    plugins: [pinia, createI18n({ legacy: false, locale, messages: { ar, en } })],
    stubs: { StationPrograms: true, ListenerVoices: true, NewsFeature: true, RouterLink: { template: '<a><slot /></a>' } },
  } });
  await flushPromises();
  const hero = wrapper.get('.hero-actions button');
  const local = wrapper.findAll('button').find(button => button.attributes('aria-pressed') !== undefined && button.element !== hero.element)!;
  return { store, controller, hero, local };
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
  it.each(['ar', 'en'] as const)('can start from either control and pause from the other (%s)', async locale => {
    const { controller, hero, local } = await setup(locale);
    expect(wrapper?.find('station-programs-stub').exists()).toBe(false);
    const messages = locale === 'ar' ? ar : en;
    await hero.trigger('click');
    await flushPromises();
    expect(local.text()).toBe(messages.player.pause);
    expect(local.attributes('aria-pressed')).toBe('true');
    await local.trigger('click');
    await flushPromises();
    expect(hero.text()).toBe(messages.hero.listenLive);
    expect(hero.attributes('aria-pressed')).toBe('false');
    await local.trigger('click');
    await hero.trigger('click');
    expect(controller.togglePlay).toHaveBeenCalledTimes(4);
    expect(controller.play).not.toHaveBeenCalled();
  });

  it.each(['ar', 'en'] as const)('allows the second control to cancel a still-pending connection (%s)', async locale => {
    const { store, controller, hero, local } = await setup(locale, true);
    await hero.trigger('click');
    expect(store.isLoading).toBe(true);
    expect(local.text()).toBe((locale === 'ar' ? ar : en).player.cancelPlayback);
    expect(local.attributes('disabled')).toBeUndefined();
    await local.trigger('click');
    await flushPromises();
    expect(controller.togglePlay).toHaveBeenCalledTimes(2);
    expect(store.isLoading).toBe(false);
    expect(store.hasPlayIntent).toBe(false);
    expect(hero.attributes('aria-pressed')).toBe('false');
  });
});
