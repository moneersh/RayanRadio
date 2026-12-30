import { CmsError } from './errors.mjs';

const CHANNEL_ID = 'UCjCoA6w1QXUVmUfTqhPt8Yw';
const REPORT_URL = 'https://youtubeanalytics.googleapis.com/v2/reports';
const VIDEOS_URL = 'https://www.googleapis.com/youtube/v3/videos';
const LIVE_URL = 'https://www.googleapis.com/youtube/v3/liveBroadcasts';
const READ_SCOPE = 'https://www.googleapis.com/auth/youtube.readonly';
const ANALYTICS_SCOPE = 'https://www.googleapis.com/auth/yt-analytics.readonly';
const MONETARY_SCOPE = 'https://www.googleapis.com/auth/yt-analytics-monetary.readonly';
const TIME_ZONE = 'America/Los_Angeles';
const RANGES = { '7d': 7, '28d': 28, '90d': 90 };
const CACHE_MS = 15 * 60000;
const REFRESH_MS = 60000;
const REQUEST_MS = 5000;
const LOAD_MS = 22000;
const MAX_ENTRIES = 24;
const SUMMARY = ['views', 'estimatedMinutesWatched', 'subscribersGained', 'subscribersLost', 'averageViewDuration', 'likes', 'comments'];
const MONETARY = ['estimatedRevenue', 'estimatedAdRevenue', 'monetizedPlaybacks', 'cpm', 'playbackBasedCpm'];
const COUNTS = new Set(['views', 'subscribersGained', 'subscribersLost', 'likes', 'comments', 'monetizedPlaybacks']);
const definitions = [
  { key: 'summary', dimensions: [], metrics: SUMMARY, limit: 1 },
  { key: 'daily', dimensions: ['day'], metrics: SUMMARY, limit: 90, sort: 'day' },
  { key: 'countries', dimensions: ['country'], metrics: ['views', 'estimatedMinutesWatched'], limit: 10, sort: '-views' },
  { key: 'videos', dimensions: ['video'], metrics: ['views', 'estimatedMinutesWatched', 'averageViewDuration', 'likes', 'comments'], limit: 10, sort: '-views' },
  { key: 'revenue', dimensions: [], metrics: MONETARY, limit: 1 },
];
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const error = (suffix, status) => new CmsError(`youtube_analytics_${suffix}`, status);
const diagnosticFields = new Set(definitions.flatMap(definition => [...definition.dimensions, ...definition.metrics]));
const diagnosticStages = new Set(['provider_response', 'report_shape', 'header_count', 'header_shape', 'header_name', 'header_column_type', 'header_data_type', 'row_count', 'row_shape', 'duplicate_dimension', 'metric_syntax', 'metric_type', 'metric_bounds', 'metric_negative', 'metric_integer', 'dimension_type', 'dimension_format', 'dimension_range']);
const valueType = value => value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value === 'number' ? Number.isInteger(value) ? 'integer' : 'noninteger_number' : ['undefined', 'string', 'boolean', 'object'].includes(typeof value) ? typeof value : 'nonnumber';
function invalid(diagnostic) {
  const failure = error('invalid_response', 502);
  if (diagnostic && definitions.some(definition => definition.key === diagnostic.report) && diagnosticStages.has(diagnostic.stage)) {
    failure.diagnostic = { report: diagnostic.report, stage: diagnostic.stage };
    if (diagnosticFields.has(diagnostic.field)) failure.diagnostic.field = diagnostic.field;
    if (['null', 'array', 'integer', 'noninteger_number', 'undefined', 'string', 'boolean', 'object', 'nonnumber'].includes(diagnostic.type)) failure.diagnostic.type = diagnostic.type;
    if (['INTEGER', 'FLOAT', 'STRING', 'unsupported'].includes(diagnostic.dataType)) failure.diagnostic.dataType = diagnostic.dataType;
    for (const key of ['headerCount', 'rowCount', 'position', 'rowPosition']) {
      if (Number.isSafeInteger(diagnostic[key]) && diagnostic[key] >= 0 && diagnostic[key] <= 10000) failure.diagnostic[key] = diagnostic[key];
    }
  }
  throw failure;
}
const pause = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));

function limited(suffix, seconds) {
  const failure = error(suffix, 429);
  failure.retryAfter = seconds;
  return failure;
}

