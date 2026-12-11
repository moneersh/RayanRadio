import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { CmsError } from '../../../server/cms/errors.mjs';
import { renderPublishingPublic } from '../../../server/cms/publishing-public.mjs';

const sample = {
  id: 'article-1', slug: 'station-news', title: 'أخبار الريان & المجتمع', summary: 'Station news & community updates.',
  body: 'المقطع الأول.\n\nA second paragraph with <script>alert("x")</script> & quotations.',
  author: 'Rayan FM', imageUrl: 'https://admin.rayanfm.net/media/news.jpg',
  publishedAt: '2026-12-11T12:00:00.000Z', updatedAt: '2026-12-11T12:00:00.000Z',
};
const fixture = (posts = [sample]) => {
  const calls = [];
  const center = {
    async publicList(_env, { offset = 0 } = {}) { calls.push({ offset }); return { posts: posts.slice(offset, offset + 100), nextOffset: offset + 100 < posts.length ? offset + 100 : null, total: posts.length }; },
    async publicGet(_env, slug) { const post = posts.find(item => item.slug === slug); if (!post) throw new CmsError('publishing_not_found', 404); return post; },
  };
  return { center, calls, read: (path, options = {}, host = 'rayanfm.net') => renderPublishingPublic(new Request(`https://${host}${path}`, options), {}, center) };
};

test('article HTML is server-rendered, canonical, indexable and safe for Arabic content', async () => {
  const f = fixture();
  const response = await f.read('/news/station-news/');
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('X-Robots-Tag'), null);
  const html = await response.text();
  const document = new JSDOM(html).window.document;
  assert.equal(document.documentElement.lang, 'ar');
  assert.equal(document.querySelector('article').dir, 'rtl');
  assert.equal(document.querySelector('h1').textContent, sample.title);
  assert.equal(document.querySelector('link[rel=canonical]').href, 'https://rayanfm.net/news/station-news/');
  assert.equal(document.querySelectorAll('.article-body p').length, 2);
  assert.ok(document.querySelector('.article-body').textContent.includes('<script>alert("x")</script>'));
  assert.equal(document.querySelectorAll('script').length, 1);
  const structured = JSON.parse(document.querySelector('script[type="application/ld+json"]').textContent);
  assert.equal(structured['@type'], 'Article');
  assert.equal(structured.headline, sample.title);
  assert.equal(structured.datePublished, sample.publishedAt);
  assert.equal(structured.author.name, sample.author);
  assert.equal(document.querySelector('meta[property="og:image"]').content, sample.imageUrl);
  const nonce = document.querySelector('style').getAttribute('nonce');
  assert.ok(nonce.length >= 24);
  assert.ok(response.headers.get('Content-Security-Policy').includes(`style-src 'nonce-${nonce}'`));
  assert.ok(!response.headers.get('Content-Security-Policy').includes('unsafe-inline'));
});

test('hostile draft-like fields cannot inject HTML, JSON-LD or unsafe media into a published page', async () => {
  const f = fixture([{ ...sample, title: '</script><script>alert(1)</script>', author: '"><img src=x onerror=alert(1)>',
    imageUrl: 'https://evil.example/photo.jpg', facebookCaption: 'private-caption', channels: ['instagram'] }]);
  const response = await f.read('/news/station-news/');
  const html = await response.text();
  const document = new JSDOM(html).window.document;
  assert.equal(document.querySelectorAll('script').length, 1);
  assert.equal(document.querySelectorAll('img').length, 0);
  assert.equal(document.querySelector('h1').textContent, '</script><script>alert(1)</script>');
  assert.equal(JSON.parse(document.querySelector('script').textContent).headline, '</script><script>alert(1)</script>');
  assert.equal(html.includes('private-caption'), false);
  assert.equal(html.includes('evil.example'), false);
});

