const CMS_ORIGIN = 'https://rayanfm.net';
const PUBLIC_PATHS = new Set(['/api/station-programs', '/api/staff', '/api/public/chairman-message', '/api/careers']);
const MAX_BODY_BYTES = 2 * 1024 * 1024;

class PublicContentFailure extends Error {
  constructor(status = 502) { super('public_content_unavailable'); this.status = status; }
}

function respond(value, status = 200) {
  const headers = new Headers({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex, nofollow', 'Referrer-Policy': 'no-referrer' });
  if (status === 405) headers.set('Allow', 'GET');
  if (status === 503) headers.set('Retry-After', '60');
  return new Response(JSON.stringify(value), { status, headers });
}

function cancelBody(response) {
  try { if (response?.body && !response.body.locked) void response.body.cancel().catch(() => {}); } catch { /* Best-effort cleanup only. */ }
}

async function publishedContent(binding, pathname, timeoutMs) {
  const controller = new AbortController();
  let timer, response, reader, finished = false;
  const cancel = () => { if (reader) void reader.cancel().catch(() => {}); };
  controller.signal.addEventListener('abort', cancel, { once: true });
  try {
    return await Promise.race([
      (async () => {
        const url = CMS_ORIGIN + pathname;
        // A service binding reaches only the existing public CMS branch. Never
        // forward visitor credentials, queries, headers or an arbitrary URL.
        const received = await binding.fetch(new Request(url, { method: 'GET', headers: { Accept: 'application/json' },
          credentials: 'omit', redirect: 'manual', signal: controller.signal }));
        if (finished || controller.signal.aborted) { cancelBody(received); throw new PublicContentFailure(503); }
        response = received;
        if (response.status !== 200 || response.redirected || ['error', 'opaqueredirect'].includes(response.type)
          || response.url && response.url !== url || !response.headers?.get || !response.body?.getReader
          || !/^application\/json(?:\s*;|$)/i.test(response.headers.get('Content-Type') || '')) throw new PublicContentFailure();
        const length = response.headers.get('Content-Length');
        if (length !== null && (!/^\d+$/.test(length) || Number(length) > MAX_BODY_BYTES)) throw new PublicContentFailure();
        reader = response.body.getReader();
        const decoder = new TextDecoder('utf-8', { fatal: true });
        let bytes = 0, text = '';
        for (;;) {
          const { done, value } = await reader.read();
          if (controller.signal.aborted) throw new PublicContentFailure(503);
          if (done) break;
          bytes += value.byteLength;
          if (bytes > MAX_BODY_BYTES) throw new PublicContentFailure();
          text += decoder.decode(value, { stream: true });
        }
        const value = JSON.parse(text + decoder.decode());
        if (!value || typeof value !== 'object' || Array.isArray(value)) throw new PublicContentFailure();
        return value;
      })(),
      new Promise((_, reject) => { timer = setTimeout(() => { controller.abort(); reject(new PublicContentFailure(503)); }, timeoutMs); }),
    ]);
  } catch (error) {
    throw error instanceof PublicContentFailure ? error : new PublicContentFailure();
  } finally {
    finished = true;
    clearTimeout(timer);
    controller.abort();
    cancel();
    cancelBody(response);
    controller.signal.removeEventListener('abort', cancel);
  }
}

/** Build-time public feeds only; this Worker has no editorial or database APIs. */
export function createPublicContentWorker({ timeoutMs = 8000 } = {}) {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0 || timeoutMs > 8000) throw new Error('Invalid public-content deadline');
  return {
    async fetch(request, env) {
      const url = new URL(request.url);
      if (!PUBLIC_PATHS.has(url.pathname) || url.search) return respond({ error: 'not_found' }, 404);
      if (request.method !== 'GET') return respond({ error: 'method_not_allowed' }, 405);
      if (typeof env?.CMS_SERVICE?.fetch !== 'function') return respond({ error: 'public_content_unavailable' }, 503);
      try { return respond(await publishedContent(env.CMS_SERVICE, url.pathname, timeoutMs)); }
      catch (error) { return respond({ error: 'public_content_unavailable' }, error instanceof PublicContentFailure ? error.status : 502); }
    },
  };
}

export default createPublicContentWorker();
