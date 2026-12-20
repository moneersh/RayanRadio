import { ApiError } from '../api';
import { countryDisplayName } from './countryPresentation';
import type { AnalyticsRange } from './types';

type Measurement = number | null;
export interface YouTubeChannel { id: string; title: string; thumbnail: string | null }
export interface YouTubeConnection {
  configured: boolean;
  connected: boolean;
  channel: YouTubeChannel | null;
  scopes: string[];
  monetary: boolean;
  connectedAt: string | null;
}
export interface YouTubeLiveReport {
  status: 'available' | 'unavailable';
  reason: string | null;
  streams: { videoId: string; title: string; thumbnailUrl: string | null; concurrentViewers: Measurement; actualStartTime: string | null }[];
  generatedAt: string;
}
export interface YouTubeDaily {
  date: string;
  views: Measurement;
  estimatedMinutesWatched: Measurement;
  subscribersGained: Measurement;
  subscribersLost: Measurement;
}
export interface YouTubeMonthly extends Omit<YouTubeDaily, 'date'> {
  month: string;
  reportedDays: number;
}
export interface YouTubeReport {
  channel: YouTubeChannel;
  channelId: string;
  range: AnalyticsRange;
  period: { days: number; startDate: string; endDate: string; timeZone: 'America/Los_Angeles'; dataThrough: string | null };
  summary: {
    views: Measurement;
    estimatedMinutesWatched: Measurement;
    subscribersGained: Measurement;
    subscribersLost: Measurement;
    averageViewDuration: Measurement;
    likes: Measurement;
    comments: Measurement;
  };
  daily: YouTubeDaily[];
  videos: { videoId: string; title: string; thumbnailUrl: string | null; views: Measurement; estimatedMinutesWatched: Measurement; averageViewDuration: Measurement; likes: Measurement; comments: Measurement }[];
  countries: { country: string; views: Measurement; estimatedMinutesWatched: Measurement }[];
  revenue: {
    status: 'available' | 'not_authorized' | 'unavailable';
    reason: string | null;
    currency: 'USD';
    estimatedRevenue: Measurement;
    estimatedAdRevenue: Measurement;
    monetizedPlaybacks: Measurement;
    cpm: Measurement;
    playbackBasedCpm: Measurement;
    rpm: Measurement;
  };
  generatedAt: string;
  cache: { cached: boolean; expiresAt: string | null; refreshAvailableAt: string | null };
}

const record = (value: unknown): Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
const text = (value: unknown) => typeof value === 'string' ? value.trim() : '';
const measurement = (value: unknown): Measurement => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
const likeAdjustment = (value: unknown): Measurement => typeof value === 'number' && Number.isSafeInteger(value) ? value : null;
const monetaryValue = (value: unknown): Measurement => typeof value === 'number' && Number.isFinite(value) ? value : null;
const timestamp = (value: unknown) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(value) && Number.isFinite(Date.parse(value)) ? value : null;
const invalid = () => new ApiError(502, 'youtube_analytics_invalid_response');
function date(value: unknown): string | null {
  if (value === null || value === undefined) return null;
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
function channel(value: unknown): YouTubeChannel | null {
  const source = record(value);
  const id = text(source.id);
  return id ? { id, title: text(source.title) || id, thumbnail: text(source.thumbnail) || null } : null;
}

export function parseYouTubeConnection(value: unknown): YouTubeConnection {
  const source = record(value);
  const parsedChannel = channel(source.channel);
  if (typeof source.configured !== 'boolean' || typeof source.connected !== 'boolean' || typeof source.monetary !== 'boolean'
    || (source.connected && !parsedChannel)) throw invalid();
  return {
    configured: source.configured, connected: source.connected, channel: parsedChannel,
    monetary: source.monetary, connectedAt: timestamp(source.connectedAt),
    scopes: Array.isArray(source.scopes) ? source.scopes.filter((scope): scope is string => typeof scope === 'string') : [],
  };
}

export function parseYouTubeReport(value: unknown, range: AnalyticsRange): YouTubeReport {
  const source = record(value), period = record(source.period), summary = record(source.summary), revenue = record(source.revenue), cache = record(source.cache);
  const parsedChannel = channel(source.channel), startDate = date(period.startDate), endDate = date(period.endDate), generatedAt = timestamp(source.generatedAt);
  const days = Number(range.slice(0, -1));
  if (source.range !== range || period.days !== days || !parsedChannel || parsedChannel.id !== source.channelId || !startDate || !endDate
    || period.timeZone !== 'America/Los_Angeles' || !generatedAt || Date.parse(`${endDate}T00:00:00Z`) - Date.parse(`${startDate}T00:00:00Z`) !== (days - 1) * 86400000
    || !['available', 'not_authorized', 'unavailable'].includes(text(revenue.status)) || revenue.currency !== 'USD') throw invalid();
  const revenueAvailable = revenue.status === 'available';
  const views = measurement(summary.views);
  const estimatedRevenue = revenueAvailable ? monetaryValue(revenue.estimatedRevenue) : null;
  return {
    channel: parsedChannel, channelId: parsedChannel.id, range,
    period: { days, startDate, endDate, timeZone: 'America/Los_Angeles', dataThrough: date(period.dataThrough) },
    summary: {
      views, estimatedMinutesWatched: measurement(summary.estimatedMinutesWatched), subscribersGained: measurement(summary.subscribersGained),
      subscribersLost: measurement(summary.subscribersLost), averageViewDuration: measurement(summary.averageViewDuration), likes: likeAdjustment(summary.likes), comments: measurement(summary.comments),
    },
    daily: rows(source.daily).map(row => {
      const day = date(row.date);
      if (!day || day < startDate || day > endDate) throw invalid();
      return { date: day, views: measurement(row.views), estimatedMinutesWatched: measurement(row.estimatedMinutesWatched), subscribersGained: measurement(row.subscribersGained), subscribersLost: measurement(row.subscribersLost) };
    }).sort((a, b) => a.date.localeCompare(b.date)),
    videos: rows(source.videos).map(row => ({ videoId: text(row.videoId), title: text(row.title), thumbnailUrl: text(row.thumbnailUrl) || null, views: measurement(row.views), estimatedMinutesWatched: measurement(row.estimatedMinutesWatched), averageViewDuration: measurement(row.averageViewDuration), likes: likeAdjustment(row.likes), comments: measurement(row.comments) })),
    countries: rows(source.countries).map(row => ({ country: text(row.country), views: measurement(row.views), estimatedMinutesWatched: measurement(row.estimatedMinutesWatched) })),
    revenue: {
      status: revenue.status as YouTubeReport['revenue']['status'], reason: text(revenue.reason) || null, currency: 'USD', estimatedRevenue,
      estimatedAdRevenue: revenueAvailable ? monetaryValue(revenue.estimatedAdRevenue) : null,
      monetizedPlaybacks: revenueAvailable ? measurement(revenue.monetizedPlaybacks) : null,
      cpm: revenueAvailable ? measurement(revenue.cpm) : null, playbackBasedCpm: revenueAvailable ? measurement(revenue.playbackBasedCpm) : null,
      rpm: revenueAvailable && estimatedRevenue !== null && views !== null && views > 0 ? monetaryValue(revenue.rpm) ?? estimatedRevenue / views * 1000 : null,
    },
    generatedAt,
    cache: { cached: cache.cached === true, expiresAt: timestamp(cache.expiresAt), refreshAvailableAt: timestamp(cache.refreshAvailableAt) },
  };
}

export function authorizationDestination(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    return url.origin === 'https://accounts.google.com' && url.pathname === '/o/oauth2/v2/auth' && !url.username && !url.password && !url.hash ? url.href : null;
  } catch { return null; }
}