function imageUrl(value) {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string' || value.length > 2048) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.port || url.hash
      || !['i.ytimg.com', 'i9.ytimg.com', 'yt3.ggpht.com', 'yt3.googleusercontent.com'].includes(url.hostname)) return null;
    return url.href;
  } catch { return null; }
}

function label(value, maximum = 500) {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string' || value.length > maximum || /[\u0000-\u001f\u007f]/u.test(value)) return invalid();
  return value.trim() || null;
}

async function configuration(env, connection, analytics = true) {
  if (!object(env) || env.CMS_YOUTUBE_CHANNEL_ID !== CHANNEL_ID) throw error('not_configured', 503);
  if (!object(connection)) throw error('not_connected', 409);
  if (connection.channelId !== CHANNEL_ID || connection.channel?.id !== undefined && connection.channel.id !== CHANNEL_ID) throw error('channel_mismatch', 403);
  if (typeof connection.accessToken !== 'string' || !connection.accessToken.trim() || connection.accessToken.length > 8192
    || /[\s\u0000-\u001f\u007f]/u.test(connection.accessToken)) throw error('reconnect_required', 401);
  if (!Array.isArray(connection.scopes) || connection.scopes.length > 20
    || connection.scopes.some(scope => typeof scope !== 'string' || scope.length > 200)
    || !connection.scopes.includes(READ_SCOPE)
    || analytics && !connection.scopes.some(scope => [ANALYTICS_SCOPE, MONETARY_SCOPE].includes(scope))) throw error('scope_required', 403);
  if (connection.cacheIdentity !== undefined && (typeof connection.cacheIdentity !== 'string' || connection.cacheIdentity.length > 1000)) throw error('not_connected', 409);
  const channel = { id: CHANNEL_ID, title: label(connection.channel?.title, 300), thumbnail: imageUrl(connection.channel?.thumbnail) };
  const input = JSON.stringify([connection.accessToken, [...new Set(connection.scopes)].sort(), connection.cacheIdentity || '', channel]);
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input)));
  return {
    channel, accessToken: connection.accessToken, monetary: connection.scopes.includes(MONETARY_SCOPE),
    credentialKey: Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join(''),
  };
}

function period(days, timestamp) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date(timestamp)).map(part => [part.type, part.value]));
  const day = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day));
  return {
    days, startDate: new Date(day - days * 86400000).toISOString().slice(0, 10),
    endDate: new Date(day - 86400000).toISOString().slice(0, 10), timeZone: TIME_ZONE, dataThrough: null,
  };
}

function reportUrl(definition, datePeriod) {
  const url = new URL(REPORT_URL);
  const params = {
    ids: `channel==${CHANNEL_ID}`, startDate: datePeriod.startDate, endDate: datePeriod.endDate,
    metrics: definition.metrics.join(','), maxResults: String(definition.key === 'daily' ? datePeriod.days : definition.limit),
  };
  if (definition.dimensions.length) params.dimensions = definition.dimensions.join(',');
  if (definition.sort) params.sort = definition.sort;
  if (definition.key === 'revenue') params.currency = 'USD';
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  return url.href;
}

function number(value, name, dataType, diagnostic = {}) {
  const context = { ...diagnostic, field: name, type: valueType(value), dataType: ['INTEGER', 'FLOAT', 'STRING'].includes(dataType) ? dataType : 'unsupported' };
  if (typeof value === 'string') {
    if (!/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(value)) return invalid({ ...context, stage: 'metric_syntax' });
    value = Number(value);
  }
  if (typeof value !== 'number') return invalid({ ...context, stage: 'metric_type' });
  if (!Number.isFinite(value) || Math.abs(value) > Number.MAX_SAFE_INTEGER) return invalid({ ...context, stage: 'metric_bounds' });
  if (value < 0 && !['estimatedRevenue', 'estimatedAdRevenue', 'likes'].includes(name)) return invalid({ ...context, stage: 'metric_negative' });
  if ((COUNTS.has(name) || dataType === 'INTEGER') && !Number.isSafeInteger(value)) return invalid({ ...context, stage: 'metric_integer' });
  return value;
}

