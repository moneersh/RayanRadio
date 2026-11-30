import { CmsError } from './errors.mjs';

const GRAPH_VERSION = 'v27.0';
const RANGES = { '7d': 7, '28d': 28, '90d': 90 };
const CACHE_MS = 15 * 60000;
const REFRESH_MS = 60000;
const REQUEST_MS = 4000;
const LOAD_MS = 22000;
const MAX_ENTRIES = 24;
const MEDIA_LIMIT = 5;
const ACCOUNT_INSIGHTS_MAX_MS = 30 * 86400000;
const METRICS = { views: 'views', reach: 'reach', interactions: 'total_interactions', likes: 'likes', comments: 'comments', saves: 'saved', shares: 'shares' };
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const id = value => typeof value === 'string' && /^[1-9]\d{0,24}$/.test(value);
const failure = (code, status = 502) => new CmsError(`instagram_analytics_${code}`, status);
const invalid = () => { throw failure('invalid_response'); };
const pause = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));

function configuration(env) {
  if (!object(env) || !id(env.META_PAGE_ID) || !id(env.INSTAGRAM_ACCOUNT_ID)
    || env.META_GRAPH_VERSION !== GRAPH_VERSION || typeof env.INSTAGRAM_ACCESS_TOKEN !== 'string'
    || env.INSTAGRAM_ACCESS_TOKEN.length < 8 || env.INSTAGRAM_ACCESS_TOKEN.length > 8192
    || !/^[\x21-\x7e]+$/.test(env.INSTAGRAM_ACCESS_TOKEN)) throw failure('not_configured', 503);
  return { pageId: env.META_PAGE_ID, accountId: env.INSTAGRAM_ACCOUNT_ID, graphVersion: GRAPH_VERSION, token: env.INSTAGRAM_ACCESS_TOKEN };
}

/** Configuration is not evidence that the linked account has authorized Insights. */
export function instagramConfigurationStatus(env) {
  try { const config = configuration(env); return { configured: true, pageId: config.pageId, accountId: config.accountId, graphVersion: config.graphVersion }; }
  catch { return { configured: false, pageId: null, accountId: null, graphVersion: null }; }
}

function dateWindow(days, now) {
  const nextDay = Date.parse(new Date(now).toISOString().slice(0, 10) + 'T00:00:00Z');
  const sinceMs = nextDay - days * 86400000;
  // Instagram's since/until parameters include both boundary dates.
  const untilMs = nextDay - 1000;
  return { days, sinceMs, untilMs, startDate: new Date(sinceMs).toISOString().slice(0, 10), endDate: new Date(untilMs).toISOString().slice(0, 10) };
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

function mediaUrl(value) {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string' || value.length > 2048) return invalid();
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.port || !['instagram.com', 'www.instagram.com'].includes(url.hostname)) return null;
    return url.origin + url.pathname;
  } catch { return null; }
}

const metric = (source, period, value = null, reason = null, asOf = null) => ({ status: value !== null && reason === null ? 'available' : 'unavailable', value, source, period, reason, asOf });
const unavailable = (source, period, reason) => metric(source, period, null, reason);

function insight(data, source, period) {
  if (!object(data) || !Array.isArray(data.data) || data.data.length > 1) return invalid();
  if (!data.data.length) return null;
  const entry = data.data[0];
  if (!object(entry) || entry.name !== source || entry.period !== period) return invalid();
  return entry;
}

function total(data, source) {
  const entry = insight(data, source, 'day');
  if (!entry) return unavailable(source, 'requested_window', 'no_data');
  if (!object(entry.total_value) || !Object.hasOwn(entry.total_value, 'value')) return invalid();
  return metric(source, 'requested_window', count(entry.total_value.value));
}

function dailyReach(data) {
  const entry = insight(data, 'reach', 'day');
  if (!entry) return [];
  if (!Array.isArray(entry.values) || entry.values.length > 100) return invalid();
  const instants = new Set(), dates = new Set();
  return entry.values.map(value => {
    if (!object(value)) return invalid();
    const endTime = timestamp(value.end_time), instant = Date.parse(endTime), date = endTime.slice(0, 10);
    if (instants.has(instant) || dates.has(date)) return invalid();
    instants.add(instant); dates.add(date);
    return { date, endTime, reach: count(value.value) };
  }).sort((left, right) => Date.parse(left.endTime) - Date.parse(right.endTime));
}

function lifetime(data, source, asOf) {
  const entry = insight(data, source, 'lifetime');
  if (!entry) return unavailable(source, 'lifetime', 'no_data');
  if (!Array.isArray(entry.values) || entry.values.length > 1) return invalid();
  if (!entry.values.length) return unavailable(source, 'lifetime', 'no_data');
  const value = entry.values[0];
  if (!object(value)) return invalid();
  return metric(source, 'lifetime', count(value.value), null, value.end_time === undefined ? asOf : timestamp(value.end_time));
}