export function parseYouTubeLiveReport(value: unknown): YouTubeLiveReport {
  const source = record(value);
  const generatedAt = timestamp(source.generatedAt);
  if (!generatedAt || (source.status !== 'available' && source.status !== 'unavailable')) throw invalid();
  return {
    status: source.status, reason: text(source.reason) || null, generatedAt,
    streams: source.status === 'available' ? rows(source.streams).map(row => ({
      videoId: text(row.videoId), title: text(row.title), thumbnailUrl: text(row.thumbnailUrl) || null,
      concurrentViewers: measurement(row.concurrentViewers), actualStartTime: timestamp(row.actualStartTime),
    })) : [],
  };
}

export function navigateToYouTube(destination: string): void { window.location.assign(destination); }
/** Group only returned daily rows; an unknown measurement never becomes a zero subtotal. */
export function groupYouTubeMonths(daily: YouTubeDaily[]): YouTubeMonthly[] {
  const months = new Map<string, YouTubeDaily[]>();
  for (const day of daily) {
    const month = day.date.slice(0, 7);
    const days = months.get(month) || [];
    days.push(day);
    months.set(month, days);
  }
  return [...months].sort(([a], [b]) => a.localeCompare(b)).map(([month, days]) => {
    const total = (key: keyof Omit<YouTubeDaily, 'date'>): Measurement => days.some(day => day[key] === null) ? null : days.reduce((sum, day) => sum + day[key]!, 0);
    return { month, reportedDays: days.length, views: total('views'), estimatedMinutesWatched: total('estimatedMinutesWatched'), subscribersGained: total('subscribersGained'), subscribersLost: total('subscribersLost') };
  });
}
export const formatYouTubeMonth = (month: string) => new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${month}-01T00:00:00Z`));
export function formatWatchHours(minutes: Measurement | undefined): string {
  if (minutes === null || minutes === undefined) return '—';
  const hours = minutes / 60;
  return hours > 0 && hours < .01 ? '<0.01' : new Intl.NumberFormat('en', { maximumFractionDigits: 2 }).format(hours);
}
export const formatMoney = (value: Measurement | undefined) => value === null || value === undefined ? '—' : new Intl.NumberFormat('en', { style: 'currency', currency: 'USD' }).format(value);
export const formatLikes = (value: Measurement | undefined) => value === null || value === undefined ? '—' : new Intl.NumberFormat('en', { maximumFractionDigits: 0 }).format(value);
export function countryName(value: string): string {
  const displayName = countryDisplayName(value);
  if (displayName !== value) return displayName;
  if (value === 'ZZ') return 'Unknown country';
  if (/^[A-Z]{2}$/.test(value) && typeof Intl.DisplayNames !== 'undefined') {
    try { return new Intl.DisplayNames('en', { type: 'region' }).of(value) || value; } catch { /* Keep the actual country code. */ }
  }
  return value || 'Unknown country';
}
export const videoHref = (id: string) => /^[A-Za-z0-9_-]{11}$/.test(id) ? `https://www.youtube.com/watch?v=${id}` : null;
