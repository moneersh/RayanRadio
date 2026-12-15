import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { createPinia } from 'pinia';
import { createI18n } from 'vue-i18n';
import { createMemoryHistory, createRouter } from 'vue-router';
import Live from '../../src/pages/Live.vue';
import { radioConfig } from '../../src/config/radio';
import { trackRadioEvent } from '../../src/utils/analytics';
import ar from '../../src/i18n/ar.json';
import en from '../../src/i18n/en.json';

vi.mock('../../src/composables/useSeo', () => ({ useSeo: vi.fn() }));
vi.mock('../../src/composables/useRandomBackground', () => ({
  useRandomBackground: () => ({ currentBackground: '' }),
}));
vi.mock('../../src/utils/analytics', () => ({ trackRadioEvent: vi.fn() }));

const tracked = vi.mocked(trackRadioEvent);
let wrapper: VueWrapper | undefined;
let fetcher: ReturnType<typeof vi.fn>;
let schedule: { id: string; title: string; start: string; end: string; type: string; recurrence: string }[];
const countryData = { countries: [{ country: 'United Kingdom', listeners: 17 }] };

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
  vi.unstubAllGlobals();
});

async function setup() {
  const i18n = createI18n({ legacy: false, locale: 'en', messages: { ar, en } });
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/live', component: Live },
      { path: '/programs', component: { template: '<div>Programs</div>' } },
      { path: '/en/programs', component: { template: '<div>Programs</div>' } },
    ],
  });
  await router.push('/live');
  await router.isReady();
  wrapper = mount(Live, {
    global: {
      plugins: [createPinia(), i18n, router],
    },
  });
  await flushPromises();
  return wrapper;
}

describe('Live Radio page', () => {
  it('uses native schedule and country components without duplicated program cards', async () => {
    const page = await setup();
    expect(page.find('.station-programs').exists()).toBe(false);
    expect(page.find('iframe').exists()).toBe(false);
    expect(page.find('.radio-schedule').exists()).toBe(true);
    expect(page.find('.listener-countries').exists()).toBe(true);
    expect(page.get('.radio-schedule-event h4').text()).toBe('Morning schedule');
    expect(page.get('.listener-countries-list li').text()).toContain('United Kingdom');
    expect(page.findComponent({ name: 'ShoutstreamStatus' }).exists()).toBe(true);
    expect(page.get('.live-status').text()).not.toContain('Ready');
  });

  it('switches schedule tabs and records schedule, country and direct-stream interactions', async () => {
    const page = await setup();
    const tabs = page.findAll('[role="tab"]');
    expect(tabs[0].attributes('aria-selected')).toBe('true');
    await tabs[1].trigger('click');
    await flushPromises();
    expect(tabs[1].attributes('aria-selected')).toBe('true');
    const scheduleCalls = fetcher.mock.calls.filter(call => String(call[0]).includes('/api/radio/schedule'));
    expect(scheduleCalls).toHaveLength(8);

    await page.get('.direct-stream-link').trigger('click');
    await page.get('.live-program-link').trigger('click');
    await flushPromises();
    expect(tracked).toHaveBeenCalledWith('radio_schedule_view');
    expect(tracked).toHaveBeenCalledWith('radio_country_stats_view');
    expect(tracked).toHaveBeenCalledWith('radio_schedule_tab_change');
    expect(tracked).toHaveBeenCalledWith('radio_direct_stream_open');
    expect(tracked).toHaveBeenCalledWith('radio_programs_click');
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

        it('renders This Week schedule as an accessible table', async () => {
          const page = await setup();
          await page.findAll('[role="tab"]')[1].trigger('click');
          await flushPromises();
          console.log('partial debug', scheduleCalls, fetcher.mock.calls.map(call => String(call[0])), page.text());
          expect(page.find('.radio-schedule-table').exists()).toBe(true);
          expect(page.get('.radio-schedule-table thead').text()).toContain('Day');
          expect(page.get('.radio-schedule-table thead').text()).toContain('Time');
          expect(page.get('.radio-schedule-table thead').text()).toContain('Program');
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
    expect(page.get('.radio-schedule-table tbody td:last-child').text()).toBe('Morning schedule');
    expect(scheduleCalls).toBe(8);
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
