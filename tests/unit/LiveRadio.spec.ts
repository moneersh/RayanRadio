import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { createPinia } from 'pinia';
import { createI18n } from 'vue-i18n';
import { createMemoryHistory, createRouter } from 'vue-router';
import Live from '../../src/pages/live/main.vue';
import SmartShare from '../../src/features/sharing/components/SmartShare.vue';
import { trackRadioEvent } from '../../src/services/analytics/analytics';
import ar from '../../src/i18n/ar.json';
import en from '../../src/i18n/en.json';
import { usePlayerStore } from '../../src/features/radio/stores/usePlayerStore';

vi.mock('../../src/composables/useSeo', () => ({ useSeo: vi.fn() }));
vi.mock('../../src/composables/useRandomBackground', () => ({
  useRandomBackground: () => ({ currentBackground: '' }),
}));
vi.mock('../../src/services/analytics/analytics', () => ({
  trackRadioEvent: vi.fn(), trackContentShare: vi.fn(), trackChairmanEvent: vi.fn(),
}));
vi.mock('qrcode', () => ({ default: { toCanvas: vi.fn(async () => {}) } }));

const tracked = vi.mocked(trackRadioEvent);
let wrapper: VueWrapper | undefined;
let fetcher: ReturnType<typeof vi.fn>;
let schedule: { id: string; title: string; start: string; end: string; type: string; recurrence: string }[];
const countryData = { countries: [{ country: 'United Kingdom', listeners: 17, countryCode: 'gb' }] };

beforeEach(() => {
  tracked.mockReset();
  const now = new Date();
  schedule = [{
    id: '1',
    title: 'Morning schedule',
    start: now.toISOString(),
    end: new Date(now.getTime() + 3600000).toISOString(),
    type: 'playlist',
    recurrence: 'daily',
  }];
  fetcher = vi.fn(async (input: RequestInfo | URL) => {
    const url = input instanceof globalThis.Request ? input.url : String(input);
    if (url.includes('/api/radio/schedule')) return new Response(JSON.stringify(schedule), { status: 200, headers: { 'Content-Type': 'application/json' } });
    if (url.includes('/api/radio/countries')) return new Response(JSON.stringify(countryData), { status: 200, headers: { 'Content-Type': 'application/json' } });
    return new Response(JSON.stringify({ status: true, nowplaying: 'Rayan FM', servername: 'Rayan FM', connections: 56, bitrate: '128', format: 'audio/aacp' }), {
      status: 200, headers: { 'Content-Type': 'application/json' },
    });
  });
  vi.stubGlobal('fetch', fetcher);
});

afterEach(() => {
  wrapper?.unmount();
  wrapper = undefined;
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function setup(locale = 'en', path = '/live') {
  const i18n = createI18n({ legacy: false, locale, messages: { ar, en } });
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/live', component: Live },
      { path: '/news/', component: { template: '<div>News</div>' } },
    ],
  });
  await router.push(path);
  await router.isReady();
  wrapper = mount(Live, {
    global: {
      plugins: [createPinia(), i18n, router],
      stubs: { ShoutstreamListenerMap: true },
    },
  });
  await flushPromises();
  return wrapper;
}

function sectionShare(page: VueWrapper, id: string) {
  const share = page.findAllComponents(SmartShare).find(component => component.props('id') === id);
  expect(share).toBeDefined();
  return share!;
}

