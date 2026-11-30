import { ApiError } from '../api';
import type { AnalyticsRange } from './types';

export type InstagramValue = number | null;
export type InstagramMetricPeriod = 'current' | 'requested_window' | 'lifetime';
export interface InstagramMetric {
  status: 'available' | 'unavailable'; value: InstagramValue; source: string;
  period: InstagramMetricPeriod; asOf: string | null; reason: string | null;
}
export interface InstagramConfiguration { configured: boolean; pageId: string | null; accountId: string | null; graphVersion: string | null }
export interface InstagramDaily { date: string; endTime: string; reach: InstagramValue }
export interface InstagramMedia {
  id: string; caption: string | null; type: 'IMAGE' | 'VIDEO' | 'CAROUSEL_ALBUM'; productType: 'FEED' | 'REELS' | 'STORY';
  createdAt: string; url: string | null;
  metrics: Record<'views' | 'reach' | 'interactions' | 'likes' | 'comments' | 'saves' | 'shares', InstagramMetric>;
}
export interface InstagramMediaSection {
  status: 'available' | 'unavailable'; reason: string | null; metricPeriod: 'lifetime';
  scope: 'bounded_owned_media_sample' | 'current_stories_snapshot'; limit: number; hasMore: boolean; items: InstagramMedia[];
}
export interface InstagramAudience {
  status: 'available' | 'unavailable'; reason: string | null; source: string; period: 'lifetime';
  timeframe: 'this_month'; breakdown: 'country'; items: { label: string; value: number }[];
}
export interface InstagramReport {
  account: { id: string; username: string; name: string | null; accountType: 'PROFESSIONAL' };
  page: { id: string }; graphVersion: string; range: AnalyticsRange;
  period: { days: number; startDate: string; endDate: string; timeZone: 'UTC'; providerTimeZone: string | null };
  summary: Record<'followers' | 'views' | 'reach' | 'accountsEngaged' | 'interactions' | 'profileViews', InstagramMetric>;
  daily: { status: 'available' | 'unavailable'; reason: string | null; items: InstagramDaily[] };
  media: InstagramMediaSection; stories: InstagramMediaSection;
  audience: Record<'followers' | 'reached' | 'engaged', InstagramAudience>;
  monetization: { status: 'unavailable'; reason: 'not_supported' };
  generatedAt: string; cache: { cached: boolean; expiresAt: string | null; refreshAvailableAt: string | null };
}
const record = (value: unknown): Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
const text = (value: unknown, maximum = 300) => typeof value === 'string' && value.length <= maximum ? value.trim() : '';
const count = (value: unknown): InstagramValue => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;
const identifier = (value: unknown) => typeof value === 'string' && /^[1-9]\d{0,29}$/.test(value) ? value : null;
const invalid = () => new ApiError(502, 'instagram_analytics_invalid_response');
function date(value: unknown): string {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const parsed = new Date(`${value}T00:00:00Z`);
    if (Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value) return value;
  }
  throw invalid();
}
function timestamp(value: unknown): string | null {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})$/.test(value)
    || !Number.isFinite(Date.parse(value)) || Number(value.slice(11, 13)) > 23 || Number(value.slice(14, 16)) > 59 || Number(value.slice(17, 19)) > 59) return null;
  try { date(value.slice(0, 10)); return value; } catch { return null; }
}
function availability(value: unknown): 'available' | 'unavailable' {
  if (value !== 'available' && value !== 'unavailable') throw invalid();
  return value;
}
function rows(value: unknown, maximum: number): Record<string, unknown>[] {
  if (!Array.isArray(value) || value.length > maximum || value.some(row => row === null || typeof row !== 'object' || Array.isArray(row))) throw invalid();
  return value as Record<string, unknown>[];
}
function metric(value: unknown, period: InstagramMetricPeriod): InstagramMetric {
  const source = record(value), number = count(source.value);
  const available = source.status === 'available' && number !== null && source.period === period && !source.reason;
  return {
    status: available ? 'available' : 'unavailable', value: available ? number : null, source: text(source.source, 100),
    period, asOf: timestamp(source.asOf), reason: available ? null : source.period !== period ? 'unsupported_period' : text(source.reason, 100) || 'no_data',
  };
}
export function instagramHref(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 2048) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.port || !['instagram.com', 'www.instagram.com'].includes(url.hostname)) return null;
    return url.origin + url.pathname;
  } catch { return null; }
}
export function parseInstagramConfiguration(value: unknown): InstagramConfiguration {
  const source = record(value);
  if (typeof source.configured !== 'boolean') throw invalid();
  const pageId = identifier(source.pageId), accountId = identifier(source.accountId), graphVersion = source.graphVersion === 'v27.0' ? 'v27.0' : null;
  if (source.configured && (!pageId || !accountId || !graphVersion)) throw invalid();
  return { configured: source.configured, pageId, accountId, graphVersion };
}
function mediaSection(value: unknown, scope: InstagramMediaSection['scope']): InstagramMediaSection {
  const source = record(value), status = availability(source.status), limit = count(source.limit);
  if (source.metricPeriod !== 'lifetime' || source.scope !== scope || limit === null || limit < 1 || limit > 5) throw invalid();
  const seen = new Set<string>();
  const items = status === 'available' ? rows(source.items, limit).map(row => {
    const id = identifier(row.id), createdAt = timestamp(row.createdAt), type = text(row.type), productType = text(row.productType), metrics = record(row.metrics);
    if (!id || seen.has(id) || !createdAt || !['IMAGE', 'VIDEO', 'CAROUSEL_ALBUM'].includes(type)
      || !(scope === 'current_stories_snapshot' ? productType === 'STORY' : productType === 'FEED' || productType === 'REELS')) throw invalid();
    seen.add(id);
    return {
      id, caption: text(row.caption, 10000) || null, type: type as InstagramMedia['type'], productType: productType as InstagramMedia['productType'], createdAt, url: instagramHref(row.url),
      metrics: { views: metric(metrics.views, 'lifetime'), reach: metric(metrics.reach, 'lifetime'), interactions: metric(metrics.interactions, 'lifetime'), likes: metric(metrics.likes, 'lifetime'), comments: metric(metrics.comments, 'lifetime'), saves: metric(metrics.saves, 'lifetime'), shares: metric(metrics.shares, 'lifetime') },
    };
  }) : [];
  return { status, reason: text(source.reason, 100) || null, metricPeriod: 'lifetime', scope, limit, hasMore: source.hasMore === true, items };
}
function audience(value: unknown, expectedSource: string): InstagramAudience {
  const source = record(value), status = availability(source.status);
  if (source.source !== expectedSource || source.period !== 'lifetime' || source.timeframe !== 'this_month' || source.breakdown !== 'country') throw invalid();
  const seen = new Set<string>();
  const items = status === 'available' ? rows(source.items, 250).map(row => {
    const label = text(row.label, 120), number = count(row.value);
    if (!label || seen.has(label) || number === null) throw invalid();
    seen.add(label); return { label, value: number };
  }) : [];
  return { status, reason: text(source.reason, 100) || null, source: expectedSource, period: 'lifetime', timeframe: 'this_month', breakdown: 'country', items };
}
export function parseInstagramReport(value: unknown, range: AnalyticsRange): InstagramReport {
  const source = record(value), account = record(source.account), page = record(source.page), period = record(source.period), summary = record(source.summary), daily = record(source.daily), demographics = record(source.audience), cache = record(source.cache);
  const days = Number(range.slice(0, -1)), startDate = date(period.startDate), endDate = date(period.endDate), generatedAt = timestamp(source.generatedAt), id = identifier(account.id), pageId = identifier(page.id), username = text(account.username, 30);
  if (source.range !== range || period.days !== days || period.timeZone !== 'UTC' || source.graphVersion !== 'v27.0' || !id || !pageId || !generatedAt
    || !/^[A-Za-z0-9_.]{1,30}$/.test(username) || account.accountType !== 'PROFESSIONAL'
    || Date.parse(`${endDate}T00:00:00Z`) - Date.parse(`${startDate}T00:00:00Z`) !== (days - 1) * 86400000) throw invalid();
  const status = availability(daily.status), seen = new Set<string>();
  const items = status === 'available' ? rows(daily.items, 100).map(row => {
    const day = date(row.date), endTime = timestamp(row.endTime);
    if (!endTime || day !== endTime.slice(0, 10) || seen.has(day)) throw invalid();
    seen.add(day); return { date: day, endTime, reach: count(row.reach) };
  }).sort((left, right) => Date.parse(left.endTime) - Date.parse(right.endTime)) : [];
  return {
    account: { id, username, name: text(account.name) || null, accountType: 'PROFESSIONAL' }, page: { id: pageId }, graphVersion: 'v27.0', range,
    period: { days, startDate, endDate, timeZone: 'UTC', providerTimeZone: text(period.providerTimeZone) || null },
    summary: { followers: metric(summary.followers, 'current'), views: metric(summary.views, 'requested_window'), reach: metric(summary.reach, 'requested_window'), accountsEngaged: metric(summary.accountsEngaged, 'requested_window'), interactions: metric(summary.interactions, 'requested_window'), profileViews: { ...metric(summary.profileViews, 'requested_window'), status: 'unavailable', value: null, reason: 'read_metric_unverified' } },
    daily: { status, reason: text(daily.reason, 100) || null, items },
    media: mediaSection(source.media, 'bounded_owned_media_sample'), stories: mediaSection(source.stories, 'current_stories_snapshot'),
    audience: { followers: audience(demographics.followers, 'follower_demographics'), reached: audience(demographics.reached, 'reached_audience_demographics'), engaged: audience(demographics.engaged, 'engaged_audience_demographics') },
    monetization: { status: 'unavailable', reason: 'not_supported' }, generatedAt,
    cache: { cached: cache.cached === true, expiresAt: timestamp(cache.expiresAt), refreshAvailableAt: timestamp(cache.refreshAvailableAt) },
  };
}
export const formatInstagramCount = (value: InstagramValue | undefined) => value === null || value === undefined ? '—' : new Intl.NumberFormat('en', { maximumFractionDigits: 0 }).format(value);
export function instagramReason(reason: string | null | undefined): string {
  switch (reason) {
    case 'no_data': return 'Meta did not return a measurement.';
    case 'unsupported_period': return 'This measurement is unavailable for the selected reporting period.';
    case 'read_metric_unverified': return 'A supported read-only metric has not been verified for this measurement.';
    case 'not_supported': return 'This measurement is not provided by the current Instagram Insights connection.';
    case 'unsupported_media_type': return 'This measurement is not supported for this content type.';
    case 'historical_data_unavailable': case 'historical_window_unavailable': return 'Meta does not provide this report for the requested historical window.';
    case 'insufficient_audience': case 'audience_threshold': case 'no_data_or_privacy_threshold': return 'Meta has not made this audience breakdown available. There may be insufficient data or privacy thresholds may apply.';
    case 'instagram_analytics_permission_denied': return 'The Instagram authorization does not have permission to read this measurement.';
    case 'instagram_analytics_metric_unavailable': return 'Meta does not provide this metric for the account, content type or current API version.';
    case 'instagram_analytics_unsupported_range': return 'Meta limits account Insights to 30 days per request. Choose 7 or 28 days for account totals and daily reach.';
    case 'instagram_analytics_reconnect_required': return 'The Instagram authorization needs to be renewed.';
    case 'instagram_analytics_rate_limited': return 'Meta temporarily limited this report. Try again later.';
    default: return 'Meta could not provide this measurement. No zero value has been assumed.';
  }
}
