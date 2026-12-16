import { CmsError } from './errors.mjs';

const PAGE_SIZE = 100;
const PUBLIC_SITE_ORIGIN = 'https://rayanfm.net';
const MAX_TOTAL = 1000100;
const LEGACY_LIST_LIMIT = 12 * 1024 * 1024;
const ARTICLE_LIMIT = 512 * 1024;
const SITEMAP_LIMIT = 2 * 1024 * 1024;
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const validSlug = value => typeof value === 'string' && value.length <= 100 && SLUG.test(value);
const unavailable = () => new CmsError('news_unavailable', 503);

function abortIfNeeded(signal) {
  if (signal?.aborted) throw signal.reason instanceof Error ? signal.reason : new globalThis.DOMException('Aborted', 'AbortError');
}

function publicOrigin(value) {
  try {
    const url = new URL(value);
    const local = url.hostname === 'localhost' || url.hostname === '[::1]' || /^127\.\d+\.\d+\.\d+$/.test(url.hostname);
    if ((url.protocol !== 'https:' && !(local && url.protocol === 'http:')) || url.username || url.password
      || url.pathname !== '/' || url.search || url.hash) throw unavailable();
    return url.origin;
  } catch { throw unavailable(); }
}

function identity(post) {
  return object(post) && validSlug(post.slug) && typeof post.id === 'string' && post.id.length > 0 && post.id.length <= 100;
}

function legacyList(value) {
  if (!object(value) || !Array.isArray(value.posts) || value.posts.length > PAGE_SIZE
    || !Number.isSafeInteger(value.total) || value.total < 0 || value.total > MAX_TOTAL
    || value.posts.length !== Math.min(PAGE_SIZE, value.total)
    || value.nextOffset !== (value.total > PAGE_SIZE ? PAGE_SIZE : null)
    || value.posts.some(post => !identity(post))
    || new Set(value.posts.map(post => post.slug)).size !== value.posts.length
    || new Set(value.posts.map(post => post.id)).size !== value.posts.length) throw unavailable();
  return { posts: value.posts, total: value.total, nextOffset: value.nextOffset };
}

function sitemapSlugs(xml) {
  if (/<\s*!\s*(?:DOCTYPE|ENTITY)\b/i.test(xml) || !/<urlset\b/i.test(xml) || !/<\/urlset\s*>/i.test(xml)) throw unavailable();
  const locations = [...xml.matchAll(/<loc\s*>([^<]*)<\/loc\s*>/gi)];
  if (locations.length > PAGE_SIZE * 2 + 2) throw unavailable();
  const slugs = [];
  const seen = new Set();
  for (const [, location] of locations) {
    let url;
    try { url = new URL(location.trim().replace(/&amp;/g, '&')); } catch { throw unavailable(); }
    if (url.origin !== PUBLIC_SITE_ORIGIN || url.username || url.password || url.hash || !['', '?lang=en'].includes(url.search)) throw unavailable();
    if (url.pathname === '/news/') continue;
    const match = /^\/news\/([a-z0-9]+(?:-[a-z0-9]+)*)\/$/.exec(url.pathname);
    if (!match || !validSlug(match[1])) throw unavailable();
    if (!seen.has(match[1])) { seen.add(match[1]); slugs.push(match[1]); }
  }
  if (slugs.length > PAGE_SIZE) throw unavailable();
  return slugs;
}

