import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { defineComponent, nextTick, ref } from 'vue';
import FacebookAnalytics from '../src/analytics/FacebookAnalytics.vue';
import FacebookConnection from '../src/analytics/FacebookConnection.vue';
import FacebookVideoEarnings from '../src/analytics/FacebookVideoEarnings.vue';
import * as facebookHelpers from '../src/analytics/facebookReport';
import { parseFacebookReport, parseFacebookVideoReport, type FacebookConfiguration, type FacebookConnection as Connection, type FacebookFinancialAccess, type FacebookMetric, type FacebookMetricPeriod, type FacebookReport, type FacebookVideoReport } from '../src/analytics/facebookReport';
import type { AnalyticsRange } from '../src/analytics/types';
import type { AdminSession } from '../src/types';

const json = (value: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json', ...headers } });
const page = { id: '1000123456789', name: 'Rayan FM — Facebook' };
const configuration = (changes: Partial<FacebookConfiguration> = {}): FacebookConfiguration => ({ configured: true, pageId: page.id, graphVersion: 'v27.0', ...changes });
const metric = (value: number | null, source: string, period: FacebookMetricPeriod = 'day_sum', reason: string | null = null): FacebookMetric => ({ status: value !== null && reason === null ? 'available' : 'unavailable', value, source, reason, period, asOf: '2026-11-19T08:00:00+0000' });
function report(range: AnalyticsRange = '28d', views?: number): FacebookReport {
  const days = Number(range.slice(0, -1));
  const daily = Array.from({ length: days }, (_, index) => {
    const date = new Date(Date.UTC(2026, 10, 20) - (days - index) * 86400000).toISOString().slice(0, 10);
    return { date, endTime: `${date}T08:00:00+0000`, views: 40, uniqueViewers: 20, engagement: 3 };
  });
  return {
    page, graphVersion: 'v27.0', range,
    period: { days, startDate: daily[0].date, endDate: '2026-11-19', timeZone: 'UTC', providerTimeZone: null },
    summary: {
      views: { ...metric(views ?? days * 40, 'page_media_view'), coverage: { expectedDays: days, observedDays: days, complete: true } },
      uniqueViewers: range === '90d' ? metric(null, 'page_total_media_view_unique', 'day_sum', 'unsupported_period') : metric(range === '7d' ? 90 : 120, 'page_total_media_view_unique', range === '7d' ? 'week' : 'days_28'),
      followers: { ...metric(4500, 'followers_count', 'current'), asOf: '2026-11-20T12:00:00.000Z' },
      engagement: { ...metric(days * 3, 'page_post_engagements'), coverage: { expectedDays: days, observedDays: days, complete: true } },
    },
    daily: { status: 'available', reason: null, items: daily },
    posts: { status: 'available', reason: null, metricPeriod: 'lifetime', scope: 'bounded_published_posts_sample', limit: 5, hasMore: true, items: [{ id: `${page.id}_1`, message: 'Rayan FM interview', createdAt: '2026-11-18T10:00:00.000Z', url: 'https://www.facebook.com/story.php?story_fbid=1&id=1000123456789', views: metric(120, 'post_media_view', 'lifetime'), engagement: metric(null, 'post_engagements', 'lifetime', 'unsupported_metric'), reactions: 0, comments: 1, shares: null }] },
    videos: { status: 'unavailable', reason: 'additional_permission_required' },
    reels: { status: 'unavailable', reason: 'read_endpoint_unverified' },
    revenue: {
      contentMonetizationEarnings: { ...metric(null, 'content_monetization_earnings', 'day_sum', 'unknown_currency_unit'), currency: null, unit: null },
      approximateEarnings: { ...metric(null, 'monetization_approximate_earnings', 'day_sum', 'unknown_currency_unit'), currency: null, unit: null },
    },
    generatedAt: '2026-11-20T12:00:00.000Z',
    cache: { cached: true, expiresAt: '2026-11-20T12:15:00.000Z', refreshAvailableAt: '2020-01-01T00:00:00.000Z' },
  };
}
function deferred() {
  let resolve: (response: Response) => void = () => {};
  const promise = new Promise<Response>(done => { resolve = done; });
  return { promise, resolve };
}

const ownerSession: AdminSession = { email: 'rayanfm90.2@gmail.com', csrfToken: 'owner-csrf-fixture', cmsAccess: true };
const viewerSession: AdminSession = { email: 'viewer@example.test', csrfToken: 'viewer-csrf-fixture', cmsAccess: false, newsroomRole: 'report-reader', newsroomPermissions: ['newsroom.access', 'newsroom.analytics.facebook.read'] };
const financialPolicy = (changes: Partial<FacebookFinancialAccess> = {}): FacebookFinancialAccess => ({ visibility: 'owner_only', canViewFinancials: true, canManage: true, ...changes });
const connectionStatus = (changes: Partial<Connection> = {}): Connection => ({ configured: true, connected: true, page, profileId: '100099999', scopes: ['pages_show_list', 'pages_read_engagement', 'read_insights'], videoInsights: true, connectedAt: '2026-11-19T12:00:00.000Z', expiresAt: '2027-01-19T12:00:00.000Z', source: 'oauth', ...changes });
function videoReport(range: AnalyticsRange = '28d', id = '123', hasMore = false): FacebookVideoReport {
  return { page, range, scope: 'published_video_sample', metricPeriod: 'lifetime', limit: 10, hasMore, nextCursor: hasMore ? 'signed_cursor_-a' : null,
    status: 'available', reason: null, generatedAt: '2026-11-20T12:00:00.000Z',
    items: [{ id, title: `Station video ${id}`, createdAt: '2026-11-18T10:00:00.000Z', url: `https://www.facebook.com/watch/?v=${id}&access_token=private-fixture`,
      views: metric(125, 'total_video_views', 'lifetime'), estimatedEarnings: { ...metric(12.34, 'total_video_ad_break_earnings', 'lifetime'), currency: 'USD', unit: 'major_currency' } }],
    cache: { cached: false, expiresAt: null, refreshAvailableAt: null }, financialAccess: financialPolicy(),
  };
}

describe('Facebook owner connection and financial visibility', () => {
  let view: VueWrapper | undefined;
  let fetcher: ReturnType<typeof vi.fn>;
  let savedPolicy: FacebookFinancialAccess;
  let status: Connection;
  beforeEach(() => {
    savedPolicy = financialPolicy(); status = connectionStatus();
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    fetcher = vi.fn(async (input: string, options: RequestInit = {}) => {
      if (input.endsWith('/access')) {
        if (options.method === 'PUT') savedPolicy = financialPolicy({ visibility: JSON.parse(String(options.body)).visibility });
        return json(savedPolicy);
      }
      if (input.endsWith('/status')) return json(status);
      if (input.endsWith('/connect')) return json({ authorizationUrl: 'https://www.facebook.com/v27.0/dialog/oauth?client_id=fixture&state=opaque' });
      if (options.method === 'DELETE') { status = connectionStatus({ connected: false, page: null, source: 'none' }); return json({ disconnected: true }); }
      return json({ error: 'not_found' }, 404);
    });
    vi.stubGlobal('fetch', fetcher);
  });
  afterEach(() => { view?.unmount(); view = undefined; vi.unstubAllGlobals(); vi.restoreAllMocks(); });
  async function open(session = ownerSession) { view = mount(FacebookConnection, { props: { session } }); await flushPromises(); return view; }

  it('connects only through the fixed Meta authorization endpoint with the owner CSRF token', async () => {
    const navigate = vi.spyOn(facebookHelpers, 'navigateToFacebook').mockImplementation(() => {});
    const storage = vi.spyOn(Storage.prototype, 'setItem');
    const current = await open();
    expect(current.text()).toContain('Pinned Meta profile: 100099999');
    expect(current.find('input[type="password"]').exists()).toBe(false);
    await current.get('.facebook-connect').trigger('click'); await flushPromises();
    const mutation = fetcher.mock.calls.find(call => String(call[0]).endsWith('/connect'))!;
    expect(mutation[1]).toMatchObject({ method: 'POST', body: '{}', credentials: 'same-origin', redirect: 'manual', headers: { 'X-CSRF-Token': ownerSession.csrfToken } });
    expect(navigate).toHaveBeenCalledWith('https://www.facebook.com/v27.0/dialog/oauth?client_id=fixture&state=opaque');
    expect(storage).not.toHaveBeenCalled();
    for (const url of ['http://www.facebook.com/v27.0/dialog/oauth', 'https://www.facebook.com.attacker.test/v27.0/dialog/oauth', 'https://user@www.facebook.com/v27.0/dialog/oauth', 'https://www.facebook.com/v27.0/dialog/oauth#token', 'https://www.facebook.com/other', '//www.facebook.com/v27.0/dialog/oauth']) expect(facebookHelpers.facebookAuthorizationDestination(url)).toBeNull();
  });

  it('saves both owner-controlled visibility choices without granting management to viewers', async () => {
    const current = await open();
    expect(current.get('#facebook-financial-visibility').element).toHaveProperty('value', 'owner_only');
    expect(current.findAll('option').map(option => option.text())).toEqual(['Only rayanfm90.2@gmail.com', 'Authorized newsroom viewers (read-only)']);
    for (const visibility of ['newsroom_viewers', 'owner_only']) {
      await current.get('select').setValue(visibility); await current.get('form').trigger('submit'); await flushPromises();
      expect(fetcher.mock.calls.filter(call => call[1]?.method === 'PUT').at(-1)?.[1]).toMatchObject({ body: JSON.stringify({ visibility }), headers: { 'X-CSRF-Token': ownerSession.csrfToken } });
      expect(current.get('[role="status"]').text()).toContain('Financial visibility saved');
    }
    expect(current.emitted('changed')).toHaveLength(2);
  });

  it('rejects an unsafe authorization redirect and leaves connection controls usable', async () => {
    const navigate = vi.spyOn(facebookHelpers, 'navigateToFacebook').mockImplementation(() => {});
    fetcher.mockImplementation(async (input: string) => input.endsWith('/access') ? json(savedPolicy)
      : input.endsWith('/status') ? json(status) : json({ authorizationUrl: 'https://www.facebook.com.attacker.test/v27.0/dialog/oauth' }));
    const current = await open();
    await current.get('.facebook-connect').trigger('click'); await flushPromises();
    expect(navigate).not.toHaveBeenCalled();
    expect(current.get('[role="alert"]').text()).toContain('could not be confirmed');
    expect(current.get('.facebook-connect').attributes('disabled')).toBeUndefined();
  });

  it('signals a visibility change from another session without emitting on the first status read', async () => {
    const current = await open(); expect(current.emitted('changed')).toBeUndefined();
    savedPolicy = financialPolicy({ visibility: 'newsroom_viewers' });
    await current.findAll('button').find(button => button.text() === 'Refresh connection status')!.trigger('click');
    await flushPromises();
    expect(current.emitted('changed')).toHaveLength(1);
    expect(current.get('select').element).toHaveProperty('value', 'newsroom_viewers');
    await current.findAll('button').find(button => button.text() === 'Refresh connection status')!.trigger('click');
    await flushPromises(); expect(current.emitted('changed')).toHaveLength(1);
  });

  it('disconnects reporting using the owner session and then reloads sanitized status', async () => {
    const current = await open();
    await current.get('.facebook-disconnect').trigger('click'); await flushPromises();
    const mutation = fetcher.mock.calls.find(call => call[1]?.method === 'DELETE')!;
    expect(mutation[0]).toBe('/api/admin/oauth/facebook/connection');
    expect(mutation[1]).toMatchObject({ headers: { 'X-CSRF-Token': ownerSession.csrfToken } });
    expect(current.emitted('changed')).toHaveLength(1);
    expect(current.find('.facebook-disconnect').exists()).toBe(false);
    expect(current.get('.facebook-connection-state').text()).toContain('Not connected');
  });

  it('shows read-only policy to a viewer without loading connection details or exposing payout links', async () => {
    savedPolicy = financialPolicy({ canViewFinancials: false, canManage: false });
    const current = await open(viewerSession);
    expect(fetcher.mock.calls.map(call => call[0])).toEqual(['/api/admin/analytics/facebook/access']);
    expect(current.text()).toContain('Earnings are visible only to the owner');
    expect(current.find('select').exists()).toBe(false);
    expect(current.find('form').exists()).toBe(false);
    expect(current.find('.facebook-connect').exists()).toBe(false);
    expect(current.find('a[href="https://business.facebook.com/"]').exists()).toBe(false);
  });

  it('provides safe external Meta destinations and no bank details form', async () => {
    const current = await open();
    const payout = current.get('a[href="https://business.facebook.com/"]');
    expect(payout.text()).toBe('Manage payouts in Meta');
    expect(payout.attributes('rel')).toBe('noopener noreferrer');
    expect(current.text()).toContain('authorized financial administrator');
    expect(current.find('input').exists()).toBe(false);
  });

  it('clears already-displayed Page and video earnings after owner disconnection', async () => {
    fetcher.mockImplementation(async (input: string, options: RequestInit = {}) => {
      if (options.method === 'DELETE') { status = connectionStatus({ connected: false, source: 'none', page: null }); return json({ disconnected: true }); }
      if (input.endsWith('/access')) return json(savedPolicy);
      if (input === '/api/admin/oauth/facebook/status') return json(status);
      if (input === '/api/admin/analytics/facebook/status') return json(configuration({ configured: status.connected, pageId: status.connected ? page.id : null }));
      if (input.includes('/videos?')) return json(videoReport());
      return json(report());
    });
    view = mount(FacebookAnalytics, { props: { session: ownerSession } }); await flushPromises();
    expect(view.get('[data-metric="views"] > p').text()).toBe('1,120');
    expect(view.get('.facebook-video-money').text()).toBe('USD 12.34');

    await view.get('.facebook-disconnect').trigger('click'); await flushPromises();

    expect(view.get('[data-metric="views"] > p').text()).toBe('—');
    expect(view.find('.facebook-video-money').exists()).toBe(false);
    expect(view.find('.fb-report-context').exists()).toBe(false);
    expect(view.find('.facebook-disconnect').exists()).toBe(false);
  });
});

describe('Facebook per-video lifetime estimates', () => {
  let view: VueWrapper | undefined;
  let fetcher: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    fetcher = vi.fn(async () => json(videoReport())); vi.stubGlobal('fetch', fetcher);
  });
  afterEach(() => { view?.unmount(); view = undefined; vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
  async function open() { view = mount(FacebookVideoEarnings, { props: { range: '28d', pageId: page.id } }); await flushPromises(); return view; }

  it('shows provider USD estimates separately from dates and paginates the bounded sample', async () => {
    fetcher.mockImplementation(async (input: string) => json(videoReport('28d', input.includes('cursor=') ? '456' : '123', !input.includes('cursor='))));
    const current = await open();
    expect(current.get('.facebook-video-money').text()).toBe('USD 12.34');
    expect(current.get('tbody a').attributes('href')).toBe('https://www.facebook.com/watch/?v=123');
    expect(current.html()).not.toContain('private-fixture');
    expect(current.text()).toContain('not earnings for those dates');
    expect(current.text()).toContain('not confirmed payouts or profit');
    expect(current.get('thead').text()).toContain('Estimated ad-break earnings (USD)');
    await current.get('.facebook-video-more').trigger('click'); await flushPromises();
    const query = new URL(String(fetcher.mock.calls.at(-1)?.[0]), 'https://admin.rayanfm.net').searchParams;
    expect(query.get('cursor')).toBe('signed_cursor_-a'); expect(query.has('refresh')).toBe(false);
    expect(current.findAll('tbody tr')).toHaveLength(2); expect(current.find('.facebook-video-more').exists()).toBe(false);
  });

  it('refreshes the first video page automatically without forcing the provider cache', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    vi.setSystemTime(new Date('2026-11-20T12:00:00.000Z'));
    await open();
    expect(fetcher).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(899999); await flushPromises();
    expect(fetcher).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1); await flushPromises();
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(fetcher.mock.calls.at(-1)?.[0]).toBe('/api/admin/analytics/facebook/videos?range=28d');
    view!.unmount(); view = undefined;
    await vi.advanceTimersByTimeAsync(900000);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('preserves zero and withholds wrong source, currency or monetary units', () => {
    const source = videoReport(); source.items[0].estimatedEarnings.value = 0;
    expect(parseFacebookVideoReport(source, '28d').items[0].estimatedEarnings.value).toBe(0);
    for (const changes of [{ currency: 'EUR' }, { unit: 'minor_currency' }, { source: 'page_monetization_earnings' }, { period: 'day_sum' }]) {
      const value = parseFacebookVideoReport({ ...source, items: [{ ...source.items[0], estimatedEarnings: { ...source.items[0].estimatedEarnings, ...changes } }] }, '28d').items[0].estimatedEarnings;
      expect(value.value).toBeNull(); expect(value.status).toBe('unavailable');
    }
    expect(() => parseFacebookVideoReport({ ...source, range: '7d' }, '28d')).toThrow();
    expect(() => parseFacebookVideoReport({ ...source, items: [source.items[0], source.items[0]] }, '28d')).toThrow();
    for (const nextCursor of ['invalid.cursor', 'a'.repeat(2049), 'invalid%cursor']) {
      expect(() => parseFacebookVideoReport({ ...source, hasMore: true, nextCursor }, '28d')).toThrow();
    }
  });

  it('keeps restricted financial data unavailable while retaining video performance', async () => {
    const source = videoReport(); source.financialAccess = financialPolicy({ canViewFinancials: false, canManage: false });
    source.items[0].estimatedEarnings = { ...metric(null, 'total_video_ad_break_earnings', 'lifetime', 'financial_access_restricted'), currency: null, unit: null };
    fetcher.mockResolvedValue(json(source));
    const current = await open();
    expect(current.get('.facebook-video-restricted').text()).toContain('visible only to the owner');
    expect(current.get('.facebook-video-money').text()).toContain('—');
    expect(current.get('tbody').text()).toContain('125'); expect(current.text()).not.toContain('12.34');
  });

  it('redacts previously loaded video amounts if access is restricted before the next page arrives', async () => {
    fetcher.mockImplementation(async (input: string) => {
      const nextPage = input.includes('cursor='), source = videoReport('28d', nextPage ? '456' : '123', !nextPage);
      if (nextPage) {
        source.financialAccess = financialPolicy({ canViewFinancials: false, canManage: false });
        source.items[0].estimatedEarnings = { ...metric(null, 'total_video_ad_break_earnings', 'lifetime', 'financial_access_restricted'), currency: null, unit: null };
      }
      return json(source);
    });
    const current = await open(); expect(current.text()).toContain('12.34');
    await current.get('.facebook-video-more').trigger('click'); await flushPromises();
    expect(current.findAll('tbody tr')).toHaveLength(2);
    expect(current.text()).not.toContain('12.34');
    expect(current.findAll('.facebook-video-money').every(cell => cell.text().includes('visible only to the owner'))).toBe(true);
  });

  it('clears an old range, aborts its pending request and ignores late responses', async () => {
    const current = await open(), seven = deferred(), ninety = deferred();
    fetcher.mockImplementation((input: string) => input.includes('range=7d') ? seven.promise : ninety.promise);
    await current.setProps({ range: '7d' });
    const oldSignal = fetcher.mock.calls.at(-1)?.[1].signal as AbortSignal;
    expect(current.find('tbody').exists()).toBe(false);
    await current.setProps({ range: '90d' }); expect(oldSignal.aborted).toBe(true);
    ninety.resolve(json(videoReport('90d', '900'))); await flushPromises();
    seven.resolve(json(videoReport('7d', '700'))); await flushPromises();
    expect(current.get('tbody').text()).toContain('Station video 900');
    expect(current.text()).not.toContain('Station video 700');
  });

  it('defers video requests in a hidden tab and aborts the resumed request on unmount', async () => {
    const visible = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    const pending = deferred(); fetcher.mockReturnValue(pending.promise);
    const current = await open(); expect(fetcher).not.toHaveBeenCalled();
    visible.mockReturnValue('visible'); document.dispatchEvent(new Event('visibilitychange')); await nextTick();
    expect(fetcher).toHaveBeenCalledOnce();
    const signal = fetcher.mock.calls[0][1].signal as AbortSignal;
    current.unmount(); view = undefined; expect(signal.aborted).toBe(true);
    pending.resolve(json(videoReport())); await flushPromises();
  });
});

describe('Facebook Page analytics', () => {
  let wrapper: VueWrapper | undefined;
  let fetcher: ReturnType<typeof vi.fn>;
  let statusReply: () => Promise<Response>, reportReply: (url: string) => Promise<Response>;
  let hidden: boolean;
  const value = (key: string) => wrapper!.get(`[data-metric="${key}"] > p`).text();
  const calls = (path: string) => fetcher.mock.calls.filter(call => String(call[0]).startsWith(path));
  const reports = () => calls('/api/admin/analytics/facebook?');
  const periodButton = (label: string) => wrapper!.findAll('.fb-ranges button').find(button => button.text() === label)!;
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    vi.setSystemTime(new Date('2026-11-20T12:00:00.000Z'));
    hidden = false;
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => hidden ? 'hidden' : 'visible');
    statusReply = async () => json(configuration());
    reportReply = async url => json(report(new URL(url, 'https://admin.rayanfm.net').searchParams.get('range') as AnalyticsRange));
    fetcher = vi.fn((url: string) => url === '/api/admin/analytics/facebook/status' ? statusReply() : reportReply(url));
    vi.stubGlobal('fetch', fetcher);
  });
  afterEach(() => {
    wrapper?.unmount(); wrapper = undefined;
    vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks();
  });
  async function open() { wrapper = mount(FacebookAnalytics); await flushPromises(); return wrapper; }
  async function advance(milliseconds: number) { await vi.advanceTimersByTimeAsync(milliseconds); await flushPromises(); }
  async function visibility(value: boolean) { hidden = value; document.dispatchEvent(new Event('visibilitychange')); await flushPromises(); }

  it('waits for read-only server configuration and renders only the returned Page measurements', async () => {
    const pending = deferred(); statusReply = () => pending.promise;
    wrapper = mount(FacebookAnalytics); await nextTick();
    expect(wrapper.element.tagName).toBe('MAIN');
    expect(wrapper.get('h1').text()).toBe('Facebook analytics');
    expect(wrapper.findAll('.fb-summary .fb-metric > p').map(item => item.text())).toEqual(Array(4).fill('—'));
    expect(reports()).toHaveLength(0);
    pending.resolve(json(configuration())); await flushPromises();
    expect(value('views')).toBe('1,120'); expect(value('uniqueViewers')).toBe('120'); expect(value('followers')).toBe('4,500'); expect(value('engagement')).toBe('84');
    expect(wrapper.get('#fb-page-title').text()).toBe(page.name);
    expect(wrapper.get('.fb-configuration-label').text()).toBe('Server settings ready');
    expect(wrapper.get('.fb-report-context').text()).toContain('Provider reporting timezone not verified');
    expect(wrapper.get('[data-metric="uniqueViewers"] .fb-metric-note').text()).toContain('deduplicated 28-day audience');
    expect(wrapper.get('[data-metric="followers"] .fb-metric-note').text()).toContain('independent of the selected dates');
    expect(fetcher.mock.calls.every(call => call[1].credentials === 'same-origin' && call[1].redirect === 'manual' && !call[1].method)).toBe(true);
  });

  it('provides setup and Retry without a token field, storage, or a fake connected state', async () => {
    const storage = vi.spyOn(Storage.prototype, 'setItem');
    statusReply = async () => json(configuration({ configured: false, pageId: null, graphVersion: null }));
    const view = await open();
    expect(view.get('.fb-configuration-label').text()).toBe('Setup required');
    expect(view.get('.fb-connection-description').text()).toContain('secure Facebook Page setup');
    expect(view.find('.fb-setup-retry').exists()).toBe(true);
    expect(view.find('input:not([type="radio"])').exists()).toBe(false);
    expect(view.find('textarea').exists()).toBe(false);
    expect(reports()).toHaveLength(0);
    expect(storage).not.toHaveBeenCalled();
    statusReply = async () => json(configuration());
    await view.get('.fb-setup-retry').trigger('click'); await flushPromises();
    expect(reports()).toHaveLength(1);
    expect(value('views')).toBe('1,120');
  });

  it('retains genuine zero measurements but never shows a value marked unavailable', async () => {
    const source = report();
    source.summary.views = metric(0, 'page_media_view');
    source.summary.followers = metric(0, 'followers_count', 'current');
    source.summary.uniqueViewers = { ...metric(null, 'page_total_media_view_unique', 'days_28', 'unsupported_period'), value: 999 };
    source.summary.engagement = metric(null, 'page_post_engagements', 'day_sum', 'facebook_analytics_permission_denied');
    source.posts.items[0].views = metric(0, 'post_media_view', 'lifetime');
    reportReply = async () => json(source);
    const view = await open();
    expect(value('views')).toBe('0'); expect(value('followers')).toBe('0'); expect(value('uniqueViewers')).toBe('—'); expect(value('engagement')).toBe('—');
    expect(view.get('[data-metric="uniqueViewers"] .fb-metric-note').text()).toContain('does not provide');
    expect(view.get('[data-metric="engagement"] .fb-metric-note').text()).toContain('does not have permission');
    expect(view.find('a[href="/api/admin/login"]').exists()).toBe(false);
    expect(view.get('.fb-posts tbody tr').findAll('td').map(item => item.text())).toEqual([expect.any(String), '0', '—', '0', '1', '—']);
  });

  it('preserves incomplete-coverage status and does not sum daily unique viewers or follower snapshots', async () => {
    const source = report();
    source.summary.views = { ...metric(null, 'page_media_view', 'day_sum', 'incomplete_coverage'), coverage: { expectedDays: 28, observedDays: 2, complete: false } };
    source.daily.items = source.daily.items.slice(-2);
    reportReply = async () => json(source);
    const view = await open();
    expect(value('views')).toBe('—'); expect(value('uniqueViewers')).toBe('120'); expect(value('followers')).toBe('4,500');
    expect(view.get('[data-metric="views"] .fb-metric-coverage').text()).toContain('2 / 28');
    expect(view.get('[data-metric="views"] .fb-metric-note').text()).toContain('No complete-window total');
    expect(view.get('.fb-monthly-details').findAll('thead th').map(item => item.text())).toEqual(['Month', 'Reported buckets', 'Views', 'Engagement']);
    expect(view.get('.fb-semantics-note').text()).toContain('Neither is added across daily buckets');
  });

  it('does not relabel an additive follower count as current stock or summed daily audience as unique viewers', async () => {
    const source = report();
    source.summary.followers = metric(99, 'followers_count', 'day_sum');
    source.summary.uniqueViewers = metric(999, 'page_total_media_view_unique', 'day_sum');
    reportReply = async () => json(source);
    const view = await open();
    expect(value('followers')).toBe('—'); expect(value('uniqueViewers')).toBe('—');
    expect(view.get('[data-metric="followers"] .fb-metric-note').text()).toContain('does not provide this metric for the selected reporting period');
    expect(value('views')).toBe('1,120');
  });

  it('shows Meta weekly/28-day unique periods and makes unsupported 90-day audience unavailable', async () => {
    const view = await open();
    await periodButton('7 days').trigger('click'); await flushPromises();
    expect(reports().at(-1)?.[0]).toBe('/api/admin/analytics/facebook?range=7d');
    expect(value('uniqueViewers')).toBe('90');
    expect(view.get('[data-metric="uniqueViewers"] .fb-metric-note').text()).toContain('deduplicated weekly audience');
    expect(value('followers')).toBe('4,500');
    await periodButton('90 days').trigger('click'); await flushPromises();
    expect(value('uniqueViewers')).toBe('—');
    expect(value('followers')).toBe('4,500');
    expect(view.get('.fb-report-context').text()).toContain('90-day request window');
  });

  it('requests refresh=1 only on manual refresh and respects server cooldown metadata', async () => {
    const view = await open();
    reportReply = async () => json({ ...report(), cache: { ...report().cache, cached: false, refreshAvailableAt: '2026-11-20T12:01:00.000Z' } });
    await view.get('.fb-refresh').trigger('click'); await flushPromises();
    expect(reports().at(-1)?.[0]).toBe('/api/admin/analytics/facebook?range=28d&refresh=1');
    expect(view.get('.fb-cooldown').text()).toContain('60s');
    expect(view.get('.fb-refresh').attributes('disabled')).toBeDefined();
    expect(view.find('.fb-cached').exists()).toBe(false);
    await advance(60000);
    expect(view.get('.fb-refresh').attributes('disabled')).toBeUndefined();
    expect(reports()).toHaveLength(2);
  });

  it('automatically refreshes visible Page analytics without a forced provider request', async () => {
    await open();
    expect(reports()).toHaveLength(1);
    await advance(899999);
    expect(reports()).toHaveLength(1);
    await advance(1);
    expect(reports()).toHaveLength(2);
    expect(reports().at(-1)?.[0]).toBe('/api/admin/analytics/facebook?range=28d');
    await visibility(true); await advance(900000);
    expect(reports()).toHaveLength(2);
    await visibility(false);
    expect(reports()).toHaveLength(3);
  });

  it('aborts older range requests and ignores their late data', async () => {
    const view = await open();
    const seven = deferred(), ninety = deferred();
    reportReply = url => url.includes('range=7d') ? seven.promise : ninety.promise;
    await periodButton('7 days').trigger('click');
    const oldSignal = reports().at(-1)?.[1].signal as AbortSignal;
    await periodButton('90 days').trigger('click');
    expect(oldSignal.aborted).toBe(true);
    ninety.resolve(json(report('90d', 90))); await flushPromises();
    seven.resolve(json(report('7d', 7))); await flushPromises();
    expect(value('views')).toBe('90');
    expect(view.get('.fb-report-context').text()).toContain('90-day request window');
    expect(view.find('.fb-error').exists()).toBe(false);
  });

  it('keeps the last successful dates and values after a different requested window fails', async () => {
    const view = await open();
    reportReply = async () => json({ error: 'facebook_analytics_unavailable' }, 502);
    await periodButton('90 days').trigger('click'); await flushPromises();
    expect(value('views')).toBe('1,120');
    expect(view.get('.fb-stale').text()).toContain('last successful report: 28-day request window');
    expect(view.get('.fb-stale').text()).toContain('selected 90-day request window');
    expect(view.get('.fb-report-context').text()).toContain('28-day request window');
    expect(view.get('.fb-stale time').attributes('datetime')).toBe(report().generatedAt);
  });

  it.each([['facebook_analytics_reconnect_required', 401], ['facebook_analytics_permission_denied', 403]])('keeps Page grant failure %s separate from the manager sign-in', async (code, status) => {
    reportReply = async () => json({ error: code }, status as number);
    const view = await open();
    expect(view.get('.fb-error').text()).toContain('Page access needs attention');
    expect(view.find('a[href="/api/admin/login"]').exists()).toBe(false);
    expect(view.emitted('auth-required')).toBeUndefined();
    expect(value('views')).toBe('—');
  });

  it('offers approved Google verification for an actual expired CMS session', async () => {
    statusReply = async () => json({ error: 'sign_in_required' }, 401);
    const view = await open();
    expect(view.get('a[href="/api/admin/login"]').text()).toBe('Continue with Google');
    expect(view.emitted('auth-required')).toHaveLength(1);
    expect(reports()).toHaveLength(0);
  });

  it('honors Retry-After without replacing the last valid measurements', async () => {
    const view = await open();
    reportReply = async () => json({ error: 'facebook_analytics_rate_limited' }, 429, { 'Retry-After': '60' });
    await view.get('.fb-refresh').trigger('click'); await flushPromises();
    expect(view.get('.fb-cooldown').text()).toContain('60s');
    expect(view.get('.fb-error').text()).toContain('temporarily limited');
    expect(value('views')).toBe('1,120');
    await advance(60000);
    expect(reports()).toHaveLength(2);
  });

  it('preserves provider bucket end timestamps and leaves gaps in the daily chart', async () => {
    const source = report();
    source.daily.items = [{ date: '2026-11-17', endTime: '2026-11-17T08:00:00+0000', views: null, uniqueViewers: 5, engagement: 0 }, { date: '2026-11-19', endTime: '2026-11-19T08:00:00+0000', views: null, uniqueViewers: 8, engagement: 2 }];
    reportReply = async () => json(source);
    const view = await open();
    expect(view.find('svg[role="img"]').exists()).toBe(false);
    await view.get('input[value="uniqueViewers"]').setValue(true);
    expect(view.get('svg title').text()).toContain('Unique viewers in each bucket');
    expect(view.findAll('.fb-chart-point')).toHaveLength(2);
    expect(view.findAll('.fb-chart-line')).toHaveLength(2);
    expect(view.findAll('.fb-daily-details tbody tr')).toHaveLength(2);
    expect(view.get('.fb-daily-details time').attributes('datetime')).toBe('2026-11-17T08:00:00+0000');
    expect(view.get('.fb-daily-details time').attributes('title')).toBe('Nov 17, 2026, 11:00 AM GMT+3');
    expect(view.get('.fb-daily-details thead').text()).toContain('End time (As-Suwayda)');
  });

  it('groups only actual bucket-end rows across months, preserving zero and unknown subtotals', async () => {
    const source = report();
    source.daily.items = [{ date: '2026-10-31', endTime: '2026-10-31T08:00:00+0000', views: 0, uniqueViewers: 100, engagement: 0 }, { date: '2026-11-01', endTime: '2026-11-01T08:00:00+0000', views: 20, uniqueViewers: 100, engagement: 2 }, { date: '2026-11-19', endTime: '2026-11-19T08:00:00+0000', views: null, uniqueViewers: 100, engagement: 3 }];
    reportReply = async () => json(source);
    const view = await open();
    const months = view.get('details.fb-monthly-details');
    expect((months.element as HTMLDetailsElement).open).toBe(false);
    await months.get('summary').trigger('click');
    expect((months.element as HTMLDetailsElement).open).toBe(true);
    expect(months.findAll('tbody tr')).toHaveLength(2);
    expect(months.get('[data-month="2026-10"]').findAll('td').map(item => item.text())).toEqual(['1', '0', '0']);
    expect(months.get('[data-month="2026-11"]').findAll('td').map(item => item.text())).toEqual(['2', '—', '5']);
    expect(months.get('.fb-monthly-note').text()).toContain('Unique viewers and follower snapshots are not summed');
  });

  it('labels post lifetime metrics and the bounded sample while keeping Videos and Reels individually unavailable', async () => {
    const view = await open();
    expect(view.get('#fb-posts-title').text()).toBe('Top posts in the returned sample');
    expect(view.get('.fb-posts .fb-panel-heading p').text()).toContain('lifetime readings, not totals for the selected dates');
    expect(view.get('.fb-post-coverage').text()).toContain('Rankings apply only to the returned content');
    expect(view.get('[data-availability="videos"]').text()).toContain('Additional Page permissions');
    expect(view.get('[data-availability="reels"]').text()).toContain('read-only report has not been verified');
    expect(view.get('.fb-posts tbody').text()).toContain('not supported');
  });

  it('keeps per-section unavailable results distinct from an empty but valid post sample', async () => {
    const source = report();
    source.posts = { ...source.posts, status: 'unavailable', reason: 'facebook_analytics_permission_denied', items: [] };
    source.daily = { status: 'unavailable', reason: 'no_data', items: [] };
    reportReply = async () => json(source);
    const view = await open();
    expect(view.get('.fb-posts .fb-section-note').text()).toContain('does not have permission');
    expect(view.get('.fb-trends .fb-section-note').text()).toContain('did not return');
    expect(view.findAll('.fb-monthly-details tbody tr')).toHaveLength(0);
    expect(view.get('.fb-monthly-details .fb-table-empty').text()).toContain('No reported daily buckets');
    expect(value('followers')).toBe('4,500');
  });

  it('withholds amounts with unknown currency or units, with no assumed USD or cents conversion', async () => {
    const source = report();
    source.revenue.contentMonetizationEarnings = { ...metric(1234, 'content_monetization_earnings'), currency: null, unit: null };
    source.revenue.approximateEarnings = { ...metric(2500, 'monetization_approximate_earnings'), currency: 'EUR', unit: 'minor' };
    reportReply = async () => json(source);
    const view = await open();
    expect(view.findAll('[data-revenue] > p').map(item => item.text())).toEqual(['—', '—']);
    expect(view.get('[data-revenue="contentMonetizationEarnings"] .fb-metric-note').text()).toContain('Currency and monetary units are unverified');
    expect(view.get('.fb-revenue').text()).not.toContain('USD');
    expect(view.get('.fb-revenue').text()).not.toContain('$');
    expect(view.get('.fb-revenue').text()).not.toContain('25.00');
  });

  it('formats an explicitly verified major-currency amount in its own currency and preserves actual zero', async () => {
    const source = report();
    source.revenue.contentMonetizationEarnings = { ...metric(0, 'content_monetization_earnings'), currency: 'EUR', unit: 'major_currency' };
    source.revenue.approximateEarnings = { ...metric(12.5, 'monetization_approximate_earnings'), currency: 'GBP', unit: 'major_currency' };
    reportReply = async () => json(source);
    const view = await open();
    expect(view.get('[data-revenue="contentMonetizationEarnings"] > p').text()).toBe('EUR 0.00');
    expect(view.get('[data-revenue="approximateEarnings"] > p').text()).toBe('GBP 12.50');
  });

  it('sanitizes post URLs and ignores extra credentials or private fields instead of echoing them', async () => {
    const source = report();
    source.posts.items[0].url = 'https://www.facebook.com/story.php?story_fbid=1&id=1000123456789&access_token=secret-test-only&email=private-test-only#token';
    source.posts.items[0].message = '<script>unsafe</script>';
    reportReply = async () => json({ ...source, access_token: 'secret-test-only', managerEmail: 'private-test-only' });
    const view = await open();
    expect(view.get('.fb-posts tbody a').attributes('href')).toBe('https://www.facebook.com/story.php?id=1000123456789&story_fbid=1');
    expect(view.get('.fb-posts tbody').text()).toContain('<script>unsafe</script>');
    expect(view.find('.fb-posts script').exists()).toBe(false);
    expect(view.html()).not.toContain('secret-test-only'); expect(view.html()).not.toContain('private-test-only');
    source.posts.items[0].url = 'https://www.facebook.com.attacker.test/post';
    expect(parseFacebookReport(source, '28d').posts.items[0].url).toBeNull();
  });

  it('rejects wrong-window, duplicate-date and impossible-date reports rather than labelling them valid', async () => {
    reportReply = async () => json(report('7d'));
    const view = await open();
    expect(view.get('.fb-error').text()).toContain('could not be loaded');
    expect(value('views')).toBe('—');
    const source = report();
    expect(() => parseFacebookReport({ ...source, period: { ...source.period, endDate: '2026-02-31' } }, '28d')).toThrow('facebook_analytics_invalid_response');
    expect(() => parseFacebookReport({ ...source, daily: { ...source.daily, items: [source.daily.items[0], source.daily.items[0]] } }, '28d')).toThrow('facebook_analytics_invalid_response');
    expect(() => parseFacebookReport({ ...source, daily: { ...source.daily, items: [{ ...source.daily.items[0], endTime: '2026-02-31T08:00:00+0000' }] } }, '28d')).toThrow('facebook_analytics_invalid_response');
  });

  it('defers all work while initially hidden and resumes with a stale label until the next report arrives', async () => {
    hidden = true;
    wrapper = mount(FacebookAnalytics); await flushPromises();
    expect(fetcher).not.toHaveBeenCalled();
    await visibility(false);
    expect(value('views')).toBe('1,120');
    await visibility(true); await advance(120000);
    expect(reports()).toHaveLength(1);
    const pending = deferred(); reportReply = () => pending.promise;
    await visibility(false);
    expect(wrapper.get('.fb-stale').text()).toContain('last successful report');
    pending.resolve(json(report('28d', 42))); await flushPromises();
    expect(value('views')).toBe('42');
    expect(wrapper.find('.fb-stale').exists()).toBe(false);
  });

  it('avoids duplicate KeepAlive initialization and ignores deactivated late responses', async () => {
    const pending = deferred(); reportReply = () => pending.promise;
    const visible = ref(true);
    const host = defineComponent({ components: { FacebookAnalytics }, setup: () => ({ visible }), template: '<KeepAlive><FacebookAnalytics v-if="visible" /></KeepAlive>' });
    wrapper = mount(host); await flushPromises();
    expect(calls('/api/admin/analytics/facebook/status')).toHaveLength(1); expect(reports()).toHaveLength(1);
    const signal = reports()[0][1].signal as AbortSignal;
    visible.value = false; await nextTick(); await advance(120000);
    expect(signal.aborted).toBe(true); expect(reports()).toHaveLength(1);
    reportReply = async () => json(report('28d', 42));
    visible.value = true; await nextTick(); await flushPromises();
    pending.resolve(json(report('28d', 999))); await flushPromises();
    expect(value('views')).toBe('42');
    expect(wrapper.findComponent(FacebookAnalytics).emitted('loaded')).toHaveLength(1);
  });

  it('aborts pending work and clears clocks and observers on unmount', async () => {
    const pending = deferred(); reportReply = () => pending.promise;
    const view = await open();
    const signal = reports()[0][1].signal as AbortSignal;
    view.unmount(); wrapper = undefined;
    expect(signal.aborted).toBe(true);
    const requestCount = fetcher.mock.calls.length;
    pending.resolve(json(report())); await advance(120000);
    expect(fetcher).toHaveBeenCalledTimes(requestCount);
    expect(view.emitted('loaded')).toBeUndefined();
    expect(vi.getTimerCount()).toBe(0);
  });
});
