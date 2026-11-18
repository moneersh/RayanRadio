import type { YouTubeCatalog, YouTubeVideo, YouTubeVideoPage } from '../types/youtube';

export const YOUTUBE_CHANNEL_URL = 'https://www.youtube.com/@RayanFMRadio';
export const isYouTubeVideoId = (id: unknown): id is string => typeof id === 'string' && /^[A-Za-z0-9_-]{11}$/.test(id);
export const youtubeWatchUrl = (id: string) => isYouTubeVideoId(id) ? `https://www.youtube.com/watch?v=${id}` : YOUTUBE_CHANNEL_URL;

export class YouTubeApiError extends Error {
  constructor(public code: 'configuration' | 'unavailable' | 'invalid_response' | 'catalog_changed') {
    super(code);
    this.name = 'YouTubeApiError';
  }
}

/** This public configuration is an origin; API credentials never reach Vue. */
export function resolveYouTubeApiOrigin(baseUrl: string | undefined, development = false): string | null {
  const configured = baseUrl?.trim();
  if (!configured) return '';
  if (!/^https?:\/\/[^/]+\/?$/i.test(configured) || /[\s\\@?#]/.test(configured)
    || [...configured].some(character => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127)) return null;
  try {
    const url = new URL(configured);
    const loopback = url.hostname === 'localhost' || url.hostname === '[::1]' || /^127\.\d+\.\d+\.\d+$/.test(url.hostname);
    if (url.username || url.password || url.pathname !== '/' || url.search || url.hash
      || (url.protocol !== 'https:' && !(development && url.protocol === 'http:' && loopback))) return null;
    return url.origin;
  } catch { return null; }
}

type Data = Record<string, unknown>;
const object = (value: unknown): value is Data => value !== null && typeof value === 'object' && !Array.isArray(value);
const text = (value: unknown): value is string => typeof value === 'string';
const count = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) >= 0;
const date = (value: unknown): string | null => text(value) && value.length <= 50 && Number.isFinite(Date.parse(value)) ? value : null;
const invalid = (): never => { throw new YouTubeApiError('invalid_response'); };

function thumbnail(value: unknown, id: string): string {
  if (!text(value) || !value) return '';
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password
      && ['i.ytimg.com', 'img.youtube.com'].includes(url.hostname)
      && (url.pathname.startsWith(`/vi/${id}/`) || url.pathname.startsWith(`/vi_webp/${id}/`)) ? url.href : '';
  } catch { return ''; }
}

function parseVideo(value: unknown): YouTubeVideo {
  if (!object(value) || !isYouTubeVideoId(value.id) || !text(value.title) || !text(value.description) || typeof value.embeddable !== 'boolean') return invalid();
  return {
    id: value.id, title: value.title, description: value.description,
    thumbnailUrl: thumbnail(value.thumbnailUrl, value.id), publishedAt: date(value.publishedAt),
    durationSeconds: typeof value.durationSeconds === 'number' && Number.isFinite(value.durationSeconds) && value.durationSeconds >= 0 ? value.durationSeconds : null,
    embeddable: value.embeddable,
    liveBroadcastContent: value.liveBroadcastContent === 'live' || value.liveBroadcastContent === 'upcoming' ? value.liveBroadcastContent : 'none',
    watchUrl: youtubeWatchUrl(value.id),
  };
}

async function requestJson(path: string, signal?: AbortSignal, cache: RequestCache = 'default'): Promise<unknown> {
  const origin = resolveYouTubeApiOrigin(import.meta.env.VITE_YOUTUBE_API_BASE_URL, import.meta.env.DEV);
  if (origin === null) throw new YouTubeApiError('configuration');
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal?.aborted) abort();
  signal?.addEventListener('abort', abort, { once: true });
  const timeout = setTimeout(abort, 15000);
  try {
    const response = await fetch(`${origin}${path}`, {
      method: 'GET', headers: { Accept: 'application/json' }, credentials: 'omit', signal: controller.signal, cache,
    });
    if (!response.ok) {
      if (response.status === 409) {
        let detail: unknown;
        try { detail = await response.json(); } catch { /* Only the known public code is exposed. */ }
        if (object(detail) && detail.error === 'catalog_changed') throw new YouTubeApiError('catalog_changed');
      }
      throw new YouTubeApiError('unavailable');
    }
    try { return await response.json(); }
    catch { throw new YouTubeApiError('invalid_response'); }
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', abort);
  }
}

export async function fetchYouTubeCatalog(signal?: AbortSignal, cache: RequestCache = 'default'): Promise<YouTubeCatalog> {
  const data = await requestJson('/api/programs', signal, cache);
  if (!object(data) || !object(data.channel) || !['handle', 'url'].every(key => text((data.channel as Data)[key]))
    || !(data.channel.id === null || text(data.channel.id)) || !(data.channel.title === null || text(data.channel.title))
    || !Array.isArray(data.categories) || !count(data.totalVideos)
    || !['ready', 'syncing', 'empty'].includes(String(data.status))) return invalid();
  const categories = data.categories.map(value => {
    if (!object(value) || !text(value.id) || !value.id || !text(value.title) || !count(value.videoCount)) return invalid();
    return { id: value.id, title: value.title, videoCount: value.videoCount };
  });
  const channel = data.channel;
  return {
    channel: { id: channel.id as string | null, handle: String(channel.handle), title: channel.title as string | null, url: YOUTUBE_CHANNEL_URL },
    categories: [...new Map(categories.map(category => [category.id, category])).values()],
    totalVideos: data.totalVideos, syncedAt: date(data.syncedAt), status: data.status as YouTubeCatalog['status'],
  };
}

export async function fetchYouTubeVideos({ category = '', cursor, signal, cache = 'default' }: { category?: string; cursor?: string | null; signal?: AbortSignal; cache?: RequestCache } = {}): Promise<YouTubeVideoPage> {
  const query = new URLSearchParams({ limit: '18' });
  if (category) query.set('category', category);
  if (cursor) query.set('cursor', cursor);
  const data = await requestJson(`/api/videos?${query}`, signal, cache);
  if (!object(data) || !Array.isArray(data.videos) || !(data.nextCursor === null || text(data.nextCursor) && data.nextCursor.length <= 4096)) return invalid();
  return { videos: data.videos.map(parseVideo), nextCursor: data.nextCursor || null, syncedAt: date(data.syncedAt) };
}