test('news archive has real empty state, older-page navigation and independently canonical pages', async () => {
  const empty = await fixture([]).read('/news/');
  assert.ok((await empty.text()).includes('No articles have been published yet'));
  const posts = Array.from({ length: 101 }, (_, index) => ({ ...sample, id: `post-${index}`, slug: `news-${index}`, title: `Article ${index}` }));
  const f = fixture(posts);
  const first = new JSDOM(await (await f.read('/news/')).text()).window.document;
  assert.equal(first.querySelectorAll('.card').length, 100);
  assert.equal(first.querySelector('[aria-label="News pages"] a').href, 'https://rayanfm.net/news/?page=2');
  const second = new JSDOM(await (await f.read('/news/?page=2')).text()).window.document;
  assert.equal(second.querySelectorAll('.card').length, 1);
  assert.equal(second.querySelector('link[rel=canonical]').href, 'https://rayanfm.net/news/?page=2');
  assert.deepEqual(f.calls, [{ offset: 0 }, { offset: 100 }]);
  for (const path of ['/news/?page=0', '/news/?page=-1', '/news/?page=2&page=1', '/news/?page=3']) assert.equal((await f.read(path)).status, 404);
});

test('RSS and paged sitemap contain only published public URLs and well-formed XML', async () => {
  const f = fixture(Array.from({ length: 101 }, (_, index) => ({ ...sample, slug: `news-${index}` })));
  const rss = await f.read('/news/rss.xml');
  assert.match(rss.headers.get('Content-Type'), /application\/rss\+xml/);
  const rssDocument = new JSDOM(await rss.text(), { contentType: 'text/xml' }).window.document;
  assert.equal(rssDocument.querySelectorAll('item').length, 100);
  assert.equal(rssDocument.querySelector('item title').textContent, sample.title);
  assert.equal(rssDocument.querySelector('item guid').textContent, 'https://rayanfm.net/news/news-0/');
  const index = new JSDOM(await (await f.read('/news/sitemap.xml')).text(), { contentType: 'text/xml' }).window.document;
  assert.deepEqual([...index.querySelectorAll('sitemap loc')].map(item => item.textContent), ['https://rayanfm.net/news/sitemap-1.xml', 'https://rayanfm.net/news/sitemap-2.xml']);
  const page = new JSDOM(await (await f.read('/news/sitemap-2.xml')).text(), { contentType: 'text/xml' }).window.document;
  assert.ok([...page.querySelectorAll('url loc')].some(item => item.textContent === 'https://rayanfm.net/news/news-100/'));
  assert.equal((await f.read('/news/sitemap-3.xml')).status, 404);
});

test('canonical redirects, HEAD, error statuses and admin preview indexing remain distinct', async () => {
  const f = fixture();
  for (const [path, host, target] of [['/news', 'rayanfm.net', '/news/'], ['/news/station-news', 'rayanfm.net', '/news/station-news/'], ['/news/station-news/', 'www.rayanfm.net', '/news/station-news/']]) {
    const response = await f.read(path, {}, host);
    assert.equal(response.status, 308);
    assert.equal(response.headers.get('Location'), 'https://rayanfm.net' + target);
  }
  const head = await f.read('/news/station-news/', { method: 'HEAD' });
  assert.equal(head.status, 200); assert.equal(await head.text(), '');
  const preview = await f.read('/news/station-news/', {}, 'admin.rayanfm.net');
  assert.match(preview.headers.get('X-Robots-Tag'), /noindex/);
  for (const path of ['/news/missing/', '/news/a/b/', '/news/%3Cscript%3E/']) {
    const missing = await f.read(path); assert.equal(missing.status, 404); assert.match(missing.headers.get('X-Robots-Tag'), /noindex/);
  }
  const method = await f.read('/news/', { method: 'POST' });
  assert.equal(method.status, 405); assert.equal(method.headers.get('Allow'), 'GET, HEAD');
  f.center.publicList = async () => { throw new Error('private-provider-token'); };
  const unavailable = await f.read('/news/');
  assert.equal(unavailable.status, 503); assert.equal(unavailable.headers.get('Retry-After'), '60');
  assert.equal((await unavailable.text()).includes('private-provider-token'), false);
});
