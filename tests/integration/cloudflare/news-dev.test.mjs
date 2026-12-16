import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { loadConfigFromFile } from 'vite';

const root = fileURLToPath(new globalThis.URL('../../../', import.meta.url));
let newsProxy;

async function fixture() {
  if (!newsProxy) {
    const directory = mkdtempSync(path.join(tmpdir(), 'rayan-news-preview-'));
    const previousDirectory = process.cwd();
    try {
      process.chdir(directory);
      const loaded = await loadConfigFromFile({ command: 'serve', mode: 'development' }, path.join(root, 'config/vite.config.ts'), directory);
      newsProxy = loaded.config.server.proxy['/news'];
    } finally {
      process.chdir(previousDirectory);
      rmSync(directory, { recursive: true, force: true });
    }
  }
  const listeners = new Map();
  newsProxy.configure({ on(name, handler) { listeners.set(name, handler); } });
  const requestHeaders = new Map([['if-none-match', '"old-preview"'], ['if-modified-since', 'Tue, 15 Dec 2026 00:00:00 GMT']]);
  listeners.get('proxyReq')({
    setHeader(name, value) { requestHeaders.set(name.toLowerCase(), value); },
    removeHeader(name) { requestHeaders.delete(name.toLowerCase()); },
  });
  const rewrite = (body, { method = 'GET', status = 200, headers = {} } = {}) => {
    const upstream = Object.assign(new EventEmitter(), {
      statusCode: status,
      headers: { 'content-type': 'text/html; charset=utf-8', 'content-length': String(Buffer.byteLength(body)), etag: '"upstream-html"', 'last-modified': 'Tue, 15 Dec 2026 00:00:00 GMT', ...headers },
      pipe(response) { response.end(body); },
    });
    const response = {
      headersSent: false,
      writeHead(code, outgoing) { this.status = code; this.headers = { ...outgoing }; this.headersSent = true; },
      end(value) { this.body = value || ''; },
    };
    listeners.get('proxyRes')(upstream, { method }, response);
    upstream.emit('data', Buffer.from(body));
    upstream.emit('end');
    return response;
  };
  rewrite.requestHeaders = requestHeaders;
  return rewrite;
}

