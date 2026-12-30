import { CmsError } from './errors.mjs';

const GRAPH_VERSION = 'v27.0';
const RANGES = { '7d': 7, '28d': 28, '90d': 90 };
const SERIES = { views: 'page_media_view', uniqueViewers: 'page_total_media_view_unique', engagement: 'page_post_engagements' };
const CACHE_MS = 15 * 60000;
const REFRESH_MS = 60000;
const REQUEST_MS = 4000;
const LOAD_MS = 22000;
const MAX_ENTRIES = 24;
const POST_LIMIT = 5;
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const failure = (code, status = 502) => new CmsError(`facebook_analytics_${code}`, status);
const invalid = () => { throw failure('invalid_response'); };
const pause = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));

function configuration(env) {
  if (!object(env) || typeof env.META_PAGE_ID !== 'string' || !/^[1-9]\d{0,24}$/.test(env.META_PAGE_ID)
    || env.META_GRAPH_VERSION !== GRAPH_VERSION || typeof env.META_PAGE_ACCESS_TOKEN !== 'string'
    || env.META_PAGE_ACCESS_TOKEN.length < 8 || env.META_PAGE_ACCESS_TOKEN.length > 8192
    || !/^[\x21-\x7e]+$/.test(env.META_PAGE_ACCESS_TOKEN)) throw failure('not_configured', 503);
  return { pageId: env.META_PAGE_ID, graphVersion: GRAPH_VERSION, token: env.META_PAGE_ACCESS_TOKEN,
    moneyUnits: {
      content_monetization_earnings: verifiedMoneyUnit(env.META_CONTENT_MONETIZATION_UNIT),
      monetization_approximate_earnings: verifiedMoneyUnit(env.META_APPROXIMATE_EARNINGS_UNIT),
    } };
}

// These server-only settings are deliberately unset until each metric is
// independently reconciled with the same Page and dates in Business Suite.
function verifiedMoneyUnit(value) {
  const match = typeof value === 'string' && /^([A-Z]{3}):(1|100)$/.exec(value);
  return match ? { currency: match[1], divisor: Number(match[2]) } : null;
}

/** Present configuration is not proof that Meta has authorized the Page. */
export function facebookConfigurationStatus(env) {
  try { const config = configuration(env); return { configured: true, pageId: config.pageId, graphVersion: config.graphVersion }; }
  catch { return { configured: false, pageId: null, graphVersion: null }; }
}

function dateWindow(days, timestamp) {
  const untilMs = Date.parse(new Date(timestamp).toISOString().slice(0, 10) + 'T00:00:00Z');
  const sinceMs = untilMs - days * 86400000;
  return {
    days, startDate: new Date(sinceMs).toISOString().slice(0, 10), endDate: new Date(untilMs - 86400000).toISOString().slice(0, 10),
    timeZone: 'UTC', providerTimeZone: null, sinceMs, untilMs,
  };
}

function graphUrl(config, path, parameters = {}) {
  if (!(path === 'me' || path === config.pageId || path === `${config.pageId}/insights` || path === `${config.pageId}/published_posts`
    || new RegExp(`^${config.pageId}_\\d{1,25}(?:/insights)?$`).test(path))) throw failure('unavailable');
  const url = new URL(`https://graph.facebook.com/${GRAPH_VERSION}/${path}`);
  for (const [key, value] of Object.entries(parameters)) url.searchParams.set(key, String(value));
  return url.href;
}

function count(value) {
  if (typeof value === 'string') {
    if (!/^(?:0|[1-9]\d*)$/.test(value)) return invalid();
    value = Number(value);
  }
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) return invalid();
  return value;
}

function text(value, maximum = 300, optional = false) {
  if (optional && (value === undefined || value === null)) return null;
  if (typeof value !== 'string' || value.length > maximum || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value)) return invalid();
  return value.trim() || (optional ? null : invalid());
}

