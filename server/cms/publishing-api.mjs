import { CmsError } from './errors.mjs';

const SITE = 'https://rayanfm.net';
const PAGE_SIZE = 100;
const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
const defaultOrigins = new Set([SITE, 'https://www.rayanfm.net']);
const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const text = (value, maximum, required = false) => {
  if ((value === null || value === undefined) && !required) return '';
  if (typeof value !== 'string' || value.length > maximum || required && !value.trim()) {
    throw new CmsError('news_unavailable', 503);
  }
  return value;
};
const timestamp = value => {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) throw new CmsError('news_unavailable', 503);
  return new Date(value).toISOString();
};
const mediaUrl = value => {
  if (typeof value !== 'string' || value.length > 2048 || !value) return '';
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && ['rayanfm.net', 'www.rayanfm.net', 'admin.rayanfm.net'].includes(url.hostname)
      && !url.username && !url.password && !url.port && !url.search && !url.hash
      && /^\/media\/[A-Za-z0-9_-]{1,100}\.(?:jpe?g|png|webp)$/.test(url.pathname) ? url.href : '';
  } catch { return ''; }
};
const articleUrl = (slug, language) => `${SITE}/news/${slug}/${language === 'en' ? '?lang=en' : ''}`;

/** Project only publication fields needed by the public Vue pages. */
export function projectNewsPost(post, locale = 'ar', { includeBody = false } = {}) {
  if (!post || typeof post !== 'object' || Array.isArray(post)
    || typeof post.slug !== 'string' || post.slug.length > 100 || !slugPattern.test(post.slug)) {
    throw new CmsError('news_unavailable', 503);
  }
  const original = {
    title: text(post.title, 720, true), summary: text(post.summary, 1280),
    body: text(post.body, 80000, true), author: text(post.author, 480),
  };
  const originalLanguage = ['ar', 'en'].includes(post.sourceLanguage) ? post.sourceLanguage
    : /\p{Script=Arabic}/u.test(original.title + original.body) ? 'ar' : 'en';
  const translation = post.translation;
  const bilingual = translation?.status === 'current' && ['ar', 'en'].includes(translation.language)
    && translation.language !== originalLanguage && typeof translation.title === 'string' && translation.title.trim()
    && translation.title.length <= 720 && typeof translation.body === 'string' && translation.body.trim()
    && translation.body.length <= 80000 && typeof translation.summary === 'string' && translation.summary.length <= 1280
    && typeof translation.author === 'string' && translation.author.length <= 480;
  const automaticTranslation = Boolean(bilingual && translation.language === locale);
  const visible = automaticTranslation ? translation : original;
  return {
    id: text(post.id, 100, true), slug: post.slug,
    title: visible.title, summary: visible.summary, author: visible.author,
    imageUrl: mediaUrl(post.imageUrl), publishedAt: timestamp(post.publishedAt), updatedAt: timestamp(post.updatedAt),
    articleLanguage: automaticTranslation ? locale : originalLanguage,
    originalLanguage, automaticTranslation,
    canonicalUrl: articleUrl(post.slug, bilingual ? locale : 'ar'),
    alternates: bilingual ? ['ar', 'en', 'x-default'].map(language => ({ language, url: articleUrl(post.slug, language) })) : [],
    ...(includeBody ? { body: visible.body } : {}),
  };
}

/** The existing publication center remains the authority for visibility and expiry. */
export async function readPublicNewsPage(url, env, center) {
  const archive = url.pathname === '/api/news' || url.pathname === '/api/news/';
  const match = /^\/api\/news\/([a-z0-9]+(?:-[a-z0-9]+)*)\/?$/.exec(url.pathname);
  if (!archive && (!match || match[1].length > 100)) throw new CmsError('news_not_found', 404);
  const permitted = new Set(archive ? ['lang', 'page'] : ['lang']);
  for (const key of url.searchParams.keys()) {
    if (!permitted.has(key) || url.searchParams.getAll(key).length !== 1) throw new CmsError('invalid_query', 400);
  }
  const locale = url.searchParams.get('lang') || 'ar';
  if (!['ar', 'en'].includes(locale) || url.searchParams.has('lang') && !url.searchParams.get('lang')) throw new CmsError('invalid_query', 400);
  if (!archive) return { post: projectNewsPost(await center.publicGet(env, match[1]), locale, { includeBody: true }) };
  const page = url.searchParams.get('page') ?? '1';
  if (!/^[1-9]\d{0,4}$/.test(page) || Number(page) > 10001) throw new CmsError('invalid_query', 400);
  const offset = (Number(page) - 1) * PAGE_SIZE;
  const data = await center.publicList(env, { offset });
  if (!data || !Array.isArray(data.posts) || data.posts.length > PAGE_SIZE
    || !Number.isSafeInteger(data.total) || data.total < 0 || data.total > 1000100 || data.posts.length && data.total < offset + data.posts.length
    || !(data.nextOffset === null || data.posts.length === PAGE_SIZE && data.nextOffset === offset + PAGE_SIZE && data.total > data.nextOffset)) {
    throw new CmsError('news_unavailable', 503);
  }
  if (offset && !data.posts.length) throw new CmsError('news_not_found', 404);
  return { posts: data.posts.map(post => projectNewsPost(post, locale)), page: Number(page), total: data.total,
    nextPage: data.nextOffset === null ? null : Number(page) + 1 };
}

export async function handlePublishingApi(request, env, center, { origins = defaultOrigins } = {}) {
  const url = new URL(request.url);
  const headers = new Headers({
    'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex, nofollow', 'Vary': 'Origin',
  });
  const respond = (data, status = 200) => new Response(request.method === 'HEAD' || status === 204 ? null : JSON.stringify(data), { status, headers });
  try {
    const origin = request.headers.get('Origin');
    if (origin && origin !== url.origin && !origins.has(origin)) throw new CmsError('origin_not_allowed', 403);
    if (origin) headers.set('Access-Control-Allow-Origin', origin);
    if (request.method === 'OPTIONS') {
      if (!origin || !['GET', 'HEAD'].includes(request.headers.get('Access-Control-Request-Method'))
        || (request.headers.get('Access-Control-Request-Headers') || '').split(',').some(value => value.trim() && value.trim().toLowerCase() !== 'accept')) {
        throw new CmsError('preflight_not_allowed', 403);
      }
      headers.set('Access-Control-Allow-Methods', 'GET, HEAD');
      headers.set('Access-Control-Allow-Headers', 'Accept');
      return respond(null, 204);
    }
    if (!['GET', 'HEAD'].includes(request.method)) {
      headers.set('Allow', 'GET, HEAD');
      throw new CmsError('method_not_allowed', 405);
    }
    const data = await readPublicNewsPage(url, env, center);
    if (new TextEncoder().encode(JSON.stringify(data)).byteLength > MAX_RESPONSE_BYTES) throw new CmsError('news_unavailable', 503);
    return respond(data);
  } catch (error) {
    const status = error instanceof CmsError && [400, 403, 404, 405, 410].includes(error.status) ? error.status : 503;
    const code = status === 404 ? 'news_not_found' : status === 410 ? 'news_expired' : status === 503 ? 'news_unavailable'
      : status === 400 ? 'invalid_query' : status === 405 ? 'method_not_allowed'
        : error.code === 'preflight_not_allowed' ? 'preflight_not_allowed' : 'origin_not_allowed';
    if (status === 503) headers.set('Retry-After', '60');
    return respond({ error: code }, status);
  }
}
