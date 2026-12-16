import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { createCmsWorker } from '../../../server/cms/worker.mjs';
import { renderPublishingPublic } from '../../../server/cms/publishing-public.mjs';
import { CmsError } from '../../../server/cms/errors.mjs';

const origin = 'https://rayanfm.net';
const admin = 'https://admin.rayanfm.net';
const photo = `${admin}/media/news.jpg`;
const shareImage = `${origin}/assets/logos/rayan-preview.png`;
const sample = {
  id: 'article-1', slug: 'station-news', title: 'أخبار الريان والمجتمع', summary: 'خبر من الإذاعة إلى الناس.',
  body: 'تفاصيل الخبر المنشور.\n\nA second paragraph.', author: 'Rayan FM', imageUrl: photo,
  publishedAt: '2026-12-11T12:00:00.000Z', updatedAt: '2026-12-11T12:00:00.000Z',
};

function fixture(posts = [sample]) {
  let mediaReads = 0, authenticationReads = 0;
  const center = {
    async publicList(_env, { offset = 0 } = {}) {
      const page = posts.slice(offset, offset + 100);
      return { posts: page, total: posts.length, nextOffset: offset + page.length < posts.length ? offset + page.length : null };
    },
    async publicGet(_env, slug) {
      const current = posts.find(post => post.slug === slug);
      if (!current) throw new CmsError('publishing_not_found', 404);
      return current;
    },
  };
  const worker = createCmsWorker({
    publishingCenter: center, publishingPage: renderPublishingPublic, logger: { error() {} },
    authenticate: async () => { authenticationReads++; throw new CmsError('sign_in_required', 401); },
    storeFactory: () => ({ async media(key) {
      mediaReads++;
      return key === 'news.jpg' ? { content_type: 'image/jpeg', bytes: [255, 216, 255, 217] } : null;
    } }),
  });
  const env = { CMS_DB: {}, ASSETS: { async fetch(request) {
    return new Response(request.method === 'HEAD' ? null : '<!doctype html><html><body>Private CMS</body></html>', {
      headers: { 'Content-Type': 'text/html; charset=utf-8' },
    });
  } } };
  return { center, worker, env, mediaReads: () => mediaReads, authenticationReads: () => authenticationReads,
    read: (path, init, host = origin) => worker.fetch(new Request(host + path, init), env) };
}

const documentOf = async response => new JSDOM(await response.text()).window.document;
const meta = (document, selector) => document.querySelector(selector)?.content;
const indexable = response => assert.doesNotMatch(response.headers.get('X-Robots-Tag') || '', /\b(?:noindex|noimageindex|none)\b/i);

test('successful public media GET and HEAD permit image indexing while preserving bytes and public caching', async () => {
  const f = fixture();
  for (const method of ['GET', 'HEAD']) {
    const response = await f.read('/media/news.jpg', { method }, admin);
    assert.equal(response.status, 200); indexable(response);
    assert.equal(response.headers.get('Content-Type'), 'image/jpeg');
    assert.match(response.headers.get('Cache-Control'), /public/);
    assert.equal(response.headers.get('X-Content-Type-Options'), 'nosniff');
    const bytes = new Uint8Array(await response.arrayBuffer());
    assert.deepEqual([...bytes], method === 'HEAD' ? [] : [255, 216, 255, 217]);
  }
  assert.equal(f.mediaReads(), 2); assert.equal(f.authenticationReads(), 0);
});

test('allowing public images never makes missing media, private CMS or JSON API routes indexable', async () => {
  const f = fixture();
  for (const [path, options, status] of [
    ['/media/missing.jpg', {}, 404], ['/media/news.jpg?token=private', {}, 404],
    ['/media/news.jpg', { method: 'POST' }, 405],
    ['/api/admin/publishing/status', {}, 401], ['/api/public/publications', {}, 200], ['/', {}, 200],
  ]) {
    const response = await f.read(path, options, admin);
    assert.equal(response.status, status, path);
    assert.match(response.headers.get('X-Robots-Tag'), /\bnoindex\b/i, path);
    if (path.startsWith('/media/')) assert.doesNotMatch(response.headers.get('Cache-Control') || '', /immutable/);
  }
  assert.equal(f.mediaReads(), 1, 'Invalid media requests do not read or disclose stored bytes');
  assert.equal(f.authenticationReads(), 1);
});

test('public article metadata allows large previews and consistently identifies the actual published photo and language', async () => {
  const f = fixture();
  const response = await f.read('/news/station-news/?lang=en');
  assert.equal(response.status, 200); indexable(response);
  const document = await documentOf(response);
  assert.match(meta(document, 'meta[name="robots"]'), /max-image-preview:large/);
  assert.doesNotMatch(meta(document, 'meta[name="robots"]'), /\bnoindex\b/);
  assert.equal(document.querySelector('link[rel="canonical"]').href, `${origin}/news/station-news/`);
  assert.equal(meta(document, 'meta[property="og:type"]'), 'article');
  assert.equal(meta(document, 'meta[property="og:image"]'), photo);
  assert.equal(meta(document, 'meta[property="og:image:alt"]'), sample.title);
  assert.equal(meta(document, 'meta[name="twitter:card"]'), 'summary_large_image');
  assert.equal(meta(document, 'meta[name="twitter:image"]'), photo);
  assert.equal(meta(document, 'meta[name="twitter:image:alt"]'), sample.title);
  assert.ok(meta(document, 'meta[name="twitter:title"]').includes(sample.title));
  assert.equal(meta(document, 'meta[name="twitter:description"]'), sample.summary);
  const schema = JSON.parse(document.querySelector('script[type="application/ld+json"]').textContent);
  assert.equal(schema['@type'], 'Article'); assert.deepEqual(schema.image, [photo]);
  assert.equal(schema.inLanguage, 'ar', 'Interface language must not relabel the original article language');
  assert.equal(schema.datePublished, sample.publishedAt); assert.equal(schema.dateModified, sample.updatedAt);
  assert.equal(meta(document, 'meta[property="article:published_time"]'), sample.publishedAt);
  assert.equal(meta(document, 'meta[property="article:modified_time"]'), sample.updatedAt);
  assert.equal(document.querySelector('article .hero').src, photo);
  assert.equal(f.authenticationReads(), 0);
});

