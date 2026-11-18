#!/usr/bin/env node
import { isIP } from 'node:net';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const frontendOrigins = ['https://rayanfm.net', 'https://www.rayanfm.net'];
const channelIdPattern = /^UC[A-Za-z0-9_-]{22}$/;
const videoIdPattern = /^[A-Za-z0-9_-]{11}$/;
const playlistIdPattern = /^[A-Za-z0-9_-]{2,150}$/;
const channelUrl = 'https://www.youtube.com/@RayanFMRadio';
const DAY = 86400000;
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const onlyKeys = (value, keys) => Object.keys(value).every(key => keys.includes(key));

function publicOrigin(value) {
  if (typeof value !== 'string' || !value.trim()) return null;
  let url;
  try { url = new URL(value.trim()); } catch { return null; }
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || url.pathname !== '/'
    || host === 'localhost' || host === 'github.io' || host.endsWith('.github.io')
    || /\.(?:localhost|local|internal)$/.test(host) || !host.includes('.') && !isIP(host)) return null;
  if (isIP(host) === 4) {
    const [a, b, c] = host.split('.').map(Number);
    if (a === 0 || a === 10 || a === 127 || a >= 224 || a === 169 && b === 254
      || a === 172 && b >= 16 && b <= 31 || a === 192 && b === 168
      || a === 100 && b >= 64 && b <= 127 || a === 198 && (b === 18 || b === 19)
      || a === 192 && b === 0 && (c === 0 || c === 2)
      || a === 198 && b === 51 && c === 100 || a === 203 && b === 0 && c === 113) return null;
  }
  if (isIP(host) === 6 && (!/^[23]/.test(host) || /^(?:2001:db8:|3fff:)/.test(host))) return null;
  return url.origin;
}

function timestamp(value, now, label, { allowFuture = false } = {}) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(value)) throw new Error(`${label} must be a valid UTC ISO timestamp.`);
  const normalized = value.replace(/(?:\.(\d{1,3}))?Z$/, (_match, fraction) => `.${(fraction || '').padEnd(3, '0')}Z`);
  const at = Date.parse(value);
  if (!Number.isFinite(at) || at < 0 || new Date(at).toISOString() !== normalized || !allowFuture && at > now()) throw new Error(`${label} must be a valid timestamp${allowFuture ? '' : ' that is not in the future'}.`);
  return at;
}

function cachePolicy(response) {
  const policy = response.headers.get('cache-control') || '';
  for (const match of policy.matchAll(/(?:^|,)\s*(?:s-maxage|max-age)\s*=\s*"?(\d+)"?/gi)) {
    if (Number(match[1]) > 300) throw new Error('Catalog responses must not advertise a cache lifetime longer than 300 seconds.');
  }
}

function checkHealth(data, now) {
  const keys = new Set(['status', 'channelId', 'hasCatalog', 'syncedAt', 'lastFullAt', 'activeSync', 'lastErrorCode']);
  if (!object(data) || data.status !== 'ok' || Object.keys(data).some(key => !keys.has(key))) throw new Error('Health check must report safe public status only.');
  if (data.hasCatalog !== true) throw new Error('The first complete YouTube catalog has not been published yet.');
  if (data.channelId !== undefined && (typeof data.channelId !== 'string' || !channelIdPattern.test(data.channelId))) throw new Error('Health check did not identify a valid station channel.');
  if (data.syncedAt !== undefined) timestamp(data.syncedAt, now, 'Health sync time');
  if (data.lastFullAt !== undefined && data.lastFullAt !== null) timestamp(data.lastFullAt, now, 'Last full sync time');
  if (data.activeSync !== undefined && typeof data.activeSync !== 'boolean') throw new Error('Health check returned invalid sync state.');
  if (data.lastErrorCode !== undefined && data.lastErrorCode !== null
    && (typeof data.lastErrorCode !== 'string' || !/^[a-z][a-z0-9_]{0,79}$/.test(data.lastErrorCode))) throw new Error('Health check returned an unsafe error code.');
}

