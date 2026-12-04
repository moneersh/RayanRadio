import { createBroadcastMonitor } from '../cms/broadcast-monitor.mjs';
import { CmsError } from '../cms/errors.mjs';

const { Headers, Response, TextDecoder, URL } = globalThis;
const reportPath = '/api/internal/broadcast-sync/report';
const maximumBodyBytes = 128 * 1024;

async function readSnapshot(request) {
  if (request.headers.has('Content-Encoding')) throw new CmsError('content_encoding_not_supported', 415);
  if (request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json') throw new CmsError('json_required', 415);
  const declared = request.headers.get('Content-Length');
  if (declared !== null && (!/^\d+$/.test(declared) || Number(declared) > maximumBodyBytes)) throw new CmsError('request_too_large', 413);
  if (!request.body) throw new CmsError('request_body_required', 400);
  const reader = request.body.getReader(), chunks = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maximumBodyBytes) { await reader.cancel(); throw new CmsError('request_too_large', 413); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  try { return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)); }
  catch { throw new CmsError('invalid_json', 400); }
}

/** Machine ingestion only. Human reads remain behind the CMS manager session. */
export function createBroadcastIngestWorker({ monitor = createBroadcastMonitor() } = {}) {
  return {
    async fetch(request, env) {
      const headers = new Headers({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex, nofollow', 'Referrer-Policy': 'no-referrer',
        'Content-Security-Policy': "default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'", 'X-Frame-Options': 'DENY' });
      const respond = (body, status = 200) => new Response(JSON.stringify(body), { status, headers });
      try {
        const url = new URL(request.url);
        if (url.pathname !== reportPath) throw new CmsError('not_found', 404);
        if (request.method !== 'POST') throw new CmsError('method_not_allowed', 405);
        if (url.search) throw new CmsError('invalid_query', 400);
        const identity = await monitor.authenticate(request);
        return respond(await monitor.ingest(env, await readSnapshot(request), identity));
      } catch (error) {
        if (error instanceof CmsError) return respond({ error: error.code }, error.status);
        // Never log or reflect JWTs, request bodies, storage errors or private paths.
        return respond({ error: 'broadcast_monitor_unavailable' }, 503);
      }
    },
  };
}

export default createBroadcastIngestWorker();