function audienceRows(data, source) {
  const entry = insight(data, source, 'lifetime');
  if (!entry) return [];
  if (!object(entry.total_value) || !Array.isArray(entry.total_value.breakdowns) || entry.total_value.breakdowns.length > 1) return invalid();
  if (!entry.total_value.breakdowns.length) return [];
  const breakdown = entry.total_value.breakdowns[0];
  if (!object(breakdown) || !Array.isArray(breakdown.dimension_keys) || breakdown.dimension_keys.length < 1 || breakdown.dimension_keys.length > 2
    || new Set(breakdown.dimension_keys).size !== breakdown.dimension_keys.length || !breakdown.dimension_keys.includes('country')
    || breakdown.dimension_keys.some(key => !['country', 'timeframe'].includes(key)) || !Array.isArray(breakdown.results) || breakdown.results.length > 100) return invalid();
  const countryIndex = breakdown.dimension_keys.indexOf('country'), timeframeIndex = breakdown.dimension_keys.indexOf('timeframe');
  const seen = new Set();
  return breakdown.results.map(row => {
    if (!object(row) || !Array.isArray(row.dimension_values) || row.dimension_values.length !== breakdown.dimension_keys.length
      || timeframeIndex !== -1 && !['this_month', 'THIS_MONTH'].includes(row.dimension_values[timeframeIndex])) return invalid();
    const label = text(row.dimension_values[countryIndex], 100);
    if (seen.has(label)) return invalid();
    seen.add(label);
    return { label, value: count(row.value) };
  }).sort((left, right) => right.value - left.value || left.label.localeCompare(right.label));
}

