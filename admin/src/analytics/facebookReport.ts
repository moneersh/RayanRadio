import { ApiError } from '../api';
import type { AnalyticsRange } from './types';

export type FacebookValue = number | null;
export type FacebookMetricPeriod = 'day_sum' | 'week' | 'days_28' | 'current' | 'lifetime';
export interface FacebookMetric {
  status: 'available' | 'unavailable';
  value: FacebookValue;
  source: string;
  reason: string | null;
  period: FacebookMetricPeriod;
  asOf: string | null;
  coverage?: { expectedDays: number; observedDays: number; complete: boolean };
}
export interface FacebookMoneyMetric extends FacebookMetric { currency: string | null; unit: string | null }
export interface FacebookConfiguration { configured: boolean; pageId: string | null; graphVersion: string | null }
export interface FacebookFinancialAccess { visibility: 'owner_only' | 'newsroom_viewers'; canViewFinancials: boolean; canManage: boolean }
export interface FacebookConnection {
  configured: boolean; connected: boolean; page: { id: string; name: string } | null;
  profileId: string | null; scopes: string[]; videoInsights: boolean;
  connectedAt: string | null; expiresAt: string | null; source: 'oauth' | 'server_token' | 'none';
}
export interface FacebookVideo {
  id: string; title: string; createdAt: string | null; url: string | null;
  views: FacebookMetric; estimatedEarnings: FacebookMoneyMetric;
  postViews?: FacebookMetric; reelPlays?: FacebookMetric;
}
export interface FacebookVideoReport {
  page: { id: string; name: string }; range: AnalyticsRange;
  scope: 'published_video_sample'; metricPeriod: 'lifetime'; limit: 10;
  hasMore: boolean; nextCursor: string | null; items: FacebookVideo[];
  status: 'available' | 'unavailable'; reason: string | null; generatedAt: string;
  cache: { cached: boolean; expiresAt: string | null; refreshAvailableAt: string | null };
  financialAccess?: FacebookFinancialAccess;
}
export interface FacebookDaily { date: string; endTime: string; views: FacebookValue; uniqueViewers: FacebookValue; engagement: FacebookValue }
export interface FacebookRevenueVerification { rawTotal: number; firstBucketEnd: string; lastBucketEnd: string; buckets: number }
export interface FacebookReport {
  page: { id: string; name: string };
  graphVersion: string;
  range: AnalyticsRange;
  period: { days: number; startDate: string; endDate: string; timeZone: 'UTC'; providerTimeZone: string | null };
  summary: { views: FacebookMetric; uniqueViewers: FacebookMetric; followers: FacebookMetric; engagement: FacebookMetric };
  daily: { status: 'available' | 'unavailable'; reason: string | null; items: FacebookDaily[] };
  posts: {
    status: 'available' | 'unavailable'; reason: string | null;
    metricPeriod: 'lifetime'; scope: 'bounded_published_posts_sample'; limit: number; hasMore: boolean;
    items: { id: string; message: string; createdAt: string | null; url: string | null; views: FacebookMetric; engagement: FacebookMetric; reactions: FacebookValue; comments: FacebookValue; shares: FacebookValue }[];
  };
  videos: { status: 'unavailable'; reason: string | null };
  reels: { status: 'unavailable'; reason: string | null };
  revenue: { contentMonetizationEarnings: FacebookMoneyMetric; approximateEarnings: FacebookMoneyMetric };
  revenueVerification?: { contentMonetizationEarnings: FacebookRevenueVerification | null; approximateEarnings: FacebookRevenueVerification | null };
  generatedAt: string;
  cache: { cached: boolean; expiresAt: string | null; refreshAvailableAt: string | null };
  financialAccess?: FacebookFinancialAccess;
}
export interface FacebookMonthly { month: string; reportedBuckets: number; views: FacebookValue; engagement: FacebookValue }
const record = (value: unknown): Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
const text = (value: unknown) => typeof value === 'string' ? value.trim() : '';
const count = (value: unknown): FacebookValue => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;
function timestamp(value: unknown): string | null {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})$/.test(value)
    || !Number.isFinite(Date.parse(value)) || Number(value.slice(11, 13)) > 23 || Number(value.slice(14, 16)) > 59 || Number(value.slice(17, 19)) > 59) return null;
  const day = new Date(`${value.slice(0, 10)}T00:00:00Z`);
  return Number.isFinite(day.getTime()) && day.toISOString().slice(0, 10) === value.slice(0, 10) ? value : null;
}
const invalid = () => new ApiError(502, 'facebook_analytics_invalid_response');
function date(value: unknown): string {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const parsed = new Date(`${value}T00:00:00Z`);
    if (Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value) return value;
  }
  throw invalid();
}
function rows(value: unknown): Record<string, unknown>[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.some(row => row === null || typeof row !== 'object' || Array.isArray(row))) throw invalid();
  return value as Record<string, unknown>[];
}
function availability(value: unknown): 'available' | 'unavailable' {
  if (value !== 'available' && value !== 'unavailable') throw invalid();
  return value;
}
function metric(value: unknown, fallbackPeriod: FacebookMetricPeriod, monetary = false): FacebookMetric {
  const source = record(value);
  const rawValue = monetary && typeof source.value === 'number' && Number.isFinite(source.value) ? source.value : count(source.value);
  const available = source.status === 'available' && rawValue !== null && source.period === fallbackPeriod;
  const period = ['day_sum', 'week', 'days_28', 'current', 'lifetime'].includes(text(source.period)) ? source.period as FacebookMetricPeriod : fallbackPeriod;
  const coverage = record(source.coverage);
  return {
    status: available ? 'available' : 'unavailable', value: available ? rawValue : null,
    source: text(source.source), reason: text(source.reason) || (source.status === 'available' && source.period !== fallbackPeriod ? 'unsupported_period' : available ? null : 'no_data'), period, asOf: timestamp(source.asOf),
    ...(count(coverage.expectedDays) !== null && count(coverage.observedDays) !== null && typeof coverage.complete === 'boolean' ? { coverage: { expectedDays: coverage.expectedDays as number, observedDays: coverage.observedDays as number, complete: coverage.complete } } : {}),
  };
}
function money(value: unknown, period: FacebookMetricPeriod = 'day_sum'): FacebookMoneyMetric {
  const source = record(value);
  const base = metric(source, period, true);
  const currency = /^[A-Z]{3}$/.test(text(source.currency)) ? text(source.currency) : null;
  const unit = text(source.unit) || null;
  // The current connector leaves both fields null. Never infer a currency or a cents conversion.
  return currency && unit === 'major_currency'
    ? { ...base, currency, unit }
    : { ...base, status: 'unavailable', value: null, reason: base.status === 'available' ? 'unknown_currency_unit' : base.reason, currency, unit };
}
export function parseFacebookConfiguration(value: unknown): FacebookConfiguration {
  const source = record(value);
  if (typeof source.configured !== 'boolean') throw invalid();
  return { configured: source.configured, pageId: text(source.pageId) || null, graphVersion: text(source.graphVersion) || null };
}
export function parseFacebookFinancialAccess(value: unknown): FacebookFinancialAccess {
  const source = record(value);
  if (!['owner_only', 'newsroom_viewers'].includes(text(source.visibility)) || typeof source.canViewFinancials !== 'boolean'
    || typeof source.canManage !== 'boolean') throw invalid();
  return { visibility: source.visibility as FacebookFinancialAccess['visibility'], canViewFinancials: source.canViewFinancials, canManage: source.canManage };
}
export function parseFacebookConnection(value: unknown): FacebookConnection {
  const source = record(value), page = record(source.page);
  if (typeof source.configured !== 'boolean' || typeof source.connected !== 'boolean'
    || !['oauth', 'server_token', 'none'].includes(text(source.source))
    || typeof source.videoInsights !== 'boolean' || !Array.isArray(source.scopes)
    || source.scopes.length > 40 || source.scopes.some(scope => typeof scope !== 'string' || !/^[a-z_]{1,100}$/.test(scope))
    || source.connected && !/^[1-9]\d{0,24}$/.test(text(page.id))) throw invalid();
  return {
    configured: source.configured, connected: source.connected,
    page: /^[1-9]\d{0,24}$/.test(text(page.id)) ? { id: text(page.id), name: text(page.name) || 'Facebook Page' } : null,
    profileId: text(source.profileId) || null, scopes: [...source.scopes] as string[], videoInsights: source.videoInsights,
    connectedAt: timestamp(source.connectedAt), expiresAt: timestamp(source.expiresAt), source: source.source as FacebookConnection['source'],
  };
}
export function facebookAuthorizationDestination(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname === 'www.facebook.com' && !url.port && !url.username && !url.password
      && url.pathname === '/v27.0/dialog/oauth' && !url.hash ? url.href : null;
  } catch { return null; }
}
export function navigateToFacebook(url: string): void { window.location.assign(url); }
export function parseFacebookVideoReport(value: unknown, range: AnalyticsRange): FacebookVideoReport {
  const source = record(value), page = record(source.page), cache = record(source.cache);
  const generatedAt = timestamp(source.generatedAt), status = availability(source.status), cursor = text(source.nextCursor) || null;
  if (source.range !== range || !/^[1-9]\d{0,24}$/.test(text(page.id)) || !generatedAt
    || source.scope !== 'published_video_sample' || source.metricPeriod !== 'lifetime' || source.limit !== 10
    || typeof source.hasMore !== 'boolean' || source.hasMore !== Boolean(cursor)
    || cursor && !/^[A-Za-z0-9_=-]{1,2048}$/.test(cursor)) throw invalid();
  const seen = new Set<string>();
  const items = rows(source.items);
  if (items.length > 10 || status === 'unavailable' && items.length) throw invalid();
  return {
    page: { id: text(page.id), name: text(page.name) || 'Facebook Page' }, range,
    scope: 'published_video_sample', metricPeriod: 'lifetime', limit: 10, hasMore: source.hasMore, nextCursor: cursor,
    status, reason: text(source.reason) || null, generatedAt,
    items: items.map(row => {
      const id = text(row.id), earnings = money(row.estimatedEarnings, 'lifetime');
      if (!/^[1-9]\d{0,24}$/.test(id) || seen.has(id)) throw invalid();
      seen.add(id);
      const verified = earnings.source === 'total_video_ad_break_earnings' && earnings.currency === 'USD' && earnings.unit === 'major_currency';
      return { id, title: text(row.title), createdAt: timestamp(row.createdAt), url: facebookHref(row.url), views: metric(row.views, 'lifetime'),
        ...(record(row.postViews).source === 'post_video_views' ? { postViews: metric(row.postViews, 'lifetime') } : {}),
        ...(record(row.reelPlays).source === 'fb_reels_total_plays' ? { reelPlays: metric(row.reelPlays, 'lifetime') } : {}),
        estimatedEarnings: verified ? earnings : { ...earnings, status: 'unavailable', value: null, reason: earnings.status === 'unavailable' ? earnings.reason : 'unknown_currency_unit' } };
    }),
    cache: { cached: cache.cached === true, expiresAt: timestamp(cache.expiresAt), refreshAvailableAt: timestamp(cache.refreshAvailableAt) },
    ...(source.financialAccess ? { financialAccess: parseFacebookFinancialAccess(source.financialAccess) } : {}),
  };
}
function revenueVerification(value: unknown): FacebookRevenueVerification | null {
  const source = record(value);
  const firstBucketEnd = timestamp(source.firstBucketEnd), lastBucketEnd = timestamp(source.lastBucketEnd);
  const buckets = count(source.buckets);
  return typeof source.rawTotal === 'number' && Number.isFinite(source.rawTotal) && firstBucketEnd && lastBucketEnd && buckets !== null
    ? { rawTotal: source.rawTotal, firstBucketEnd, lastBucketEnd, buckets } : null;
}
export function parseFacebookReport(value: unknown, range: AnalyticsRange): FacebookReport {
  const source = record(value), page = record(source.page), period = record(source.period), summary = record(source.summary), daily = record(source.daily), posts = record(source.posts), revenue = record(source.revenue), cache = record(source.cache);
  const startDate = date(period.startDate), endDate = date(period.endDate), generatedAt = timestamp(source.generatedAt), id = text(page.id), days = Number(range.slice(0, -1));
  if (source.range !== range || period.days !== days || period.timeZone !== 'UTC' || !id || !generatedAt || !text(source.graphVersion)
    || Date.parse(`${endDate}T00:00:00Z`) - Date.parse(`${startDate}T00:00:00Z`) !== (days - 1) * 86400000
    || posts.metricPeriod !== 'lifetime' || posts.scope !== 'bounded_published_posts_sample' || count(posts.limit) === null || Number(posts.limit) > 25) throw invalid();
  const dailyStatus = availability(daily.status), postStatus = availability(posts.status);
  const seen = new Set<string>();
  const dailyItems = dailyStatus === 'available' ? rows(daily.items).map(row => {
    const day = date(row.date), endTime = timestamp(row.endTime);
    if (!endTime || day !== endTime.slice(0, 10) || seen.has(day)) throw invalid();
    seen.add(day);
    return { date: day, endTime, views: count(row.views), uniqueViewers: count(row.uniqueViewers), engagement: count(row.engagement) };
  }).sort((a, b) => a.date.localeCompare(b.date)) : [];
  const postItems = postStatus === 'available' ? rows(posts.items).slice(0, Number(posts.limit)).map(row => ({
    id: text(row.id), message: text(row.message), createdAt: timestamp(row.createdAt), url: facebookHref(row.url),
    views: metric(row.views, 'lifetime'), engagement: metric(row.engagement, 'lifetime'), reactions: count(row.reactions), comments: count(row.comments), shares: count(row.shares),
  })) : [];
  return {
    page: { id, name: text(page.name) || 'Facebook Page' }, graphVersion: text(source.graphVersion), range,
    period: { days, startDate, endDate, timeZone: 'UTC', providerTimeZone: text(period.providerTimeZone) || null },
    summary: { views: metric(summary.views, 'day_sum'), uniqueViewers: metric(summary.uniqueViewers, range === '28d' ? 'days_28' : 'week'), followers: metric(summary.followers, 'current'), engagement: metric(summary.engagement, 'day_sum') },
    daily: { status: dailyStatus, reason: text(daily.reason) || null, items: dailyItems },
    posts: { status: postStatus, reason: text(posts.reason) || null, metricPeriod: 'lifetime', scope: 'bounded_published_posts_sample', limit: Number(posts.limit), hasMore: posts.hasMore === true, items: postItems },
    videos: { status: 'unavailable', reason: text(record(source.videos).reason) || 'read_endpoint_unverified' },
    reels: { status: 'unavailable', reason: text(record(source.reels).reason) || 'read_endpoint_unverified' },
    revenue: { contentMonetizationEarnings: money(revenue.contentMonetizationEarnings), approximateEarnings: money(revenue.approximateEarnings) },
    ...(record(source.financialAccess).canManage === true && record(source.financialAccess).canViewFinancials === true && source.revenueVerification ? {
      revenueVerification: { contentMonetizationEarnings: revenueVerification(record(source.revenueVerification).contentMonetizationEarnings),
        approximateEarnings: revenueVerification(record(source.revenueVerification).approximateEarnings) },
    } : {}),
    generatedAt, cache: { cached: cache.cached === true, expiresAt: timestamp(cache.expiresAt), refreshAvailableAt: timestamp(cache.refreshAvailableAt) },
    ...(source.financialAccess ? { financialAccess: parseFacebookFinancialAccess(source.financialAccess) } : {}),
  };
}
export function facebookHref(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.port || !['facebook.com', 'www.facebook.com', 'm.facebook.com', 'fb.watch'].includes(url.hostname) || url.username || url.password) return null;
    const safe = new URL(url.origin + url.pathname);
    for (const key of ['id', 'story_fbid', 'v']) {
      const entry = url.searchParams.get(key);
      if (entry && /^[A-Za-z0-9_-]{1,100}$/.test(entry)) safe.searchParams.set(key, entry);
    }
    return safe.href;
  } catch { return null; }
}
export const formatFacebookCount = (value: FacebookValue | undefined) => value === null || value === undefined ? '—' : new Intl.NumberFormat('en', { maximumFractionDigits: 0 }).format(value);
export function formatFacebookMoney(value: FacebookMoneyMetric | undefined): string {
  if (!value || value.status !== 'available' || value.value === null || !value.currency || value.unit !== 'major_currency') return '—';
  try { return new Intl.NumberFormat('en', { style: 'currency', currency: value.currency, currencyDisplay: 'code' }).format(value.value); }
  catch { return '—'; }
}
export function facebookReason(reason: string | null | undefined): string {
  switch (reason) {
    case 'no_data': return 'Meta did not return a measurement.';
    case 'unsupported_period': return 'Meta does not provide this metric for the selected reporting period.';
    case 'incomplete_coverage': return 'Some expected daily buckets are missing. No complete-window total has been assumed.';
    case 'aggregation_end_mismatch': return 'The provider’s audience bucket does not match the report cutoff.';
    case 'unsupported_metric': return 'This metric is not supported by the current Page reporting connection.';
    case 'unknown_currency_unit': return 'Currency and monetary units are unverified. The amount remains unavailable.';
    case 'additional_permission_required': return 'Additional Page permissions are needed for this report.';
    case 'facebook_analytics_video_insights_required': return 'Reconnect Facebook with read-only video reporting permission to request video earnings.';
    case 'financial_access_restricted': return 'Financial figures are visible only to the owner. Page performance remains available to authorized viewers.';
    case 'read_endpoint_unverified': return 'A supported read-only report has not been verified for this content type.';
    case 'facebook_analytics_permission_denied': return 'The Page connection does not have permission to read this report.';
    case 'facebook_analytics_metric_unavailable': return 'Meta does not provide this metric for the Page or current API version.';
    case 'facebook_analytics_reconnect_required': case 'facebook_analytics_token_invalid': return 'The Facebook Page authorization needs to be renewed.';
    case 'facebook_analytics_rate_limited': return 'Meta temporarily limited this report. Try again later.';
    default: return 'Meta could not provide this measurement. No zero value has been assumed.';
  }
}
export function groupFacebookMonths(daily: FacebookDaily[]): FacebookMonthly[] {
  const groups = new Map<string, FacebookDaily[]>();
  for (const day of daily) { const key = day.date.slice(0, 7), rows = groups.get(key) || []; rows.push(day); groups.set(key, rows); }
  return [...groups].sort(([a], [b]) => a.localeCompare(b)).map(([month, days]) => {
    const total = (key: 'views' | 'engagement') => {
      if (days.some(day => day[key] === null)) return null;
      const sum = days.reduce((value, day) => value + day[key]!, 0);
      return Number.isSafeInteger(sum) ? sum : null;
    };
    return { month, reportedBuckets: days.length, views: total('views'), engagement: total('engagement') };
  });
}
export const formatFacebookMonth = (month: string) => new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${month}-01T00:00:00Z`));