function checkCatalog(data, { now, expectedChannelId, health, warnings }) {
  if (!object(data) || !object(data.channel) || data.channel.handle !== 'RayanFMRadio'
    || !onlyKeys(data, ['channel', 'categories', 'totalVideos', 'syncedAt', 'status'])
    || !onlyKeys(data.channel, ['id', 'handle', 'title', 'url'])
    || typeof data.channel.id !== 'string' || !channelIdPattern.test(data.channel.id)
    || data.channel.title !== null && typeof data.channel.title !== 'string'
    || expectedChannelId && data.channel.id !== expectedChannelId
    || health.channelId && data.channel.id !== health.channelId
    || data.channel.url !== channelUrl) throw new Error('Catalog must identify the expected RayanFMRadio YouTube channel.');
  if (!Number.isSafeInteger(data.totalVideos) || data.totalVideos < 0 || !Array.isArray(data.categories)
    || !['ready', 'syncing', 'empty'].includes(data.status)
    || data.status === 'empty' && data.totalVideos !== 0) throw new Error('Catalog returned invalid publication status or counts.');
  const ids = new Set();
  for (const category of data.categories) {
    if (!object(category) || typeof category.id !== 'string' || !playlistIdPattern.test(category.id) || ids.has(category.id)
      || !onlyKeys(category, ['id', 'title', 'videoCount'])
      || typeof category.title !== 'string' || !category.title.trim()
      || !Number.isSafeInteger(category.videoCount) || category.videoCount < 0 || category.videoCount > data.totalVideos) throw new Error('Catalog returned an invalid category.');
    ids.add(category.id);
  }
  const syncedAt = timestamp(data.syncedAt, now, 'Catalog sync time');
  if (now() - syncedAt >= 30 * DAY) throw new Error('Catalog synchronization is at least 30 days old. Refresh or remove expired YouTube API data before publishing.');
  if (now() - syncedAt > 26 * 3600000) warnings.add('Catalog synchronization is more than 26 hours old; check the background sync.');
}

function thumbnail(value, id) {
  if (value === null) return true;
  if (typeof value !== 'string') return false;
  let url;
  try { url = new URL(value); } catch { return false; }
  return url.protocol === 'https:' && !url.username && !url.password && !url.port
    && url.hostname === 'i.ytimg.com'
    && !url.search && !url.hash && new RegExp(`^/(?:vi|vi_webp)/${id}/[A-Za-z0-9_-]+\\.(?:jpg|webp)$`).test(url.pathname);
}

function checkVideos(data, catalog, now) {
  if (!object(data) || !Array.isArray(data.videos) || data.videos.length > 1
    || !onlyKeys(data, ['videos', 'nextCursor', 'syncedAt'])
    || data.nextCursor !== null && (typeof data.nextCursor !== 'string' || !/^[A-Za-z0-9_-]{1,1024}$/.test(data.nextCursor))) throw new Error('Video endpoint returned an invalid page.');
  const syncedAt = timestamp(data.syncedAt, now, 'Video sync time');
  if (now() - syncedAt >= 30 * DAY) throw new Error('Video synchronization is at least 30 days old.');
  if (catalog.totalVideos === 0 ? data.videos.length !== 0 || data.nextCursor !== null : data.videos.length !== 1) throw new Error('The first video page does not match the published catalog.');
  if (catalog.totalVideos === 1 && data.nextCursor !== null || catalog.totalVideos > 1 && data.nextCursor === null) throw new Error('Video pagination does not match the published catalog count.');
  for (const video of data.videos) {
    if (!object(video) || typeof video.id !== 'string' || !videoIdPattern.test(video.id)
      || !onlyKeys(video, ['id', 'title', 'description', 'thumbnailUrl', 'publishedAt', 'durationSeconds', 'embeddable', 'liveBroadcastContent', 'watchUrl'])
      || typeof video.title !== 'string' || !video.title.trim() || typeof video.description !== 'string'
      || !thumbnail(video.thumbnailUrl, video.id) || typeof video.embeddable !== 'boolean'
      || video.durationSeconds !== null && (!Number.isFinite(video.durationSeconds) || video.durationSeconds < 0)
      || !['none', 'live', 'upcoming'].includes(video.liveBroadcastContent)
      || video.watchUrl !== `https://www.youtube.com/watch?v=${video.id}`) throw new Error('Video endpoint returned invalid public video metadata.');
    timestamp(video.publishedAt, now, 'Video publication time', { allowFuture: true });
  }
}

