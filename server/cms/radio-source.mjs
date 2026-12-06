const SOURCE = 'https://broadcast.shoutstream.co.uk:2020/api/332/media-service/serviceInfo?extra=1';
const FRESH_MS = 15000;
const DEADLINE_MS = 4000;
const BODY_LIMIT = 65536;
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);

export function parseActiveBroadcastSource(value) {
  if (!object(value) || value.status !== true || value.sourceStatus !== true && value.sourceStatus !== false
    || !object(value.broadcasting) || value.broadcasting.status !== true
    || typeof value.broadcasting.dj !== 'string' || !value.broadcasting.dj.trim()
    || value.broadcasting.dj.length > 120 || /[\u0000-\u001f\u007f]/u.test(value.broadcasting.dj)) return null;
  if (/\bautodj\b/i.test(value.broadcasting.dj)) return 'autodj';
  return value.sourceStatus ? 'live-dj' : null;
}

async function jsonBody(response, signal) {
  if (!response.body || !response.headers.get('Content-Type')?.toLowerCase().includes('application/json')) {
    throw new Error('invalid_response');
  }
  const declared = response.headers.get('Content-Length');
  if (declared && (!/^\d+$/.test(declared) || Number(declared) > BODY_LIMIT)) throw new Error('invalid_response');
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let size = 0;
  let body = '';
  try {
    while (true) {
      if (signal.aborted) throw new Error('timeout');
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > BODY_LIMIT) {
        void reader.cancel().catch(() => {});
        throw new Error('invalid_response');
      }
      body += decoder.decode(value, { stream: true });
    }
    return JSON.parse(body + decoder.decode());
  } finally {
    reader.releaseLock();
  }
}

/** Read-only MediaCP source lookup; only a normalized source label leaves the Worker. */
export function createRadioSourceStatus({ fetchImpl = globalThis.fetch, now = Date.now, logger = globalThis.console } = {}) {
  let cached;
  let pending;
  return async env => {
    const key = env?.MEDIACP_API_KEY;
    if (typeof key !== 'string' || !key || key.length > 512 || !/^[\x21-\x7e]+$/.test(key)) return null;
    if (cached && now() - cached.checkedAt >= 0 && now() - cached.checkedAt < FRESH_MS) return cached.source;
    if (pending) return pending;

    pending = (async () => {
      const controller = new AbortController();
      let timer;
      try {
        const request = (async () => {
          const response = await fetchImpl(SOURCE, {
            method: 'GET',
            headers: { Accept: 'application/json', Authorization: `Bearer ${key}` },
            credentials: 'omit',
            redirect: 'manual',
            signal: controller.signal,
          });
          if (!response.ok || response.redirected) throw new Error(response.status === 401 || response.status === 403 ? 'authentication_failed' : 'provider_unavailable');
          return parseActiveBroadcastSource(await jsonBody(response, controller.signal));
        })();
        const timeout = new Promise((_, reject) => {
          timer = setTimeout(() => {
            controller.abort();
            reject(new Error('timeout'));
          }, DEADLINE_MS);
        });
        const source = await Promise.race([request, timeout]);
        cached = { source, checkedAt: now() };
        return source;
      } catch (error) {
        const code = ['authentication_failed', 'invalid_response', 'provider_unavailable', 'timeout'].includes(error?.message)
          ? error.message : 'unavailable';
        logger.error(JSON.stringify({ event: 'cms_radio_source_status_failed', code }));
        return null;
      } finally {
        clearTimeout(timer);
        controller.abort();
        pending = undefined;
      }
    })();
    return pending;
  };
}