function timestamp(value) {
  if (typeof value !== 'string' || value.length > 40
    || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})$/.test(value)
    || !Number.isFinite(Date.parse(value)) || Number(value.slice(11, 13)) > 23 || Number(value.slice(14, 16)) > 59 || Number(value.slice(17, 19)) > 59) return invalid();
  const day = new Date(`${value.slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(day.getTime()) || day.toISOString().slice(0, 10) !== value.slice(0, 10)) return invalid();
  return value;
}

function postUrl(value) {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string' || value.length > 2048) return invalid();
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.port || !['facebook.com', 'www.facebook.com', 'm.facebook.com', 'fb.watch'].includes(url.hostname)) return null;
    const safe = new URL(url.origin + url.pathname);
    for (const key of ['id', 'story_fbid']) {
      const entry = url.searchParams.get(key);
      if (entry && /^[A-Za-z0-9_-]{1,100}$/.test(entry)) safe.searchParams.set(key, entry);
    }
    return safe.href;
  } catch { return null; }
}

const metric = (source, period, value = null, reason = null, asOf = null, coverage) => ({
  status: reason === null && value !== null ? 'available' : 'unavailable', value, source, reason, period, asOf,
  ...(coverage ? { coverage } : {}),
});
const unavailable = (source, period, reason) => metric(source, period, null, reason);

function insightValues(data, source, period) {
  if (!object(data) || !Array.isArray(data.data) || data.data.length > 1) return invalid();
  if (!data.data.length) return [];
  const item = data.data[0];
  if (!object(item) || item.name !== source || item.period !== period || !Array.isArray(item.values) || item.values.length > 100) return invalid();
  return item.values;
}

function series(data, source, period, monetary = false) {
  const seen = new Set();
  // Meta selects the reporting buckets using since/until. A selected bucket can
  // end after the UTC request boundary, so clipping end_time would lose its data.
  const points = insightValues(data, source, period).map(item => {
    if (!object(item) || !Object.hasOwn(item, 'value')) return invalid();
    const endTime = timestamp(item.end_time);
    const instant = Date.parse(endTime);
    if (seen.has(instant)) return invalid();
    seen.add(instant);
    let value = null;
    if (!monetary) value = count(item.value);
    else if (!(object(item.value) || typeof item.value === 'number' && Number.isFinite(item.value)
      || typeof item.value === 'string' && /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(item.value) && Number.isFinite(Number(item.value)))) return invalid();
    if (monetary && !object(item.value)) value = Number(item.value);
    return { endTime, instant, value };
  }).sort((left, right) => left.instant - right.instant);
  return points;
}

function additive(source, result, expectedDays) {
  if (result.error) return unavailable(source, 'day_sum', result.error.code);
  const points = result.value;
  const dates = [...new Set(points.map(point => point.endTime.slice(0, 10)))].sort();
  const complete = dates.length === expectedDays && points.length === expectedDays
    && dates.every((date, index) => !index || Date.parse(date) - Date.parse(dates[index - 1]) === 86400000);
  const coverage = { expectedDays, observedDays: dates.length, complete };
  const sum = points.reduce((total, point) => total + point.value, 0);
  const reason = !points.length ? 'no_data' : !complete ? 'incomplete_coverage' : !Number.isSafeInteger(sum) ? 'facebook_analytics_invalid_response' : null;
  return metric(source, 'day_sum', reason ? null : sum, reason, points.at(-1)?.endTime || null, coverage);
}

function metaError(data, status) {
  const code = Number.isSafeInteger(data?.error?.code) ? data.error.code : null;
  if ([190, 102].includes(code) || status === 401) return failure('reconnect_required', 401);
  if ([4, 17, 32, 341, 613, 80001].includes(code) || status === 429) return failure('rate_limited', 429);
  if (code === 10 || code >= 200 && code <= 299 || status === 403) return failure('permission_denied', 403);
  if ([100, 3001, 2500].includes(code)) return failure('metric_unavailable');
  const error = failure('unavailable');
  error.transient = [1, 2].includes(code) || data?.error?.is_transient === true || [500, 502, 503, 504].includes(status);
  return error;
}

function retryAfter(response, now) {
  const value = response.headers.get('Retry-After');
  if (!value) return 60;
  if (/^\d+$/.test(value)) return Math.max(1, Math.min(3600, Number(value)));
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.max(1, Math.min(3600, Math.ceil((date - now) / 1000))) : 60;
}

async function jsonBody(response) {
  if (!response.body || !response.headers.get('Content-Type')?.toLowerCase().includes('application/json')) return invalid();
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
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

/** Configured Page-token reads only; the caller must authenticate the CMS manager first. */
export function createFacebookAnalytics({ fetchImpl = globalThis.fetch, now = Date.now, logger = console } = {}) {
  const reports = new Map();
  const quotas = new Map();
  const limitedError = (code, seconds) => { const error = failure(code, 429); error.retryAfter = seconds; return error; };

  async function load(config, credentialKey, window, range) {
    const context = new AbortController();
    const timer = setTimeout(() => context.abort(), LOAD_MS);
    let active = 0;
    const waiting = [];
    const acquire = () => active < 3 ? (active++, Promise.resolve()) : new Promise(resolve => waiting.push(resolve));
    const release = () => { const next = waiting.shift(); if (next) next(); else active--; };

    async function request(path, parameters) {
      await acquire();
      try {
        for (let attempt = 0; attempt < 2; attempt++) {
          const blockedUntil = quotas.get(credentialKey) || 0;
          if (blockedUntil > now()) throw limitedError('rate_limited', Math.ceil((blockedUntil - now()) / 1000));
          const controller = new AbortController();
          const signal = AbortSignal.any([context.signal, controller.signal]);
          let deadline, stop;
          try {
            if (signal.aborted) throw failure('timeout', 504);
            const operation = (async () => {
              const response = await fetchImpl(graphUrl(config, path, parameters), {
                method: 'GET', headers: { Authorization: `Bearer ${config.token}`, Accept: 'application/json' }, redirect: 'manual', signal,
              });
              if (response.status >= 300 && response.status < 400) { void response.body?.cancel().catch(() => {}); throw failure('unavailable'); }
              const data = await jsonBody(response);
              if (!response.ok || object(data?.error)) {
                const error = metaError(data, response.status);
                if (error.status === 429) {
                  error.retryAfter = retryAfter(response, now());
                  quotas.set(credentialKey, now() + error.retryAfter * 1000);
                }
                throw error;
              }
              return data;
            })();
            return await Promise.race([operation, new Promise((_, reject) => {
              stop = () => reject(failure('timeout', 504));
              signal.addEventListener('abort', stop, { once: true });
              deadline = setTimeout(() => { controller.abort(); reject(failure('timeout', 504)); }, REQUEST_MS);
            })]);
          } catch (error) {
            if (signal.aborted || error?.name === 'AbortError') throw failure('timeout', 504);
            if (attempt === 0 && (!(error instanceof CmsError) || error.transient)) { clearTimeout(deadline); await pause(250); continue; }
            throw error instanceof CmsError ? error : failure('unavailable');
          } finally { clearTimeout(deadline); if (stop) signal.removeEventListener('abort', stop); }
        }
        throw failure('unavailable');
      } finally { release(); }
    }

    const capture = async operation => {
      try { return { value: await operation() }; }
      catch (error) {
        if (error.code === 'facebook_analytics_reconnect_required') throw error;
        return { error: error instanceof CmsError ? error : failure('unavailable') };
      }
    };
    const insight = (source, period = 'day') => request(`${config.pageId}/insights`, {
      metric: source, period, since: window.sinceMs / 1000, until: window.untilMs / 1000,
    });

    async function posts() {
      const result = await capture(() => request(`${config.pageId}/published_posts`, {
        fields: 'id,from{id},message,created_time,permalink_url,is_published', limit: POST_LIMIT,
        since: window.sinceMs / 1000, until: window.untilMs / 1000,
      }));
      const base = { metricPeriod: 'lifetime', scope: 'bounded_published_posts_sample', limit: POST_LIMIT, hasMore: false };
      if (result.error) return { ...base, status: 'unavailable', reason: result.error.code, items: [] };
      const data = result.value;
      if (!object(data) || !Array.isArray(data.data) || data.data.length > POST_LIMIT) return invalid();
      const seen = new Set();
      const candidates = data.data.map(item => {
        if (!object(item) || typeof item.id !== 'string' || !new RegExp(`^${config.pageId}_\\d{1,25}$`).test(item.id)
          || seen.has(item.id) || item.from?.id !== undefined && item.from.id !== config.pageId) return invalid();
        seen.add(item.id);
        return { id: item.id, message: text(item.message, 10000, true), createdAt: timestamp(item.created_time), url: postUrl(item.permalink_url), published: item.is_published !== false };
      }).filter(item => item.published && Date.parse(item.createdAt) >= window.sinceMs && Date.parse(item.createdAt) < window.untilMs);
      const items = await Promise.all(candidates.map(async item => {
        const [views, engagement] = await Promise.all([
          capture(async () => {
            const data = await request(`${item.id}/insights`, { metric: 'post_media_view', period: 'lifetime' });
            const values = insightValues(data, 'post_media_view', 'lifetime');
            if (values.length > 1) return invalid();
            if (!values.length) return unavailable('post_media_view', 'lifetime', 'no_data');
            const value = values[0];
            if (!object(value)) return invalid();
            return metric('post_media_view', 'lifetime', count(value.value), null, value.end_time === undefined ? new Date(now()).toISOString() : timestamp(value.end_time));
          }),
          capture(async () => {
            const data = await request(item.id, { fields: 'id,reactions.limit(0).summary(true),comments.limit(0).summary(true),shares' });
            if (!object(data) || data.id !== item.id) return invalid();
            return {
              reactions: data.reactions?.summary?.total_count === undefined ? null : count(data.reactions.summary.total_count),
              comments: data.comments?.summary?.total_count === undefined ? null : count(data.comments.summary.total_count),
              shares: data.shares?.count === undefined ? null : count(data.shares.count),
            };
          }),
        ]);
        const entry = { id: item.id, message: item.message, createdAt: item.createdAt, url: item.url };
        return {
          ...entry, views: views.error ? unavailable('post_media_view', 'lifetime', views.error.code) : views.value,
          engagement: unavailable('post_engagements', 'lifetime', 'unsupported_metric'),
          reactions: engagement.value?.reactions ?? null, comments: engagement.value?.comments ?? null, shares: engagement.value?.shares ?? null,
        };
      }));
      items.sort((left, right) => (right.views.value ?? -1) - (left.views.value ?? -1));
      return { ...base, status: 'available', reason: null, hasMore: typeof data.paging?.next === 'string', items };
    }

    try {
      const identity = await request('me', { fields: 'id,name' });
      if (!object(identity) || identity.id !== config.pageId) throw failure('page_mismatch', 403);
      const page = { id: config.pageId, name: text(identity.name) };
      const aggregation = range === '7d' ? 'week' : range === '28d' ? 'days_28' : null;
      const [views, uniqueDaily, engagement, followers, uniquePeriod, postResult, money, approximate] = await Promise.all([
        ...Object.values(SERIES).map(source => capture(async () => series(await insight(source), source, 'day'))),
        capture(async () => {
          const data = await request(config.pageId, { fields: 'id,followers_count' });
          if (!object(data) || data.id !== config.pageId) return invalid();
          return data.followers_count === undefined ? unavailable('followers_count', 'current', 'no_data') : metric('followers_count', 'current', count(data.followers_count), null, new Date(now()).toISOString());
        }),
        aggregation ? capture(async () => series(await insight(SERIES.uniqueViewers, aggregation), SERIES.uniqueViewers, aggregation)) : Promise.resolve(null),
        capture(posts),
        ...['content_monetization_earnings', 'monetization_approximate_earnings'].map(source => capture(async () => series(await insight(source), source, 'day', true))),
      ]);
      const lastUnique = uniqueDaily.value?.at(-1);
      const aggregate = uniquePeriod?.value?.find(point => point.instant === lastUnique?.instant);
      const unique = !aggregation ? unavailable(SERIES.uniqueViewers, 'day_sum', 'unsupported_period')
        : uniquePeriod.error ? unavailable(SERIES.uniqueViewers, aggregation, uniquePeriod.error.code)
          : !uniquePeriod.value.length ? unavailable(SERIES.uniqueViewers, aggregation, 'no_data')
            : !aggregate ? unavailable(SERIES.uniqueViewers, aggregation, 'aggregation_end_mismatch')
              : metric(SERIES.uniqueViewers, aggregation, aggregate.value, null, aggregate.endTime);
      const daily = new Map();
      for (const [name, result] of [['views', views], ['uniqueViewers', uniqueDaily], ['engagement', engagement]]) {
        for (const point of result.value || []) {
          if (!daily.has(point.instant)) daily.set(point.instant, { date: point.endTime.slice(0, 10), endTime: point.endTime, views: null, uniqueViewers: null, engagement: null });
          daily.get(point.instant)[name] = point.value;
        }
      }
      function rawRevenue(result) {
        if (result.error) return null;
        const points = result.value;
        const dates = [...new Set(points.map(point => point.endTime.slice(0, 10)))].sort();
        if (points.length !== window.days || dates.length !== window.days
          || dates.some((date, index) => index && Date.parse(date) - Date.parse(dates[index - 1]) !== 86400000)
          || points.some(point => typeof point.value !== 'number' || !Number.isFinite(point.value))) return null;
        const total = points.reduce((sum, point) => sum + point.value, 0);
        return Number.isFinite(total) && Math.abs(total) <= Number.MAX_SAFE_INTEGER
          ? { rawTotal: total, firstBucketEnd: points[0].endTime, lastBucketEnd: points.at(-1).endTime, buckets: points.length } : null;
      }
      const revenueMetric = (source, result) => {
        const verified = config.moneyUnits[source], raw = rawRevenue(result);
        if (verified && raw) {
          return { ...metric(source, 'day_sum', raw.rawTotal / verified.divisor, null, raw.lastBucketEnd),
            currency: verified.currency, unit: 'major_currency' };
        }
        const reason = result.error ? result.error.code : !result.value.length ? 'no_data'
          : verified ? 'incomplete_coverage' : 'unknown_currency_unit';
        return { ...unavailable(source, 'day_sum', reason), currency: null, unit: null };
      };
      return {
        page, graphVersion: GRAPH_VERSION, range,
        period: { days: window.days, startDate: window.startDate, endDate: window.endDate, timeZone: 'UTC', providerTimeZone: null },
        summary: {
          views: additive(SERIES.views, views, window.days), uniqueViewers: unique,
          followers: followers.error ? unavailable('followers_count', 'current', followers.error.code) : followers.value,
          engagement: additive(SERIES.engagement, engagement, window.days),
        },
        daily: { status: daily.size ? 'available' : 'unavailable', reason: daily.size ? null : 'no_data', items: [...daily.entries()].sort(([left], [right]) => left - right).map(([, item]) => item) },
        posts: postResult.error ? { status: 'unavailable', reason: postResult.error.code, metricPeriod: 'lifetime', scope: 'bounded_published_posts_sample', limit: POST_LIMIT, hasMore: false, items: [] } : postResult.value,
        videos: { status: 'unavailable', reason: 'additional_permission_required', items: [] },
        reels: { status: 'unavailable', reason: 'read_endpoint_unverified', items: [] },
        revenue: { contentMonetizationEarnings: revenueMetric('content_monetization_earnings', money), approximateEarnings: revenueMetric('monetization_approximate_earnings', approximate) },
        revenueVerification: { contentMonetizationEarnings: rawRevenue(money), approximateEarnings: rawRevenue(approximate) },
        generatedAt: new Date(now()).toISOString(),
      };
    } finally { clearTimeout(timer); context.abort(); }
  }

  return async (env, { range = '28d', refresh = false } = {}) => {
    if (typeof range !== 'string' || !Object.hasOwn(RANGES, range) || typeof refresh !== 'boolean') throw failure('invalid_range', 400);
    const config = configuration(env);
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(config.token)));
    const credentialKey = Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
    const window = dateWindow(RANGES[range], now());
    const key = `${config.pageId}/${GRAPH_VERSION}/${credentialKey}/${range}/${window.endDate}/${JSON.stringify(config.moneyUnits)}`;
    let entry = reports.get(key);
    const result = (value, cached) => ({ ...structuredClone(value), cache: {
      cached, expiresAt: new Date(entry.expiresAt).toISOString(), refreshAvailableAt: new Date(entry.refreshAfter).toISOString(),
    } });
    if (entry?.pending) return result(await entry.pending, false);
    if (!refresh && entry?.value && entry.expiresAt > now()) return result(entry.value, true);
    if (entry?.refreshAfter > now()) throw limitedError('refresh_limited', Math.ceil((entry.refreshAfter - now()) / 1000));
    if (!entry) { entry = {}; reports.set(key, entry); }
    entry.refreshAfter = now() + REFRESH_MS;
    entry.pending = (async () => {
      try {
        const value = await load(config, credentialKey, window, range);
        entry.value = value;
        entry.expiresAt = now() + CACHE_MS;
        return value;
      } catch (error) {
        const safe = error instanceof CmsError ? error : failure('unavailable');
        if (safe.retryAfter) entry.refreshAfter = Math.max(entry.refreshAfter, now() + safe.retryAfter * 1000);
        logger.error(JSON.stringify({ event: 'cms_facebook_analytics_failed', code: safe.code }));
        throw safe;
      }
    })();
    try { return result(await entry.pending, false); }
    finally {
      delete entry.pending;
      while (reports.size > MAX_ENTRIES) { const oldest = [...reports.keys()].find(key => !reports.get(key).pending); if (oldest === undefined) break; reports.delete(oldest); }
      while (quotas.size > MAX_ENTRIES) quotas.delete(quotas.keys().next().value);
    }
  };
}
