import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { defineComponent, nextTick, ref } from 'vue';
import InstagramAnalytics from '../src/analytics/InstagramAnalytics.vue';
import { instagramHref, parseInstagramConfiguration, parseInstagramReport, type InstagramAudience, type InstagramConfiguration, type InstagramMedia, type InstagramMetric, type InstagramMetricPeriod, type InstagramReport } from '../src/analytics/instagramReport';
import type { AnalyticsRange } from '../src/analytics/types';

const json = (value: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json', ...headers } });
const account = { id: '17841471030277687', username: 'rayanfm.90.2', name: 'Rayan FM 90.2', accountType: 'PROFESSIONAL' as const }, page = { id: '160133870515753' };
const configuration = (changes: Partial<InstagramConfiguration> = {}): InstagramConfiguration => ({ configured: true, pageId: page.id, accountId: account.id, graphVersion: 'v27.0', ...changes });
const metric = (value: number | null, source: string, period: InstagramMetricPeriod = 'requested_window', reason: string | null = null): InstagramMetric => ({ status: value !== null && reason === null ? 'available' : 'unavailable', value, source, reason, period, asOf: '2026-11-22T08:00:00+0000' });
const media = (productType: InstagramMedia['productType'] = 'REELS'): InstagramMedia => ({
  id: productType === 'STORY' ? '19000000000000002' : '19000000000000001', caption: productType === 'STORY' ? null : 'Rayan FM interview', type: 'VIDEO', productType,
  createdAt: '2026-11-21T12:00:00+0000', url: productType === 'STORY' ? null : 'https://www.instagram.com/reel/RayanFM/',
  metrics: { views: metric(120, 'views', 'lifetime'), reach: metric(80, 'reach', 'lifetime'), interactions: metric(10, 'total_interactions', 'lifetime'), likes: metric(6, 'likes', 'lifetime'), comments: metric(0, 'comments', 'lifetime'), saves: metric(1, 'saved', 'lifetime'), shares: metric(null, 'shares', 'lifetime', 'instagram_analytics_metric_unavailable') },
});
const audience = (source: string): InstagramAudience => ({ status: 'available', reason: null, source, period: 'lifetime', timeframe: 'this_month', breakdown: 'country', items: [{ label: 'JO', value: 100 }, { label: 'SY', value: 0 }] });
function report(range: AnalyticsRange = '28d', views = 1120): InstagramReport {
  const days = Number(range.slice(0, -1));
  const accountInsightsAvailable = days <= 30, reason = accountInsightsAvailable ? null : 'instagram_analytics_unsupported_range';
  const daily = Array.from({ length: days }, (_, index) => {
    const date = new Date(Date.UTC(2026, 10, 22) - (days - index) * 86400000).toISOString().slice(0, 10);
    return { date, endTime: `${date}T08:00:00+0000`, reach: 30 };
  });
  return {
    account, page, graphVersion: 'v27.0', range,
    period: { days, startDate: daily[0].date, endDate: '2026-11-21', timeZone: 'UTC', providerTimeZone: null },
    summary: { followers: metric(4500, 'followers_count', 'current'), views: metric(accountInsightsAvailable ? views : null, 'views', 'requested_window', reason), reach: metric(accountInsightsAvailable ? 80 : null, 'reach', 'requested_window', reason), accountsEngaged: metric(accountInsightsAvailable ? 15 : null, 'accounts_engaged', 'requested_window', reason), interactions: metric(accountInsightsAvailable ? 84 : null, 'total_interactions', 'requested_window', reason), profileViews: metric(null, 'profile_views', 'requested_window', 'read_metric_unverified') },
    daily: { status: accountInsightsAvailable ? 'available' : 'unavailable', reason, items: accountInsightsAvailable ? daily : [] },
    media: { status: 'available', reason: null, scope: 'bounded_owned_media_sample', metricPeriod: 'lifetime', limit: 5, hasMore: true, items: [media()] },
    stories: { status: 'available', reason: null, scope: 'current_stories_snapshot', metricPeriod: 'lifetime', limit: 5, hasMore: false, items: [media('STORY')] },
    audience: { followers: audience('follower_demographics'), reached: audience('reached_audience_demographics'), engaged: audience('engaged_audience_demographics') },
    monetization: { status: 'unavailable', reason: 'not_supported' },
    generatedAt: '2026-11-22T12:00:00.000Z', cache: { cached: true, expiresAt: '2026-11-22T12:15:00.000Z', refreshAvailableAt: '2020-01-01T00:00:00.000Z' },
  };
}
function deferred() {
  let resolve: (response: Response) => void = () => {};
  const promise = new Promise<Response>(done => { resolve = done; });
  return { promise, resolve };
}

describe('Instagram analytics', () => {
  let wrapper: VueWrapper | undefined;
  let fetcher: ReturnType<typeof vi.fn>;
  let statusReply: () => Promise<Response>, reportReply: (url: string) => Promise<Response>, hidden: boolean;
  const value = (key: string) => wrapper!.get(`[data-metric="${key}"] > p`).text();
  const calls = (path: string) => fetcher.mock.calls.filter(call => String(call[0]).startsWith(path));
  const reports = () => calls('/api/admin/analytics/instagram?');
  const periodButton = (label: string) => wrapper!.findAll('.ig-ranges button').find(button => button.text() === label)!;
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    vi.setSystemTime(new Date('2026-11-22T12:00:00.000Z')); hidden = false;
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => hidden ? 'hidden' : 'visible');
    statusReply = async () => json(configuration());
    reportReply = async url => json(report(new URL(url, 'https://admin.rayanfm.net').searchParams.get('range') as AnalyticsRange));
    fetcher = vi.fn((url: string) => url === '/api/admin/analytics/instagram/status' ? statusReply() : reportReply(url));
    vi.stubGlobal('fetch', fetcher);
  });
  afterEach(() => { wrapper?.unmount(); wrapper = undefined; vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
  async function open() { wrapper = mount(InstagramAnalytics); await flushPromises(); return wrapper; }
  async function advance(milliseconds: number) { await vi.advanceTimersByTimeAsync(milliseconds); await flushPromises(); }
  async function visibility(value: boolean) { hidden = value; document.dispatchEvent(new Event('visibilitychange')); await flushPromises(); }

  it('waits for protected configuration before requesting a real report, without claiming configuration proves authorization', async () => {
    const pending = deferred(); statusReply = () => pending.promise;
    wrapper = mount(InstagramAnalytics); await nextTick();
    expect(wrapper.element.tagName).toBe('MAIN'); expect(wrapper.get('h1').text()).toBe('Instagram analytics');
    expect(wrapper.findAll('.ig-metric > p').map(item => item.text())).toEqual(Array(6).fill('—'));
    expect(reports()).toHaveLength(0);
    pending.resolve(json(configuration())); await flushPromises();
    expect(value('followers')).toBe('4,500'); expect(value('views')).toBe('1,120'); expect(value('reach')).toBe('80');
    expect(wrapper.get('#ig-account-title').text()).toBe('@rayanfm.90.2');
    expect(wrapper.get('.ig-configuration-label').text()).toBe('Server settings ready');
    expect(wrapper.get('.ig-report-context').text()).toContain('Provider reporting timezone not verified');
    expect(fetcher.mock.calls.every(call => call[1].credentials === 'same-origin' && call[1].redirect === 'manual' && !call[1].method)).toBe(true);
  });

  it('offers setup Retry with no browser token input or credential storage', async () => {
    const storage = vi.spyOn(Storage.prototype, 'setItem');
    statusReply = async () => json(configuration({ configured: false, pageId: null, accountId: null, graphVersion: null }));
    const view = await open();
    expect(view.get('.ig-configuration-label').text()).toBe('Setup required'); expect(reports()).toHaveLength(0);
    expect(view.find('input').exists()).toBe(false); expect(view.find('textarea').exists()).toBe(false); expect(storage).not.toHaveBeenCalled();
    statusReply = async () => json(configuration());
    await view.get('.ig-setup-retry').trigger('click'); await flushPromises();
    expect(value('views')).toBe('1,120');
  });

  it('preserves real zero and unavailable values, never summing daily reach into deduplicated audience totals', async () => {
    const source = report(); source.summary.views = metric(0, 'views'); source.summary.followers = metric(0, 'followers_count', 'current');
    source.summary.accountsEngaged = { ...metric(null, 'accounts_engaged', 'requested_window', 'instagram_analytics_permission_denied'), value: 999 };
    reportReply = async () => json(source);
    const view = await open();
    expect(value('views')).toBe('0'); expect(value('followers')).toBe('0'); expect(value('accountsEngaged')).toBe('—'); expect(value('reach')).toBe('80');
    expect(view.get('[data-metric="reach"] .ig-metric-note').text()).toContain('Daily audience counts are not added');
    expect(view.get('[data-metric="followers"] .ig-metric-note').text()).toContain('independent of the selected dates');
    expect(view.find('[data-month]').exists()).toBe(false);
  });

  it('rejects incorrect metric periods rather than relabeling daily counts as current followers or whole-window audience', async () => {
    const source = report(); source.summary.followers = metric(999, 'followers_count', 'requested_window'); source.summary.reach = metric(999, 'reach', 'lifetime');
    reportReply = async () => json(source); const view = await open();
    expect(value('followers')).toBe('—'); expect(value('reach')).toBe('—'); expect(value('views')).toBe('1,120');
    expect(view.get('[data-metric="reach"] .ig-metric-note').text()).toContain('selected reporting period');
  });

  it('holds unverified profile views and unsupported monetary amounts unavailable even if extra numeric data is supplied', async () => {
    const source = report(); source.summary.profileViews = metric(1234, 'profile_views');
    reportReply = async () => json({ ...source, monetization: { status: 'available', value: 9999, currency: 'USD' } });
    const view = await open();
    expect(value('profileViews')).toBe('—'); expect(view.get('[data-metric="profileViews"] .ig-metric-note').text()).toContain('has not been verified');
    expect(view.get('.ig-monetization-note').text()).toContain('not provided'); expect(view.text()).not.toContain('9,999'); expect(view.text()).not.toContain('USD');
  });

  it('loads each selected request range and requests refresh only on an explicit refresh action', async () => {
    const view = await open();
    await periodButton('7 days').trigger('click'); await flushPromises(); expect(reports().at(-1)?.[0]).toBe('/api/admin/analytics/instagram?range=7d');
    await periodButton('90 days').trigger('click'); await flushPromises(); expect(reports().at(-1)?.[0]).toBe('/api/admin/analytics/instagram?range=90d');
    reportReply = async () => json({ ...report('90d'), cache: { ...report('90d').cache, cached: false, refreshAvailableAt: '2026-11-22T12:01:00.000Z' } });
    await view.get('.ig-refresh').trigger('click'); await flushPromises();
    expect(reports().at(-1)?.[0]).toBe('/api/admin/analytics/instagram?range=90d&refresh=1');
    expect(view.get('.ig-cooldown').text()).toContain('60s'); expect(view.get('.ig-refresh').attributes('disabled')).toBeDefined();
    expect(view.find('.ig-cached').exists()).toBe(false); await advance(60000); expect(view.get('.ig-refresh').attributes('disabled')).toBeUndefined();
    expect(reports()).toHaveLength(4);
  });

  it('explains the 90-day account limit separately from unsupported metrics while retaining independent measurements', async () => {
    const unsupportedMetric = report(); unsupportedMetric.summary.accountsEngaged = metric(null, 'accounts_engaged', 'requested_window', 'instagram_analytics_metric_unavailable');
    reportReply = async url => json(url.includes('range=90d') ? report('90d') : unsupportedMetric);
    const view = await open();
    expect(view.get('[data-metric="accountsEngaged"] .ig-metric-note').text()).toContain('account, content type or current API version');
    await periodButton('90 days').trigger('click'); await flushPromises();
    expect(view.get('.ig-report-context').text()).toContain('90-day request window');
    for (const key of ['views', 'reach', 'accountsEngaged', 'interactions']) {
      expect(value(key)).toBe('—');
      expect(view.get(`[data-metric="${key}"] .ig-metric-note`).text()).toContain('Meta limits account Insights to 30 days per request');
      expect(view.get(`[data-metric="${key}"] .ig-metric-note`).text()).toContain('Choose 7 or 28 days');
    }
    expect(view.get('.ig-trends .ig-section-note').text()).toContain('Meta limits account Insights to 30 days per request');
    expect(view.find('svg[role="img"]').exists()).toBe(false);
    expect(value('followers')).toBe('4,500');
    expect(view.get('[data-content="media"] tbody').text()).toContain('120');
    expect(view.get('[data-content="stories"] tbody').text()).toContain('80');
    expect(view.get('[data-audience="followers"] .ig-panel-heading p').text()).toContain('Last 30 days (Meta audience timeframe)');
    expect(view.get('[data-audience="followers"] tbody').text()).toContain('100');
    expect(view.find('.ig-error').exists()).toBe(false);
    expect(view.emitted('auth-required')).toBeUndefined();
  });

  it('aborts old range requests and ignores data arriving after a newer range succeeded', async () => {
    const view = await open(), seven = deferred(), ninety = deferred();
    reportReply = url => url.includes('range=7d') ? seven.promise : ninety.promise;
    await periodButton('7 days').trigger('click'); const signal = reports().at(-1)?.[1].signal as AbortSignal;
    await periodButton('90 days').trigger('click'); expect(signal.aborted).toBe(true);
    ninety.resolve(json(report('90d', 90))); await flushPromises(); seven.resolve(json(report('7d', 7))); await flushPromises();
    expect(value('views')).toBe('—'); expect(view.get('.ig-report-context').text()).toContain('90-day request window'); expect(view.find('.ig-error').exists()).toBe(false);
  });

  it('retains the last successful report and its own dates when a newer range fails', async () => {
    const view = await open(); reportReply = async () => json({ error: 'instagram_analytics_unavailable' }, 502);
    await periodButton('90 days').trigger('click'); await flushPromises();
    expect(value('views')).toBe('1,120'); expect(view.get('.ig-stale').text()).toContain('last successful report: 28-day request window');
    expect(view.get('.ig-stale').text()).toContain('selected 90-day request window'); expect(view.get('.ig-report-context').text()).toContain('28-day request window');
    expect(view.get('.ig-stale time').attributes('datetime')).toBe(report().generatedAt);
  });

  it.each([['instagram_analytics_reconnect_required', 401], ['instagram_analytics_permission_denied', 403], ['instagram_analytics_account_mismatch', 403]])('keeps Meta authorization error %s distinct from the manager sign-in', async (code, status) => {
    reportReply = async () => json({ error: code }, status as number); const view = await open();
    expect(view.get('.ig-error').text()).toContain('Instagram access needs attention'); expect(view.find('a[href="/api/admin/login"]').exists()).toBe(false); expect(view.emitted('auth-required')).toBeUndefined();
  });

  it('offers Google verification for an expired manager session and never requests a provider report', async () => {
    statusReply = async () => json({ error: 'sign_in_required' }, 401); const view = await open();
    expect(view.get('a[href="/api/admin/login"]').text()).toBe('Continue with Google'); expect(view.emitted('auth-required')).toHaveLength(1); expect(reports()).toHaveLength(0);
  });

  it('honors bounded Retry-After while retaining the last successful data', async () => {
    const view = await open(); reportReply = async () => json({ error: 'instagram_analytics_rate_limited' }, 429, { 'Retry-After': '60' });
    await view.get('.ig-refresh').trigger('click'); await flushPromises();
    expect(view.get('.ig-cooldown').text()).toContain('60s'); expect(view.get('.ig-error').text()).toContain('temporarily limited'); expect(value('views')).toBe('1,120');
    await advance(60000); expect(reports()).toHaveLength(2);
  });

  it('rejects reports for a different linked account or Page before displaying measurements', async () => {
    reportReply = async () => json({ ...report(), account: { ...account, id: '17841471030277688' } }); const view = await open();
    expect(view.get('.ig-error').text()).toContain('Instagram access needs attention'); expect(value('views')).toBe('—');
    reportReply = async () => json({ ...report(), page: { id: '160133870515754' } });
    await view.get('.ig-error button').trigger('click'); await flushPromises(); expect(value('views')).toBe('—');
  });

  it('preserves original daily end timestamps and leaves chart gaps for missing dates or values', async () => {
    const source = report(); source.daily.items = [{ date: '2026-11-17', endTime: '2026-11-17T00:00:00-0800', reach: 0 }, { date: '2026-11-18', endTime: '2026-11-18T00:00:00-0800', reach: null }, { date: '2026-11-21', endTime: '2026-11-21T00:00:00-0800', reach: 8 }];
    reportReply = async () => json(source); const view = await open();
    expect(view.findAll('.ig-chart-point')).toHaveLength(2); expect(view.findAll('.ig-chart-line')).toHaveLength(2);
    expect(view.get('.ig-daily-details time').attributes('datetime')).toBe('2026-11-17T00:00:00-0800'); expect(view.get('.ig-daily-details time').attributes('title')).toBe('Nov 17, 2026, 11:00 AM GMT+3');
    expect(view.get('.ig-daily-details thead').text()).toContain('End time (As-Suwayda)');
    expect(view.get('.ig-chart svg title').text()).toContain('Accounts reached'); expect(value('reach')).toBe('80');
  });

  it('labels published media lifetime measurements separately from the current Story snapshot', async () => {
    const view = await open(), content = view.get('[data-content="media"]'), stories = view.get('[data-content="stories"]');
    expect(content.get('.ig-panel-heading p').text()).toContain('lifetime readings'); expect(content.get('tbody th').text()).toContain('Reel');
    expect(content.get('tbody').findAll('td').map(item => item.text())).toEqual([expect.any(String), '120', '80', '10', '6', '0', '1', '—']);
    expect(content.get('.ig-content-note').text()).toContain('outside this returned sample'); expect(stories.get('.ig-panel-heading p').text()).toContain('not a historical Stories archive');
    expect(stories.get('tbody th').text()).toContain('Story'); expect(stories.find('tbody a').exists()).toBe(false);
  });

  it('shows audience country distributions only in their explicit Meta timeframe and retains real zero', async () => {
    const source = report(); source.audience.reached = { ...source.audience.reached, status: 'unavailable', reason: 'no_data_or_privacy_threshold', items: [] }; source.audience.engaged.items = [];
    reportReply = async () => json(source); const view = await open();
    expect(view.get('.ig-audience-note').text()).toContain('separate from the selected report dates'); expect(view.get('.ig-audience-note').text()).toContain('not a complete follower total'); expect(view.get('[data-audience="followers"] .ig-panel-heading p').text()).toContain('Last 30 days (Meta audience timeframe)');
    expect(view.get('[data-audience="followers"] tbody').findAll('td').map(item => item.text())).toEqual(['100', '0']);
    expect(view.get('[data-audience="reached"] .ig-section-note').text()).toContain('thresholds may apply'); expect(view.get('[data-audience="engaged"] .ig-table-empty').text()).toContain('No country rows');
    expect(value('followers')).toBe('4,500');
  });

  it('keeps unsupported sections distinct from valid empty media and Story samples', async () => {
    const source = report(); source.media = { ...source.media, status: 'unavailable', reason: 'instagram_analytics_permission_denied', items: [] }; source.stories.items = []; source.daily = { status: 'unavailable', reason: 'no_data', items: [] };
    reportReply = async () => json(source); const view = await open();
    expect(view.get('[data-content="media"] .ig-section-note').text()).toContain('does not have permission'); expect(view.get('[data-content="stories"] .ig-table-empty').text()).toContain('not a historical Story count');
    expect(view.get('.ig-trends .ig-section-note').text()).toContain('did not return'); expect(view.find('svg[role="img"]').exists()).toBe(false); expect(value('followers')).toBe('4,500');
  });

  it('sanitizes public Instagram permalinks, escapes captions, and omits extra credentials or private fields', async () => {
    const source = report(); source.media.items[0].url = 'https://www.instagram.com/reel/RayanFM/?access_token=secret-test-only&email=private-test-only#token'; source.media.items[0].caption = '<script>unsafe</script>';
    reportReply = async () => json({ ...source, access_token: 'secret-test-only', managerEmail: 'private-test-only' }); const view = await open();
    expect(view.get('[data-content="media"] tbody a').attributes('href')).toBe('https://www.instagram.com/reel/RayanFM/'); expect(view.get('[data-content="media"] tbody').text()).toContain('<script>unsafe</script>');
    expect(view.find('[data-content="media"] script').exists()).toBe(false); expect(view.html()).not.toContain('secret-test-only'); expect(view.html()).not.toContain('private-test-only');
    for (const url of ['https://www.instagram.com.attacker.test/reel/', 'http://instagram.com/reel/', 'https://owner:secret@instagram.com/reel/', 'javascript:alert(1)']) expect(instagramHref(url)).toBeNull();
  });

  it('rejects impossible dates, duplicate buckets, malformed media scope and mismatched audience timeframe', async () => {
    const source = report();
    expect(() => parseInstagramReport(report('7d'), '28d')).toThrow('instagram_analytics_invalid_response');
    expect(() => parseInstagramReport({ ...source, period: { ...source.period, endDate: '2026-02-31' } }, '28d')).toThrow('instagram_analytics_invalid_response');
    expect(() => parseInstagramReport({ ...source, daily: { ...source.daily, items: [source.daily.items[0], source.daily.items[0]] } }, '28d')).toThrow('instagram_analytics_invalid_response');
    expect(() => parseInstagramReport({ ...source, daily: { ...source.daily, items: [{ ...source.daily.items[0], endTime: '2026-02-31T08:00:00+0000' }] } }, '28d')).toThrow('instagram_analytics_invalid_response');
    expect(() => parseInstagramReport({ ...source, stories: { ...source.stories, scope: 'bounded_owned_media_sample' } }, '28d')).toThrow('instagram_analytics_invalid_response');
    expect(() => parseInstagramReport({ ...source, audience: { ...source.audience, followers: { ...source.audience.followers, timeframe: 'last_year' } } }, '28d')).toThrow('instagram_analytics_invalid_response');
    expect(() => parseInstagramConfiguration({ configured: true, pageId: page.id, accountId: null, graphVersion: 'v27.0' })).toThrow('instagram_analytics_invalid_response');
  });

  it('defers work while hidden and marks preserved data stale until a resumed report succeeds', async () => {
    hidden = true; wrapper = mount(InstagramAnalytics); await flushPromises(); expect(fetcher).not.toHaveBeenCalled();
    await visibility(false); expect(value('views')).toBe('1,120'); await visibility(true); await advance(120000); expect(reports()).toHaveLength(1);
    const pending = deferred(); reportReply = () => pending.promise; await visibility(false); expect(wrapper.get('.ig-stale').text()).toContain('last successful report');
    pending.resolve(json(report('28d', 42))); await flushPromises(); expect(value('views')).toBe('42'); expect(wrapper.find('.ig-stale').exists()).toBe(false);
  });

  it('avoids duplicate KeepAlive initialization and ignores deactivated late responses', async () => {
    const pending = deferred(); reportReply = () => pending.promise; const visible = ref(true);
    const host = defineComponent({ components: { InstagramAnalytics }, setup: () => ({ visible }), template: '<KeepAlive><InstagramAnalytics v-if="visible" /></KeepAlive>' });
    wrapper = mount(host); await flushPromises(); expect(calls('/api/admin/analytics/instagram/status')).toHaveLength(1); expect(reports()).toHaveLength(1);
    const signal = reports()[0][1].signal as AbortSignal; visible.value = false; await nextTick(); await advance(120000); expect(signal.aborted).toBe(true); expect(reports()).toHaveLength(1);
    reportReply = async () => json(report('28d', 42)); visible.value = true; await nextTick(); await flushPromises(); pending.resolve(json(report('28d', 999))); await flushPromises();
    expect(value('views')).toBe('42'); expect(wrapper.findComponent(InstagramAnalytics).emitted('loaded')).toHaveLength(1);
  });

  it('aborts pending work and clears clocks and observers on unmount', async () => {
    const pending = deferred(); reportReply = () => pending.promise; const view = await open(); const signal = reports()[0][1].signal as AbortSignal;
    view.unmount(); wrapper = undefined; expect(signal.aborted).toBe(true); const requestCount = fetcher.mock.calls.length;
    pending.resolve(json(report())); await advance(120000); expect(fetcher).toHaveBeenCalledTimes(requestCount); expect(view.emitted('loaded')).toBeUndefined(); expect(vi.getTimerCount()).toBe(0);
  });
});
