import { NEWS_FEEDS, NEWS_WEBSUB_HUB } from '../../shared/news-discovery.mjs';
import { CONTENT_FEEDS } from '../../shared/content-discovery.mjs';

const LEASE_MS = 60000;
const REQUEST_MS = 8000;
const FEED_BYTES = 1048576;
const HUB_BYTES = 8192;
const RETRY_MS = 300000;
const MAX_RETRY_MS = 3600000;
const channels = Object.freeze({
  news: { feeds: NEWS_FEEDS, table: 'cms_publishing_discovery', event: 'cms_publishing_discovery_failed' },
  content: { feeds: CONTENT_FEEDS, table: 'cms_content_discovery', event: 'cms_content_discovery_failed' },
});
const failureCodes = new Set(['not_configured', 'state_missing', 'storage_unavailable', 'feed_network', 'feed_timeout', 'feed_http',
  'feed_invalid', 'feed_too_large', 'hub_network', 'hub_timeout', 'hub_http', 'hub_invalid', 'hub_too_large']);
class DiscoveryFailure extends Error {
  constructor(code) { super('publishing_discovery_failed'); this.code = code; }
}
const fail = code => { throw new DiscoveryFailure(code); };
const invalidEntities = value => /&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[\da-f]+);)/iu.test(value);