function dimension(value, name, datePeriod, diagnostic = {}) {
  const context = { ...diagnostic, field: name, type: valueType(value) };
  if (typeof value !== 'string') return invalid({ ...context, stage: 'dimension_type' });
  if (name === 'country') return /^[A-Z]{2}$/.test(value) ? value : invalid({ ...context, stage: 'dimension_format' });
  if (name === 'video') return /^[A-Za-z0-9_-]{11}$/.test(value) ? value : invalid({ ...context, stage: 'dimension_format' });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return invalid({ ...context, stage: 'dimension_format' });
  const parsed = new Date(`${value}T00:00:00Z`);
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) return invalid({ ...context, stage: 'dimension_format' });
  if (value < datePeriod.startDate || value > datePeriod.endDate) return invalid({ ...context, stage: 'dimension_range' });
  return value;
}

function parseReport(data, definition, datePeriod) {
  const names = [...definition.dimensions, ...definition.metrics];
  const diagnostic = { report: definition.key, headerCount: Array.isArray(data?.columnHeaders) ? data.columnHeaders.length : undefined, rowCount: Array.isArray(data?.rows) ? data.rows.length : undefined };
  if (!object(data)) return invalid({ ...diagnostic, stage: 'report_shape', type: valueType(data) });
  if (!Array.isArray(data.columnHeaders) || data.columnHeaders.length !== names.length) return invalid({ ...diagnostic, stage: 'header_count', type: valueType(data.columnHeaders) });
  for (const [index, header] of data.columnHeaders.entries()) {
    const context = { ...diagnostic, position: index, field: names[index] };
    if (!object(header)) return invalid({ ...context, stage: 'header_shape', type: valueType(header) });
    if (header.name !== names[index]) return invalid({ ...context, stage: 'header_name' });
    if (header.columnType !== (index < definition.dimensions.length ? 'DIMENSION' : 'METRIC')) return invalid({ ...context, stage: 'header_column_type' });
    if (index < definition.dimensions.length ? header.dataType !== 'STRING' : !['INTEGER', 'FLOAT'].includes(header.dataType)) return invalid({ ...context, stage: 'header_data_type', dataType: ['INTEGER', 'FLOAT', 'STRING'].includes(header.dataType) ? header.dataType : 'unsupported' });
  }
  const rows = data.rows ?? [];
  if (!Array.isArray(rows) || rows.length > (definition.key === 'daily' ? datePeriod.days : definition.limit)) return invalid({ ...diagnostic, stage: 'row_count', type: valueType(rows) });
  const seen = new Set();
  return rows.map((row, rowPosition) => {
    const context = { ...diagnostic, rowPosition };
    if (!Array.isArray(row) || row.length !== names.length) return invalid({ ...context, stage: 'row_shape', type: valueType(row) });
    const parsed = {};
    for (const [index, name] of names.entries()) {
      parsed[name] = index < definition.dimensions.length ? dimension(row[index], name, datePeriod, { ...context, position: index }) : number(row[index], name, data.columnHeaders[index].dataType, { ...context, position: index });
    }
    const key = JSON.stringify(definition.dimensions.map(name => parsed[name]));
    if (seen.has(key)) return invalid({ ...context, stage: 'duplicate_dimension' });
    seen.add(key);
    return parsed;
  });
}

function retryAfter(response, timestamp) {
  const value = response.headers.get('Retry-After');
  if (!value) return null;
  if (/^\d+$/.test(value)) return Math.max(1, Math.min(86400, Number(value)));
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.max(1, Math.min(86400, Math.ceil((date - timestamp) / 1000))) : null;
}

async function jsonBody(response) {
  if (!response.body || !response.headers.get('Content-Type')?.toLowerCase().includes('application/json')) return invalid();
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let size = 0;
  let text = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 524288) { void reader.cancel().catch(() => {}); return invalid(); }
      text += decoder.decode(value, { stream: true });
    }
    return JSON.parse(text + decoder.decode());
  } catch { return invalid(); }
  finally { reader.releaseLock(); }
}

const emptyRevenue = (status, reason) => ({ status, reason, currency: 'USD', ...Object.fromEntries(MONETARY.map(name => [name, null])), rpm: null });