function metaError(data, status) {
  const code = Number.isSafeInteger(data?.error?.code) ? data.error.code : null;
  if ([190, 102].includes(code) || status === 401) return failure('reconnect_required', 401);
  if ([4, 17, 32, 341, 613, 80001, 80002].includes(code) || status === 429) return failure('rate_limited', 429);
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
  const instant = Date.parse(value);
  return Number.isFinite(instant) ? Math.max(1, Math.min(3600, Math.ceil((instant - now) / 1000))) : 60;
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

/** Facebook-login User token; the route must verify the manager's Google Access identity. */
export function createInstagramAnalytics({ fetchImpl = globalThis.fetch, now = Date.now, logger = console } = {}) {
  const reports = new Map(), quotas = new Map();
  const limitedError = (code, seconds) => { const error = failure(code, 429); error.retryAfter = seconds; return error; };

  async function load(config, credentialKey, window, range) {
    const context = new AbortController(), timer = setTimeout(() => context.abort(), LOAD_MS), mediaIds = new Set();
    let active = 0;
    const waiting = [];
    const acquire = () => active < 3 ? (active++, Promise.resolve()) : new Promise(resolve => waiting.push(resolve));
    const release = () => { const next = waiting.shift(); if (next) next(); else active--; };
    const graphUrl = (path, parameters = {}) => {
      if (![config.pageId, config.accountId, `${config.accountId}/insights`, `${config.accountId}/media`, `${config.accountId}/stories`].includes(path)
        && !(path.endsWith('/insights') && mediaIds.has(path.slice(0, -9)))) throw failure('unavailable');
      const url = new URL(`https://graph.facebook.com/${GRAPH_VERSION}/${path}`);
      for (const [key, value] of Object.entries(parameters)) url.searchParams.set(key, String(value));
      return url.href;
    };

    async function request(path, parameters) {
      await acquire();
      try {
        for (let attempt = 0; attempt < 2; attempt++) {
          const blockedUntil = quotas.get(credentialKey) || 0;
          if (blockedUntil > now()) throw limitedError('rate_limited', Math.ceil((blockedUntil - now()) / 1000));
          const controller = new AbortController(), signal = AbortSignal.any([context.signal, controller.signal]);
          let deadline, stop;
          try {
            if (signal.aborted) throw failure('timeout', 504);
            const operation = (async () => {
              const response = await fetchImpl(graphUrl(path, parameters), { method: 'GET', headers: { Authorization: `Bearer ${config.token}`, Accept: 'application/json' }, redirect: 'manual', signal });
              if (response.status >= 300 && response.status < 400) { void response.body?.cancel().catch(() => {}); throw failure('unavailable'); }
              const data = await jsonBody(response);
              if (!response.ok || object(data?.error)) {
                const error = metaError(data, response.status);
                if (error.status === 429) { error.retryAfter = retryAfter(response, now()); quotas.set(credentialKey, now() + error.retryAfter * 1000); }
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
        if (error.code === 'instagram_analytics_reconnect_required') throw error;
        return { error: error instanceof CmsError ? error : failure('unavailable') };
      }
    };
    const accountInsight = (source, metricType) => {
      if (window.untilMs - window.sinceMs > ACCOUNT_INSIGHTS_MAX_MS) throw failure('unsupported_range');
      return request(`${config.accountId}/insights`, {
        metric: source, period: 'day', metric_type: metricType, since: window.sinceMs / 1000, until: window.untilMs / 1000,
      });
    };

    async function media(stories = false) {
      const base = { metricPeriod: 'lifetime', scope: stories ? 'current_stories_snapshot' : 'bounded_owned_media_sample', limit: MEDIA_LIMIT, hasMore: false };
      const result = await capture(() => request(`${config.accountId}/${stories ? 'stories' : 'media'}`, {
        fields: 'id,caption,media_type,media_product_type,timestamp,permalink,owner{id}', limit: MEDIA_LIMIT,
      }));
      if (result.error) return { ...base, status: 'unavailable', reason: result.error.code, items: [] };
      if (!object(result.value) || !Array.isArray(result.value.data) || result.value.data.length > MEDIA_LIMIT) return invalid();
      const seen = new Set();
      const candidates = result.value.data.map(item => {
        if (!object(item) || !id(item.id) || item.id === config.accountId || item.id === config.pageId || seen.has(item.id)
          || !object(item.owner) || item.owner.id !== config.accountId
          || !['IMAGE', 'VIDEO', 'CAROUSEL_ALBUM'].includes(item.media_type)
          || !(stories ? item.media_product_type === 'STORY' : ['FEED', 'REELS'].includes(item.media_product_type))) return invalid();
        seen.add(item.id);
        return { id: item.id, caption: text(item.caption, 10000, true), type: item.media_type, productType: item.media_product_type, createdAt: timestamp(item.timestamp), url: mediaUrl(item.permalink) };
      }).filter(item => stories
        ? Date.parse(item.createdAt) >= now() - 86400000 && Date.parse(item.createdAt) <= now()
        : Date.parse(item.createdAt) >= window.sinceMs && Date.parse(item.createdAt) <= window.untilMs);
      for (const item of candidates) mediaIds.add(item.id);
      const items = await Promise.all(candidates.map(async item => {
        const supported = Object.entries(METRICS).filter(([name]) => !stories || !['likes', 'comments', 'saves'].includes(name));
        const batch = await capture(async () => {
          const data = await request(`${item.id}/insights`, { metric: supported.map(([, source]) => source).join(',') });
          if (!object(data) || !Array.isArray(data.data) || data.data.length > supported.length) return invalid();
          const entries = new Map();
          for (const entry of data.data) {
            if (!object(entry) || !supported.some(([, source]) => source === entry.name) || entries.has(entry.name)) return invalid();
            entries.set(entry.name, entry);
          }
          return entries;
        });
        const entries = await Promise.all(Object.entries(METRICS).map(async ([name, source]) => {
          if (stories && ['likes', 'comments', 'saves'].includes(name)) return [name, unavailable(source, 'lifetime', 'unsupported_media_type')];
          if (batch.error) return [name, unavailable(source, 'lifetime', batch.error.code)];
          const result = await capture(async () => lifetime({ data: batch.value.has(source) ? [batch.value.get(source)] : [] }, source, new Date(now()).toISOString()));
          return [name, result.error ? unavailable(source, 'lifetime', result.error.code) : result.value];
        }));
        return { ...item, metrics: Object.fromEntries(entries) };
      }));
      return { ...base, status: 'available', reason: null, hasMore: typeof result.value.paging?.next === 'string', items };
    }

    async function audience(source) {
      const base = { source, period: 'lifetime', timeframe: 'this_month', breakdown: 'country' };
      const result = await capture(async () => audienceRows(await request(`${config.accountId}/insights`, {
        metric: source, period: 'lifetime', metric_type: 'total_value', breakdown: 'country', timeframe: 'this_month',
      }), source));
      return result.error ? { ...base, status: 'unavailable', reason: result.error.code, items: [] }
        : { ...base, status: result.value.length ? 'available' : 'unavailable', reason: result.value.length ? null : 'no_data_or_privacy_threshold', items: result.value };
    }

    try {
      const page = await request(config.pageId, { fields: 'id,instagram_business_account' });
      if (!object(page) || page.id !== config.pageId) throw failure('account_mismatch', 403);
      if (!page.instagram_business_account) throw failure('account_not_linked', 409);
      if (!object(page.instagram_business_account) || page.instagram_business_account.id !== config.accountId) throw failure('account_mismatch', 403);
      const identity = await request(config.accountId, { fields: 'id,username,name' });
      if (!object(identity) || identity.id !== config.accountId) throw failure('account_mismatch', 403);
      // The Page's instagram_business_account link establishes the professional
      // connection without guessing an unavailable Business/Creator subtype.
      const account = { id: config.accountId, username: text(identity.username, 100), name: text(identity.name, 300, true), accountType: 'PROFESSIONAL' };
      const [followers, ...rest] = await Promise.all([
        capture(async () => {
          const data = await request(config.accountId, { fields: 'id,followers_count' });
          if (!object(data) || data.id !== config.accountId) return invalid();
          return data.followers_count === undefined ? unavailable('followers_count', 'current', 'no_data') : metric('followers_count', 'current', count(data.followers_count), null, new Date(now()).toISOString());
        }),
        ...['views', 'reach', 'accounts_engaged', 'total_interactions'].map(source => capture(async () => total(await accountInsight(source, 'total_value'), source))),
        capture(async () => dailyReach(await accountInsight('reach', 'time_series'))), capture(() => media()), capture(() => media(true)),
        ...['follower_demographics', 'reached_audience_demographics', 'engaged_audience_demographics'].map(source => audience(source)),
      ]);
      const [views, reach, accountsEngaged, interactions, daily, content, stories, followerAudience, reachedAudience, engagedAudience] = rest;
      const summary = Object.fromEntries([
        ['followers', 'followers_count', 'current', followers], ['views', 'views', 'requested_window', views], ['reach', 'reach', 'requested_window', reach],
        ['accountsEngaged', 'accounts_engaged', 'requested_window', accountsEngaged], ['interactions', 'total_interactions', 'requested_window', interactions],
      ].map(([name, source, period, result]) => [name, result.error ? unavailable(source, period, result.error.code) : result.value]));
      const unavailableMedia = (result, stories = false) => result.error
        ? { status: 'unavailable', reason: result.error.code, metricPeriod: 'lifetime', scope: stories ? 'current_stories_snapshot' : 'bounded_owned_media_sample', limit: MEDIA_LIMIT, hasMore: false, items: [] } : result.value;
      return {
        account, page: { id: config.pageId }, graphVersion: GRAPH_VERSION, range,
        period: { days: window.days, startDate: window.startDate, endDate: window.endDate, timeZone: 'UTC', providerTimeZone: null },
        summary: { ...summary, profileViews: unavailable('profile_views', 'requested_window', 'read_metric_unverified') },
        daily: { status: daily.value?.length ? 'available' : 'unavailable', reason: daily.error?.code || (daily.value.length ? null : 'no_data'), items: daily.value || [] },
        media: unavailableMedia(content), stories: unavailableMedia(stories, true),
        audience: { followers: followerAudience, reached: reachedAudience, engaged: engagedAudience },
        monetization: { status: 'unavailable', reason: 'not_supported' }, generatedAt: new Date(now()).toISOString(),
      };
    } finally { clearTimeout(timer); context.abort(); }
  }

  return async (env, { range = '28d', refresh = false } = {}) => {
    if (typeof range !== 'string' || !Object.hasOwn(RANGES, range) || typeof refresh !== 'boolean') throw failure('invalid_range', 400);
    const config = configuration(env);
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(config.token)));
    const credentialKey = Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
    const window = dateWindow(RANGES[range], now()), key = `${config.pageId}/${config.accountId}/${GRAPH_VERSION}/${credentialKey}/${range}/${window.endDate}`;
    let entry = reports.get(key);
    const result = (value, cached) => ({ ...structuredClone(value), cache: { cached, expiresAt: new Date(entry.expiresAt).toISOString(), refreshAvailableAt: new Date(entry.refreshAfter).toISOString() } });
    if (entry?.pending) return result(await entry.pending, false);
    if (!refresh && entry?.value && entry.expiresAt > now()) return result(entry.value, true);
    if (entry?.refreshAfter > now()) throw limitedError('refresh_limited', Math.ceil((entry.refreshAfter - now()) / 1000));
    if (!entry) { entry = {}; reports.set(key, entry); }
    entry.refreshAfter = now() + REFRESH_MS;
    entry.pending = (async () => {
      try {
        const value = await load(config, credentialKey, window, range);
        entry.value = value; entry.expiresAt = now() + CACHE_MS;
        return value;
      } catch (error) {
        const safe = error instanceof CmsError ? error : failure('unavailable');
        if (safe.retryAfter) entry.refreshAfter = Math.max(entry.refreshAfter, now() + safe.retryAfter * 1000);
        logger.error(JSON.stringify({ event: 'cms_instagram_analytics_failed', code: safe.code }));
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