describe('Live Radio page', () => {
  it.each(['buffering', 'reconnecting', 'offline', 'paused', 'pressPlay'])('shows the shared %s playback status', async status => {
    const page = await setup();
    const store = usePlayerStore();
    store.updatePlayback({ status });
    await flushPromises();
    expect(page.get('.live-status').text()).toContain(en.player[status as keyof typeof en.player]);
  });
  it('shows the schedule, country estimates and listener map without duplicated program cards', async () => {
    const page = await setup();
    expect(page.find('.station-programs').exists()).toBe(false);
    expect(page.findComponent({ name: 'ShoutstreamListenerMap' }).exists()).toBe(true);
    expect(page.find('.radio-schedule').exists()).toBe(true);
    expect(page.find('.listener-countries').exists()).toBe(true);
    expect(page.get('.radio-schedule-event h4').text()).toBe('Morning schedule');
    expect(page.get('.listener-countries-list li').text()).toContain('United Kingdom');
    expect(page.get('.listener-countries-list li bdi').text()).toBe('17');
    expect(page.find('.listener-countries-rank').exists()).toBe(false);
    expect(page.get('.listener-country-flag .fi-gb').attributes('role')).toBe('img');
    expect(page.get('.listener-country-flag .fi-gb').attributes('title')).toBe('United Kingdom');
    expect(page.find('.listener-country-flag img').exists()).toBe(false);
    expect(countryData.countries[0].listeners).toBe(17);
    expect(page.findComponent({ name: 'ShoutstreamStatus' }).exists()).toBe(true);
    expect(page.get('.live-status').text()).not.toContain('Ready');
  });

  it('shares distinct public links for the schedule and listener sections without autoplay parameters', async () => {
    const page = await setup();
    for (const [id, section, title, description] of [
      ['rayan-fm-schedule', 'radio-schedule', en.radio.schedule, en.radio.timezone],
      ['rayan-fm-countries', 'radio-countries', en.radio.countries, en.radio.countriesDescription],
    ]) {
      const share = sectionShare(page, id);
      const url = new URL(share.props('url')!);
      expect(share.props('type')).toBe('page');
      expect(share.props('title')).toBe(`${title} | Rayan FM`);
      expect(share.props('description')).toBe(description);
      expect(share.get('button').attributes('aria-label')).toBe(`Share ${title} | Rayan FM`);
      expect(url.href).toBe(`https://rayanfm.net/en/live/#${section}`);
      expect(url.searchParams.has('play')).toBe(false);
      expect(page.get(`#${section}`).attributes('aria-labelledby')).toBe(`${section}-title`);
    }
    expect(page.find('[role="tablist"] .smart-share-trigger').exists()).toBe(false);
  });

  it('shares the selected week and restores the tab when an incoming schedule query changes', async () => {
    const page = await setup('en', '/live?schedule=week#radio-schedule');
    const share = sectionShare(page, 'rayan-fm-schedule');
    const weekUrl = 'https://rayanfm.net/en/live/?schedule=week#radio-schedule';
    expect(page.findAll('[role="tab"]')[1].attributes('aria-selected')).toBe('true');
    expect(page.find('.radio-schedule-table').exists()).toBe(true);
    expect(share.props('url')).toBe(weekUrl);

    await page.vm.$router.push('/live#radio-schedule');
    await flushPromises();
    expect(page.findAll('[role="tab"]')[0].attributes('aria-selected')).toBe('true');
    expect(share.props('url')).toBe('https://rayanfm.net/en/live/#radio-schedule');

    await page.findAll('[role="tab"]')[1].trigger('click');
    await flushPromises();
    expect(share.props('url')).toBe(weekUrl);
  });

  it('localizes both section shares for Arabic while preserving their section anchors', async () => {
    const page = await setup('ar');
    for (const [id, section, title] of [
      ['rayan-fm-schedule', 'radio-schedule', ar.radio.schedule],
      ['rayan-fm-countries', 'radio-countries', ar.radio.countries],
    ]) {
      const share = sectionShare(page, id);
      expect(share.props('title')).toBe(`${title} | راديو الريان`);
      expect(share.props('url')).toBe(`https://rayanfm.net/live/#${section}`);
      expect(share.get('button').attributes('aria-label')).toBe(`مشاركة ${title} | راديو الريان`);
    }
  });

  it('preserves the schedule query and section anchor in social sharing and copied links', async () => {
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    const page = await setup('en', '/live?schedule=week#radio-schedule');
    const share = sectionShare(page, 'rayan-fm-schedule');
    const url = 'https://rayanfm.net/en/live/?schedule=week#radio-schedule';
    await share.get('button').trigger('click');
    await flushPromises();
    const dialog = document.querySelector<HTMLElement>('.smart-share-dialog')!;
    expect(dialog).not.toBeNull();
    expect(dialog.querySelector('.is-facebook')?.getAttribute('href'))
      .toBe(`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`);
    dialog.querySelector<HTMLButtonElement>('.share-copy-button')!.click();
    await flushPromises();
    expect(writeText).toHaveBeenLastCalledWith(url);
    expect(dialog.querySelector('.share-status')?.textContent).toBe(en.share.linkCopied);
  });

  it('renders SVG flags from production country names when the API omits country codes', async () => {
    const legacyCountries = {
      countries: [
        { country: 'United States', listeners: 8 },
        { country: 'Germany', listeners: 3 },
        { country: 'Türkiye', listeners: 2 },
        { country: 'Finland', listeners: 2 },
        { country: 'Spain', listeners: 1 },
        { country: 'Syria', listeners: 2 },
        { country: 'The Netherlands', listeners: 1 },
      ],
    };
    const originalRequest = fetcher.getMockImplementation()!;
    fetcher.mockImplementation((input: RequestInfo | URL) => {
      const url = input instanceof globalThis.Request ? input.url : String(input);
      return url.includes('/api/radio/countries')
        ? Promise.resolve(new Response(JSON.stringify(legacyCountries), {
          status: 200, headers: { 'Content-Type': 'application/json' },
        }))
        : originalRequest(input);
    });

    const page = await setup();
    const rows = page.findAll('.listener-countries-list li');
    expect(rows).toHaveLength(7);
    for (const [index, code, estimate] of [
      [0, 'us', '8'], [1, 'de', '3'], [2, 'tr', '2'], [3, 'fi', '2'], [4, 'es', '1'], [6, 'nl', '1'],
    ] as const) {
      expect(rows[index].get(`.listener-country-flag .fi-${code}`).attributes('role')).toBe('img');
      expect(rows[index].get('bdi').text()).toBe(estimate);
    }
    expect(rows[5].text()).toContain('Suwayda');
    expect(rows[5].text()).not.toContain('Syria');
    expect(rows[5].get('.listener-country-flag img').attributes('src')).toBe('/assets/flags/suwayda.svg');
    expect(rows[5].find('.fi-sy').exists()).toBe(false);
    expect(rows[5].get('bdi').text()).toBe('2');
    expect(rows[6].text()).toContain('The Netherlands');
    expect(legacyCountries.countries.map(country => Object.keys(country))).toEqual(
      Array.from({ length: 7 }, () => ['country', 'listeners']),
    );
    expect(legacyCountries.countries.map(country => country.listeners)).toEqual([8, 3, 2, 2, 1, 2, 1]);
  });

  it('switches schedule tabs and records schedule, country and news interactions', async () => {
    const page = await setup();
    const tabs = page.findAll('[role="tab"]');
    expect(tabs[0].attributes('aria-selected')).toBe('true');
    await tabs[1].trigger('click');
    await flushPromises();
    expect(tabs[1].attributes('aria-selected')).toBe('true');
    const scheduleCalls = fetcher.mock.calls.filter(call => String(call[0]).includes('/api/radio/schedule'));
    expect(scheduleCalls).toHaveLength(8);

    expect(page.find('.direct-stream-link').exists()).toBe(false);
    expect(page.get('.page-navigation h2').text()).toBe(en.radio.newsLink);
    expect(page.get('.page-navigation-link').attributes('href')).toBe('/news/?lang=en');
    await page.get('.page-navigation-link').trigger('click');
    await flushPromises();
    expect(tracked).toHaveBeenCalledWith('radio_schedule_view');
    expect(tracked).toHaveBeenCalledWith('radio_country_stats_view');
    expect(tracked).toHaveBeenCalledWith('radio_schedule_tab_change');
    expect(tracked).toHaveBeenCalledWith('radio_news_click');
  });

  it('keeps This Week available when a later single-day request fails', async () => {
    let scheduleCalls = 0;
    fetcher.mockImplementation(async (input: RequestInfo | URL) => {
      const url = input instanceof globalThis.Request ? input.url : String(input);
      if (url.includes('/api/radio/schedule')) {
        scheduleCalls++;
        if (scheduleCalls === 8) throw new Error('later day unavailable');
        return new Response(JSON.stringify(schedule), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });

      }
      return new Response(JSON.stringify({ countries: [{ country: 'United Kingdom', listeners: 17 }] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });
    const page = await setup();
    await page.findAll('[role="tab"]')[1].trigger('click');
    await flushPromises();
    expect(page.find('.radio-schedule-message').exists()).toBe(false);
    expect(page.get('.radio-schedule-table tbody .radio-schedule-event h4').text()).toBe('Morning schedule');
    const columns = page.findAll('.radio-schedule-table tbody td');
    expect(columns).toHaveLength(7);
    expect(columns[6].text()).toBe(en.radio.scheduleUnavailable);
    expect(scheduleCalls).toBe(8);
  });

  it('renders This Week with seven day columns and programs under their Damascus dates', async () => {
    const tomorrow = new Date(Date.parse(schedule[0].start) + 86400000);
    schedule.push({
      ...schedule[0],
      id: '2',
      title: 'Tomorrow schedule',
      start: tomorrow.toISOString(),
      end: new Date(tomorrow.getTime() + 3600000).toISOString(),
    });
    const page = await setup();
    await page.findAll('[role="tab"]')[1].trigger('click');
    await flushPromises();
    const table = page.get('.radio-schedule-table');
    const headers = table.findAll('thead th[scope="col"]');
    const columns = table.findAll('tbody td');
    const dateLabel = new Intl.DateTimeFormat('en', {
      timeZone: 'Asia/Damascus', weekday: 'long', day: 'numeric', month: 'short',
    });
    expect(table.get('caption').text()).toBe('Weekly Schedule');
    expect(headers).toHaveLength(7);
    expect(new Set(headers.map(header => header.text())).size).toBe(7);
    expect(table.findAll('tbody tr')).toHaveLength(1);
    expect(columns).toHaveLength(7);
    expect(headers[0].text()).toBe(dateLabel.format(new Date(schedule[0].start)));
    expect(headers[1].text()).toBe(dateLabel.format(tomorrow));
    expect(columns[0].get('.radio-schedule-event h4').text()).toBe('Morning schedule');
    expect(columns[1].get('.radio-schedule-event h4').text()).toBe('Tomorrow schedule');
    expect(columns[0].get('time').attributes('datetime')).toBe(schedule[0].start);
    expect(columns[0].get('time').attributes('dir')).toBe('ltr');
    expect(columns[2].find('.radio-schedule-event').exists()).toBe(false);
    expect(columns[2].get('.radio-schedule-day-empty').text()).toBe(en.radio.scheduleEmpty);
  });

  it('refreshes schedule and country data each minute without replacing the display while requests are pending', async () => {
    vi.useFakeTimers();
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    const page = await setup();
    let finishRefresh: () => void = () => {};
    const pending = new Promise<void>(resolve => { finishRefresh = resolve; });
    schedule = [{ ...schedule[0], title: 'Updated broadcast from server' }];
    fetcher.mockImplementation(async (input: RequestInfo | URL) => {
      const url = input instanceof globalThis.Request ? input.url : String(input);
      if (url.includes('/api/radio/schedule') || url.includes('/api/radio/countries')) await pending;
      return new Response(JSON.stringify(url.includes('/api/radio/schedule') ? schedule
        : url.includes('/api/radio/countries') ? { countries: [{ country: 'Syria', listeners: 31, countryCode: 'sy' }] }
          : { status: true, nowplaying: 'Rayan FM', servername: 'Rayan FM', connections: 56 }), {
        status: 200, headers: { 'Content-Type': 'application/json' },
      });
    });

    await vi.advanceTimersByTimeAsync(60000);
    expect(page.get('.radio-schedule-event h4').text()).toBe('Morning schedule');
    expect(page.get('.listener-countries-list li').text()).toContain('United Kingdom');
    expect(page.get('.listener-countries-list li bdi').text()).toBe('17');
    expect(page.find('.radio-schedule-message').exists()).toBe(false);
    expect(page.find('.listener-countries-message').exists()).toBe(false);

    finishRefresh();
    await flushPromises();
    expect(page.get('.radio-schedule-event h4').text()).toBe('Updated broadcast from server');
    expect(page.get('.listener-countries-list li').text()).toContain('Suwayda');
    expect(page.get('.listener-country-flag img').attributes('src')).toBe('/assets/flags/suwayda.svg');
    expect(page.get('.listener-countries-list li bdi').text()).toBe('31');
    expect(page.find('.listener-country-flag .fi-sy').exists()).toBe(false);
    await page.get('.listener-country-flag img').trigger('error');
    expect(page.find('.listener-country-flag img').exists()).toBe(false);
    expect(page.find('.listener-country-flag svg').exists()).toBe(true);
    const requests = fetcher.mock.calls.filter(call => /\/api\/radio\/(?:schedule|countries)/.test(String(call[0])));
    expect(requests).toHaveLength(4);
    for (const request of requests) expect(request[1]).toEqual(expect.objectContaining({ cache: 'no-store', credentials: 'omit' }));
  });

  it('pauses refreshes while hidden, refreshes on return and reconnect, and stops after leaving the page', async () => {
    vi.useFakeTimers();
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    const page = await setup();
    const sourceRequests = () => fetcher.mock.calls.filter(call => /\/api\/radio\/(?:schedule|countries)/.test(String(call[0]))).length;
    const initialRequests = sourceRequests();
    visibility.mockReturnValue('hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('online'));
    await vi.advanceTimersByTimeAsync(120000);
    expect(sourceRequests()).toBe(initialRequests);

    schedule = [{ ...schedule[0], title: 'Schedule from reopened tab' }];
    visibility.mockReturnValue('visible');
    document.dispatchEvent(new Event('visibilitychange'));
    await flushPromises();
    expect(sourceRequests()).toBe(initialRequests + 2);
    expect(page.get('.radio-schedule-event h4').text()).toBe('Schedule from reopened tab');

    schedule = [{ ...schedule[0], title: 'Schedule after reconnect' }];
    window.dispatchEvent(new Event('online'));
    await flushPromises();
    expect(sourceRequests()).toBe(initialRequests + 4);
    expect(page.get('.radio-schedule-event h4').text()).toBe('Schedule after reconnect');

    page.unmount();
    wrapper = undefined;
    const requestsAfterUnmount = fetcher.mock.calls.length;
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('online'));
    await vi.advanceTimersByTimeAsync(60000);
    expect(fetcher.mock.calls).toHaveLength(requestsAfterUnmount);
  });

  it('moves the weekly dates forward when a refresh crosses midnight in Damascus', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-15T20:59:30.000Z'));
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    schedule = [
      { ...schedule[0], start: '2026-12-15T08:00:00+03:00', end: '2026-12-15T09:00:00+03:00' },
      { ...schedule[0], id: '2', title: 'Next day broadcast', start: '2026-12-16T08:00:00+03:00', end: '2026-12-16T09:00:00+03:00' },
    ];
    const page = await setup();
    await page.findAll('[role="tab"]')[1].trigger('click');
    await flushPromises();
    expect(page.findAll('.radio-schedule-table thead time').map(day => day.attributes('datetime'))).toEqual([
      '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20', '2026-12-21',
    ]);

    await vi.advanceTimersByTimeAsync(60000);
    await flushPromises();
    expect(page.findAll('.radio-schedule-table thead time').map(day => day.attributes('datetime'))).toEqual([
      '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20', '2026-12-21', '2026-12-22',
    ]);
    expect(page.get('.radio-schedule-table tbody td .radio-schedule-event h4').text()).toBe('Next day broadcast');
    const latestRequests = fetcher.mock.calls.filter(call => String(call[0]).includes('/api/radio/schedule')).slice(-7);
    expect(latestRequests.map(call => new URL(String(call[0])).searchParams.get('start'))).toEqual([
      '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20', '2026-12-21', '2026-12-22',
    ]);
  });

  it('shows a meaningful unavailable state when a widget fails', async () => {
    fetcher.mockImplementation(async (input: RequestInfo | URL) => {
      const url = input instanceof globalThis.Request ? input.url : String(input);
      if (url.includes('/api/radio/schedule')) throw new Error('offline');
      return new Response(JSON.stringify({ countries: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    });
    const page = await setup();
    await flushPromises();
    expect(page.get('.radio-schedule-message').text()).toContain('temporarily unavailable');
    expect(tracked).toHaveBeenCalledWith('radio_widget_error');
  });

  it('retries listener country loading once after a transient failure', async () => {
    let attempts = 0;
    fetcher.mockImplementation(async (input: RequestInfo | URL) => {
      const url = input instanceof globalThis.Request ? input.url : String(input);
      if (url.includes('/api/radio/countries')) {
        attempts++;
        if (attempts === 1) throw new Error('temporary');
        return new Response(JSON.stringify(countryData), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ status: true, nowplaying: 'Rayan FM', servername: 'Rayan FM', connections: 56, bitrate: '128', format: 'audio/aacp' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });
    const page = await setup();
    await flushPromises();
    await new Promise(resolve => setTimeout(resolve, 800));
    await flushPromises();
    expect(attempts).toBe(2);
    expect(page.get('.listener-countries-list li').text()).toContain('United Kingdom');
  });
});
