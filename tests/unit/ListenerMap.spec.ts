import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { createI18n } from 'vue-i18n';
import ListenerMap from '../../src/features/radio/components/ShoutstreamListenerMap.vue';
import { clearPublicAudience, publicAudience, publishPublicAudience } from '../../src/features/radio/stores/publicAudience';
import type { ListenerCountry } from '../../src/features/radio/utils/listenerCountries';
import ar from '../../src/i18n/ar.json';
import en from '../../src/i18n/en.json';

// Isolate snapshot/selection behavior from jsdom's missing SVG layout engine.
vi.mock('leaflet/dist/leaflet-src.esm', () => ({}));
vi.mock('@vue-leaflet/vue-leaflet', async () => {
  const { defineComponent, h, onMounted } = await import('vue');
  return {
    LMap: defineComponent({
      name: 'LMap', emits: ['ready'],
      setup(_props, { emit, slots }) {
        onMounted(() => emit('ready', { invalidateSize() {}, fitBounds() {}, setView() {}, getZoom: () => 1 }));
        return () => h('div', { class: 'native-map-renderer' }, slots.default?.());
      },
    }),
    LGeoJson: defineComponent({ name: 'LGeoJson', setup: () => () => null }),
    LCircleMarker: defineComponent({
      name: 'LCircleMarker', emits: ['click'],
      setup(_props, { emit, slots }) {
        return () => h('button', { class: 'native-map-marker', type: 'button', onClick: () => emit('click') }, slots.default?.());
      },
    }),
    LTooltip: defineComponent({ name: 'LTooltip', setup: (_props, { slots }) => () => h('span', slots.default?.()) }),
    LControlZoom: defineComponent({ name: 'LControlZoom', setup: () => () => null }),
  };
});

let wrapper: VueWrapper | undefined;
let owner: symbol;
const rows = (): ListenerCountry[] => [
  { country: 'Syria', countryCode: 'SY', listeners: 9 },
  { country: 'Israel', countryCode: 'IL', listeners: 6 },
];
function publish(countries: ListenerCountry[], stale = false) {
  publishPublicAudience(owner, { countries, totalListeners: countries.reduce((sum, row) => sum + row.listeners, 0), stale });
}
async function open(countries = rows()) {
  publish(countries);
  wrapper = mount(ListenerMap, {
    global: { plugins: [createI18n({ legacy: false, locale: 'en', messages: { ar, en } })] },
  });
  await vi.dynamicImportSettled();
  await flushPromises();
  await flushPromises();
  return wrapper;
}
beforeEach(() => {
  owner = Symbol('listener-map-test');
  vi.stubGlobal('fetch', vi.fn());
});
afterEach(() => {
  wrapper?.unmount();
  wrapper = undefined;
  clearPublicAudience(owner);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('native public listener map', () => {
  it.each([true, false])('uses country-list aliases and Druze flags with ISO codes present: %s', async withCodes => {
    const countries = rows().map(row => withCodes ? row : { country: row.country === 'Israel' ? 'isreal' : row.country, listeners: row.listeners });
    const original = JSON.stringify(countries);
    const map = await open(countries);
    expect(map.find('iframe').exists()).toBe(false);
    expect(map.find('.native-map-renderer').exists()).toBe(true);
    expect(map.findAll('.listener-map-tooltip').map(tooltip => ({ label: tooltip.get('span').text(), count: tooltip.get('bdi').text() }))).toEqual([
      { label: 'Suwayda', count: '9' }, { label: 'Golan Heights', count: '6' },
    ]);
    expect(map.text()).not.toMatch(/\bSyria\b|\bIsrael\b|\bisreal\b/);
    for (const [code, label, count] of [['sy', 'Suwayda', '9'], ['il', 'Golan Heights', '6']]) {
      await map.get('select').setValue(code);
      const selection = map.get('.listener-map-selection');
      expect(selection.text()).toContain(label);
      expect(selection.get('bdi').text()).toBe(count);
      expect(selection.get('img').attributes('src')).toBe('/assets/flags/suwayda.svg');
    }
    expect(JSON.stringify(countries)).toBe(original);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('reacts to the shared estimates and stale state without refetching or owning their lifecycle', async () => {
    const map = await open();
    await map.get('select').setValue('il');
    const updated = rows().map(row => ({ ...row, listeners: row.listeners * 2 }));
    publish(updated);
    await flushPromises();
    expect(map.get('.listener-map-selection bdi').text()).toBe('12');
    expect(map.get('select').text()).toContain('Suwayda · 18');
    publish(updated, true);
    await flushPromises();
    expect(map.get('.listener-map-selection bdi').text()).toBe('—');
    expect(map.get('.listener-map-delayed').text()).toBe(en.radio.countriesDelayed);
    clearPublicAudience(owner);
    await flushPromises();
    expect((map.get('select').element as HTMLSelectElement).disabled).toBe(true);
    expect(map.find('.listener-map-selection').exists()).toBe(false);
    publish(updated);
    await flushPromises();
    map.unmount();
    wrapper = undefined;
    expect(publicAudience.value?.countries).toEqual(updated);
    expect(publicAudience.value?.totalListeners).toBe(30);
    expect(fetch).not.toHaveBeenCalled();
  });
});
