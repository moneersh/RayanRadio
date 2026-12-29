import { ApiError } from '../api';
import { CMS_TIME_ZONE, CMS_TIME_ZONE_LABEL } from '../time';
import type { AnalyticsRange, MetricValue, WebsiteAnalyticsReport } from './types';

const record = (value: unknown): Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
const text = (value: unknown) => typeof value === 'string' ? value : '';
const optionalText = (value: unknown) => text(value) || null;
const rows = (value: unknown): Record<string, unknown>[] => {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.some(item => item === null || typeof item !== 'object' || Array.isArray(item))) throw new ApiError(502, 'analytics_invalid_response');
  return value as Record<string, unknown>[];
};
function date(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const parsed = new Date(`${value}T00:00:00Z`);
    if (Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value) return value;
  }
  throw new ApiError(502, 'analytics_invalid_response');
}
const timestamp = (value: unknown) => typeof value === 'string' && Number.isFinite(Date.parse(value)) ? value : null;

/** Missing or invalid measurements stay unavailable; they never become zero. */
export function measurement(value: unknown): MetricValue {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
}

export function parseReport(value: unknown, range: AnalyticsRange): WebsiteAnalyticsReport {
  const source = record(value);
  const period = record(source.period);
  const summary = record(source.summary);
  const cache = record(source.cache);
  const quality = record(source.dataQuality);
  const generatedAt = timestamp(source.generatedAt);
  if (source.range !== range || !generatedAt || period.days !== Number(range.slice(0, -1))) throw new ApiError(502, 'analytics_invalid_response');
  const rate = measurement(summary.engagementRate);
  return {
    propertyId: typeof source.propertyId === 'number' && Number.isSafeInteger(source.propertyId) ? String(source.propertyId) : optionalText(source.propertyId),
    range,
    period: { days: period.days as number, startDate: date(period.startDate), endDate: date(period.endDate), timeZone: optionalText(period.timeZone) },
    summary: {
      activeUsers: measurement(summary.activeUsers), totalUsers: measurement(summary.totalUsers),
      screenPageViews: measurement(summary.screenPageViews), sessions: measurement(summary.sessions),
      newUsers: measurement(summary.newUsers), engagementRate: rate !== null && rate <= 1 ? rate : null,
      averageSessionDuration: measurement(summary.averageSessionDuration),
    },
    daily: rows(source.daily).map(row => {
      const day = date(row.date);
      if (!day) throw new ApiError(502, 'analytics_invalid_response');
      return { date: day, activeUsers: measurement(row.activeUsers), sessions: measurement(row.sessions), screenPageViews: measurement(row.screenPageViews) };
    }),
    pages: rows(source.pages).map(row => ({
      pagePath: text(row.pagePath), screenPageViews: measurement(row.screenPageViews),
      activeUsers: measurement(row.activeUsers), averageSessionDuration: measurement(row.averageSessionDuration),
    })),
    countries: rows(source.countries).map(row => ({ country: text(row.country), activeUsers: measurement(row.activeUsers) })),
    channels: rows(source.channels).map(row => ({ channel: text(row.channel), sessions: measurement(row.sessions) })),
    sources: rows(source.sources).map(row => ({ sourceMedium: text(row.sourceMedium), sessions: measurement(row.sessions) })),
    events: rows(source.events).map(row => ({ eventName: text(row.eventName), eventCount: measurement(row.eventCount) })),
    languages: rows(source.languages).map(row => ({
      pagePath: text(row.pagePath), language: text(row.language), screenPageViews: measurement(row.screenPageViews),
    })),
    generatedAt,
    cache: { cached: cache.cached === true, expiresAt: timestamp(cache.expiresAt), refreshAvailableAt: timestamp(cache.refreshAvailableAt) },
    dataQuality: {
      subjectToThresholding: quality.subjectToThresholding === true,
      dataLossFromOtherRow: quality.dataLossFromOtherRow === true,
      sampling: rows(quality.sampling).map(row => ({ report: text(row.report), samplesReadCount: row.samplesReadCount === undefined || row.samplesReadCount === null ? null : String(row.samplesReadCount), samplingSpaceSize: row.samplingSpaceSize === undefined || row.samplingSpaceSize === null ? null : String(row.samplingSpaceSize) })),
      currencyCode: optionalText(quality.currencyCode),
    },
  };
}

export const formatCount = (value: MetricValue | undefined) => value === null || value === undefined ? '—' : new Intl.NumberFormat('en', { maximumFractionDigits: 0 }).format(value);
export const formatRate = (value: MetricValue | undefined) => value === null || value === undefined ? '—' : new Intl.NumberFormat('en', { style: 'percent', maximumFractionDigits: 1 }).format(value);
export function formatDuration(value: MetricValue | undefined) {
  if (value === null || value === undefined) return '—';
  const seconds = Math.round(value);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  return minutes < 60 ? `${minutes}m ${seconds % 60}s` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

export function formatDate(value: string | null, short = false) {
  if (!value) return '—';
  // Provider calendar buckets are dates, not instants to convert between zones.
  return new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', ...(short ? {} : { year: 'numeric' }), timeZone: 'UTC' }).format(new Date(`${value}T00:00:00Z`));
}

export function formatTimestamp(value: string | null) {
  if (!value) return '—';
  return new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: CMS_TIME_ZONE, timeZoneName: 'short' }).format(new Date(value));
}

export const formatTimeZone = (value: string | null) => value === CMS_TIME_ZONE ? CMS_TIME_ZONE_LABEL : value;
