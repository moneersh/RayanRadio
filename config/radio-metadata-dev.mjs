const metadataPath = '/api/radio/metadata';
const requestTimeout = 8000;
const countTimeout = 4000;
const countBodyLimit = 16384;

async function publicCount(fetcher, url, siteOrigin, signal, now) {
  const controller = new globalThis.AbortController();
  const abort = () => controller.abort();
  const timeout = globalThis.setTimeout(abort, countTimeout);
  signal.addEventListener('abort', abort, { once: true });
  try {
    signal.throwIfAborted();
    const response = await fetcher(url, {
      method: 'GET', redirect: 'manual', credentials: 'omit', signal: controller.signal,
      headers: { Accept: 'application/json', Origin: siteOrigin },
    });
    if (!response.ok || !response.body || !response.headers.get('Content-Type')?.toLowerCase().includes('application/json')) return null;
    const declared = response.headers.get('Content-Length');
    if (declared && (!/^\d+$/.test(declared) || Number(declared) > countBodyLimit)) {
      void response.body.cancel().catch(() => {});
      return null;
    }
    const reader = response.body.getReader();
    const cancel = () => { void reader.cancel().catch(() => {}); };
    controller.signal.addEventListener('abort', cancel, { once: true });
    let body = '', size = 0;
    const decoder = new globalThis.TextDecoder('utf-8', { fatal: true });
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > countBodyLimit) { cancel(); return null; }
        body += decoder.decode(value, { stream: true });
      }
      if (controller.signal.aborted) return null;
      const data = JSON.parse(body + decoder.decode());
      if (!data || typeof data !== 'object' || Array.isArray(data) || data.station !== 'Rayan FM'
        || data.online !== true || data.stale !== false || !Number.isSafeInteger(data.currentListeners) || data.currentListeners < 0
        || typeof data.updatedAt !== 'string') return null;
      const observedAt = Date.parse(data.updatedAt);
      if (!Number.isFinite(observedAt) || new Date(observedAt).toISOString() !== data.updatedAt
        || observedAt > now() + 30000 || now() - observedAt >= 120000) return null;
      return data.currentListeners;
    } finally {
      controller.signal.removeEventListener('abort', cancel);
      reader.releaseLock();
    }
  } catch { return null; }
  finally {
    globalThis.clearTimeout(timeout);
    signal.removeEventListener('abort', abort);
    controller.abort();
  }
}

/** Use the checkout's metadata reader until its new public CMS route is deployed. */
export function radioMetadataDev({
  enabled = true,
  apiOrigin = 'https://admin.rayanfm.net',
  siteOrigin = 'https://rayanfm.net',
  fetcher = globalThis.fetch,
  now = Date.now,
} = {}) {
  const statusUrl = new globalThis.URL('/api/radio/status', apiOrigin).href;
  let statusFactory, metadataFactory, metadataReader;

  const reader = async server => {
    const [status, metadata] = await Promise.all([
      server.ssrLoadModule('/server/cms/radio.mjs'),
      server.ssrLoadModule('/server/cms/radio-metadata.mjs'),
    ]);
    if (!metadataReader || statusFactory !== status.createRadioStatus || metadataFactory !== metadata.createRadioMetadata) {
      statusFactory = status.createRadioStatus;
      metadataFactory = metadata.createRadioMetadata;
      const radioStatus = statusFactory({ fetchImpl: fetcher, now, cache: null });
      metadataReader = metadataFactory({ radioStatus, fetchImpl: fetcher, now, cache: null });
    }
    return metadataReader;
  };

  return {
    name: 'rayan-radio-metadata-dev',
    apply: 'serve',
    configureServer(server) {
      if (!enabled) return;
      server.middlewares.use((request, response, next) => {
        let url;
        try { url = new globalThis.URL(request.url || '/', 'http://localhost'); }
        catch { return next(); }
        if (url.pathname !== metadataPath) return next();
        const controller = new globalThis.AbortController();
        const abort = () => controller.abort();
        const onClose = () => { if (!response.writableEnded) abort(); };
        const available = () => !response.destroyed && !response.writableEnded;
        const send = (status, value) => {
          if (!available()) return;
          response.writeHead(status, {
            'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store',
            'X-Content-Type-Options': 'nosniff',
          });
          response.end(JSON.stringify(value));
        };
        request.once('aborted', abort);
        response.once('close', onClose);
        const timeout = globalThis.setTimeout(abort, requestTimeout);
        let stopCancellation = () => {};
        if (request.aborted || response.destroyed) abort();
        void (async () => {
          try {
            if (request.method !== 'GET') { send(405, { error: 'method_not_allowed' }); return; }
            if (url.search) { send(400, { error: 'invalid_query' }); return; }
            controller.signal.throwIfAborted();
            const operation = (async () => {
              const readMetadata = await reader(server);
              controller.signal.throwIfAborted();
              // Shared provider caches may finish after one client disconnects;
              // the visibility-bearing count read belongs only to this request.
              const [metadata, currentListeners] = await Promise.all([
                readMetadata(), publicCount(fetcher, statusUrl, siteOrigin, controller.signal, now),
              ]);
              controller.signal.throwIfAborted();
              return {
                station: metadata.station, online: metadata.online, currentSong: metadata.currentSong,
                currentListeners: metadata.online && !metadata.stale ? currentListeners : null,
                bitrateKbps: metadata.bitrateKbps, format: metadata.format, sampleRateHz: metadata.sampleRateHz,
                coverArt: metadata.coverArt, trackHistory: metadata.trackHistory,
                updatedAt: metadata.updatedAt, stale: metadata.stale,
                historyUpdatedAt: metadata.historyUpdatedAt, historyStale: metadata.historyStale,
              };
            })();
            const cancellation = new Promise((_, reject) => {
              const rejectAborted = () => reject(new Error('radio_request_aborted'));
              if (controller.signal.aborted) rejectAborted();
              else controller.signal.addEventListener('abort', rejectAborted, { once: true });
              stopCancellation = () => controller.signal.removeEventListener('abort', rejectAborted);
            });
            send(200, await Promise.race([operation, cancellation]));
          } catch { send(502, { error: 'radio_metadata_unavailable' }); }
          finally {
            globalThis.clearTimeout(timeout);
            stopCancellation();
            controller.abort();
            request.removeListener('aborted', abort);
            response.removeListener('close', onClose);
          }
        })();
      });
    },
  };
}
