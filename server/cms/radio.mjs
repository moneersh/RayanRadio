import { CmsError } from './errors.mjs';

const UPSTREAM = 'https://broadcast.shoutstream.co.uk:8078/stats?sid=1&json=1';
const CACHE_KEY = 'https://rayan-radio-cache.invalid/internal/shoutcast/8078/1/status-v2';
const FRESH_MS = 30000;
const METADATA_FRESH_MS = 15000;
const STALE_MS = 120000;
const TIMEOUT_MS = 4000;
const BODY_LIMIT = 16384;
const MAX_COUNT = 2147483647;
const counters = {
  currentListeners: 'currentlisteners', uniqueListeners: 'uniquelisteners',
  peakListeners: 'peaklisteners', maxListeners: 'maxlisteners', uptimeSeconds: 'streamuptime',
};
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const invalid = () => { throw new Error('invalid_radio_status'); };

function integer(value, maximum = MAX_COUNT) {
  if (value === undefined || value === null) return null;
  if (typeof value === 'string') {
    if (!/^(?:0|[1-9]\d*)$/.test(value)) return invalid();
    value = Number(value);
  }
  if (!Number.isSafeInteger(value) || value < 0 || value > maximum) return invalid();
  return value;
}

function flag(value, required = false) {
  const number = integer(value, 1);
  if (number === null) return required ? invalid() : null;
  return number === 1;
}

function text(value, maximum) {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string' || value.length > maximum || /[\u0000-\u001f\u007f]/u.test(value)) return invalid();
  return value.trim() || null;
}

function normalize(data, timestamp) {
  if (!object(data)) return invalid();
  return {
    station: 'Rayan FM', online: flag(data.streamstatus, true), directoryListed: flag(data.streamlisted),
    ...Object.fromEntries(Object.entries(counters).map(([name, source]) => [name, integer(data[source])])),
    currentSong: text(data.songtitle, 1000), reportedStation: text(data.servertitle, 300),
    bitrateKbps: integer(data.bitrate, 100000),
    format: text(data.content, 40), sampleRateHz: integer(data.samplerate, 768000),
    updatedAt: new Date(timestamp).toISOString(), stale: false,
  };
}

function cachedSnapshot(data) {
  if (!object(data) || data.station !== 'Rayan FM' || typeof data.online !== 'boolean'
    || data.directoryListed !== null && typeof data.directoryListed !== 'boolean'
    || data.stale !== false || typeof data.updatedAt !== 'string'
    || !Number.isFinite(Date.parse(data.updatedAt)) || new Date(data.updatedAt).toISOString() !== data.updatedAt) return invalid();
  const snapshot = {
    station: 'Rayan FM', online: data.online, directoryListed: data.directoryListed,
    ...Object.fromEntries(Object.keys(counters).map(name => {
      if (data[name] !== null && typeof data[name] !== 'number') return invalid();
      return [name, integer(data[name])];
    })),
    currentSong: text(data.currentSong, 1000), reportedStation: text(data.reportedStation, 300),
    bitrateKbps: integer(data.bitrateKbps, 100000),
    format: text(data.format, 40), sampleRateHz: integer(data.sampleRateHz, 768000),
    updatedAt: data.updatedAt, stale: false,
  };
  if (data.currentSong !== snapshot.currentSong || data.reportedStation !== snapshot.reportedStation
    || data.bitrateKbps !== snapshot.bitrateKbps || data.format !== snapshot.format
    || data.sampleRateHz !== snapshot.sampleRateHz) return invalid();
  return snapshot;
}

async function jsonBody(response) {
  if (!response.ok || !response.body || !response.headers.get('Content-Type')?.toLowerCase().includes('application/json')) return invalid();
  const declared = response.headers.get('Content-Length');
  if (declared && (!/^\d+$/.test(declared) || Number(declared) > BODY_LIMIT)) return invalid();
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let size = 0;
  let body = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > BODY_LIMIT) { void reader.cancel().catch(() => {}); return invalid(); }
      body += decoder.decode(value, { stream: true });
    }
    return JSON.parse(body + decoder.decode());
  } finally { reader.releaseLock(); }
}

