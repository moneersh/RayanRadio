import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { defineComponent, nextTick, ref } from 'vue';
import WebsiteAnalytics from '../src/analytics/WebsiteAnalytics.vue';
import { parseReport } from '../src/analytics/report';
import type { AnalyticsRange } from '../src/analytics/types';

const json = (value: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json', ...headers } });
function report(range: AnalyticsRange = '28d', users = 20) {
  const days = Number(range.slice(0, -1));
  return {
    propertyId: '565274094', scope: { streamId: '16381416016' }, range,
    period: { days, startDate: new Date(Date.UTC(2026, 10, 20) - days * 86400000).toISOString().slice(0, 10), endDate: '2026-11-19', timeZone: 'Asia/Damascus' },
    summary: { activeUsers: users, totalUsers: users + 2, screenPageViews: users * 3, sessions: users + 5, newUsers: users - 1, engagementRate: 0.625, averageSessionDuration: 84 },
    daily: [
      { date: '2026-11-17', activeUsers: 4, screenPageViews: 10, sessions: 5 },
      { date: '2026-11-18', activeUsers: 8, screenPageViews: 15, sessions: 9 },
      { date: '2026-11-19', activeUsers: 6, screenPageViews: 12, sessions: 7 },
    ],
    pages: [
      { pagePath: '/en/about/', screenPageViews: 12, activeUsers: 8, averageSessionDuration: 52 },
      { pagePath: '/about/chairman-message/', screenPageViews: 7, activeUsers: 5, averageSessionDuration: 90 },
    ],
    countries: [{ country: 'Syria', activeUsers: users }],
    channels: [{ channel: 'Organic Search', sessions: 8 }],
    sources: [{ sourceMedium: 'youtube.com / referral', sessions: 8 }],
    events: [
      { eventName: 'rayan_content_scroll', eventCount: 10 },
      { eventName: 'share', eventCount: 3 },
      { eventName: 'copy_link', eventCount: 2 },
      { eventName: 'copy_message', eventCount: 4 },
    ],
    languages: [
      { pagePath: '/about/chairman-message/', language: 'ar', screenPageViews: 5 },
      { pagePath: '/en/about/chairman-message/', language: 'en', screenPageViews: 2 },
    ],
    generatedAt: '2026-11-20T10:00:00.000Z',
    cache: { cached: true, expiresAt: '2026-11-20T10:05:00.000Z', refreshAvailableAt: '2020-01-01T00:00:00.000Z' },
    dataQuality: { subjectToThresholding: false, dataLossFromOtherRow: false, sampling: [], currencyCode: null },
  };
}

function deferred() {
  let resolve: (response: Response) => void = () => {};
  const promise = new Promise<Response>(done => { resolve = done; });
  return { promise, resolve };
}

describe('website analytics reporting', () => {
  let wrapper: VueWrapper | undefined;
  let fetcher: ReturnType<typeof vi.fn>;
  const metric = (key: string) => wrapper!.get(`[data-metric="${key}"] > p`).text();

  beforeEach(() => {
    fetcher = vi.fn(async () => json(report()));
    vi.stubGlobal('fetch', fetcher);
  });
  afterEach(() => {
    wrapper?.unmount();
    wrapper = undefined;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });
  async function open() { wrapper = mount(WebsiteAnalytics); await flushPromises(); return wrapper; }
  const periodButton = (label: string) => wrapper!.findAll('.wa-ranges button').find(button => button.text() === label)!;

  it('shows honest Google tool status and fixed setup links only to the station owner', async () => {
    const pending = deferred(); fetcher.mockReturnValueOnce(pending.promise);
    wrapper = mount(WebsiteAnalytics, { props: { session: { email: 'rayanfm90.2@gmail.com', csrfToken: 'owner-csrf' } } });
    expect(wrapper.get('.google-analytics-status').text()).toContain('not been checked yet');
    await nextTick();
    expect(wrapper.get('.google-analytics-status').text()).toContain('Checking website reporting');
    expect(wrapper.get('.google-search-status').text()).toContain('ownership has not been checked');
    const analyticsLink = wrapper.get('.google-tools-analytics-link'), searchLink = wrapper.get('.google-tools-search-link');
    expect(analyticsLink.attributes('href')).toBe('https://analytics.google.com/analytics/web/#/p565274094');
    expect(searchLink.attributes('href')).toBe('https://search.google.com/search-console?resource_id=https%3A%2F%2Frayanfm.net%2F');
    expect(searchLink.text()).toBe('Open Search Console to check ownership');
    for (const link of [analyticsLink, searchLink]) expect(link.attributes('rel')).toBe('noopener noreferrer');

    pending.resolve(json(report())); await flushPromises();

    expect(wrapper.get('.google-analytics-status').text()).toContain('report has been received');
    expect(wrapper.get('.google-tools time').attributes('datetime')).toBe(report().generatedAt);
    expect(wrapper.get('.google-search-status').text()).toContain('does not confirm the account’s current access');
    expect(wrapper.get('.google-tools-glossary').text()).toContain('Visits (sessions)');
    expect(wrapper.get('.google-tools-glossary').text()).toContain('Search clicks and impressions');
    expect(wrapper.get('.google-owner-checklist').text()).toContain('Meta still needs to complete');
    expect(fetcher.mock.calls.map(call => call[0])).toEqual(['/api/admin/analytics/website?range=28d']);
    expect(wrapper.find('.google-tools script').exists()).toBe(false);
  });

  it('keeps setup links and the owner checklist out of an authorized viewer’s report', async () => {
    wrapper = mount(WebsiteAnalytics, { props: { session: { email: 'viewer@example.test', csrfToken: 'viewer-csrf', cmsAccess: false, newsroomRole: 'broadcaster', newsroomPermissions: ['newsroom.access', 'newsroom.analytics.website.read'] } } });
    await flushPromises();
    expect(metric('activeUsers')).toBe('20');
    expect(wrapper.find('.google-tools-analytics-link').exists()).toBe(false);
    expect(wrapper.find('.google-tools-search-link').exists()).toBe(false);
    expect(wrapper.find('.google-owner-checklist').exists()).toBe(false);
    expect(wrapper.get('.google-tools-glossary').text()).toContain('Page views');
  });

  it('does not report a working Google connection when the first report fails', async () => {
    fetcher.mockResolvedValueOnce(json({ error: 'analytics_not_configured' }, 503));
    const view = await open();
    expect(view.get('.google-analytics-status').text()).toContain('report has not been received');
    expect(view.find('.google-tools time').exists()).toBe(false);
    expect(view.get('.google-search-status').text()).toContain('ownership has not been checked');
  });

  it('shows generated timestamps in As-Suwayda while retaining provider reporting dates', async () => {
    fetcher.mockResolvedValueOnce(json({ ...report(), generatedAt: '2026-12-31T22:30:00.000Z' }));
    const view = await open();
    expect(view.get('.wa-report-meta').text()).toContain('Jan 1, 2027, 1:30 AM GMT+3');
    expect(view.get('.wa-report-context').text()).toContain('Nov 19, 2026');
  });

  it('shows unavailable placeholders during loading and renders only returned report values', async () => {
    const pending = deferred();
    fetcher.mockReturnValueOnce(pending.promise);
    wrapper = mount(WebsiteAnalytics);
    expect(wrapper.element.tagName).toBe('MAIN');
    expect(wrapper.get('h1').attributes('id')).toBe('website-analytics-title');
    expect(wrapper.findAll('.wa-metric > p').map(item => item.text())).toEqual(Array(7).fill('—'));
    expect(wrapper.find('.wa-empty-notice').exists()).toBe(false);
    expect(fetcher.mock.calls[0][0]).toBe('/api/admin/analytics/website?range=28d');
    expect(fetcher.mock.calls[0][1]).toMatchObject({ credentials: 'same-origin', redirect: 'manual' });
    pending.resolve(json(report()));
    await flushPromises();
    expect(metric('activeUsers')).toBe('20');
    expect(metric('engagementRate')).toBe('62.5%');
    expect(metric('averageSessionDuration')).toBe('1m 24s');
    expect(wrapper.get('.wa-report-meta').text()).toContain('As-Suwayda');
    expect(wrapper.get('.wa-report-meta').text()).toContain('565274094');
    expect(wrapper.get('a[href="https://rayanfm.net/en/about/"]').text()).toBe('/en/about/');
    expect(wrapper.get('.wa-sources').text()).toContain('youtube.com / referral');
    expect(wrapper.get('.wa-freshness').text()).toContain('completed days');
    expect(wrapper.get('.wa-chairman').text()).toContain("Chairman's Message — Performance");
    expect(wrapper.get('.wa-chairman').text()).toContain('7');
    expect(wrapper.get('.wa-chairman').text()).toContain('1m 30s');
    expect(wrapper.get('.wa-chairman').text()).toContain('9');
  });

  it('requests each completed-day filter and replaces the displayed report with its returned range', async () => {
    fetcher.mockImplementation(async (url: string) => {
      const range = new URL(url, 'https://admin.rayanfm.net').searchParams.get('range') as AnalyticsRange;
      return json(report(range, Number(range.slice(0, -1))));
    });
    const view = await open();
    await periodButton('7 days').trigger('click');
    await flushPromises();
    expect(fetcher.mock.calls.at(-1)?.[0]).toBe('/api/admin/analytics/website?range=7d');
    expect(metric('activeUsers')).toBe('7');
    expect(view.get('.wa-report-context > p').text()).toContain('7 completed days');
    await periodButton('90 days').trigger('click');
    await flushPromises();
    expect(metric('activeUsers')).toBe('90');
    expect(view.get('.wa-report-context > p').text()).toContain('90 completed days');
    expect(periodButton('90 days').attributes('aria-pressed')).toBe('true');
  });

  it('requests a fresh report only when manual refresh is selected', async () => {
    const view = await open();
    fetcher.mockResolvedValueOnce(json({ ...report('28d', 24), cache: { ...report().cache, cached: false } }));
    await view.get('.wa-refresh').trigger('click');
    await flushPromises();
    expect(fetcher.mock.calls.at(-1)?.[0]).toBe('/api/admin/analytics/website?range=28d&refresh=1');
    expect(metric('activeUsers')).toBe('24');
    expect(view.find('.wa-cached').exists()).toBe(false);
  });

  it('aborts earlier range requests and ignores late responses that arrive after the newest report', async () => {
    const view = await open();
    const seven = deferred(), ninety = deferred();
    fetcher.mockImplementation((url: string) => url.includes('range=7d') ? seven.promise : ninety.promise);
    await periodButton('7 days').trigger('click');
    const oldSignal = fetcher.mock.calls.at(-1)?.[1].signal as AbortSignal;
    await periodButton('90 days').trigger('click');
    expect(oldSignal.aborted).toBe(true);
    ninety.resolve(json(report('90d', 90)));
    await flushPromises();
    seven.resolve(json(report('7d', 7)));
    await flushPromises();
    expect(metric('activeUsers')).toBe('90');
    expect(view.get('.wa-report-context > p').text()).toContain('90 completed days');
    expect(view.find('.wa-error').exists()).toBe(false);
  });

  it('preserves the previous successful period with an explicit stale-range label after failure', async () => {
    const view = await open();
    fetcher.mockResolvedValueOnce(json({ error: 'analytics_unavailable' }, 502));
    await periodButton('90 days').trigger('click');
    await flushPromises();
    expect(metric('activeUsers')).toBe('20');
    expect(view.get('.wa-stale').text()).toContain('last successful report: 28 completed days');
    expect(view.get('.wa-stale').text()).toContain('selected 90 completed days report is unavailable');
    expect(view.get('.wa-report-context > p').text()).toContain('28 completed days');
    expect(view.get('.wa-error').text()).toContain('could not be loaded');
  });

  it('honors a server Retry-After cooldown while preserving the last successful figures', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(Date.UTC(2026, 10, 20, 12));
    const view = await open();
    fetcher.mockResolvedValueOnce(json({ error: 'analytics_refresh_limited' }, 429, { 'Retry-After': '60' }));
    await view.get('.wa-refresh').trigger('click');
    await flushPromises();
    expect(view.get('.wa-error').text()).toContain('Refresh is temporarily limited');
    expect(view.get('.wa-cooldown').text()).toContain('60s');
    expect(view.get('.wa-refresh').attributes('disabled')).toBeDefined();
    expect(metric('activeUsers')).toBe('20');
  });

  it('explains missing configuration without showing made-up zero activity', async () => {
    fetcher.mockResolvedValueOnce(json({ error: 'analytics_not_configured' }, 503));
    const view = await open();
    expect(view.get('.wa-error').text()).toContain('Google Analytics is not connected yet');
    expect(view.findAll('.wa-metric > p').every(item => item.text() === '—')).toBe(true);
    expect(view.find('.wa-empty-notice').exists()).toBe(false);
    expect(view.find('a[href="/api/admin/login"]').exists()).toBe(false);
  });

  it('keeps a GA4 permission error separate from the manager Google session', async () => {
    fetcher.mockResolvedValueOnce(json({ error: 'analytics_permission_denied' }, 403));
    const view = await open();
    expect(view.get('.wa-error').text()).toContain('Viewer access');
    expect(view.find('a[href="/api/admin/login"]').exists()).toBe(false);
    expect(view.emitted('auth-required')).toBeUndefined();
  });

  it('provides Google sign-in for an actual expired CMS session', async () => {
    fetcher.mockResolvedValueOnce(json({ error: 'sign_in_required' }, 401));
    const view = await open();
    expect(view.get('a[href="/api/admin/login"]').text()).toContain('Continue with Google');
    expect(view.emitted('auth-required')).toHaveLength(1);
    expect(view.findAll('.wa-metric > p').every(item => item.text() === '—')).toBe(true);
  });

  it('renders genuine returned zeros as zero, including rate and duration', async () => {
    const zero = report();
    zero.summary = { activeUsers: 0, totalUsers: 0, screenPageViews: 0, sessions: 0, newUsers: 0, engagementRate: 0, averageSessionDuration: 0 };
    zero.daily = []; zero.pages = []; zero.countries = []; zero.channels = []; zero.events = []; zero.sources = []; zero.languages = [];
    fetcher.mockResolvedValueOnce(json(zero));
    const view = await open();
    expect(metric('activeUsers')).toBe('0');
    expect(metric('engagementRate')).toBe('0%');
    expect(metric('averageSessionDuration')).toBe('0s');
    expect(view.get('.wa-empty-notice').text()).toContain('zero website activity');
  });

  it('keeps missing measurements unavailable and lets the user switch to another returned chart metric', async () => {
    const partial = { ...report(), summary: { activeUsers: null, sessions: 0 }, daily: [{ date: '2026-11-19', activeUsers: null, screenPageViews: 4, sessions: 0 }] };
    fetcher.mockResolvedValueOnce(json(partial));
    const view = await open();
    expect(metric('activeUsers')).toBe('—');
    expect(metric('sessions')).toBe('0');
    expect(metric('engagementRate')).toBe('—');
    expect(view.find('.wa-empty-notice').exists()).toBe(false);
    expect(view.find('svg[role="img"]').exists()).toBe(false);
    await view.get('input[value="screenPageViews"]').setValue(true);
    expect(view.get('svg[role="img"] title').text()).toContain('Page views by day');
    expect(view.get('.wa-daily-details').text()).toContain('4');
  });

  it('shows actual unknown property dates/timezone and Google reporting-quality notes', async () => {
    const source = report();
    fetcher.mockResolvedValueOnce(json({ ...source, period: { days: 28, startDate: null, endDate: null, timeZone: null }, dataQuality: { subjectToThresholding: true, dataLossFromOtherRow: true, sampling: [{ report: 'daily', samplesReadCount: 50, samplingSpaceSize: 100 }], currencyCode: null } }));
    const view = await open();
    expect(view.get('.wa-report-context > p').text()).toContain('Exact property dates unavailable');
    expect(view.get('.wa-report-meta').text()).toContain('Property timezone unavailable');
    expect(view.get('.wa-quality').text()).toContain('privacy thresholds');
    expect(view.get('.wa-quality').text()).toContain('50 of 100');
  });

  it('rejects a report for the wrong range instead of assigning its figures to the selected period', async () => {
    fetcher.mockResolvedValueOnce(json(report('7d', 7)));
    const view = await open();
    expect(view.get('.wa-error').text()).toContain('could not be loaded');
    expect(metric('activeUsers')).toBe('—');
    expect(view.emitted('loaded')).toBeUndefined();
  });

  it('rejects impossible calendar dates instead of normalizing them to a different reported day', () => {
    for (const invalid of ['2026-02-29', '2026-02-31', '2026-11-31']) {
      const source = report();
      expect(() => parseReport({ ...source, period: { ...source.period, endDate: invalid } }, '28d')).toThrow('analytics_invalid_response');
      expect(() => parseReport({ ...source, daily: [{ ...source.daily[0], date: invalid }] }, '28d')).toThrow('analytics_invalid_response');
    }
    const leapDay = { ...report(), period: { days: 28, startDate: '2024-02-02', endDate: '2024-02-29', timeZone: 'UTC' }, daily: [{ date: '2024-02-29', activeUsers: 1, screenPageViews: 2, sessions: 1 }] };
    expect(parseReport(leapDay, '28d').daily[0].date).toBe('2024-02-29');
  });

  it('reloads expired reports only while visible and updates on returning to the dashboard', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.UTC(2026, 10, 20, 10, 4, 59));
    let visibility = 'visible';
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility as DocumentVisibilityState);
    const view = await open();
    expect(fetcher).toHaveBeenCalledTimes(1);
    fetcher.mockResolvedValueOnce(json({ ...report('28d', 24), cache: { ...report().cache, expiresAt: '2026-11-20T10:20:00Z' } }));
    await vi.advanceTimersByTimeAsync(60000);
    await flushPromises();
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(fetcher.mock.calls.at(-1)?.[0]).toBe('/api/admin/analytics/website?range=28d');
    expect(metric('activeUsers')).toBe('24');
    visibility = 'hidden';
    await vi.advanceTimersByTimeAsync(20 * 60000);
    expect(fetcher).toHaveBeenCalledTimes(2);
    fetcher.mockResolvedValueOnce(json({ ...report('28d', 28), cache: { ...report().cache, expiresAt: '2026-11-20T10:40:00Z' } }));
    visibility = 'visible';
    document.dispatchEvent(new Event('visibilitychange'));
    await flushPromises();
    expect(fetcher).toHaveBeenCalledTimes(3);
    expect(metric('activeUsers')).toBe('28');
    view.unmount(); wrapper = undefined;
    await vi.advanceTimersByTimeAsync(30 * 60000);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  it('retains the last successful data and backs off after an automatic update fails', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.UTC(2026, 10, 20, 10, 4, 59));
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    const view = await open();
    fetcher.mockResolvedValueOnce(json({ error: 'analytics_rate_limited' }, 429, { 'Retry-After': '600' }));
    await vi.advanceTimersByTimeAsync(60000);
    await flushPromises();
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(metric('activeUsers')).toBe('20');
    expect(view.get('.wa-stale').text()).toContain('last successful report');
    await vi.advanceTimersByTimeAsync(5 * 60000);
    expect(fetcher).toHaveBeenCalledTimes(2);
    fetcher.mockResolvedValueOnce(json({ ...report('28d', 30), cache: { ...report().cache, expiresAt: '2026-11-20T10:40:00Z' } }));
    await vi.advanceTimersByTimeAsync(5 * 60000);
    await flushPromises();
    expect(fetcher).toHaveBeenCalledTimes(3);
    expect(metric('activeUsers')).toBe('30');
  });

  it('stops cached Website work when another CMS section opens and resumes safely when returning', async () => {
    vi.useFakeTimers(); vi.setSystemTime(Date.UTC(2026, 10, 20, 10, 4, 59));
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    const shown = ref(true);
    const Shell = defineComponent({ components: { WebsiteAnalytics }, setup: () => ({ shown }), template: '<KeepAlive><WebsiteAnalytics v-if="shown" /></KeepAlive>' });
    wrapper = mount(Shell); await flushPromises();
    expect(fetcher).toHaveBeenCalledOnce();
    const pending = deferred(); fetcher.mockReturnValueOnce(pending.promise);
    await vi.advanceTimersByTimeAsync(60000); await flushPromises();
    expect(fetcher).toHaveBeenCalledTimes(2);
    const signal = fetcher.mock.calls[1][1].signal as AbortSignal;

    shown.value = false; await nextTick();

    expect(signal.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    pending.resolve(json(report('28d', 99))); await flushPromises();
    await vi.advanceTimersByTimeAsync(30 * 60000);
    document.dispatchEvent(new Event('visibilitychange')); await flushPromises();
    expect(fetcher).toHaveBeenCalledTimes(2);
    fetcher.mockResolvedValueOnce(json({ ...report('28d', 28), cache: { ...report().cache, expiresAt: '2026-11-20T11:00:00Z' } }));

    shown.value = true; await nextTick(); await flushPromises();

    expect(fetcher).toHaveBeenCalledTimes(3);
    expect(metric('activeUsers')).toBe('28');
    expect(wrapper.text()).not.toContain('99');
    wrapper.unmount(); wrapper = undefined;
    expect(vi.getTimerCount()).toBe(0);
  });
});
