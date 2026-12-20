const HISTORY_URL = 'https://broadcast.shoutstream.co.uk/json/stream/8078';
const HISTORY_CACHE_KEY = 'https://rayan-radio-cache.invalid/internal/shoutcast/8078/1/metadata-history-v1';
const HISTORY_FRESH_MS = 60000;
const HISTORY_STALE_MS = 120000;
const TIMEOUT_MS = 4000;
const BODY_LIMIT = 32768;
const invalid = () => { throw new Error('invalid_radio_metadata'); };
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);

function text(value, limit = 1000) {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string' || value.length > limit || /[\u0000-\u001f\u007f]/u.test(value)) return invalid();
  return value.trim() || null;
}

function coverUrl(value) {
  if (typeof value !== 'string' || value.length > 2048) return null;
  try {
    const url = new globalThis.URL(value);
    return url.protocol === 'https:' && url.hostname === 'broadcast.shoutstream.co.uk'
      && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}

function historyTracks(value) {
  if (!Array.isArray(value) || value.length > 100) return invalid();
  return value.map(item => text(item)).filter(Boolean).slice(0, 10);
}

function normalizeHistory(data, timestamp) {
  if (!object(data) || data.status !== true) return invalid();
  return {
    currentSong: text(data.nowplaying), coverArt: coverUrl(data.coverart),
    trackHistory: historyTracks(data.trackhistory), updatedAt: new Date(timestamp).toISOString(),
  };
}

function cachedHistory(data) {
  if (!object(data) || typeof data.updatedAt !== 'string'
    || !Number.isFinite(Date.parse(data.updatedAt)) || new Date(data.updatedAt).toISOString() !== data.updatedAt) return invalid();
  const snapshot = {
    currentSong: text(data.currentSong), coverArt: coverUrl(data.coverArt),
    trackHistory: historyTracks(data.trackHistory), updatedAt: data.updatedAt,
  };
  if (data.currentSong !== snapshot.currentSong || data.coverArt !== snapshot.coverArt
    || JSON.stringify(data.trackHistory) !== JSON.stringify(snapshot.trackHistory)) return invalid();
  return snapshot;
}

async function jsonBody(response, signal) {
  if (!response.ok || !response.body || !response.headers.get('Content-Type')?.toLowerCase().includes('application/json')) return invalid();
  const declared = response.headers.get('Content-Length');
  if (declared && (!/^\d+$/.test(declared) || Number(declared) > BODY_LIMIT)) return invalid();
  const reader = response.body.getReader();
  const abort = () => { void reader.cancel().catch(() => {}); };
  signal?.addEventListener('abort', abort, { once: true });
  const decoder = new globalThis.TextDecoder('utf-8', { fatal: true });
  let body = '';
  let size = 0;
  try {
    if (signal?.aborted) return invalid();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > BODY_LIMIT) { abort(); return invalid(); }
      body += decoder.decode(value, { stream: true });
    }
    if (signal?.aborted) return invalid();
    return JSON.parse(body + decoder.decode());
  } finally {
    signal?.removeEventListener('abort', abort);
    reader.releaseLock();
  }
}

/** Supplemental public history is optional; statistics remain the health source. */
export function createRadioMetadata({ radioStatus, fetchImpl = globalThis.fetch, now = Date.now, cache, logger = globalThis.console } = {}) {
  let memory;
  let pending;
  let nextAttemptAt = 0;
  const cacheStore = () => cache === undefined ? globalThis.caches?.default : cache;
  const usable = (snapshot, ageLimit) => {
    if (!snapshot) return false;
    const age = now() - Date.parse(snapshot.updatedAt);
    return age >= 0 && age < ageLimit;
  };

  async function loadHistory() {
    try {
      const response = await cacheStore()?.match(new globalThis.Request(HISTORY_CACHE_KEY));
      if (response) {
        const snapshot = cachedHistory(await jsonBody(response));
        if (usable(snapshot, HISTORY_STALE_MS) && (!memory || snapshot.updatedAt > memory.updatedAt)) memory = snapshot;
      }
    } catch { /* Cache failures leave the provider available. */ }
    if (usable(memory, HISTORY_FRESH_MS)) return memory;
    if (now() < nextAttemptAt) return usable(memory, HISTORY_STALE_MS) ? memory : null;
    nextAttemptAt = now() + HISTORY_FRESH_MS;
    const controller = new globalThis.AbortController();
    let timer;
    try {
      const operation = (async () => {
        const response = await fetchImpl(HISTORY_URL, {
          headers: { Accept: 'application/json' }, credentials: 'omit', redirect: 'manual', signal: controller.signal,
        });
        return normalizeHistory(await jsonBody(response, controller.signal), now());
      })();
      memory = await Promise.race([operation, new Promise((_, reject) => {
        timer = globalThis.setTimeout(() => { controller.abort(); reject(new Error('radio_metadata_timeout')); }, TIMEOUT_MS);
      })]);
      try {
        await cacheStore()?.put(new globalThis.Request(HISTORY_CACHE_KEY), new globalThis.Response(JSON.stringify(memory), {
          headers: { 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${HISTORY_STALE_MS / 1000}` },
        }));
      } catch { /* The sanitized in-memory result remains usable. */ }
      return memory;
    } catch {
      logger.error(JSON.stringify({ event: 'cms_radio_history_failed', code: 'radio_metadata_unavailable' }));
      return usable(memory, HISTORY_STALE_MS) ? memory : null;
    } finally { globalThis.clearTimeout(timer); controller.abort(); }
  }

  const history = async context => {
    if (usable(memory, HISTORY_FRESH_MS)) return memory;
    if (!pending) {
      pending = loadHistory().finally(() => { pending = undefined; });
      context?.waitUntil?.(pending.catch(() => {}));
    }
    return pending;
  };

  return async context => {
    const [status, recent] = await Promise.all([
      radioStatus.metadata ? radioStatus.metadata(context) : radioStatus(context), history(context),
    ]);
    return {
      station: 'Rayan FM', online: status.online, currentSong: status.currentSong,
      currentListeners: status.currentListeners, bitrateKbps: status.bitrateKbps,
      format: status.format ?? null, sampleRateHz: status.sampleRateHz ?? null,
      coverArt: recent?.currentSong === status.currentSong ? recent?.coverArt ?? null : null,
      trackHistory: recent ? [...recent.trackHistory] : [],
      updatedAt: status.updatedAt, stale: status.stale,
      historyUpdatedAt: recent?.updatedAt ?? null, historyStale: !usable(recent, HISTORY_FRESH_MS),
    };
  };
}
