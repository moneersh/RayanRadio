import { afterEach, beforeEach, describe, expect, it, vi, type SpyInstance } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { defineComponent, nextTick, ref } from 'vue';
import YouTubeAnalytics from '../src/analytics/YouTubeAnalytics.vue';
import * as helpers from '../src/analytics/youtubeReport';
import type { YouTubeConnection, YouTubeLiveReport, YouTubeReport } from '../src/analytics/youtubeReport';
import type { AnalyticsRange } from '../src/analytics/types';

const json = (value: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json', ...headers } });
const channel = { id: 'UCabcdefghijklmnopqrstuv', title: 'Rayan FM 90.2', thumbnail: null };
const authorizationUrl = 'https://accounts.google.com/o/oauth2/v2/auth?client_id=approved-client&state=one-time-state&response_type=code';
const status = (changes: Partial<YouTubeConnection> = {}): YouTubeConnection => ({ configured: true, connected: true, channel, scopes: ['https://www.googleapis.com/auth/youtube.readonly', 'https://www.googleapis.com/auth/yt-analytics-monetary.readonly'], monetary: true, connectedAt: '2026-11-19T10:00:00.000Z', ...changes });
function report(range: AnalyticsRange = '28d', views = 1200): YouTubeReport {
  const days = Number(range.slice(0, -1));
  return {
    channel, channelId: channel.id, range,
    period: { days, startDate: new Date(Date.UTC(2026, 10, 20) - days * 86400000).toISOString().slice(0, 10), endDate: '2026-11-19', timeZone: 'America/Los_Angeles', dataThrough: null },
    summary: { views, estimatedMinutesWatched: 180, subscribersGained: 12, subscribersLost: 2, averageViewDuration: 84, likes: 6, comments: 3 },
    daily: [{ date: '2026-11-17', views: 100, estimatedMinutesWatched: 30, subscribersGained: 2, subscribersLost: 0 }, { date: '2026-11-18', views: 200, estimatedMinutesWatched: 60, subscribersGained: 5, subscribersLost: 1 }, { date: '2026-11-19', views: 150, estimatedMinutesWatched: 90, subscribersGained: 4, subscribersLost: 1 }],
    videos: [{ videoId: 'aBcDeFg1234', title: 'Rayan FM interview', thumbnailUrl: null, views: 450, estimatedMinutesWatched: 120, averageViewDuration: 90, likes: 5, comments: 1 }],
    countries: [{ country: 'SY', views: 300, estimatedMinutesWatched: 60 }],
    revenue: { status: 'available', reason: null, currency: 'USD', estimatedRevenue: 12, estimatedAdRevenue: 10, monetizedPlaybacks: 800, cpm: 5, playbackBasedCpm: 6, rpm: 10 },
    generatedAt: '2026-11-20T12:00:00.000Z',
    cache: { cached: true, expiresAt: '2026-11-20T12:05:00.000Z', refreshAvailableAt: '2020-01-01T00:00:00.000Z' },
  };
}
const live = (changes: Partial<YouTubeLiveReport> = {}): YouTubeLiveReport => ({ status: 'available', reason: null, streams: [], generatedAt: '2026-11-20T12:00:00.000Z', ...changes });
function deferred() {
  let resolve: (response: Response) => void = () => {};
  const promise = new Promise<Response>(done => { resolve = done; });
  return { promise, resolve };
}

describe('YouTube channel analytics', () => {
  let wrapper: VueWrapper | undefined;
  let fetcher: ReturnType<typeof vi.fn>;
  let navigate: SpyInstance<[destination: string], void>;
  let hidden: boolean;
  let statusReply: () => Promise<Response>, reportReply: (url: string) => Promise<Response>, liveReply: () => Promise<Response>, connectReply: () => Promise<Response>, sessionReply: () => Promise<Response>;
  const metric = (key: string) => wrapper!.get(`[data-metric="${key}"] > p`).text();
  const revenue = (key: string) => wrapper!.get(`[data-revenue="${key}"] > p`).text();
  const calls = (path: string) => fetcher.mock.calls.filter(call => String(call[0]).startsWith(path));
  const historyCalls = () => calls('/api/admin/analytics/youtube?');
  const periodButton = (label: string) => wrapper!.findAll('.yt-ranges button').find(button => button.text() === label)!;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    vi.setSystemTime(new Date('2026-11-20T12:00:00.000Z'));
    hidden = false;
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => hidden ? 'hidden' : 'visible');
    navigate = vi.spyOn(helpers, 'navigateToYouTube').mockImplementation(() => {});
    statusReply = async () => json(status());
    reportReply = async url => json(report(new URL(url, 'https://admin.rayanfm.net').searchParams.get('range') as AnalyticsRange));
    liveReply = async () => json(live());
    sessionReply = async () => json({ email: 'rayanfm90.2@gmail.com', csrfToken: 'fresh-session-token' });
    connectReply = async () => json({ authorizationUrl });
    fetcher = vi.fn((url: string) => {
      if (url === '/api/admin/oauth/youtube/status') return statusReply();
      if (url === '/api/admin/session') return sessionReply();
      if (url === '/api/admin/oauth/youtube/connect') return connectReply();
      if (url === '/api/admin/oauth/youtube/connection') return Promise.resolve(json({ connected: false, removed: true, revoked: true }));
      if (url === '/api/admin/analytics/youtube/live') return liveReply();
      if (url.startsWith('/api/admin/analytics/youtube?')) return reportReply(url);
      throw new Error(`Unexpected test URL: ${url}`);
    });
    vi.stubGlobal('fetch', fetcher);
  });
  afterEach(() => {
    wrapper?.unmount(); wrapper = undefined;
    vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks();
  });
  async function open() { wrapper = mount(YouTubeAnalytics); await flushPromises(); return wrapper; }
  async function advance(milliseconds: number) { await vi.advanceTimersByTimeAsync(milliseconds); await flushPromises(); }
  async function visibility(value: boolean) { hidden = value; document.dispatchEvent(new Event('visibilitychange')); await flushPromises(); }

  it('waits for the protected connection and renders actual native metrics with clear units', async () => {
    const pending = deferred(); statusReply = () => pending.promise;
    wrapper = mount(YouTubeAnalytics); await nextTick();
    expect(wrapper.element.tagName).toBe('MAIN');
    expect(wrapper.get('h1').text()).toBe('YouTube analytics');
    expect(wrapper.findAll('.yt-summary .yt-metric > p').map(item => item.text())).toEqual(Array(7).fill('—'));
    expect(historyCalls()).toHaveLength(0);
    expect(calls('/api/admin/analytics/youtube/live')).toHaveLength(0);
    pending.resolve(json(status())); await flushPromises();
    expect(metric('views')).toBe('1,200');
    expect(metric('estimatedMinutesWatched')).toBe('3');
    expect(metric('averageViewDuration')).toBe('1m 24s');
    expect(metric('likes')).toBe('6');
    expect(metric('comments')).toBe('3');
    expect(revenue('estimatedRevenue')).toBe('$12.00');
    expect(revenue('rpm')).toBe('$10.00');
    expect(wrapper.get('.yt-report-context').text()).toContain('America/Los_Angeles');
    expect(wrapper.get('.yt-lag-note').text()).toContain('not assumed to be zero');
    expect(wrapper.get('a[href="https://www.youtube.com/watch?v=aBcDeFg1234"]').text()).toBe('Rayan FM interview');
    expect(wrapper.get('.yt-countries').text()).toContain('Syria');
    expect(wrapper.get('.yt-videos [data-video-metric="likes"]').text()).toBe('5');
    expect(wrapper.get('.yt-videos [data-video-metric="comments"]').text()).toBe('1');
    expect(fetcher.mock.calls.every(call => call[1].credentials === 'same-origin' && call[1].redirect === 'manual')).toBe(true);
  });

  it('explains missing OAuth configuration without a working-looking connection button or invented report', async () => {
    statusReply = async () => json(status({ configured: false, connected: false, channel: null, scopes: [], monetary: false, connectedAt: null }));
    const view = await open();
    expect(view.get('.yt-setup').text()).toContain('not configured');
    expect(view.find('.yt-connect').exists()).toBe(false);
    expect(historyCalls()).toHaveLength(0);
    expect(view.findAll('.yt-summary .yt-metric > p').every(item => item.text() === '—')).toBe(true);
    expect(view.find('.yt-zero-notice').exists()).toBe(false);
  });

  it('keeps zero likes and comments distinct from unavailable values in the summary and video table', async () => {
    const source = report();
    source.summary.likes = 0; source.summary.comments = null;
    source.videos[0].likes = null; source.videos[0].comments = 0;
    reportReply = async () => json(source);
    const view = await open();
    expect(metric('likes')).toBe('0');
    expect(metric('comments')).toBe('—');
    expect(view.findAll('.yt-videos thead th').map(item => item.text())).toEqual(['Video', 'Views', 'Watch hours', 'Avg. duration', 'Likes', 'Comments']);
    expect(view.get('.yt-videos [data-video-metric="likes"]').text()).toBe('—');
    expect(view.get('.yt-videos [data-video-metric="comments"]').text()).toBe('0');
    expect(view.find('.yt-like-adjustment-note').exists()).toBe(false);
  });

  it('preserves signed like adjustments in a 90-day report while unknown likes and negative other counts stay unavailable', async () => {
    reportReply = async url => {
      const source = report(new URL(url, 'https://admin.rayanfm.net').searchParams.get('range') as AnalyticsRange);
      source.summary.likes = -12; source.summary.comments = -3; source.summary.views = -1;
      source.videos[0].likes = -1200; source.videos[0].comments = -2;
      source.videos.push({ ...source.videos[0], videoId: 'bCdEfGh2345', title: 'Second program', likes: null, comments: 1 });
      return json(source);
    };
    const view = await open();
    await periodButton('90 days').trigger('click'); await flushPromises();
    expect(view.get('.yt-report-context').text()).toContain('90 completed days');
    expect(metric('likes')).toBe('-12');
    expect(metric('views')).toBe('—');
    expect(metric('comments')).toBe('—');
    expect(view.findAll('.yt-videos [data-video-metric="likes"]').map(item => item.text())).toEqual(['-1,200', '—']);
    expect(view.findAll('.yt-videos [data-video-metric="comments"]').map(item => item.text())).toEqual(['—', '1']);
    expect(view.get('.yt-like-adjustment-note').text()).toBe('Signed like counts reflect adjustments reported by YouTube.');
    expect(view.find('.yt-error').exists()).toBe(false);
    for (const invalid of [-1.5, Number.MAX_SAFE_INTEGER + 1, Number.MIN_SAFE_INTEGER - 1]) {
      const source = report(); source.summary.likes = invalid; source.videos[0].likes = invalid;
      const parsed = helpers.parseYouTubeReport(source, '28d');
      expect(parsed.summary.likes).toBeNull(); expect(parsed.videos[0].likes).toBeNull();
    }
  });

  it('groups only reported days at month boundaries and does not turn partial or unknown totals into zeros', async () => {
    const source = report();
    source.daily = [
      { date: '2026-10-31', views: 0, estimatedMinutesWatched: 0, subscribersGained: 0, subscribersLost: 0 },
      { date: '2026-11-01', views: 40, estimatedMinutesWatched: 60, subscribersGained: 2, subscribersLost: 1 },
      { date: '2026-11-02', views: null, estimatedMinutesWatched: 30, subscribersGained: 3, subscribersLost: 0 },
      { date: '2026-11-19', views: 0, estimatedMinutesWatched: 0, subscribersGained: 0, subscribersLost: null },
    ];
    reportReply = async () => json(source);
    const view = await open();
    const groups = view.get('details.yt-monthly-details');
    expect((groups.element as HTMLDetailsElement).open).toBe(false);
    await groups.get('summary').trigger('click');
    expect((groups.element as HTMLDetailsElement).open).toBe(true);
    expect(groups.get('summary').text()).toBe('Monthly groups within selected dates');
    expect(groups.get('.yt-monthly-note').text()).toContain('Totals from reported days only');
    expect(groups.get('.yt-monthly-note').text()).toContain('Months may be partial and processing gaps');
    expect(groups.findAll('tbody tr')).toHaveLength(2);
    expect(groups.get('[data-month="2026-10"] th').text()).toBe('October 2026');
    expect(groups.get('[data-month="2026-10"]').findAll('td').map(item => item.text())).toEqual(['1', '0', '0', '0', '0']);
    expect(groups.get('[data-month="2026-11"] th').text()).toBe('November 2026');
    expect(groups.get('[data-month="2026-11"]').findAll('td').map(item => item.text())).toEqual(['3', '—', '1.5', '5', '—']);
    expect(groups.text()).not.toContain('Avg. duration');
    expect(historyCalls()).toHaveLength(1);
  });

  it('keeps month groups separate across years and never creates an empty month from the selected window', async () => {
    const source = report();
    source.period = { ...source.period, startDate: '2025-12-15', endDate: '2026-01-11' };
    source.daily = [
      { date: '2025-12-31', views: 10, estimatedMinutesWatched: 30, subscribersGained: 2, subscribersLost: 0 },
      { date: '2026-01-01', views: 20, estimatedMinutesWatched: 60, subscribersGained: 3, subscribersLost: 1 },
    ];
    reportReply = async () => json(source);
    const view = await open();
    expect(view.get('[data-month="2025-12"]').findAll('td').map(item => item.text())).toEqual(['1', '10', '0.5', '2', '0']);
    expect(view.get('[data-month="2026-01"]').findAll('td').map(item => item.text())).toEqual(['1', '20', '1', '3', '1']);
    source.daily = [];
    reportReply = async () => json(source);
    await view.get('.yt-refresh').trigger('click'); await flushPromises();
    expect(view.findAll('.yt-monthly-details tbody tr')).toHaveLength(0);
    expect(view.get('.yt-monthly-details .yt-table-empty').text()).toContain('No daily rows have been returned');
  });

  it('connects using a fresh session CSRF token and requests monetary access only when selected', async () => {
    statusReply = async () => json(status({ connected: false, channel: null, scopes: [], monetary: false }));
    const pending = deferred(); connectReply = () => pending.promise;
    const view = await open();
    expect((view.get('.yt-scope-choice input').element as HTMLInputElement).checked).toBe(false);
    await view.get('.yt-scope-choice input').setValue(true);
    expect(historyCalls()).toHaveLength(0);
    await view.get('.yt-connect').trigger('click'); await flushPromises();
    await view.get('.yt-connect').trigger('click');
    expect(calls('/api/admin/session')).toHaveLength(1);
    expect(calls('/api/admin/oauth/youtube/connect')).toHaveLength(1);
    const options = calls('/api/admin/oauth/youtube/connect')[0][1];
    expect(options).toMatchObject({ method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': 'fresh-session-token' } });
    expect(JSON.parse(options.body)).toEqual({ monetary: true });
    pending.resolve(json({ authorizationUrl })); await flushPromises();
    expect(navigate).toHaveBeenCalledOnce();
    expect(navigate).toHaveBeenCalledWith(authorizationUrl);
  });

  it('allows the manager to connect without monetary scope and never changes the returned Google URL', async () => {
    statusReply = async () => json(status({ connected: false, channel: null, monetary: false }));
    const view = await open();
    await view.get('.yt-scope-choice input').setValue(false);
    await view.get('.yt-connect').trigger('click'); await flushPromises();
    expect(JSON.parse(calls('/api/admin/oauth/youtube/connect')[0][1].body)).toEqual({ monetary: false });
    expect(navigate).toHaveBeenCalledWith(authorizationUrl);
  });

  it('requires confirmation, sends a CSRF-protected deletion, and removes reports after disconnect', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const view = await open();
    expect(metric('views')).toBe('1,200');
    await view.get('.yt-disconnect').trigger('click');
    expect(calls('/api/admin/oauth/youtube/connection')).toHaveLength(0);
    confirm.mockReturnValue(true);
    await view.get('.yt-disconnect').trigger('click'); await flushPromises();
    expect(calls('/api/admin/oauth/youtube/connection')[0][1]).toMatchObject({ method: 'DELETE', headers: { 'X-CSRF-Token': 'fresh-session-token' } });
    expect(view.text()).toContain('YouTube access revoked and saved CMS connection removed');
    expect(metric('views')).toBe('—');
  });

  it('rejects unsafe OAuth destinations and leaves the connection retryable', async () => {
    for (const url of ['https://accounts.google.com.attacker.test/o/oauth2/v2/auth', 'http://accounts.google.com/o/oauth2/v2/auth', '//accounts.google.com/o/oauth2/v2/auth', 'https://accounts.google.com@attacker.test/o/oauth2/v2/auth', 'https://user:password@accounts.google.com/o/oauth2/v2/auth', 'https://accounts.google.com/o/oauth2/v2/auth#token', 'https://accounts.google.com/other']) expect(helpers.authorizationDestination(url)).toBeNull();
    statusReply = async () => json(status({ connected: false, channel: null, monetary: false }));
    connectReply = async () => json({ authorizationUrl: 'https://attacker.test/oauth' });
    const view = await open();
    await view.get('.yt-connect').trigger('click'); await flushPromises();
    expect(navigate).not.toHaveBeenCalled();
    expect(view.get('.yt-error').text()).toContain('valid YouTube response');
    expect(view.get('.yt-connect').attributes('disabled')).toBeUndefined();
  });

  it('does not navigate when an OAuth response arrives after the tab is hidden', async () => {
    statusReply = async () => json(status({ connected: false, channel: null, monetary: false }));
    const pending = deferred(); connectReply = () => pending.promise;
    const view = await open();
    await view.get('.yt-connect').trigger('click'); await flushPromises();
    const signal = calls('/api/admin/oauth/youtube/connect')[0][1].signal as AbortSignal;
    await visibility(true);
    expect(signal.aborted).toBe(true);
    pending.resolve(json({ authorizationUrl })); await flushPromises();
    expect(navigate).not.toHaveBeenCalled();
    expect(view.find('.yt-error').exists()).toBe(false);
  });

  it('does not create OAuth state if an expired session cannot supply a CSRF token', async () => {
    statusReply = async () => json(status({ connected: false, channel: null, monetary: false }));
    sessionReply = async () => json({ email: 'rayanfm90.2@gmail.com' });
    const view = await open();
    await view.get('.yt-connect').trigger('click'); await flushPromises();
    expect(calls('/api/admin/oauth/youtube/connect')).toHaveLength(0);
    expect(view.get('a[href="/api/admin/login"]').text()).toBe('Continue with Google');
    expect(view.emitted('auth-required')).toHaveLength(1);
  });

  it.each([['youtube_analytics_reconnect_required', 401], ['youtube_analytics_scope_required', 403], ['youtube_analytics_permission_denied', 403], ['youtube_analytics_not_connected', 409]])('offers channel reconnection for %s without signing the manager out', async (code, httpStatus) => {
    reportReply = async () => json({ error: code }, httpStatus as number);
    const view = await open();
    expect(view.find('a[href="/api/admin/login"]').exists()).toBe(false);
    expect(view.emitted('auth-required')).toBeUndefined();
    expect((view.get('.yt-connection-settings').element as HTMLDetailsElement).open).toBe(true);
    expect(view.get('.yt-connect').text()).toBe('Reconnect YouTube');
    expect(metric('views')).toBe('—');
  });

  it('offers CMS Google verification for an actual protected-session failure', async () => {
    statusReply = async () => json({ error: 'sign_in_required' }, 401);
    const view = await open();
    expect(view.get('a[href="/api/admin/login"]').text()).toBe('Continue with Google');
    expect(view.emitted('auth-required')).toHaveLength(1);
    expect(historyCalls()).toHaveLength(0);
  });

  it('changes completed-day filters and requests refresh=1 only for a manual refresh', async () => {
    const view = await open();
    await periodButton('7 days').trigger('click'); await flushPromises();
    expect(historyCalls().at(-1)?.[0]).toBe('/api/admin/analytics/youtube?range=7d');
    expect(view.get('.yt-report-context').text()).toContain('7 completed days');
    await periodButton('90 days').trigger('click'); await flushPromises();
    expect(historyCalls().at(-1)?.[0]).toBe('/api/admin/analytics/youtube?range=90d');
    await view.get('.yt-refresh').trigger('click'); await flushPromises();
    expect(historyCalls().at(-1)?.[0]).toBe('/api/admin/analytics/youtube?range=90d&refresh=1');
    expect(calls('/api/admin/analytics/youtube/live')).toHaveLength(1);
  });

  it('aborts older range requests and ignores their late response', async () => {
    const view = await open();
    const seven = deferred(), ninety = deferred();
    reportReply = url => url.includes('range=7d') ? seven.promise : ninety.promise;
    await periodButton('7 days').trigger('click');
    const oldSignal = historyCalls().at(-1)?.[1].signal as AbortSignal;
    await periodButton('90 days').trigger('click');
    expect(oldSignal.aborted).toBe(true);
    ninety.resolve(json(report('90d', 90))); await flushPromises();
    seven.resolve(json(report('7d', 7))); await flushPromises();
    expect(metric('views')).toBe('90');
    expect(view.get('.yt-report-context').text()).toContain('90 completed days');
    expect(view.find('.yt-error').exists()).toBe(false);
  });

  it('keeps the last successful report under its actual date range when a new period fails', async () => {
    const view = await open();
    reportReply = async () => json({ error: 'youtube_analytics_unavailable' }, 502);
    await periodButton('90 days').trigger('click'); await flushPromises();
    expect(metric('views')).toBe('1,200');
    expect(view.get('.yt-stale').text()).toContain('last successful report: 28 completed days');
    expect(view.get('.yt-stale').text()).toContain('selected 90 completed days');
    expect(view.get('.yt-report-context').text()).toContain('28 completed days');
  });

  it('honors the report cooldown and Retry-After without blocking range-independent live checks', async () => {
    const view = await open();
    reportReply = async () => json({ error: 'youtube_analytics_refresh_limited' }, 429, { 'Retry-After': '60' });
    await view.get('.yt-refresh').trigger('click'); await flushPromises();
    expect(view.get('.yt-cooldown').text()).toContain('60s');
    expect(view.get('.yt-refresh').attributes('disabled')).toBeDefined();
    await advance(30000);
    expect(calls('/api/admin/analytics/youtube/live')).toHaveLength(2);
    expect(historyCalls()).toHaveLength(2);
    expect(metric('views')).toBe('1,200');
  });

  it('distinguishes no monetary report from real zero revenue and protects RPM when views are zero', async () => {
    const empty = report();
    empty.revenue = { ...empty.revenue, status: 'unavailable', reason: 'no_data', estimatedRevenue: null, estimatedAdRevenue: null, cpm: null, playbackBasedCpm: null, monetizedPlaybacks: null, rpm: null };
    reportReply = async () => json(empty);
    const view = await open();
    expect(revenue('estimatedRevenue')).toBe('—');
    expect(view.get('.yt-revenue-note').text()).toContain('rather than confirmed zero');
    const zero = report('7d', 0);
    zero.summary = { views: 0, estimatedMinutesWatched: 0, subscribersGained: 0, subscribersLost: 0, averageViewDuration: 0, likes: 0, comments: 0 };
    zero.revenue = { ...zero.revenue, estimatedRevenue: 0, estimatedAdRevenue: 0, cpm: 0, playbackBasedCpm: 0, monetizedPlaybacks: 0, rpm: 999 };
    zero.daily = []; zero.videos = []; zero.countries = [];
    reportReply = async () => json(zero);
    await periodButton('7 days').trigger('click'); await flushPromises();
    expect(metric('views')).toBe('0'); expect(metric('estimatedMinutesWatched')).toBe('0'); expect(metric('averageViewDuration')).toBe('0s');
    expect(revenue('estimatedRevenue')).toBe('$0.00'); expect(revenue('monetizedPlaybacks')).toBe('0'); expect(revenue('rpm')).toBe('—');
    expect(view.get('.yt-zero-notice').text()).toContain('zero activity');
  });

  it('explains missing monetary scope and leaves withheld activity unknown', async () => {
    const missing = report();
    missing.summary = { views: null, estimatedMinutesWatched: null, subscribersGained: null, subscribersLost: null, averageViewDuration: null, likes: null, comments: null };
    missing.revenue = { ...missing.revenue, status: 'not_authorized', reason: 'monetary_scope_required' };
    missing.daily = []; missing.videos = []; missing.countries = [];
    reportReply = async () => json(missing);
    const view = await open();
    expect(view.findAll('.yt-summary .yt-metric > p').every(item => item.text() === '—')).toBe(true);
    expect(view.findAll('.yt-revenue-metrics .yt-metric > p').every(item => item.text() === '—')).toBe(true);
    expect(view.get('.yt-revenue-note').text()).toContain('Reconnect YouTube with revenue reports enabled');
    expect(view.find('.yt-zero-notice').exists()).toBe(false);
  });

  it('does not mistake a monetary-report permission denial for missing scope or confirmed zero revenue', async () => {
    const denied = report();
    denied.revenue = { ...denied.revenue, status: 'not_authorized', reason: 'youtube_analytics_permission_denied' };
    reportReply = async () => json(denied);
    const view = await open();
    expect(view.get('.yt-connection-description').text()).toContain('Revenue permission granted');
    expect(view.get('.yt-revenue-note').text()).toContain('permissions and revenue eligibility');
    expect(view.get('.yt-revenue-note').text()).not.toContain('access has not been granted');
    expect(revenue('estimatedRevenue')).toBe('—');
    expect(metric('views')).toBe('1,200');
  });

  it('does not fabricate missing chart days and supports another metric plus the daily table', async () => {
    const source = report();
    source.daily = [{ date: '2026-11-17', views: null, estimatedMinutesWatched: 30, subscribersGained: 0, subscribersLost: 0 }, { date: '2026-11-19', views: null, estimatedMinutesWatched: 60, subscribersGained: 2, subscribersLost: 1 }];
    reportReply = async () => json(source);
    const view = await open();
    expect(view.find('svg[role="img"]').exists()).toBe(false);
    await view.get('input[value="estimatedMinutesWatched"]').setValue(true);
    expect(view.get('svg title').text()).toBe('Watch hours by day');
    expect(view.findAll('.yt-chart-point')).toHaveLength(2);
    expect(view.findAll('.yt-chart-line')).toHaveLength(2);
    expect(view.findAll('.yt-daily-details tbody tr')).toHaveLength(2);
  });

  it('keeps malformed video identifiers as escaped text and rejects impossible report dates', async () => {
    const source = report(); source.videos[0].videoId = 'javascript:alert(1)'; source.videos[0].title = '<script>unsafe</script>';
    reportReply = async () => json(source);
    const view = await open();
    expect(view.get('.yt-videos tbody').text()).toContain('<script>unsafe</script>');
    expect(view.find('.yt-videos tbody a').exists()).toBe(false);
    expect(view.find('.yt-videos script').exists()).toBe(false);
    expect(() => helpers.parseYouTubeReport({ ...source, period: { ...source.period, endDate: '2026-02-31' } }, '28d')).toThrow('youtube_analytics_invalid_response');
  });

  it('distinguishes an empty active-livestream list from an unavailable status and from zero viewers', async () => {
    const view = await open();
    expect(view.get('.yt-live-empty').text()).toBe('No active livestream.');
    liveReply = async () => json(live({ status: 'unavailable', reason: 'youtube_analytics_unavailable' }));
    await advance(30000);
    expect(view.get('.yt-live-empty').text()).toContain('status is unavailable');
    expect(view.find('.yt-concurrent').exists()).toBe(false);
    liveReply = async () => json(live({ streams: [{ videoId: 'aBcDeFg1234', title: 'Live program', thumbnailUrl: null, concurrentViewers: 0, actualStartTime: null }, { videoId: 'bCdEfGh2345', title: 'Another stream', thumbnailUrl: null, concurrentViewers: null, actualStartTime: null }] }));
    await advance(30000);
    expect(view.findAll('.yt-concurrent strong').map(item => item.text())).toEqual(['0', '—']);
    expect(historyCalls()).toHaveLength(1);
  });

  it('offers reconnection for a live-monitor grant failure without logging out the manager', async () => {
    liveReply = async () => json(live({ status: 'unavailable', reason: 'youtube_analytics_reconnect_required' }));
    const view = await open();
    expect(view.find('a[href="/api/admin/login"]').exists()).toBe(false);
    expect((view.get('.yt-connection-settings').element as HTMLDetailsElement).open).toBe(true);
    expect(view.get('.yt-live-error').text()).toContain('connection needs authorization');
    await advance(90000);
    expect(calls('/api/admin/analytics/youtube/live')).toHaveLength(1);
    expect(metric('views')).toBe('1,200');
  });

  it('stops hidden-tab polling and labels the old live reading while a resumed request is pending', async () => {
    liveReply = async () => json(live({ streams: [{ videoId: 'aBcDeFg1234', title: 'Live program', thumbnailUrl: null, concurrentViewers: 12, actualStartTime: '2026-11-20T11:00:00.000Z' }] }));
    const view = await open();
    await visibility(true); await advance(150000);
    expect(calls('/api/admin/analytics/youtube/live')).toHaveLength(1);
    const pending = deferred(); liveReply = () => pending.promise;
    await visibility(false);
    expect(view.get('.yt-live-stale').text()).toContain('not current live readings');
    expect(view.get('.yt-concurrent span').text()).toBe('Last reported viewers');
    expect(view.get('.yt-live-timestamp time').attributes('datetime')).toBe('2026-11-20T12:00:00.000Z');
    pending.resolve(json(live({ generatedAt: new Date().toISOString() }))); await flushPromises();
    expect(view.find('.yt-live-stale').exists()).toBe(false);
    expect(view.get('.yt-live-empty').text()).toBe('No active livestream.');
  });

  it('avoids duplicate KeepAlive initialization, aborts hidden work, and ignores old late responses', async () => {
    const pendingReport = deferred(), pendingLive = deferred();
    reportReply = () => pendingReport.promise; liveReply = () => pendingLive.promise;
    const visible = ref(true);
    const host = defineComponent({ components: { YouTubeAnalytics }, setup: () => ({ visible }), template: '<KeepAlive><YouTubeAnalytics v-if="visible" /></KeepAlive>' });
    wrapper = mount(host); await flushPromises();
    expect(calls('/api/admin/oauth/youtube/status')).toHaveLength(1);
    expect(historyCalls()).toHaveLength(1);
    expect(calls('/api/admin/analytics/youtube/live')).toHaveLength(1);
    const oldSignal = historyCalls()[0][1].signal as AbortSignal;
    visible.value = false; await nextTick(); await advance(90000);
    expect(oldSignal.aborted).toBe(true);
    expect(calls('/api/admin/analytics/youtube/live')).toHaveLength(1);
    reportReply = async () => json(report('28d', 42)); liveReply = async () => json(live({ generatedAt: new Date().toISOString() }));
    visible.value = true; await nextTick(); await flushPromises();
    pendingReport.resolve(json(report('28d', 999))); pendingLive.resolve(json(live({ status: 'unavailable' }))); await flushPromises();
    expect(metric('views')).toBe('42');
    expect(wrapper.get('.yt-live-empty').text()).toBe('No active livestream.');
    expect(wrapper.findComponent(YouTubeAnalytics).emitted('loaded')).toHaveLength(1);
  });

  it('cleans up pending requests, observers and polling on unmount', async () => {
    const pending = deferred(); reportReply = () => pending.promise;
    const view = await open();
    const signal = historyCalls()[0][1].signal as AbortSignal;
    view.unmount(); wrapper = undefined;
    expect(signal.aborted).toBe(true);
    const requestCount = fetcher.mock.calls.length;
    pending.resolve(json(report())); await advance(90000);
    expect(fetcher).toHaveBeenCalledTimes(requestCount);
    expect(view.emitted('loaded')).toBeUndefined();
    expect(vi.getTimerCount()).toBe(0);
  });
});