function createGoogleReader(fetchImpl, now) {
  return async function requestJson(url, config, context) {
    if (![REPORT_URL, VIDEOS_URL, LIVE_URL].some(base => url.startsWith(base + '?'))) throw error('unavailable', 502);
    for (let attempt = 0; attempt < 2; attempt++) {
      const controller = new AbortController();
      const signal = AbortSignal.any([context.signal, controller.signal]);
      let timer;
      let stop;
      try {
        if (signal.aborted) throw error('timeout', 504);
        const operation = (async () => {
          const response = await fetchImpl(url, {
            method: 'GET', headers: { Authorization: `Bearer ${config.accessToken}`, Accept: 'application/json' },
            redirect: 'manual', signal,
          });
          if (!response.ok) { void response.body?.cancel().catch(() => {}); return { response }; }
          return { data: await jsonBody(response) };
        })();
        const result = await Promise.race([operation, new Promise((_, reject) => {
          stop = () => reject(error('timeout', 504));
          signal.addEventListener('abort', stop, { once: true });
          timer = setTimeout(() => { controller.abort(); reject(error('timeout', 504)); }, REQUEST_MS);
        })]);
        if (!result.response) return result.data;
        const response = result.response;
        const retry = retryAfter(response, now());
        if ([429, 500, 502, 503, 504].includes(response.status) && attempt === 0 && (retry === null || retry <= 1)) {
          clearTimeout(timer);
          await pause(retry ? retry * 1000 : 250);
          continue;
        }
        if (response.status === 401) throw error('reconnect_required', 401);
        if (response.status === 403) throw error('permission_denied', 403);
        if (response.status === 429) throw limited('rate_limited', retry || 60);
        throw error('unavailable', 502);
      } catch (failure) {
        if (signal.aborted || failure?.name === 'AbortError') throw error('timeout', 504);
        if (failure instanceof CmsError) throw failure;
        if (attempt === 0) { clearTimeout(timer); await pause(250); continue; }
        throw error('unavailable', 502);
      } finally { clearTimeout(timer); if (stop) signal.removeEventListener('abort', stop); }
    }
    throw error('unavailable', 502);
  };
}