test('archive previews use an actual visible photo, retain website type and fall back without inventing an article photo', async () => {
  const invalid = { ...sample, id: 'bad-image', slug: 'bad-image', imageUrl: 'https://evil.example/tracking.jpg' };
  const f = fixture([invalid, sample]);
  const archive = await f.read('/news/'); indexable(archive);
  const document = await documentOf(archive);
  assert.equal(meta(document, 'meta[property="og:type"]'), 'website');
  assert.equal(meta(document, 'meta[property="og:image"]'), photo);
  assert.equal(meta(document, 'meta[name="twitter:card"]'), 'summary_large_image');
  assert.equal(meta(document, 'meta[name="twitter:image"]'), photo);
  assert.match(meta(document, 'meta[name="robots"]'), /max-image-preview:large/);
  const noPhoto = await documentOf(await fixture([invalid]).read('/news/bad-image/'));
  assert.equal(meta(noPhoto, 'meta[name="twitter:card"]'), 'summary');
  assert.equal(noPhoto.querySelector('meta[property="og:image"],meta[name="twitter:image"]'), null);
  assert.equal(JSON.parse(noPhoto.querySelector('script[type="application/ld+json"]').textContent).image, undefined);
  assert.equal(noPhoto.querySelector('article .hero'), null);
  const empty = await documentOf(await fixture([]).read('/news/'));
  assert.equal(meta(empty, 'meta[property="og:type"]'), 'website');
  assert.equal(meta(empty, 'meta[property="og:image"]'), shareImage);
  assert.equal(meta(empty, 'meta[name="twitter:card"]'), 'summary_large_image');
});

test('paged news sitemaps advertise only validated representative images without changing canonical URLs or pagination', async () => {
  const posts = Array.from({ length: 101 }, (_, index) => ({ ...sample, id: `article-${index}`, slug: `news-${index}` }));
  posts[99] = { ...posts[99], imageUrl: 'https://admin.rayanfm.net/media/news.jpg?secret=not-public' };
  const f = fixture(posts);
  const first = await f.read('/news/sitemap-1.xml');
  assert.equal(first.status, 200); assert.match(first.headers.get('Content-Type'), /xml/);
  const xml = new JSDOM(await first.text(), { contentType: 'text/xml' }).window.document;
  const imageNamespace = 'http://www.google.com/schemas/sitemap-image/1.1';
  const imageLocations = [...xml.getElementsByTagNameNS(imageNamespace, 'loc')];
  assert.equal(imageLocations.length, 99);
  assert.ok(imageLocations.every(node => node.textContent === photo));
  assert.equal(xml.getElementsByTagNameNS(imageNamespace, 'caption').length, 0);
  assert.equal(xml.documentElement.namespaceURI, 'http://www.sitemaps.org/schemas/sitemap/0.9');
  assert.equal(xml.querySelector('url > loc').textContent, `${origin}/news/`);
  assert.ok(!xml.documentElement.textContent.includes('secret'));
  const second = new JSDOM(await (await f.read('/news/sitemap-2.xml')).text(), { contentType: 'text/xml' }).window.document;
  assert.equal(second.getElementsByTagNameNS(imageNamespace, 'loc').length, 1);
  assert.ok([...second.querySelectorAll('url > loc')].some(node => node.textContent === `${origin}/news/news-100/`));
  const secondArchive = await documentOf(await f.read('/news/?page=2&lang=en'));
  assert.equal(secondArchive.querySelector('link[rel="canonical"]').href, `${origin}/news/?page=2&lang=en`);
});

test('large image permission never overrides preview, missing or expired page exclusions', async () => {
  const f = fixture();
  for (const path of ['/news/', '/news/station-news/']) {
    const response = await f.read(path, {}, admin);
    assert.equal(response.status, 200); assert.match(response.headers.get('X-Robots-Tag'), /noindex/);
  }
  const missing = await f.read('/news/missing/');
  assert.equal(missing.status, 404); assert.match(missing.headers.get('X-Robots-Tag'), /noindex/);
  f.center.publicGet = async () => { throw new CmsError('publishing_expired', 410); };
  const expired = await f.read('/news/station-news/');
  assert.equal(expired.status, 410); assert.match(expired.headers.get('X-Robots-Tag'), /noindex/);
  const document = await documentOf(expired);
  assert.equal(document.querySelector('article'), null);
  assert.equal(document.querySelector('script[type="application/ld+json"]'), null);
  const head = await f.read('/news/', { method: 'HEAD' });
  assert.equal(head.status, 200); assert.equal(await head.text(), ''); indexable(head);
});
