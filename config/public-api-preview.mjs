import { Buffer } from 'node:buffer';
import { readFile, realpath, stat } from 'node:fs/promises';
import { extname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { clearTimeout, setTimeout } from 'node:timers';
import { URL } from 'node:url';

export const PREVIEW_API_MARKER = '<meta name="rayan-preview-api" content="same-origin">';
const JSON_LIMIT = 2 * 1024 * 1024;
const IMAGE_LIMIT = 5 * 1024 * 1024;
const HEADER_LIMIT = 16 * 1024;
const URL_LIMIT = 4096;
const hasControls = (text, spaces = false) => [...text].some(character =>
  character.charCodeAt(0) <= (spaces ? 32 : 31) || character.charCodeAt(0) === 127);
const publicJsonPaths = new Set([
  '/api/radio/metadata', '/api/radio/status', '/api/radio/countries', '/api/radio/schedule',
  '/api/staff', '/api/station-programs', '/api/public/newsroom',
  '/api/public/chairman-message', '/api/public/facebook-comments',
]);
const slug = '[a-z0-9]+(?:-[a-z0-9]+)*';
const newsPath = new RegExp(`^/api/news(?:/${slug})?/?$`);
const careersPath = new RegExp(`^/api/careers(?:/${slug})?$`);
const imagePath = /^\/media\/[\w.-]+\.(?:webp|png|jpe?g)$/i;
const inside = (root, path) => {
  const part = relative(root, path);
  return part !== '..' && !part.startsWith('..' + sep) && !isAbsolute(part);
};

function originOnly(value, allowLoopback = false) {
  const url = new URL(value);
  const loopback = ['localhost', '[::1]'].includes(url.hostname) || /^127(?:\.\d{1,3}){3}$/.test(url.hostname);
  if (url.origin !== value.replace(/\/$/, '') || url.username || url.password
    || url.protocol !== 'https:' && !(allowLoopback && url.protocol === 'http:' && loopback)) {
    throw new TypeError('invalid_preview_api_origin');
  }
  return url.origin;
}

function requestUrl(request) {
  const raw = request.url || '/';
  if (raw.length > URL_LIMIT || !raw.startsWith('/') || raw.startsWith('//') || /[\\#]/.test(raw) || hasControls(raw, true)) return null;
  const path = raw.split('?')[0];
  if (/%(?:2f|5c)/i.test(path)) return null;
  let decoded;
  try { decoded = decodeURIComponent(path); } catch { return null; }
  if (decoded.includes('\\') || hasControls(decoded)
    || decoded.split('/').some(part => part === '.' || part === '..')) return null;
  return { url: new URL(raw, 'http://preview.invalid'), path: decoded };
}

const headerBytes = headers => Object.entries(headers).reduce((total, [name, value]) =>
  total + Buffer.byteLength(name) + Buffer.byteLength(String(value)) + 4, 0);

function publicKind(path) {
  if (publicJsonPaths.has(path) || path.length <= 120 && (newsPath.test(path) || careersPath.test(path))) return 'json';
  if (imagePath.test(path) && path.length <= 200) return 'image';
  if (/^\/news\/(?:rss|sitemap(?:-[1-9]\d{0,5})?)\.xml$/.test(path)) return 'xml';
  return null;
}

async function boundedBody(response, maximum, signal) {
  const length = response.headers.get('Content-Length');
  if (length && (!/^\d+$/.test(length) || Number(length) > maximum)) {
    await response.body?.cancel();
    throw Error('preview_api_body_limit');
  }
  if (!response.body) return Buffer.alloc(0);
  const reader = response.body.getReader();
  const cancel = () => { void reader.cancel().catch(() => {}); };
  signal.addEventListener('abort', cancel, { once: true });
  const chunks = [];
  let size = 0;
  try {
    for (;;) {
      signal.throwIfAborted();
      const { done, value } = await reader.read();
      signal.throwIfAborted();
      if (done) break;
      size += value.byteLength;
      if (size > maximum) throw Error('preview_api_body_limit');
      chunks.push(Buffer.from(value));
    }
    return Buffer.concat(chunks, size);
  } finally {
    signal.removeEventListener('abort', cancel);
    void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

async function htmlFile(distDir, path, maximum) {
  const root = await realpath(distDir);
  // Detect a symlink escape before considering the SPA fallback, even when
  // the requested descendant does not exist outside the output directory.
  let ancestor = root;
  for (const part of path.split('/').filter(Boolean)) {
    ancestor = join(ancestor, part);
    try { if (!inside(root, await realpath(ancestor))) throw Error('preview_html_path'); }
    catch (error) { if (error.code === 'ENOENT' || error.code === 'ENOTDIR') break; throw error; }
  }
  const candidates = path.endsWith('/') ? [join(root, '.' + path, 'index.html')]
    : path.endsWith('.html') ? [join(root, '.' + path)]
      : [join(root, '.' + path, 'index.html'), join(root, '.' + path + '.html')];
  candidates.push(join(root, 'index.html'));
  for (const candidate of candidates) {
    let file;
    try { file = await realpath(candidate); }
    catch (error) { if (error.code === 'ENOENT' || error.code === 'ENOTDIR') continue; throw error; }
    if (!inside(root, file)) throw Error('preview_html_path');
    const info = await stat(file);
    if (!info.isFile()) continue;
    if (info.size > maximum) throw Error('preview_html_limit');
    const html = await readFile(file, 'utf8');
    if (Buffer.byteLength(html) > maximum || !/<head(?:\s[^>]*)?>/i.test(html)) throw Error('preview_html_invalid');
    return html.includes(PREVIEW_API_MARKER) ? html : html.replace(/<head(?:\s[^>]*)?>/i, '$&' + PREVIEW_API_MARKER);
  }
  return null;
}

/** Anonymous public reads and a runtime marker exist only in Vite preview. */
export function publicApiPreview({
  apiOrigin = 'https://admin.rayanfm.net',
  siteOrigin = 'https://rayanfm.net',
  fetcher = globalThis.fetch,
  timeoutMs = 8000,
  maxJsonBytes = JSON_LIMIT,
  maxImageBytes = IMAGE_LIMIT,
  maxHtmlBytes = JSON_LIMIT,
  maxHeaderBytes = HEADER_LIMIT,
} = {}) {
  const upstream = originOnly(apiOrigin, true);
  const allowedOrigin = originOnly(siteOrigin);
  return {
    name: 'rayan-public-api-preview',
    apply: 'serve',
    configurePreviewServer(server) {
      const distDir = resolve(server.config.root, server.config.build.outDir);
      server.middlewares.use((request, response, next) => {
        const available = () => !response.destroyed && !response.writableEnded;
        const send = (status, body, contentType = 'application/json; charset=utf-8', extraHeaders = {}) => {
          if (!available()) return;
          const bytes = Buffer.isBuffer(body) ? body : Buffer.from(body);
          response.writeHead(status, {
            'Content-Type': contentType, 'Cache-Control': 'no-store',
            'X-Content-Type-Options': 'nosniff', 'Content-Length': String(bytes.byteLength), ...extraHeaders,
          });
          response.end(request.method === 'HEAD' ? undefined : bytes);
        };
        const fail = (status, error, extraHeaders) => send(status, JSON.stringify({ error }), undefined, extraHeaders);
        const parsed = requestUrl(request);
        if (!parsed) { fail(400, 'invalid_preview_path'); return; }
        const { url, path } = parsed;
        const kind = publicKind(path);
        const apiPath = path === '/api' || path.startsWith('/api/');
        if (headerBytes(request.headers || {}) > maxHeaderBytes) { fail(431, 'preview_headers_too_large'); return; }
        if (apiPath || path === '/media' || path.startsWith('/media/') || kind) {
          if (!kind) { fail(404, 'preview_api_not_found'); return; }
          if (!['GET', 'HEAD'].includes(request.method)) { fail(405, 'method_not_allowed', { Allow: 'GET, HEAD' }); return; }
          if (request.headers?.['transfer-encoding'] || request.headers?.['content-length'] && request.headers['content-length'] !== '0') {
            fail(400, 'preview_read_body_not_allowed'); return;
          }
          const controller = new globalThis.AbortController();
          let timedOut = false;
          const abort = () => controller.abort();
          const close = () => { if (!response.writableEnded) abort(); };
          const timeout = setTimeout(() => { timedOut = true; abort(); }, timeoutMs);
          request.once('aborted', abort);
          response.once('close', close);
          if (request.aborted || response.destroyed) abort();
          let stopCancellation = () => {};
          void (async () => {
            try {
              const operation = (async () => {
                controller.signal.throwIfAborted();
                const result = await fetcher((kind === 'xml' ? allowedOrigin : upstream) + url.pathname + url.search, {
                  method: 'GET', redirect: 'error', credentials: 'omit', signal: controller.signal,
                  headers: { Accept: kind === 'image' ? 'image/webp,image/png,image/jpeg'
                    : kind === 'xml' ? 'application/rss+xml,application/xml,text/xml' : 'application/json', Origin: allowedOrigin },
                });
                if (result.status >= 300 && result.status < 400 || headerBytes(Object.fromEntries(result.headers)) > maxHeaderBytes) {
                  await result.body?.cancel();
                  throw Error('preview_api_response_invalid');
                }
                const contentType = result.headers.get('Content-Type') || '';
                const isJson = /^application\/json\b/i.test(contentType);
                const isImage = /^image\/(?:webp|png|jpeg)\b/i.test(contentType);
                const isXml = /^(?:application\/(?:rss\+xml|xml)|text\/xml)\b/i.test(contentType);
                if (result.status !== 204 && !(isJson || kind === 'image' && isImage || kind === 'xml' && isXml)) {
                  await result.body?.cancel();
                  throw Error('preview_api_response_invalid');
                }
                return { status: result.status, contentType, body: await boundedBody(result,
                  kind === 'image' && isImage ? maxImageBytes : maxJsonBytes, controller.signal) };
              })();
              const canceled = new Promise((_, reject) => {
                const stop = () => reject(Error('preview_api_aborted'));
                if (controller.signal.aborted) stop();
                else controller.signal.addEventListener('abort', stop, { once: true });
                stopCancellation = () => controller.signal.removeEventListener('abort', stop);
              });
              const result = await Promise.race([operation, canceled]);
              send(result.status, result.body, result.contentType || undefined);
            } catch { fail(timedOut ? 504 : 502, timedOut ? 'preview_api_timeout' : 'preview_api_unavailable'); }
            finally {
              clearTimeout(timeout);
              stopCancellation();
              controller.abort();
              request.removeListener('aborted', abort);
              response.removeListener('close', close);
            }
          })();
          return;
        }
        if (!['GET', 'HEAD'].includes(request.method) || extname(path) && !path.endsWith('.html')) { next(); return; }
        void htmlFile(distDir, path, maxHtmlBytes).then(html => {
          if (html === null) next();
          else send(200, html, 'text/html; charset=utf-8');
        }).catch(error => fail(error.message === 'preview_html_path' ? 404 : 500, 'preview_html_unavailable'));
      });
    },
  };
}