/** Fresh public data for Vite before the new JSON routes reach the deployed CMS. */
export function createPublishedNewsSource({
  apiOrigin = 'https://admin.rayanfm.net', siteOrigin = PUBLIC_SITE_ORIGIN,
  fetcher = globalThis.fetch, signal,
} = {}) {
  const api = publicOrigin(apiOrigin);
  const site = publicOrigin(siteOrigin);

  const read = async (origin, path, maximum, xml = false, article = false, activeSignal = signal) => {
    abortIfNeeded(activeSignal);
    let response;
    try {
      response = await fetcher(new URL(path, origin).href, {
        method: 'GET', cache: 'no-store', credentials: 'omit', redirect: 'manual', signal: activeSignal,
        headers: { Accept: xml ? 'application/xml,text/xml' : 'application/json', Origin: PUBLIC_SITE_ORIGIN },
      });
    } catch {
      abortIfNeeded(activeSignal);
      throw unavailable();
    }
    if (activeSignal?.aborted) { await response.body?.cancel().catch(() => {}); abortIfNeeded(activeSignal); }
    if (response.status !== 200) {
      await response.body?.cancel().catch(() => {});
      if (article && [400, 404, 410].includes(response.status)) {
        throw new CmsError(response.status === 410 ? 'news_expired' : response.status === 404 ? 'news_not_found' : 'invalid_query', response.status);
      }
      throw unavailable();
    }
    const type = response.headers.get('Content-Type') || '';
    const length = response.headers.get('Content-Length');
    if (!(xml ? /^(?:application|text)\/xml(?:;|$)/i.test(type) : /^application\/json(?:;|$)/i.test(type))
      || length !== null && (!/^\d+$/.test(length) || Number(length) > maximum)) {
      await response.body?.cancel().catch(() => {});
      throw unavailable();
    }
    const reader = response.body?.getReader();
    if (!reader) throw unavailable();
    const chunks = [];
    let size = 0;
    try {
      while (true) {
        abortIfNeeded(activeSignal);
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > maximum) throw unavailable();
        chunks.push(value);
      }
      abortIfNeeded(activeSignal);
    } catch {
      abortIfNeeded(activeSignal);
      throw unavailable();
    } finally { await reader.cancel().catch(() => {}); }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    const text = new TextDecoder().decode(bytes);
    if (xml) return text;
    try { return JSON.parse(text); } catch { throw unavailable(); }
  };

  const publicGet = async (_env, slug, activeSignal = signal) => {
    if (!validSlug(slug)) throw new CmsError('news_not_found', 404);
    const post = await read(api, `/api/public/publications/${slug}`, ARTICLE_LIMIT, false, true, activeSignal);
    if (!identity(post) || post.slug !== slug) throw unavailable();
    return post;
  };

  return {
    publicGet,
    async publicList(_env, { offset = 0 } = {}) {
      if (!Number.isSafeInteger(offset) || offset < 0 || offset > 1000000 || offset % PAGE_SIZE) {
        throw new CmsError('invalid_query', 400);
      }
      // The deployed legacy route accepts no query parameters and always reads page one.
      const first = legacyList(await read(api, '/api/public/publications', LEGACY_LIST_LIMIT));
      if (!offset) return first;
      if (offset >= first.total) return { posts: [], total: first.total, nextOffset: null };
      const xml = await read(site, `/news/sitemap-${offset / PAGE_SIZE + 1}.xml`, SITEMAP_LIMIT, true);
      const slugs = sitemapSlugs(xml);
      if (slugs.length !== Math.min(PAGE_SIZE, first.total - offset)) throw unavailable();
      const batch = new AbortController();
      const abort = () => batch.abort(signal?.reason);
      signal?.addEventListener('abort', abort, { once: true });
      if (signal?.aborted) abort();
      let next = 0;
      let failure;
      const posts = new Array(slugs.length);
      const worker = async () => {
        while (!failure && next < slugs.length) {
          const index = next++;
          try { posts[index] = await publicGet(undefined, slugs[index], batch.signal); }
          catch (error) { if (!failure) { failure = error; batch.abort(); } }
        }
      };
      try {
        await Promise.all(Array.from({ length: Math.min(4, slugs.length) }, worker));
        abortIfNeeded(signal);
        // A row can expire between sitemap and detail reads. Never return that old row.
        if (failure) throw unavailable();
        return { posts, total: first.total, nextOffset: offset + posts.length < first.total ? offset + posts.length : null };
      } finally { signal?.removeEventListener('abort', abort); }
    },
  };
}