/** One fixed public provider source; no credentials, listener records, or D1 writes. */
export function createRadioStatus({ fetchImpl = globalThis.fetch, now = Date.now, cache, logger = console } = {}) {
  let memory;
  let pending;
  let metadataRetryAt = 0;
  const usable = (snapshot, ageLimit) => {
    if (!snapshot) return false;
    const age = now() - Date.parse(snapshot.updatedAt);
    return age >= 0 && age < ageLimit;
  };
  const cacheStore = () => cache === undefined ? globalThis.caches?.default : cache;

  async function readCache() {
    try {
      const response = await cacheStore()?.match(new Request(CACHE_KEY));
      if (!response) return;
      const snapshot = cachedSnapshot(await jsonBody(response));
      if (usable(snapshot, STALE_MS) && (!memory || snapshot.updatedAt > memory.updatedAt)) memory = snapshot;
    } catch { /* A cache miss or corrupt entry must not prevent a provider request. */ }
  }

  async function saveCache(snapshot) {
    try {
      await cacheStore()?.put(new Request(CACHE_KEY), new Response(JSON.stringify(snapshot), {
        headers: { 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${STALE_MS / 1000}` },
      }));
    } catch { /* The in-memory snapshot remains usable when the optional cache fails. */ }
  }

  async function load(freshMs) {
    await readCache();
    if (usable(memory, freshMs)) return memory;
    const controller = new AbortController();
    let timer;
    try {
      const operation = (async () => {
        const response = await fetchImpl(UPSTREAM, {
          headers: { Accept: 'application/json' }, credentials: 'omit', redirect: 'manual', signal: controller.signal,
        });
        return normalize(await jsonBody(response), now());
      })();
      const snapshot = await Promise.race([operation, new Promise((_, reject) => {
        timer = setTimeout(() => { controller.abort(); reject(new Error('radio_timeout')); }, TIMEOUT_MS);
      })]);
      memory = snapshot;
      metadataRetryAt = 0;
      await saveCache(snapshot);
      return snapshot;
    } catch {
      metadataRetryAt = now() + METADATA_FRESH_MS;
      logger.error(JSON.stringify({ event: 'cms_radio_status_failed', code: 'radio_unavailable' }));
      if (usable(memory, STALE_MS)) return { ...memory, stale: true };
      throw new CmsError('radio_unavailable', 502);
    } finally { clearTimeout(timer); controller.abort(); }
  }

  const statusSnapshot = value => {
    const snapshot = structuredClone(value);
    delete snapshot.format;
    delete snapshot.sampleRateHz;
    return snapshot;
  };
  const readSnapshot = async (context, freshMs, includeTechnical = false) => {
    if (usable(memory, freshMs)) return structuredClone(memory);
    // Preserve the original observation time while limiting failed metadata
    // refreshes during outages, including when no stale snapshot is available.
    if (includeTechnical && now() < metadataRetryAt) {
      if (usable(memory, STALE_MS)) return { ...structuredClone(memory), stale: true };
      throw new CmsError('radio_unavailable', 502);
    }
    if (!pending) {
      pending = load(freshMs).finally(() => { pending = undefined; });
      // Other requests can share this refresh after its first client disconnects.
      // Retain its owner context, while preserving failures for awaiting callers.
      context?.waitUntil?.(pending.then(snapshot => includeTechnical ? snapshot : statusSnapshot(snapshot)).catch(() => {}));
    }
    return structuredClone(await pending);
  };
  // Preserve the established status/admin contract while both endpoints share
  // the same validated statistics cache and in-flight provider request.
  const read = async context => statusSnapshot(await readSnapshot(context, FRESH_MS));
  read.metadata = context => readSnapshot(context, METADATA_FRESH_MS, true);
  return read;
}