/** GET-only checks against the cache. Never starts a sync or calls YouTube. */
export async function verifyYouTubeDeployment(base, {
  fetchImpl = globalThis.fetch, now = Date.now, origins = frontendOrigins,
  expectedChannelId, timeoutMs = 10000,
} = {}) {
  const origin = publicOrigin(base);
  if (!origin) throw new Error('Set VITE_YOUTUBE_API_BASE_URL to the public HTTPS API origin, without a path, credentials, query or fragment. GitHub Pages and private hosts cannot host this API.');
  if (!Array.isArray(origins) || !origins.length || origins.some(value => publicOrigin(value) !== value)) throw new Error('Frontend origins must be exact public HTTPS origins.');
  if (expectedChannelId !== undefined && (typeof expectedChannelId !== 'string' || !channelIdPattern.test(expectedChannelId))) throw new Error('expectedChannelId must be a valid YouTube channel ID.');
  if (typeof now !== 'function' || !Number.isFinite(now())) throw new Error('now must return the current time in milliseconds.');
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 60000) throw new Error('timeoutMs must be between 1 and 60000.');
  let checks = 0;
  const warnings = new Set();
  async function get(pathname, frontend) {
    let response;
    try {
      response = await fetchImpl(`${origin}${pathname}`, {
        method: 'GET', headers: { Accept: 'application/json', ...(frontend ? { Origin: frontend } : {}) },
        credentials: 'omit', cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(timeoutMs),
      });
    } catch { throw new Error(`GET ${pathname.split('?')[0]} could not be reached over HTTPS.`); }
    if (response.status !== 200) throw new Error(`GET ${pathname.split('?')[0]} returned HTTP ${response.status}.`);
    if (frontend && (response.headers.get('access-control-allow-origin') !== frontend
      || !(response.headers.get('vary') || '').split(',').some(value => value.trim().toLowerCase() === 'origin'))) throw new Error('Catalog CORS must allow each exact website origin and vary by Origin.');
    if (response.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') throw new Error('API endpoints must return JSON, not a static page or SPA fallback.');
    let data;
    try {
      const text = await response.text();
      if (text.length > 1048576) throw new Error();
      data = JSON.parse(text);
    } catch { throw new Error('API endpoint returned invalid or oversized JSON.'); }
    if (frontend) cachePolicy(response);
    checks++;
    return data;
  }
  const health = await get('/api/health');
  checkHealth(health, now);
  let catalog;
  for (const frontend of origins) {
    const next = await get('/api/programs', frontend);
    checkCatalog(next, { now, expectedChannelId, health, warnings });
    if (catalog && catalog.channel.id !== next.channel.id) throw new Error('API origins returned inconsistent station channels.');
    catalog = next;
    checkVideos(await get('/api/videos?limit=1', frontend), next, now);
  }
  return { origin, channelId: catalog.channel.id, checks, totalVideos: catalog.totalVideos,
    categories: catalog.categories.length, syncedAt: catalog.syncedAt, warnings: [...warnings] };
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length === 1 && args[0] === '--help') {
    process.stdout.write('Usage: npm run youtube:worker:check -- [https://api.example.com]\nDefaults to VITE_YOUTUBE_API_BASE_URL. Performs cached GET checks only; never starts synchronization or calls YouTube.\n');
    return;
  }
  if (args.length > 1) throw new Error('Supply one backend origin, or use --help.');
  const result = await verifyYouTubeDeployment(args[0] || process.env.VITE_YOUTUBE_API_BASE_URL);
  process.stdout.write(`YouTube catalog ready: ${result.origin}; ${result.checks} cached GET checks passed; ${result.totalVideos} videos and ${result.categories} categories.\n`);
  for (const warning of result.warnings) process.stderr.write(`Warning: ${warning}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch(error => { process.stderr.write(`YouTube deployment check failed: ${error.message}\n`); process.exitCode = 1; });
}
