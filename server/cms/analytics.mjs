import { importPKCS8, SignJWT } from 'jose';
import { CmsError } from './errors.mjs';

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const DATA_URL = 'https://analyticsdata.googleapis.com/v1beta';
const SCOPE = 'https://www.googleapis.com/auth/analytics.readonly';
const RANGES = { '7d': 7, '28d': 28, '90d': 90 };
const CACHE_MS = 15 * 60000;
const REFRESH_MS = 60000;
const REQUEST_MS = 5000;
const LOAD_MS = 22000;
const MAX_ENTRIES = 24;
const integerMetrics = new Set(['activeUsers', 'totalUsers', 'screenPageViews', 'sessions', 'newUsers', 'eventCount']);
const summaryMetrics = ['activeUsers', 'totalUsers', 'screenPageViews', 'sessions', 'newUsers', 'engagementRate', 'averageSessionDuration'];
const definitions = [
  { key: 'summary', dimensions: [], metrics: summaryMetrics, limit: 1 },
  { key: 'daily', dimensions: ['date'], metrics: ['activeUsers', 'sessions', 'screenPageViews'], limit: 90 },
  { key: 'pages', dimensions: ['pagePath'], metrics: ['screenPageViews', 'activeUsers', 'averageSessionDuration'], limit: 10 },
  { key: 'countries', dimensions: ['country'], metrics: ['activeUsers'], limit: 10 },
  { key: 'channels', dimensions: ['sessionDefaultChannelGroup'], metrics: ['sessions'], limit: 20 },
  { key: 'events', dimensions: ['eventName'], metrics: ['eventCount'], limit: 20 },
  { key: 'sources', dimensions: ['sessionSourceMedium'], metrics: ['sessions'], limit: 20 },
  { key: 'languages', dimensions: ['pagePath', 'language'], metrics: ['screenPageViews'], limit: 10 },
];
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const fail = () => { throw new CmsError('analytics_invalid_response', 502); };
const pause = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));

function limitedError(code, status, retryAfter) {
  const error = new CmsError(code, status);
  if (retryAfter) error.retryAfter = retryAfter;
  return error;
}

async function configuration(env) {
  if (!object(env) || typeof env.GA4_PROPERTY_ID !== 'string' || !/^[1-9]\d{0,19}$/.test(env.GA4_PROPERTY_ID)
    || typeof env.GA4_WEB_STREAM_ID !== 'string' || !/^[1-9]\d{0,19}$/.test(env.GA4_WEB_STREAM_ID)
    || typeof env.GA4_SERVICE_ACCOUNT_JSON !== 'string' || !env.GA4_SERVICE_ACCOUNT_JSON.trim()) {
    throw new CmsError('analytics_not_configured');
  }
  let account;
  try {
    if (env.GA4_SERVICE_ACCOUNT_JSON.length > 32768) throw new Error('oversized');
    account = JSON.parse(env.GA4_SERVICE_ACCOUNT_JSON);
    if (!object(account) || account.type !== 'service_account'
      || typeof account.client_email !== 'string' || account.client_email.length > 254
      || !/^[A-Za-z0-9._-]+@[A-Za-z0-9.-]+\.gserviceaccount\.com$/.test(account.client_email)
      || typeof account.private_key !== 'string' || account.private_key.length > 16384
      || !account.private_key.trim().startsWith('-----BEGIN PRIVATE KEY-----')
      || !account.private_key.trim().endsWith('-----END PRIVATE KEY-----')
      || account.private_key_id !== undefined && (typeof account.private_key_id !== 'string' || !/^[A-Za-z0-9_-]{1,200}$/.test(account.private_key_id))
      || account.token_uri !== undefined && account.token_uri !== TOKEN_URL) throw new Error('invalid');
  } catch { throw new CmsError('analytics_credentials_invalid'); }
  const fingerprint = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify([
    account.client_email, account.private_key_id || '', account.private_key,
  ]))));
  return {
    propertyId: env.GA4_PROPERTY_ID, streamId: env.GA4_WEB_STREAM_ID, account,
    credentialKey: Array.from(fingerprint, byte => byte.toString(16).padStart(2, '0')).join(''),
  };
}

function retryAfter(response, now) {
  const value = response.headers.get('Retry-After');
  if (!value) return null;
  if (/^\d+$/.test(value)) return Math.max(1, Math.min(86400, Number(value)));
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.max(1, Math.min(86400, Math.ceil((date - now) / 1000))) : null;
}

