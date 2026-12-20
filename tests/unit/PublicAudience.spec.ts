import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { ref } from 'vue';
import { createPinia } from 'pinia';
import { createI18n } from 'vue-i18n';
import { createMemoryHistory, createRouter } from 'vue-router';
import ListenerCountries from '../../src/features/radio/components/ListenerCountries.vue';
import ShoutstreamPlayer from '../../src/features/radio/components/ShoutstreamPlayer.vue';
import ShoutstreamStatus from '../../src/features/radio/components/ShoutstreamStatus.vue';
import { publicAudience } from '../../src/features/radio/stores/publicAudience';
import ar from '../../src/i18n/ar.json';
import en from '../../src/i18n/en.json';

interface CountrySnapshot {
  countries: { country: string; countryCode: string; listeners: number }[];
  totalListeners?: number;
  updatedAt: string;
  stale: boolean;
}

const reply = (value: unknown) => new Response(JSON.stringify(value), {
  status: 200, headers: { 'Content-Type': 'application/json' },
});
const snapshot = (first = 6, second = 12, stale = false): CountrySnapshot => ({
  countries: [
    { country: 'United Kingdom', countryCode: 'gb', listeners: first },
    { country: 'Canada', countryCode: 'ca', listeners: second },
  ],
  totalListeners: first + second, updatedAt: new Date().toISOString(), stale,
});

describe('displayed country snapshot and public totals', () => {
  let wrapper: VueWrapper | undefined;
  let replacement: VueWrapper | undefined;
  let countrySnapshot: CountrySnapshot;
  let reportedCount: number | null;
  let metadataCount: number | null;
  let countryRequests: number;
  const showCountries = ref(true);
  const i18n = () => createI18n({ legacy: false, locale: 'en', messages: { ar, en } });
  const mountPage = async () => {
    const router = createRouter({ history: createMemoryHistory(), routes: [
      { path: '/en/live/', component: { template: '<p>Live route</p>' } },
    ] });
    await router.push('/en/live/');
    await router.isReady();
    wrapper = mount({
      components: { ListenerCountries, ShoutstreamPlayer, ShoutstreamStatus },
      setup: () => ({ showCountries }),
      template: '<div><ShoutstreamPlayer /><ShoutstreamStatus /><ListenerCountries v-if="showCountries" /></div>',
    }, {
      global: { plugins: [createPinia(), i18n(), router], stubs: { SmartShare: true } },
    });
    await flushPromises();
  };
  const playerCount = () => wrapper!.get('.player-listener-count').text();
  const cardCount = () => wrapper!.get('.shoutstream-status-stats > div:first-child dd').text();
  const rowCounts = () => wrapper!.findAll('.listener-countries-list bdi').map(row => row.text());
  const refreshCountries = async () => {
    window.dispatchEvent(new Event('online'));
    await flushPromises();
  };

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-20T08:00:00Z'));
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    localStorage.clear();
    showCountries.value = true;
    countrySnapshot = snapshot();
    reportedCount = 100;
    metadataCount = 101;
    countryRequests = 0;
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/radio/countries')) {
        countryRequests++;
        return reply(countrySnapshot);
      }
      const status = {
        station: 'Rayan FM', online: true, currentSong: 'Programme', activeSource: null,
        currentListeners: reportedCount, updatedAt: new Date().toISOString(), stale: false,
      };
      if (url.endsWith('/api/radio/status')) return reply(status);
      return reply({ ...status, activeSource: undefined, currentListeners: metadataCount, coverArt: null,
        bitrateKbps: 128, format: 'audio/aacp', sampleRateHz: 44100,
        trackHistory: [], historyUpdatedAt: null, historyStale: true });
    }));
  });

  afterEach(() => {
    wrapper?.unmount();
    replacement?.unmount();
    wrapper = undefined;
    replacement = undefined;
    expect(publicAudience.value).toBeNull();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('keeps both totals equal to the rendered row sum across independent poll intervals and country updates', async () => {
    await mountPage();
    expect(rowCounts()).toEqual(['6', '12']);
    expect(playerCount()).toBe('18');
    expect(cardCount()).toBe('18');

    reportedCount = 1000;
    metadataCount = 1001;
    await vi.advanceTimersByTimeAsync(30000);
    expect(countryRequests).toBe(1);
    expect(playerCount()).toBe('18');
    expect(cardCount()).toBe('18');

    countrySnapshot = snapshot(10, 12);
    await vi.advanceTimersByTimeAsync(30000);
    expect(rowCounts()).toEqual(['10', '12']);
    expect(playerCount()).toBe('22');
    expect(cardCount()).toBe('22');
    expect(countrySnapshot.countries.map(country => country.listeners)).toEqual([10, 12]);

    showCountries.value = false;
    await flushPromises();
    expect(playerCount()).toBe('1,000');
    expect(cardCount()).toBe('1,001');
  });

  it('preserves genuine zero and delayed placeholders without resurrecting hidden API counts', async () => {
    reportedCount = null;
    metadataCount = null;
    await mountPage();
    expect(wrapper!.find('.player-listener-count').exists()).toBe(false);
    expect(wrapper!.findAll('.shoutstream-status-stats dt').map(row => row.text())).not.toContain('Estimated listeners');

    reportedCount = 100;
    metadataCount = 101;
    await vi.advanceTimersByTimeAsync(30000);
    expect(playerCount()).toBe('18');
    countrySnapshot = snapshot(0, 0);
    await refreshCountries();
    expect(rowCounts()).toEqual(['0', '0']);
    expect(playerCount()).toBe('0');
    expect(cardCount()).toBe('0');

    countrySnapshot = snapshot(6, 12, true);
    await refreshCountries();
    expect(rowCounts()).toEqual(['—', '—']);
    expect(playerCount()).toBe('—');
    expect(cardCount()).toBe('—');
    expect(wrapper!.get('.listener-countries-delayed').text()).toBe(en.radio.countriesDelayed);
  });

  it('rejects inconsistent API totals and releases its snapshot after a failed country refresh', async () => {
    await mountPage();
    countrySnapshot = { ...snapshot(), totalListeners: 999 };
    await refreshCountries();
    await vi.advanceTimersByTimeAsync(750);
    await flushPromises();
    expect(wrapper!.find('.listener-countries-list').exists()).toBe(false);
    expect(publicAudience.value).toBeNull();
    expect(playerCount()).toBe('100');
    expect(cardCount()).toBe('101');
  });

  it('does not let an older country list unmount clear a newer owner and derives legacy totals from rows', async () => {
    await mountPage();
    countrySnapshot = snapshot(8, 12);
    delete countrySnapshot.totalListeners;
    replacement = mount(ListenerCountries, { global: { plugins: [i18n()] } });
    await flushPromises();
    expect(playerCount()).toBe('20');
    expect(cardCount()).toBe('20');
    showCountries.value = false;
    await flushPromises();
    expect(playerCount()).toBe('20');
    expect(cardCount()).toBe('20');
    replacement.unmount();
    replacement = undefined;
    await flushPromises();
    expect(playerCount()).toBe('100');
    expect(cardCount()).toBe('101');
  });
});
