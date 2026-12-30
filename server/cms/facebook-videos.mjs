import { CmsError } from './errors.mjs';

const VERSION = 'v27.0';
const RANGES = { '7d': 7, '28d': 28, '90d': 90 };
const LIMIT = 10, CACHE_MS = 15 * 60000, REFRESH_MS = 60000, REQUEST_MS = 4000, LOAD_MS = 30000, MAX_CACHE = 24;
const POST_FIELDS = 'id,from{id},created_time,permalink_url,is_published,attachments{media_type,type,target{id},subattachments{media_type,type,target{id}}}';
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const fail = (code, status = 502) => new CmsError(`facebook_analytics_${code}`, status);
const invalid = () => { throw fail('invalid_response'); };
const validId = value => typeof value === 'string' && /^[1-9]\d{0,24}$/.test(value);
const validCursor = value => typeof value === 'string' && /^[A-Za-z0-9_=-]{1,2048}$/.test(value);

function configuration(env) {
  if (!object(env) || !validId(env.META_PAGE_ID) || env.META_GRAPH_VERSION !== VERSION
    || typeof env.META_PAGE_ACCESS_TOKEN !== 'string' || env.META_PAGE_ACCESS_TOKEN.length < 8
    || env.META_PAGE_ACCESS_TOKEN.length > 8192 || !/^[\x21-\x7e]+$/.test(env.META_PAGE_ACCESS_TOKEN)) throw fail('not_configured', 503);
  return { pageId: env.META_PAGE_ID, token: env.META_PAGE_ACCESS_TOKEN };
}
function text(value, maximum = 1000, optional = false) {
  if (optional && (value === undefined || value === null)) return '';
  if (typeof value !== 'string' || value.length > maximum || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value)) return invalid();
  if (!optional && !value.trim()) return invalid();
  return value.trim();
}
function timestamp(value) {
  if (typeof value !== 'string' || value.length > 40 || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})$/.test(value)
    || !Number.isFinite(Date.parse(value)) || Number(value.slice(11, 13)) > 23 || Number(value.slice(14, 16)) > 59 || Number(value.slice(17, 19)) > 59) return invalid();
  const day = new Date(`${value.slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(day.getTime()) || day.toISOString().slice(0, 10) !== value.slice(0, 10)) return invalid();
  return value;
}
function safeUrl(value) {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string' || value.length > 2048) return invalid();
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.port
      || !['facebook.com', 'www.facebook.com', 'm.facebook.com', 'fb.watch'].includes(url.hostname)) return null;
    const safe = new URL(url.origin + url.pathname);
    for (const key of ['id', 'story_fbid', 'v']) {
      const entry = url.searchParams.get(key);
      if (entry && /^[A-Za-z0-9_-]{1,100}$/.test(entry)) safe.searchParams.set(key, entry);
    }
    return safe.href;
  } catch { return null; }
}
function integer(value) {
  if (typeof value === 'string' && /^(?:0|[1-9]\d*)$/.test(value)) value = Number(value);
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) return invalid();
  return value;
}
function metric(source, value = null, reason = null, asOf = null) {
  return { status: value !== null && reason === null ? 'available' : 'unavailable', value, source, reason, period: 'lifetime', asOf };
}
function insight(data, source, now, money = false) {
  if (!object(data) || !Array.isArray(data.data) || data.data.length > 1) return invalid();
  if (!data.data.length) return metric(source, null, 'no_data');
  const entry = data.data[0];
  if (!object(entry) || entry.name !== source || entry.period !== 'lifetime' || !Array.isArray(entry.values) || entry.values.length > 1) return invalid();
  if (!entry.values.length) return metric(source, null, 'no_data');
  const point = entry.values[0];
  if (!object(point) || !Object.hasOwn(point, 'value')) return invalid();
  const value = integer(point.value);
  const asOf = point.end_time === undefined ? new Date(now()).toISOString() : timestamp(point.end_time);
  // Meta documents this specific video metric in US cents; no other money source is converted.
  return metric(source, money ? value / 100 : value, null, asOf);
}
function providerError(data, status) {
  const code = Number.isSafeInteger(data?.error?.code) ? data.error.code : null;
  if ([190, 102].includes(code) || status === 401) return fail('reconnect_required', 401);
  if ([4, 17, 32, 341, 613, 80001].includes(code) || status === 429) return fail('rate_limited', 429);
  if (code === 10 || code >= 200 && code <= 299 || status === 403) return fail('permission_denied', 403);
  if ([100, 3001, 2500].includes(code)) return fail('metric_unavailable');
  return fail('unavailable');
}
function retrySeconds(response, now) {
  const value = response.headers.get('Retry-After');
  if (!value) return 60;
  if (/^\d+$/.test(value)) return Math.max(1, Math.min(3600, Number(value)));
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.max(1, Math.min(3600, Math.ceil((date - now) / 1000))) : 60;
}
async function jsonBody(response) {
  if (!response.body || !response.headers.get('Content-Type')?.toLowerCase().includes('application/json')) return invalid();
  const reader = response.body.getReader(), decoder = new TextDecoder('utf-8', { fatal: true });
  let size = 0, body = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 524288) { void reader.cancel().catch(() => {}); return invalid(); }
      body += decoder.decode(value, { stream: true });
    }
    return JSON.parse(body + decoder.decode());
  } catch { return invalid(); }
  finally { reader.releaseLock(); }
}

/** Bounded, read-only reports; callers authenticate viewers and protect owner settings. */
export function createFacebookVideoAnalytics({ fetchImpl = globalThis.fetch, now = Date.now, logger = console } = {}) {
  const cache = new Map(), quotas = new Map();
  let active = 0;
  const waiting = [];
  const acquire = () => active < 3 ? (active++, Promise.resolve()) : new Promise(resolve => waiting.push(resolve));
  const release = () => { const next = waiting.shift(); if (next) next(); else active--; };
  const limited = (code, seconds) => { const error = fail(code, 429); error.retryAfter = seconds; return error; };

  async function load(config, key, range, cursor, window) {
    const context = new AbortController();
    const timer = setTimeout(() => context.abort(), LOAD_MS);
    const candidates = new Set(), verified = new Set(), verifiedPosts = new Set(), videoPosts = new Map();
    async function request(path, parameters) {
      if (!(path === 'me' || path === `${config.pageId}/published_posts` || candidates.has(path)
        || path.endsWith('/video_insights') && verified.has(path.slice(0, -15))
        || path.endsWith('/insights') && verifiedPosts.has(path.slice(0, -9)))) throw fail('unavailable');
      await acquire();
      let deadline, stop;
      const controller = new AbortController(), signal = AbortSignal.any([context.signal, controller.signal]);
      try {
        if (signal.aborted) throw fail('timeout', 504);
        const blocked = quotas.get(key) || 0;
        if (blocked > now()) throw limited('rate_limited', Math.ceil((blocked - now()) / 1000));
        const url = new URL(`https://graph.facebook.com/${VERSION}/${path}`);
        for (const [name, value] of Object.entries(parameters)) url.searchParams.set(name, String(value));
        const operation = (async () => {
          const response = await fetchImpl(url.href, { method: 'GET', headers: { Authorization: `Bearer ${config.token}`, Accept: 'application/json' }, redirect: 'manual', signal });
          if (response.status >= 300 && response.status < 400) { void response.body?.cancel().catch(() => {}); throw fail('unavailable'); }
          const data = await jsonBody(response);
          if (!response.ok || object(data?.error)) {
            const error = providerError(data, response.status);
            if (error.status === 429) { error.retryAfter = retrySeconds(response, now()); quotas.set(key, now() + error.retryAfter * 1000); }
            throw error;
          }
          return data;
        })();
        return await Promise.race([operation, new Promise((_, reject) => {
          stop = () => reject(fail('timeout', 504));
          signal.addEventListener('abort', stop, { once: true });
          deadline = setTimeout(() => { controller.abort(); reject(fail('timeout', 504)); }, REQUEST_MS);
        })]);
      } catch (error) {
        if (signal.aborted || error?.name === 'AbortError') throw fail('timeout', 504);
        throw error instanceof CmsError ? error : fail('unavailable');
      } finally { clearTimeout(deadline); if (stop) signal.removeEventListener('abort', stop); release(); }
    }
    const capture = async operation => {
      try { return { value: await operation() }; }
      catch (error) { if (error.code === 'facebook_analytics_reconnect_required') throw error; return { error: error instanceof CmsError ? error : fail('unavailable') }; }
    };
    const report = (page, status, reason, items = [], nextCursor = null) => ({
      page, range, scope: 'published_video_sample', metricPeriod: 'lifetime', limit: LIMIT,
      hasMore: nextCursor !== null, nextCursor, items, status, reason, generatedAt: new Date(now()).toISOString(),
    });
    try {
      const identity = await request('me', { fields: 'id,name' });
      if (!object(identity) || identity.id !== config.pageId) throw fail('page_mismatch', 403);
      const page = { id: config.pageId, name: text(identity.name, 300) };
      const listing = await capture(() => request(`${config.pageId}/published_posts`, {
        fields: POST_FIELDS, limit: LIMIT, since: window.since / 1000, until: window.until / 1000,
        ...(cursor === null ? {} : { after: cursor }),
      }));
      if (listing.error) return report(page, 'unavailable', listing.error.code);
      const data = listing.value;
      if (!object(data) || !Array.isArray(data.data) || data.data.length > LIMIT) return invalid();
      let nextCursor = null;
      if (data.paging?.next !== undefined && typeof data.paging.next !== 'string') return invalid();
      if (typeof data.paging?.next === 'string' && data.paging.next) {
        const after = data.paging?.cursors?.after;
        if (validCursor(after) && after !== cursor) nextCursor = after;
      }
      const seen = new Set();
      const collect = (attachment, postVideos) => {
        if (!object(attachment)) return invalid();
        const video = attachment.media_type === 'video' || typeof attachment.type === 'string' && /^video(?:_|$)/.test(attachment.type);
        if (video && attachment.target?.id !== undefined) {
          if (!validId(attachment.target.id)) return invalid();
          postVideos.add(attachment.target.id);
          if (candidates.size < LIMIT) candidates.add(attachment.target.id);
        }
      };
      for (const post of data.data) {
        if (!object(post) || typeof post.id !== 'string' || !new RegExp(`^${config.pageId}_[1-9]\\d{0,24}$`).test(post.id)
          || seen.has(post.id) || post.from?.id !== config.pageId) return invalid();
        seen.add(post.id);
        const created = Date.parse(timestamp(post.created_time));
        if (post.is_published === false || created < window.since || created >= window.until) continue;
        if (post.is_published !== undefined && typeof post.is_published !== 'boolean') return invalid();
        if (post.attachments === undefined) continue;
        if (!object(post.attachments) || !Array.isArray(post.attachments.data) || post.attachments.data.length > 100) return invalid();
        const postVideos = new Set();
        for (const attachment of post.attachments.data) {
          collect(attachment, postVideos);
          if (attachment.subattachments === undefined) continue;
          if (!object(attachment.subattachments) || !Array.isArray(attachment.subattachments.data) || attachment.subattachments.data.length > 100) return invalid();
          for (const subattachment of attachment.subattachments.data) collect(subattachment, postVideos);
        }
        // A post metric can only be associated with a single attached video, and is
        // still presented separately from the video's own insights.
        if (postVideos.size === 1) {
          const id = [...postVideos][0];
          if (!videoPosts.has(id)) videoPosts.set(id, post.id);
          else if (videoPosts.get(id) !== post.id) videoPosts.set(id, null);
        }
      }
      const metadataErrors = [];
      const rows = await Promise.all([...candidates].map(async id => {
        const metadata = await capture(() => request(id, { fields: 'id,from{id},title,created_time,permalink_url' }));
        if (metadata.error) { metadataErrors.push(metadata.error.code); return null; }
        const video = metadata.value;
        if (!object(video) || video.id !== id || !validId(video.from?.id)) { metadataErrors.push('facebook_analytics_invalid_response'); return null; }
        if (video.from.id !== config.pageId) return null;
        const details = await capture(async () => ({ id, title: text(video.title, 1000, true), createdAt: timestamp(video.created_time), url: safeUrl(video.permalink_url) }));
        if (details.error) { metadataErrors.push(details.error.code); return null; }
        verified.add(id);
        const [views, earnings] = await Promise.all([
          capture(async () => insight(await request(`${id}/video_insights`, { metric: 'total_video_views', period: 'lifetime' }), 'total_video_views', now)),
          capture(async () => insight(await request(`${id}/video_insights`, { metric: 'total_video_ad_break_earnings', period: 'lifetime' }), 'total_video_ad_break_earnings', now, true)),
        ]);
        const postId = videoPosts.get(id);
        const videoViews = views.error ? metric('total_video_views', null, views.error.code) : views.value;
        let postViews;
        if (postId && videoViews.status === 'unavailable'
          && ['facebook_analytics_permission_denied', 'facebook_analytics_metric_unavailable', 'no_data'].includes(videoViews.reason)) {
          verifiedPosts.add(postId);
          const fallback = await capture(async () => insight(await request(`${postId}/insights`, { metric: 'post_video_views', period: 'lifetime' }), 'post_video_views', now));
          postViews = fallback.error ? metric('post_video_views', null, fallback.error.code) : fallback.value;
        }
        const isReel = details.value.url !== null && /(?:^|\/)reels?\//.test(new URL(details.value.url).pathname);
        let reelPlays;
        if (isReel) {
          const result = await capture(async () => insight(await request(`${id}/video_insights`, { metric: 'fb_reels_total_plays', period: 'lifetime' }), 'fb_reels_total_plays', now));
          reelPlays = result.error ? metric('fb_reels_total_plays', null, result.error.code) : result.value;
        }
        return { ...details.value, ...(postViews ? { postViews } : {}), ...(reelPlays ? { reelPlays } : {}),
          views: views.error ? metric('total_video_views', null, views.error.code) : views.value,
          estimatedEarnings: { ...(earnings.error ? metric('total_video_ad_break_earnings', null, earnings.error.code) : earnings.value), currency: 'USD', unit: 'major_currency' },
        };
      }));
      const items = rows.filter(Boolean);
      return report(page, metadataErrors.length && !items.length ? 'unavailable' : 'available',
        metadataErrors.length ? items.length ? 'partial_video_data' : metadataErrors[0] : null, items, nextCursor);
    } finally { clearTimeout(timer); context.abort(); }
  }

  return async (env, { range = '28d', cursor = null, refresh = false } = {}) => {
    if (typeof range !== 'string' || !Object.hasOwn(RANGES, range) || typeof refresh !== 'boolean') throw fail('invalid_range', 400);
    if (cursor !== null && !validCursor(cursor)) throw fail('invalid_cursor', 400);
    const config = configuration(env);
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(config.token)));
    const credential = `${config.pageId}/${VERSION}/${Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('')}`;
    const until = Date.parse(new Date(now()).toISOString().slice(0, 10) + 'T00:00:00Z');
    const window = { until, since: until - RANGES[range] * 86400000 };
    const key = `${credential}/${range}/${until}/${cursor ?? ''}`;
    let entry = cache.get(key);
    const result = (value, cached) => ({ ...structuredClone(value), cache: { cached, expiresAt: new Date(entry.expiresAt).toISOString(), refreshAvailableAt: new Date(entry.refreshAfter).toISOString() } });
    if (entry?.pending) return result(await entry.pending, false);
    if (!refresh && entry?.value && entry.expiresAt > now()) return result(entry.value, true);
    if (entry?.refreshAfter > now()) throw limited('refresh_limited', Math.ceil((entry.refreshAfter - now()) / 1000));
    if (!entry) { entry = {}; cache.set(key, entry); }
    entry.refreshAfter = now() + REFRESH_MS;
    entry.pending = (async () => {
      try {
        const value = await load(config, credential, range, cursor, window);
        entry.value = value; entry.expiresAt = now() + CACHE_MS;
        return value;
      } catch (error) {
        const safe = error instanceof CmsError ? error : fail('unavailable');
        if (safe.retryAfter) entry.refreshAfter = Math.max(entry.refreshAfter, now() + safe.retryAfter * 1000);
        logger.error(JSON.stringify({ event: 'cms_facebook_videos_failed', code: safe.code }));
        throw safe;
      }
    })();
    try { return result(await entry.pending, false); }
    finally {
      delete entry.pending;
      while (cache.size > MAX_CACHE) { const oldest = [...cache.keys()].find(key => !cache.get(key).pending); if (oldest === undefined) break; cache.delete(oldest); }
      while (quotas.size > MAX_CACHE) quotas.delete(quotas.keys().next().value);
    }
  };
}