async function responseJson(response, limit) {
  if (!response.headers.get('Content-Type')?.toLowerCase().includes('application/json') || !response.body) return fail();
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let size = 0;
  let text = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) { await reader.cancel(); return fail(); }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
    return JSON.parse(text);
  } catch { return fail(); }
  finally { reader.releaseLock(); }
}

function metric(value, name) {
  if (typeof value !== 'string' || !/^(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(value)) return fail();
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0 || integerMetrics.has(name) && (!/^\d+$/.test(value) || !Number.isSafeInteger(number))
    || name === 'engagementRate' && number > 1) return fail();
  return number;
}

function dimension(value, name) {
  if (typeof value !== 'string' || !value || value.length > (name === 'pagePath' ? 2048 : 200) || /[\u0000-\u001f\u007f]/u.test(value)) return fail();
  if (name !== 'date') return value;
  if (!/^\d{8}$/.test(value)) return fail();
  const formatted = `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}`;
  const parsed = new Date(`${formatted}T00:00:00Z`);
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== formatted) return fail();
  return formatted;
}

function parseReport(report, definition) {
  if (!object(report)) return fail();
  const dimensions = report.dimensionHeaders ?? [];
  if (!Array.isArray(dimensions) || dimensions.length !== definition.dimensions.length
    || dimensions.some((header, index) => !object(header) || header.name !== definition.dimensions[index])
    || !Array.isArray(report.metricHeaders) || report.metricHeaders.length !== definition.metrics.length
    || report.metricHeaders.some((header, index) => !object(header) || header.name !== definition.metrics[index])) return fail();
  const rows = report.rows ?? [];
  if (!Array.isArray(rows) || rows.length > definition.limit
    || report.rowCount !== undefined && (!Number.isSafeInteger(report.rowCount) || report.rowCount < rows.length || report.rowCount > 0 && rows.length === 0)) return fail();
  const seen = new Set();
  const parsed = rows.map(row => {
    if (!object(row) || !Array.isArray(row.metricValues) || row.metricValues.length !== definition.metrics.length) return fail();
    const values = row.dimensionValues ?? [];
    if (!Array.isArray(values) || values.length !== definition.dimensions.length) return fail();
    const result = Object.fromEntries(definition.dimensions.map((name, index) => [name, dimension(values[index]?.value, name)]));
    const key = JSON.stringify(result);
    if (seen.has(key)) return fail();
    seen.add(key);
    for (const [index, name] of definition.metrics.entries()) result[name] = metric(row.metricValues[index]?.value, name);
    return result;
  });
  const metadata = report.metadata ?? {};
  if (!object(metadata)) return fail();
  for (const field of ['subjectToThresholding', 'dataLossFromOtherRow']) if (metadata[field] !== undefined && typeof metadata[field] !== 'boolean') return fail();
  if (metadata.timeZone !== undefined) {
    if (typeof metadata.timeZone !== 'string' || metadata.timeZone.length > 100) return fail();
    try { new Intl.DateTimeFormat('en', { timeZone: metadata.timeZone }).format(); } catch { return fail(); }
  }
  if (metadata.currencyCode !== undefined && metadata.currencyCode !== '' && !/^[A-Z]{3}$/.test(metadata.currencyCode)) return fail();
  const sampling = metadata.samplingMetadatas ?? [];
  if (!Array.isArray(sampling) || sampling.length > 1) return fail();
  const samples = sampling.map(sample => {
    if (!object(sample)) return fail();
    const read = metric(sample.samplesReadCount, 'activeUsers');
    const space = metric(sample.samplingSpaceSize, 'activeUsers');
    if (space < read || space === 0) return fail();
    return { report: definition.key, samplesReadCount: read, samplingSpaceSize: space };
  });
  return { rows: parsed, metadata, sampling: samples };
}

function period(days, timeZone, timestamp) {
  if (!timeZone) return { days, startDate: null, endDate: null, timeZone: null };
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(timestamp)).map(part => [part.type, part.value]));
  const day = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day));
  return { days, startDate: new Date(day - days * 86400000).toISOString().slice(0, 10), endDate: new Date(day - 86400000).toISOString().slice(0, 10), timeZone };
}

function reportRequest(definition, days, streamId) {
  return {
    dateRanges: [{ startDate: `${days}daysAgo`, endDate: 'yesterday' }],
    dimensions: definition.dimensions.map(name => ({ name })), metrics: definition.metrics.map(name => ({ name })),
    dimensionFilter: { filter: { fieldName: 'streamId', stringFilter: { matchType: 'EXACT', value: streamId } } },
    limit: String(definition.key === 'daily' ? days : definition.limit),
    ...(definition.key === 'daily' ? { orderBys: [{ dimension: { dimensionName: 'date' } }] }
      : definition.dimensions.length ? { orderBys: [{ metric: { metricName: definition.metrics[0] }, desc: true }, { dimension: { dimensionName: definition.dimensions[0] } }] } : {}),
  };
}