/** Read-only owner reports. OAuth verification, token refresh and CMS authorization belong to the caller. */
export function createYouTubeAnalytics({ fetchImpl = globalThis.fetch, now = Date.now, logger = console } = {}) {
  const reports = new Map();
  const requestJson = createGoogleReader(fetchImpl, now);
  const trim = () => { while (reports.size > MAX_ENTRIES) { const key = [...reports.keys()].find(key => !reports.get(key).pending); if (key === undefined) break; reports.delete(key); } };

  async function videoMetadata(rows, config, context) {
    if (!rows.length) return { values: new Map(), available: true };
    try {
      const ids = new Set(rows.map(row => row.video));
      const url = new URL(VIDEOS_URL);
      url.searchParams.set('part', 'snippet,status');
      url.searchParams.set('id', [...ids].join(','));
      url.searchParams.set('fields', 'items(id,snippet(channelId,title,thumbnails),status/privacyStatus)');
      const data = await requestJson(url.href, config, context);
      if (!object(data) || !Array.isArray(data.items) || data.items.length > ids.size) return invalid();
      const values = new Map();
      for (const item of data.items) {
        if (!object(item) || !ids.has(item.id) || values.has(item.id) || !object(item.snippet)
          || item.snippet.channelId !== CHANNEL_ID || !object(item.status)) return invalid();
        if (item.status.privacyStatus !== 'public') continue;
        const title = label(item.snippet.title);
        const thumbnails = item.snippet.thumbnails;
        const thumbnailUrl = ['medium', 'high', 'default'].map(key => imageUrl(thumbnails?.[key]?.url)).find(Boolean) || null;
        values.set(item.id, { title, thumbnailUrl });
      }
      return { values, available: true };
    } catch {
      return { values: new Map(), available: false };
    }
  }

  async function load(config, range, datePeriod) {
    const context = new AbortController();
    const timer = setTimeout(() => context.abort(), LOAD_MS);
    try {
      const requested = definitions.filter(definition => definition.key !== 'revenue' || config.monetary);
      const parsed = new Map();
      let index = 0;
      await Promise.all(Array.from({ length: 3 }, async () => {
        while (index < requested.length) {
          const definition = requested[index++];
          try {
            const rows = parseReport(await requestJson(reportUrl(definition, datePeriod), config, context), definition, datePeriod);
            parsed.set(definition.key, rows);
          } catch (failure) {
            if (failure.code === 'youtube_analytics_invalid_response' && !failure.diagnostic) failure.diagnostic = { report: definition.key, stage: 'provider_response' };
            if (definition.key !== 'revenue') throw failure;
            parsed.set('revenueError', failure);
          }
        }
      }));
      const summary = parsed.get('summary')[0] || Object.fromEntries(SUMMARY.map(name => [name, null]));
      let revenue = emptyRevenue('not_authorized', 'monetary_scope_required');
      if (config.monetary) {
        const failure = parsed.get('revenueError');
        if (failure) revenue = emptyRevenue(failure.status === 401 || failure.status === 403 ? 'not_authorized' : 'unavailable', failure.code);
        else {
          const row = parsed.get('revenue')[0];
          revenue = row ? { status: 'available', reason: null, currency: 'USD', ...row, rpm: summary.views > 0 ? row.estimatedRevenue / summary.views * 1000 : null }
            : emptyRevenue('unavailable', 'no_data');
        }
      }
      const metadata = await videoMetadata(parsed.get('videos'), config, context);
      return {
        channelId: CHANNEL_ID, channel: config.channel, range, period: datePeriod, summary,
        daily: parsed.get('daily').map(({ day, ...row }) => ({ date: day, ...row })),
        countries: parsed.get('countries'),
        videos: parsed.get('videos').map(({ video, ...row }) => ({ videoId: video, title: null, thumbnailUrl: null, ...metadata.values.get(video), ...row })),
        revenue, generatedAt: new Date(now()).toISOString(),
        dataQuality: { mayBeDelayed: true, videoMetadataAvailable: metadata.available },
      };
    } finally { clearTimeout(timer); context.abort(); }
  }

  const getReport = async (env, { range = '28d', refresh = false, connection } = {}) => {
    if (typeof range !== 'string' || !Object.hasOwn(RANGES, range) || typeof refresh !== 'boolean') throw error('invalid_range', 400);
    const config = await configuration(env, connection);
    const datePeriod = period(RANGES[range], now());
    const key = `${CHANNEL_ID}/${config.credentialKey}/${range}/${datePeriod.endDate}`;
    for (const [cachedKey, cached] of reports) if (!cached.pending && cached.expiresAt <= now() && cached.refreshAfter <= now()) reports.delete(cachedKey);
    let entry = reports.get(key);
    const result = (value, cached) => ({ ...structuredClone(value), cache: {
      cached, expiresAt: new Date(entry.expiresAt).toISOString(), refreshAvailableAt: new Date(entry.refreshAfter).toISOString(),
    } });
    if (entry?.pending) return result(await entry.pending, false);
    if (!refresh && entry?.value && entry.expiresAt > now()) return result(entry.value, true);
    if (entry?.refreshAfter > now()) throw limited('refresh_limited', Math.ceil((entry.refreshAfter - now()) / 1000));
    if (!entry) { entry = {}; reports.set(key, entry); }
    entry.refreshAfter = now() + REFRESH_MS;
    entry.pending = (async () => {
      try {
        const value = await load(config, range, datePeriod);
        entry.value = value;
        entry.expiresAt = now() + CACHE_MS;
        return value;
      } catch (failure) {
        const safe = failure instanceof CmsError ? failure : error('unavailable', 502);
        if (safe.retryAfter) entry.refreshAfter = Math.max(entry.refreshAfter, now() + safe.retryAfter * 1000);
        logger.error(JSON.stringify({ event: 'cms_youtube_analytics_failed', code: safe.code, diagnostic: safe.diagnostic }));
        throw safe;
      }
    })();
    try { return result(await entry.pending, false); }
    finally { delete entry.pending; trim(); }
  };
  getReport.clear = () => reports.clear();
  return getReport;
}

function timestamp(value) {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string' || value.length > 40 || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value)
    || !Number.isFinite(Date.parse(value))) return invalid();
  return new Date(value).toISOString();
}