test('News preview keeps internal navigation local without changing production metadata or share destinations', async () => {
  const rewrite = await fixture();
  const html = `<!doctype html><html><head>
    <link rel="canonical" href="https://rayanfm.net/news/?lang=en">
    <meta property="og:url" content="https://rayanfm.net/news/?lang=en">
    <script type="application/ld+json">{"url":"https://rayanfm.net/news/article/?lang=en"}</script>
    <script nonce="preview">const example = '<a href="https://rayanfm.net/script-example/">Example</a>';</script>
    <style>.example:after { content: '<a href="https://rayanfm.net/style-example/">'; }</style>
    </head><body>
    <!-- <a href="https://rayanfm.net/comment-example/">Comment</a> -->
    <a id="home" href="https://rayanfm.net/en/">Home</a>
    <a id="article" href="https://rayanfm.net/news/article/?lang=en#details">Article</a>
    <a id="language" href="https://rayanfm.net/news/">العربية</a>
    <a id="rss" href="https://rayanfm.net/news/rss.xml?lang=en">RSS</a>
    <a id="pagination" href="https://rayanfm.net/news/?page=2&amp;lang=en">Older</a>
    <a id="about" href=https://rayanfm.net/en/about/ >About</a>
    <a id="programs" title="Programs > all" href='https://www.rayanfm.net/en/programs/'>Programs</a>
    <a id="live" data-href="https://rayanfm.net/retained-data/" href="//rayanfm.net/en/live/">Live</a>
    <a id="relative" href="/en/contact/">Contact</a>
    <a id="skip" href="#main-content">Skip</a>
    <a id="affiliate" href="https://clients.shoutstream.co.uk/aff.php?aff=36">ShoutStream</a>
    <a id="lookalike" href="https://rayanfm.net.example/news/">External</a>
    <a id="userinfo" href="https://rayanfm.net@other.example/news/">External</a>
    <a id="credentials" href="https://user@rayanfm.net/news/">Keep original</a>
    <button data-share-url="https://rayanfm.net/news/article/?lang=en">Share</button>
    <img src="https://rayanfm.net/assets/logos/rayan-logo.png" alt="Rayan FM">
    </body></html>`;
  const response = rewrite(html);
  assert.equal(response.status, 200);
  const document = new JSDOM(response.body, { url: 'http://localhost:3000/news/?lang=en' }).window.document;
  for (const [id, href] of [
    ['home', '/en/'],
    ['article', '/news/article/?lang=en#details'],
    ['language', '/news/'],
    ['rss', '/news/rss.xml?lang=en'],
    ['pagination', '/news/?page=2&lang=en'],
    ['about', '/en/about/'],
    ['programs', '/en/programs/'],
    ['live', '/en/live/'],
    ['relative', '/en/contact/'],
    ['skip', '#main-content'],
  ]) assert.equal(document.getElementById(id).getAttribute('href'), href);
  for (const id of ['home', 'article', 'language', 'rss', 'pagination', 'about', 'programs', 'live', 'relative', 'skip']) {
    assert.equal(new globalThis.URL(document.getElementById(id).href).origin, 'http://localhost:3000');
  }
  assert.equal(document.getElementById('affiliate').href, 'https://clients.shoutstream.co.uk/aff.php?aff=36');
  assert.equal(document.getElementById('lookalike').href, 'https://rayanfm.net.example/news/');
  assert.equal(document.getElementById('userinfo').href, 'https://rayanfm.net@other.example/news/');
  assert.equal(document.getElementById('credentials').href, 'https://user@rayanfm.net/news/');
  assert.equal(document.getElementById('live').dataset.href, 'https://rayanfm.net/retained-data/');
  assert.equal(document.querySelector('link[rel="canonical"]').href, 'https://rayanfm.net/news/?lang=en');
  assert.equal(document.querySelector('meta[property="og:url"]').content, 'https://rayanfm.net/news/?lang=en');
  assert.equal(document.querySelector('[data-share-url]').dataset.shareUrl, 'https://rayanfm.net/news/article/?lang=en');
  assert.equal(JSON.parse(document.querySelector('script[type="application/ld+json"]').textContent).url, 'https://rayanfm.net/news/article/?lang=en');
  assert.equal(document.querySelector('img').src, 'https://rayanfm.net/assets/logos/rayan-logo.png');
  for (const example of ['script-example', 'style-example', 'comment-example']) {
    assert.ok(response.body.includes(`href="https://rayanfm.net/${example}/"`));
  }
  assert.equal(Number(response.headers['content-length']), Buffer.byteLength(response.body));
  assert.equal(response.headers['cache-control'], 'no-store');
  assert.equal(response.headers.etag, undefined);
  assert.equal(response.headers['last-modified'], undefined);
  assert.equal(rewrite.requestHeaders.get('accept-encoding'), 'identity');
  assert.equal(rewrite.requestHeaders.has('if-none-match'), false);
  assert.equal(rewrite.requestHeaders.has('if-modified-since'), false);
});

test('News preview rewrites station redirects, including HEAD responses, without changing external redirects', async () => {
  const rewrite = await fixture();
  for (const method of ['GET', 'HEAD']) {
    const internal = rewrite('', { method, status: 308, headers: { location: 'https://rayanfm.net/news/?lang=en#main-content' } });
    assert.equal(internal.status, 308);
    assert.equal(internal.headers.location, '/news/?lang=en#main-content');
    const external = rewrite('', { method, status: 302, headers: { location: 'https://external.example/news/' } });
    assert.equal(external.headers.location, 'https://external.example/news/');
  }
  const head = rewrite('', { method: 'HEAD', headers: { 'content-length': '9876' } });
  assert.equal(head.headers['content-length'], undefined);
  assert.equal(head.body, '');
});

test('News RSS and other non-HTML responses retain their original body', async () => {
  const rewrite = await fixture();
  const xml = '<rss><channel><link>https://rayanfm.net/news/</link></channel></rss>';
  const response = rewrite(xml, { headers: { 'content-type': 'application/rss+xml; charset=utf-8' } });
  assert.equal(response.body, xml);
  assert.equal(Number(response.headers['content-length']), Buffer.byteLength(xml));
});