// A bounded, non-resolving structural check for the RSS emitted by this site.
// No XML entities, external resources, or arbitrary URLs are ever resolved.
function validateRss(text, language, feeds) {
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(text) || /<!/u.test(text)) fail('feed_invalid');
  const stack = [], required = new Set(), links = { self: 0, hub: 0 };
  let cursor = 0, roots = 0, channels = 0, languageText = '';
  for (const match of text.matchAll(/<[^<>]*>/gu)) {
    const gap = text.slice(cursor, match.index), tag = match[0];
    if (gap.includes('<') || invalidEntities(gap) || !stack.length && gap.trim()) fail('feed_invalid');
    if (stack.join('/') === 'rss/channel/language') languageText += gap;
    cursor = match.index + tag.length;
    if (/^<\?xml\s+version=(['"])1\.0\1\s+encoding=(['"])UTF-8\2\s*\?>$/iu.test(tag)) {
      if (roots || stack.length || text.slice(0, match.index).trim()) fail('feed_invalid');
      continue;
    }
    const closing = /^<\/([A-Za-z][\w:.-]*)\s*>$/u.exec(tag);
    if (closing) { if (stack.pop() !== closing[1]) fail('feed_invalid'); continue; }
    const opening = /^<([A-Za-z][\w:.-]*)([\s\S]*?)(\/?)>$/u.exec(tag);
    if (!opening) fail('feed_invalid');
    const [, name, attributes, selfClosing] = opening, attrs = Object.create(null);
    let offset = 0;
    for (const attribute of attributes.matchAll(/\s+([A-Za-z_:][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/gu)) {
      if (attribute.index !== offset || Object.hasOwn(attrs, attribute[1])) fail('feed_invalid');
      const value = attribute[2] ?? attribute[3];
      if (invalidEntities(value)) fail('feed_invalid');
      attrs[attribute[1]] = value; offset = attribute.index + attribute[0].length;
    }
    if (attributes.slice(offset).trim()) fail('feed_invalid');
    const parent = stack.join('/');
    if (!stack.length && (++roots !== 1 || name !== 'rss' || attrs.version !== '2.0'
      || attrs['xmlns:atom'] !== 'http://www.w3.org/2005/Atom')) fail('feed_invalid');
    if (parent === 'rss' && (name !== 'channel' || ++channels !== 1)) fail('feed_invalid');
    if (parent === 'rss/channel') {
      if (['title', 'link', 'description', 'language'].includes(name)) {
        if (required.has(name)) fail('feed_invalid'); required.add(name);
      }
      if (name === 'atom:link' && ['self', 'hub'].includes(attrs.rel)) {
        if (attrs.href !== (attrs.rel === 'self' ? feeds[language] : NEWS_WEBSUB_HUB)) fail('feed_invalid');
        links[attrs.rel]++;
      }
    }
    if (!selfClosing) stack.push(name);
    if (stack.length > 16) fail('feed_invalid');
  }
  if (stack.length || roots !== 1 || channels !== 1 || text.slice(cursor).trim() || required.size !== 4
    || languageText.trim() !== language || links.self !== 1 || links.hub !== 1) fail('feed_invalid');
}

function cancelBody(response) {
  try { if (response?.body && !response.body.locked) void response.body.cancel().catch(() => {}); } catch { /* Best-effort cleanup of a rejected response. */ }
}

async function readBytes(response, limit, kind, signal) {
  const size = response.headers?.get?.('content-length');
  if (size !== null && size !== undefined && (!/^\d+$/u.test(size) || Number(size) > limit)) fail(`${kind}_too_large`);
  if (!response.body) return new Uint8Array();
  if (typeof response.body.getReader !== 'function') fail(`${kind}_invalid`);
  const reader = response.body.getReader(), chunks = [];
  const cancel = () => { void reader.cancel().catch(() => {}); };
  signal.addEventListener('abort', cancel, { once: true });
  let length = 0;
  try {
    for (;;) {
      if (signal.aborted) fail(`${kind}_timeout`);
      const { done, value } = await reader.read();
      if (signal.aborted) fail(`${kind}_timeout`);
      if (done) break;
      if (!(value instanceof Uint8Array)) fail(`${kind}_invalid`);
      length += value.byteLength;
      if (length > limit || chunks.length >= 8192) fail(`${kind}_too_large`);
      chunks.push(value);
    }
  } catch (cause) { cancel(); throw cause; }
  finally { signal.removeEventListener('abort', cancel); reader.releaseLock(); }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
  return bytes;
}

/** Public-feed update announcements; hub acceptance is never evidence of indexing. */
export function createPublishingDiscovery({ now = Date.now, feedReader, fetcher = fetch, logger = console, channel = 'news' } = {}) {
  if (!Object.hasOwn(channels, channel)) throw new TypeError('invalid_discovery_channel');
  const { feeds, table, event } = channels[channel];
  const report = (language, code) => {
    try { logger?.error?.(JSON.stringify({ event, language,
      code: failureCodes.has(code) ? code : 'storage_unavailable' })); } catch { /* Logging cannot affect durable state. */ }
  };
  const request = async (url, init, limit, kind, env) => {
    const controller = new AbortController();
    let timer, response, finished = false;
    try {
      return await Promise.race([
        Promise.resolve().then(async () => {
          if (controller.signal.aborted) fail(`${kind}_timeout`);
          // The pinned 2026-11-20 runtime rejects redirect:'error' before I/O.
          // Manual mode sends one request; the status checks below reject 3xx.
          const options = { ...init, credentials: 'omit', redirect: 'manual', signal: controller.signal };
          const received = kind === 'feed' ? await feedReader(url, env, options) : await fetcher(url, options);
          if (finished || controller.signal.aborted) { cancelBody(received); fail(`${kind}_timeout`); }
          response = received;
          if (!Number.isInteger(response?.status) || !response.headers?.get || response.body !== null && !response.body?.getReader || response.redirected
            || response.url && response.url !== url || ['error', 'opaqueredirect'].includes(response.type)) fail(`${kind}_invalid`);
          if (kind === 'feed' ? response.status !== 200 : response.status < 200 || response.status >= 300) fail(`${kind}_http`);
          if (kind === 'feed' && !/^(?:application\/(?:rss\+xml|xml)|text\/xml)(?:\s*;|$)/iu.test(response.headers.get('content-type') || '')) fail('feed_invalid');
          return await readBytes(response, limit, kind, controller.signal);
        }).catch(cause => { throw cause instanceof DiscoveryFailure ? cause : new DiscoveryFailure(`${kind}_network`); }),
        new Promise((_, reject) => { timer = setTimeout(() => { controller.abort(); reject(new DiscoveryFailure(`${kind}_timeout`)); }, REQUEST_MS); }),
      ]);
    } finally { finished = true; clearTimeout(timer); controller.abort(); cancelBody(response); }
  };
  const synchronizeLanguage = async (env, language) => {
    let claimed;
    const db = env.CMS_DB;
    const query = (sql, ...args) => db.prepare(sql).bind(...args).first();
    try {
      const snapshot = await query(`SELECT * FROM ${table} WHERE language=?`, language);
      if (!snapshot) fail('state_missing');
      if (snapshot.next_attempt_at > now() || snapshot.lease_until > now()) return 'deferred';
      let hash, feedFailure;
      try {
        const bytes = await request(feeds[language], { method: 'GET', cache: 'no-store', headers: { Accept: 'application/rss+xml, application/xml;q=0.9' } }, FEED_BYTES, 'feed', env);
        let text;
        try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { fail('feed_invalid'); }
        validateRss(text, language, feeds);
        hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(byte => byte.toString(16).padStart(2, '0')).join('');
      } catch (cause) { feedFailure = cause; }
      if (!feedFailure && snapshot.notified_hash === hash) return 'unchanged';
      const token = crypto.randomUUID(), at = now();
      claimed = await query(`UPDATE ${table} SET lease_token=?,lease_until=?,attempts=MIN(attempts+1,32)
        WHERE language=? AND notified_hash IS ? AND attempts=? AND next_attempt_at=? AND lease_token IS ? AND lease_until IS ?
        AND (lease_until IS NULL OR lease_until<=?) AND next_attempt_at<=? RETURNING attempts,lease_until`,
      token, at + LEASE_MS, language, snapshot.notified_hash, snapshot.attempts, snapshot.next_attempt_at, snapshot.lease_token, snapshot.lease_until, at, at);
      if (!claimed || claimed.lease_until <= now()) return 'deferred';
      claimed.token = token;
      if (feedFailure) throw feedFailure;
      await request(NEWS_WEBSUB_HUB, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ 'hub.mode': 'publish', 'hub.url': feeds[language] }).toString() }, HUB_BYTES, 'hub');
      const saved = await query(`UPDATE ${table} SET notified_hash=?,lease_token=NULL,lease_until=NULL,
        attempts=0,next_attempt_at=0,last_notified_at=?,last_error=NULL
        WHERE language=? AND lease_token=? AND lease_until>? RETURNING language`, hash, now(), language, token, now());
      return saved ? 'notified' : 'deferred';
    } catch (cause) {
      const code = cause instanceof DiscoveryFailure && failureCodes.has(cause.code) ? cause.code : 'storage_unavailable';
      if (claimed?.token) {
        try {
          const at = now(), delay = Math.min(MAX_RETRY_MS, RETRY_MS * 2 ** Math.min(12, claimed.attempts - 1));
          const saved = await query(`UPDATE ${table} SET lease_token=NULL,lease_until=NULL,next_attempt_at=?,last_error=?
            WHERE language=? AND lease_token=? AND lease_until>? RETURNING language`, at + delay, code, language, claimed.token, at);
          if (!saved) return 'deferred';
        } catch { report(language, 'storage_unavailable'); return 'failed'; }
      }
      report(language, code); return 'failed';
    }
  };
  return { async synchronize(env) {
    const result = { enabled: env?.CMS_SEARCH_DISCOVERY_ENABLED === 'true', notified: 0, unchanged: 0, deferred: 0, failed: 0 };
    if (!result.enabled) return result;
    if (typeof env?.CMS_DB?.prepare !== 'function' || typeof feedReader !== 'function') {
      report('ar', 'not_configured'); report('en', 'not_configured'); result.failed = 2; return result;
    }
    const outcomes = await Promise.all(Object.keys(feeds).map(language => synchronizeLanguage(env, language)));
    for (const outcome of outcomes) result[outcome]++;
    return result;
  } };
}