/** Live owner monitoring is independent of historical Analytics queries and needs only youtube.readonly. */
export function createYouTubeLiveAnalytics({ fetchImpl = globalThis.fetch, now = Date.now, logger = console } = {}) {
  const entries = new Map();
  const requestJson = createGoogleReader(fetchImpl, now);

  async function load(config) {
    const context = new AbortController();
    const timer = setTimeout(() => context.abort(), 12000);
    try {
      const url = new URL(LIVE_URL);
      for (const [key, value] of Object.entries({ part: 'id,snippet,status', broadcastStatus: 'active', broadcastType: 'all', maxResults: '5' })) url.searchParams.set(key, value);
      const broadcasts = await requestJson(url.href, config, context);
      if (!object(broadcasts) || !Array.isArray(broadcasts.items) || broadcasts.items.length > 5) return invalid();
      const ids = new Set();
      for (const item of broadcasts.items) {
        if (!object(item) || typeof item.id !== 'string' || !/^[A-Za-z0-9_-]{11}$/.test(item.id) || ids.has(item.id)
          || !object(item.snippet) || item.snippet.channelId !== CHANNEL_ID || !object(item.status)) return invalid();
        ids.add(item.id);
      }
      const streams = [];
      if (ids.size) {
        const detailsUrl = new URL(VIDEOS_URL);
        detailsUrl.searchParams.set('part', 'liveStreamingDetails,snippet,status');
        detailsUrl.searchParams.set('id', [...ids].join(','));
        detailsUrl.searchParams.set('fields', 'items(id,snippet(channelId,title,thumbnails,liveBroadcastContent),liveStreamingDetails(actualStartTime,actualEndTime,concurrentViewers),status/privacyStatus)');
        const details = await requestJson(detailsUrl.href, config, context);
        if (!object(details) || !Array.isArray(details.items) || details.items.length > ids.size) return invalid();
        const seen = new Set();
        for (const item of details.items) {
          if (!object(item) || !ids.has(item.id) || seen.has(item.id) || !object(item.snippet) || item.snippet.channelId !== CHANNEL_ID
            || !object(item.liveStreamingDetails)) return invalid();
          seen.add(item.id);
          if (item.liveStreamingDetails.actualEndTime || ['none', 'upcoming'].includes(item.snippet.liveBroadcastContent)) continue;
          const viewers = item.liveStreamingDetails.concurrentViewers;
          const thumbnails = item.snippet.thumbnails;
          streams.push({
            videoId: item.id, title: label(item.snippet.title),
            thumbnailUrl: ['medium', 'high', 'default'].map(key => imageUrl(thumbnails?.[key]?.url)).find(Boolean) || null,
            concurrentViewers: viewers === undefined || viewers === null ? null : number(viewers, 'views', 'INTEGER'),
            actualStartTime: timestamp(item.liveStreamingDetails.actualStartTime),
          });
        }
      }
      return { status: 'available', reason: null, streams, generatedAt: new Date(now()).toISOString() };
    } catch (failure) {
      const safe = failure instanceof CmsError ? failure : error('unavailable', 502);
      logger.error(JSON.stringify({ event: 'cms_youtube_live_failed', code: safe.code }));
      return { status: 'unavailable', reason: safe.code, streams: [], generatedAt: new Date(now()).toISOString() };
    } finally { clearTimeout(timer); context.abort(); }
  }

  const getLive = async (env, { connection } = {}) => {
    const config = await configuration(env, connection, false);
    const key = `${CHANNEL_ID}/${config.credentialKey}`;
    for (const [cachedKey, cached] of entries) if (!cached.pending && cached.expiresAt <= now()) entries.delete(cachedKey);
    let entry = entries.get(key);
    if (entry?.pending) return structuredClone(await entry.pending);
    if (entry?.value && entry.expiresAt > now()) return structuredClone(entry.value);
    if (!entry) { entry = {}; entries.set(key, entry); }
    entry.pending = (async () => {
      const value = await load(config);
      entry.value = value;
      entry.expiresAt = now() + 30000;
      return value;
    })();
    try { return structuredClone(await entry.pending); }
    finally {
      delete entry.pending;
      while (entries.size > MAX_ENTRIES) { const candidate = [...entries.keys()].find(key => !entries.get(key).pending); if (candidate === undefined) break; entries.delete(candidate); }
    }
  };
  getLive.clear = () => entries.clear();
  return getLive;
}