/** Reporting is aggregate/read-only. Per-isolate caches never write analytics to D1. */
export function createWebsiteAnalytics({ fetchImpl = globalThis.fetch, now = Date.now, logger = console } = {}) {
  const tokens = new Map();
  const reports = new Map();
  const trim = cache => { while (cache.size > MAX_ENTRIES) { const key = [...cache.keys()].find(key => !cache.get(key).pending); if (key === undefined) break; cache.delete(key); } };

  async function googleJson(url, init, context, tokenRequest = false) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const controller = new AbortController();
      const signal = AbortSignal.any([context.signal, controller.signal]);
      let timer;
      let stop;
      try {
        if (signal.aborted) throw new CmsError('analytics_timeout', 504);
        const operation = (async () => {
          const response = await fetchImpl(url, { ...init, signal, redirect: 'manual', credentials: 'omit' });
          if (!response.ok) {
            void response.body?.cancel().catch(() => {});
            return { response };
          }
          return { data: await responseJson(response, tokenRequest ? 16384 : 524288) };
        })();
        const result = await Promise.race([operation, new Promise((_, reject) => {
          stop = () => reject(new CmsError('analytics_timeout', 504));
          signal.addEventListener('abort', stop, { once: true });
          timer = setTimeout(() => { controller.abort(); reject(new CmsError('analytics_timeout', 504)); }, REQUEST_MS);
        })]);
        if (!result.response) return result.data;
        const response = result.response;
        const retry = retryAfter(response, now());
        const transient = response.status === 429 || [500, 502, 503, 504].includes(response.status);
        if (transient && attempt === 0 && (retry === null || retry <= 1) && !context.signal.aborted) {
          clearTimeout(timer);
          await pause(retry ? retry * 1000 : 250);
          continue;
        }
        if (response.status === 429) throw limitedError('analytics_rate_limited', 429, retry || 60);
        if (tokenRequest) throw new CmsError('analytics_credentials_invalid');
        if (response.status === 403) throw new CmsError('analytics_permission_denied', 403);
        throw new CmsError('analytics_unavailable', 502);
      } catch (error) {
        if (context.signal.aborted || controller.signal.aborted || error?.name === 'AbortError' || error?.name === 'TimeoutError') throw new CmsError('analytics_timeout', 504);
        if (error instanceof CmsError) throw error;
        if (attempt === 0) { clearTimeout(timer); await pause(250); continue; }
        throw new CmsError('analytics_unavailable', 502);
      } finally { clearTimeout(timer); if (stop) signal.removeEventListener('abort', stop); }
    }
    throw new CmsError('analytics_unavailable', 502);
  }

  async function accessToken(config, context) {
    const existing = tokens.get(config.credentialKey);
    if (existing?.token && existing.expiresAt > now()) return existing.token;
    if (existing?.pending) return existing.pending;
    const entry = {};
    tokens.set(config.credentialKey, entry);
    entry.pending = (async () => {
      let assertion;
      try {
        const key = await importPKCS8(config.account.private_key, 'RS256');
        const issuedAt = Math.floor(now() / 1000);
        assertion = await new SignJWT({ scope: SCOPE }).setProtectedHeader({ alg: 'RS256', typ: 'JWT', ...(config.account.private_key_id ? { kid: config.account.private_key_id } : {}) })
          .setIssuer(config.account.client_email).setAudience(TOKEN_URL).setIssuedAt(issuedAt).setExpirationTime(issuedAt + 3600).sign(key);
      } catch { throw new CmsError('analytics_credentials_invalid'); }
      const body = new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion });
      const data = await googleJson(TOKEN_URL, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' }, body: body.toString() }, context, true);
      if (!object(data) || typeof data.access_token !== 'string' || !data.access_token.trim() || data.access_token.length > 8192
        || /[\s\u0000-\u001f\u007f]/u.test(data.access_token) || typeof data.token_type !== 'string' || data.token_type.toLowerCase() !== 'bearer'
        || !Number.isSafeInteger(data.expires_in) || data.expires_in < 1 || data.expires_in > 3600) throw new CmsError('analytics_credentials_invalid');
      entry.token = data.access_token;
      entry.expiresAt = now() + Math.max(0, data.expires_in - 60) * 1000;
      return entry.token;
    })();
    try { return await entry.pending; }
    finally { delete entry.pending; if (!entry.token) tokens.delete(config.credentialKey); trim(tokens); }
  }

  async function load(config, range) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), LOAD_MS);
    try {
      const token = await accessToken(config, controller);
      const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Accept: 'application/json' };
      const days = RANGES[range];
      const batches = await Promise.all([definitions.slice(0, 5), definitions.slice(5)].map(group =>
        googleJson(`${DATA_URL}/properties/${config.propertyId}:batchRunReports`, { method: 'POST', headers, body: JSON.stringify({ requests: group.map(definition => reportRequest(definition, days, config.streamId)) }) }, controller)));
      if (batches.some((batch, index) => !object(batch) || !Array.isArray(batch.reports) || batch.reports.length !== (index === 0 ? 5 : 3))) return fail();
      const parsed = batches.flatMap(batch => batch.reports).map((report, index) => parseReport(report, definitions[index]));
      const zones = [...new Set(parsed.map(report => report.metadata.timeZone).filter(Boolean))];
      const currencies = [...new Set(parsed.map(report => report.metadata.currencyCode).filter(Boolean))];
      if (zones.length > 1 || currencies.length > 1) return fail();
      const generated = now();
      const datePeriod = period(days, zones[0] || null, generated);
      const daily = parsed[1].rows;
      if (daily.some(row => datePeriod.startDate && (row.date < datePeriod.startDate || row.date > datePeriod.endDate))) return fail();
      const summary = parsed[0].rows[0] || Object.fromEntries(summaryMetrics.map(name => [name, 0]));
      return {
        propertyId: config.propertyId, scope: { streamId: config.streamId }, range, period: datePeriod, summary,
        daily, pages: parsed[2].rows, countries: parsed[3].rows,
        channels: parsed[4].rows.map(({ sessionDefaultChannelGroup, ...row }) => ({ channel: sessionDefaultChannelGroup, ...row })),
        events: parsed[5].rows,
        sources: parsed[6].rows.map(({ sessionSourceMedium, ...row }) => ({ sourceMedium: sessionSourceMedium, ...row })),
        languages: parsed[7].rows,
        generatedAt: new Date(generated).toISOString(),
        dataQuality: {
          subjectToThresholding: parsed.some(report => report.metadata.subjectToThresholding === true),
          dataLossFromOtherRow: parsed.some(report => report.metadata.dataLossFromOtherRow === true),
          sampling: parsed.flatMap(report => report.sampling), currencyCode: currencies[0] || null,
        },
      };
    } finally { clearTimeout(timer); controller.abort(); }
  }

  return async (env, { range, refresh = false } = {}) => {
    if (typeof range !== 'string' || !Object.hasOwn(RANGES, range) || typeof refresh !== 'boolean') throw new CmsError('analytics_invalid_range', 400);
    const config = await configuration(env);
    const key = `${config.propertyId}/${config.streamId}/${config.credentialKey}/${range}`;
    let entry = reports.get(key);
    const result = (value, cached) => ({ ...structuredClone(value), cache: {
      cached, expiresAt: new Date(entry.expiresAt).toISOString(), refreshAvailableAt: new Date(entry.refreshAfter).toISOString(),
    } });
    if (entry?.pending) return result(await entry.pending, false);
    const samePropertyDay = !entry?.value?.period.timeZone
      || entry.value.period.endDate === period(RANGES[range], entry.value.period.timeZone, now()).endDate;
    if (!refresh && entry?.value && entry.expiresAt > now() && samePropertyDay) return result(entry.value, true);
    if (entry?.refreshAfter > now()) throw limitedError('analytics_refresh_limited', 429, Math.ceil((entry.refreshAfter - now()) / 1000));
    if (!entry) { entry = {}; reports.set(key, entry); }
    entry.refreshAfter = now() + REFRESH_MS;
    entry.pending = (async () => {
      try {
        const value = await load(config, range);
        entry.value = value;
        entry.expiresAt = now() + CACHE_MS;
        return value;
      } catch (error) {
        const safe = error instanceof CmsError ? error : new CmsError('analytics_unavailable', 502);
        if (safe.retryAfter) entry.refreshAfter = Math.max(entry.refreshAfter, now() + safe.retryAfter * 1000);
        logger.error(JSON.stringify({ event: 'cms_ga4_report_failed', code: safe.code }));
        throw safe;
      }
    })();
    try { return result(await entry.pending, false); }
    finally { delete entry.pending; trim(reports); }
  };
}
