import type { NewsAlternate, NewsArchive, NewsArticle, NewsLocale, NewsPost } from '../types/news';
import { resolveStaffApiOrigin } from '../../staff/services/staffApi';

const MAX_RESPONSE_BYTES = 2097152;
const REQUEST_TIMEOUT = 10000;
const SITE_ORIGIN = 'https://rayanfm.net';
type Data = Record<string, unknown>;
const object = (value: unknown): value is Data => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const text = (value: unknown, max: number, empty = true): value is string => typeof value === 'string' && value.length <= max && (empty || Boolean(value.trim()));
const integer = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) >= 0;
const language = (value: unknown): value is NewsLocale => value === 'ar' || value === 'en';
const date = (value: unknown): value is string | null => value === null || text(value, 50) && Number.isFinite(Date.parse(value));
const invalid = (): never => { throw new NewsApiError(503); };

export class NewsApiError extends Error {
  constructor(public readonly status: number) { super('news_unavailable'); this.name = 'NewsApiError'; }
}

export function newsPath(locale: NewsLocale, page = 1): string {
  const query = new URLSearchParams();
  if (page > 1) query.set('page', String(page));
  if (locale === 'en') query.set('lang', 'en');
  const search = query.toString();
  return `/news/${search ? `?${search}` : ''}`;
}

export function newsArticlePath(slug: string, locale: NewsLocale): string {
  return `/news/${encodeURIComponent(slug)}/${locale === 'en' ? '?lang=en' : ''}`;
}

export function newsImageUrl(value: unknown): string {
  if (!text(value, 2048)) return '';
  if (!value) return '';
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && ['rayanfm.net', 'www.rayanfm.net', 'admin.rayanfm.net'].includes(url.hostname)
      && !url.username && !url.password && !url.port && !url.search && !url.hash
      && /^\/media\/[A-Za-z0-9_-]{1,100}\.(?:jpe?g|png|webp)$/.test(url.pathname) ? url.href : '';
  } catch { return ''; }
}

function publicArticleUrl(value: unknown, slug: string): value is string {
  if (!text(value, 2048, false)) return false;
  try {
    const url = new URL(value);
    return url.origin === SITE_ORIGIN && !url.username && !url.password && url.pathname === `/news/${slug}/` && !url.hash
      && (!url.search || url.search === '?lang=en');
  } catch { return false; }
}

function parsePost(value: unknown, article = false): NewsPost | NewsArticle {
  if (!object(value) || !text(value.id, 100, false) || !text(value.slug, 100, false)
    || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value.slug)
    || !text(value.title, 720, false) || !text(value.summary, 1280) || !text(value.author, 480)
    || !text(value.imageUrl, 2048) || value.imageUrl && !newsImageUrl(value.imageUrl)
    || !date(value.publishedAt) || !date(value.updatedAt)
    || !language(value.articleLanguage) || !language(value.originalLanguage)
    || typeof value.automaticTranslation !== 'boolean' || !publicArticleUrl(value.canonicalUrl, value.slug)
    || !Array.isArray(value.alternates) || value.alternates.length > 3
    || article && !text(value.body, 80000, false)) return invalid();
  const seen = new Set<string>();
  const alternates: NewsAlternate[] = value.alternates.map(entry => {
    if (!object(entry) || !(language(entry.language) || entry.language === 'x-default') || seen.has(entry.language)
      || !publicArticleUrl(entry.url, value.slug as string)) return invalid();
    seen.add(entry.language);
    return { language: entry.language, url: entry.url };
  });
  // Copy only public fields. A provider response never becomes executable markup.
  return {
    id: value.id, slug: value.slug, title: value.title, summary: value.summary, author: value.author,
    imageUrl: value.imageUrl, publishedAt: value.publishedAt, updatedAt: value.updatedAt,
    articleLanguage: value.articleLanguage, originalLanguage: value.originalLanguage,
    automaticTranslation: value.automaticTranslation, canonicalUrl: value.canonicalUrl, alternates,
    ...(article ? { body: value.body as string } : {}),
  };
}

export function parseNewsArchive(value: unknown): NewsArchive {
  if (!object(value) || !Array.isArray(value.posts) || value.posts.length > 100
    || !integer(value.page) || value.page < 1 || value.page > 10001 || !integer(value.total)
    || !(value.nextPage === null || integer(value.nextPage) && value.nextPage === value.page + 1 && value.nextPage <= 10001)) return invalid();
  const posts = value.posts.map(post => parsePost(post));
  if (new Set(posts.map(post => post.slug)).size !== posts.length || value.total < posts.length) return invalid();
  return { posts, page: value.page, total: value.total, nextPage: value.nextPage };
}

export function parseNewsArticle(value: unknown): NewsArticle {
  if (!object(value)) return invalid();
  return parsePost(value.post, true) as NewsArticle;
}

async function requestNews(path: string, signal?: AbortSignal): Promise<unknown> {
  const origin = resolveStaffApiOrigin(import.meta.env?.VITE_NEWS_API_BASE_URL || import.meta.env?.VITE_STAFF_API_BASE_URL, import.meta.env?.DEV);
  if (origin === null) throw new NewsApiError(503);
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal?.aborted) abort();
  signal?.addEventListener('abort', abort, { once: true });
  const timeout = setTimeout(abort, REQUEST_TIMEOUT);
  try {
    const response = await fetch(`${origin}${path}`, {
      method: 'GET', credentials: 'omit', cache: 'no-store', headers: { Accept: 'application/json' }, signal: controller.signal,
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new NewsApiError([400, 404, 410].includes(response.status) ? response.status : 503);
    }
    if (Number(response.headers.get('content-length')) > MAX_RESPONSE_BYTES) { await response.body?.cancel(); return invalid(); }
    const reader = response.body?.getReader();
    if (!reader) return invalid();
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > MAX_RESPONSE_BYTES) return invalid();
        chunks.push(value);
      }
    } finally { await reader.cancel().catch(() => {}); }
    if (controller.signal.aborted) throw new DOMException('Aborted', 'AbortError');
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
    try { return JSON.parse(new TextDecoder().decode(bytes)); } catch { return invalid(); }
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', abort);
  }
}

export async function fetchNewsArchive(page: number, locale: NewsLocale, signal?: AbortSignal): Promise<NewsArchive> {
  const query = new URLSearchParams({ page: String(page), lang: locale });
  const result = parseNewsArchive(await requestNews(`/api/news?${query}`, signal));
  if (result.page !== page) return invalid();
  return result;
}

export async function fetchNewsArticle(slug: string, locale: NewsLocale, signal?: AbortSignal): Promise<NewsArticle> {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || slug.length > 100) throw new NewsApiError(404);
  const result = parseNewsArticle(await requestNews(`/api/news/${encodeURIComponent(slug)}?lang=${locale}`, signal));
  if (result.slug !== slug) return invalid();
  return result;
}
