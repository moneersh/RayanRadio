import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handlePublishingApi, projectNewsPost } from '../../../server/cms/publishing-api.mjs';
import { createCmsWorker } from '../../../server/cms/worker.mjs';
import { CmsError } from '../../../server/cms/errors.mjs';

const SITE = 'https://rayanfm.net';
const post = {
  id: 'public-1', slug: 'station-news', title: 'أخبار الريان', summary: 'الملخص المنشور', body: 'المحتوى المنشور.',
  author: 'فريق الريان', imageUrl: 'https://admin.rayanfm.net/media/news.webp', sourceLanguage: 'ar',
  publishedAt: '2026-12-15T12:00:00.000Z', updatedAt: '2026-12-15T13:00:00.000Z',
  translation: { status: 'current', language: 'en', title: 'Station news', summary: 'Published summary', body: 'Published body.', author: 'Rayan FM' },
};
function fixture(posts = [post]) {
  const calls = [];
  const center = {
    async publicList(_env, { offset = 0 } = {}) {
      calls.push({ method: 'publicList', offset });
      return { posts: posts.slice(offset, offset + 100), total: posts.length, nextOffset: offset + 100 < posts.length ? offset + 100 : null };
    },
    async publicGet(_env, slug) {
      calls.push({ method: 'publicGet', slug });
      const value = posts.find(item => item.slug === slug);
      if (!value) throw new CmsError('publishing_not_found', 404);
      return value;
    },
    get: () => { throw new Error('Private reader must never be used'); },
    list: () => { throw new Error('Private reader must never be used'); },
  };
  return { center, calls, read: (path = '/api/news', options = {}) => handlePublishingApi(new Request(SITE + path, options), {}, center) };
}

test('public News archives localize only allowlisted metadata and omit article bodies and private workflow/provider fields', async () => {
  const original = { ...post, accessToken: 'PRIVATE_TOKEN', facebookCaption: 'PRIVATE_CAPTION', state: 'draft', deliveries: [{ error: 'PRIVATE_ERROR' }] };
  const f = fixture([original]);
  const response = await f.read('/api/news?page=1&lang=en');
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Content-Type'), 'application/json; charset=utf-8');
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  assert.equal(response.headers.get('X-Content-Type-Options'), 'nosniff');
  assert.equal(response.headers.get('X-Robots-Tag'), 'noindex, nofollow');
  const data = await response.json();
  assert.deepEqual(Object.keys(data), ['posts', 'page', 'total', 'nextPage']);
  assert.equal(data.page, 1); assert.equal(data.total, 1); assert.equal(data.nextPage, null);
  assert.equal(data.posts[0].title, post.translation.title);
  assert.equal(data.posts[0].summary, post.translation.summary);
  assert.equal(data.posts[0].author, post.translation.author);
  assert.equal(data.posts[0].articleLanguage, 'en');
  assert.equal(data.posts[0].originalLanguage, 'ar');
  assert.equal(data.posts[0].automaticTranslation, true);
  assert.equal(data.posts[0].canonicalUrl, `${SITE}/news/station-news/?lang=en`);
  assert.deepEqual(data.posts[0].alternates, [
    { language: 'ar', url: `${SITE}/news/station-news/` },
    { language: 'en', url: `${SITE}/news/station-news/?lang=en` },
    { language: 'x-default', url: `${SITE}/news/station-news/` },
  ]);
  assert.equal('body' in data.posts[0], false);
  assert.equal('translation' in data.posts[0], false);
  for (const secret of ['PRIVATE_TOKEN', 'PRIVATE_CAPTION', 'PRIVATE_ERROR', 'deliveries', 'state']) assert.ok(!JSON.stringify(data).includes(secret));
  assert.equal(original.translation.title, post.translation.title);
  assert.deepEqual(f.calls, [{ method: 'publicList', offset: 0 }]);
});

test('News article reads include selected Markdown with source language, correct canonical and unchanged provider text', async () => {
  const hostile = { ...post, translation: { ...post.translation, title: '<img src=x onerror=alert(1)>', body: '<script>alert(1)</script>\n\n[Published link](https://example.com)' } };
  const f = fixture([hostile]);
  const en = await (await f.read('/api/news/station-news?lang=en')).json();
  assert.equal(en.post.title, hostile.translation.title);
  assert.equal(en.post.body, hostile.translation.body);
  assert.equal(en.post.canonicalUrl, `${SITE}/news/station-news/?lang=en`);
  const ar = await (await f.read('/api/news/station-news/?lang=ar')).json();
  assert.equal(ar.post.title, post.title); assert.equal(ar.post.body, post.body);
  assert.equal(ar.post.articleLanguage, 'ar'); assert.equal(ar.post.automaticTranslation, false);
  assert.deepEqual(f.calls, [{ method: 'publicGet', slug: 'station-news' }, { method: 'publicGet', slug: 'station-news' }]);
});

test('missing, failed, stale and malformed translations fall back to the source without advertising alternates', () => {
  for (const translation of [null, { ...post.translation, status: 'stale' }, { ...post.translation, status: 'failed' },
    { ...post.translation, title: '' }, { ...post.translation, author: null }, { ...post.translation, body: 'a'.repeat(80001) },
    { ...post.translation, language: 'ar' }]) {
    const value = projectNewsPost({ ...post, translation }, 'en', { includeBody: true });
    assert.equal(value.title, post.title); assert.equal(value.body, post.body); assert.equal(value.articleLanguage, 'ar');
    assert.equal(value.automaticTranslation, false); assert.equal(value.canonicalUrl, `${SITE}/news/station-news/`);
    assert.deepEqual(value.alternates, []);
  }
  const english = projectNewsPost({ ...post, sourceLanguage: 'en', title: 'Original English', body: 'English body', translation: null }, 'ar');
  assert.equal(english.articleLanguage, 'en'); assert.equal(english.canonicalUrl, `${SITE}/news/station-news/`);
});

test('public list pagination uses bounded center offsets and returns no next page at the end', async () => {
  const f = fixture(Array.from({ length: 101 }, (_, index) => ({ ...post, id: `public-${index}`, slug: `public-${index}` })));
  const first = await (await f.read('/api/news')).json();
  assert.equal(first.posts.length, 100); assert.equal(first.nextPage, 2);
  const second = await (await f.read('/api/news/?page=2&lang=en')).json();
  assert.equal(second.posts.length, 1); assert.equal(second.nextPage, null); assert.equal(second.total, 101);
  assert.equal((await f.read('/api/news?page=3')).status, 404);
  assert.deepEqual(f.calls.map(call => call.offset), [0, 100, 200]);
});

test('invalid routes and query parameters are rejected before public content reads', async () => {
  const f = fixture();
  for (const path of ['/api/news/Uppercase', '/api/news/bad_slug', '/api/news/a/b', '/api/news/%73tation-news', '/api/news/' + 'a'.repeat(101)]) {
    assert.equal((await f.read(path)).status, 404, path);
  }
  for (const query of ['page=0', 'page=-1', 'page=1.5', 'page=10002', 'page=', 'page=1&page=2', 'lang=fr', 'lang=', 'lang=en&lang=ar', 'draft=1', 'offset=100', 'token=PRIVATE']) {
    assert.equal((await f.read('/api/news?' + query)).status, 400, query);
  }
  assert.equal((await f.read('/api/news/station-news?page=1')).status, 400);
  assert.deepEqual(f.calls, []);
});

test('GET and HEAD share publication status while errors stay private and never call a private fallback', async () => {
  const f = fixture();
  assert.equal(await (await f.read('/api/news', { method: 'HEAD' })).text(), '');
  assert.equal(await (await f.read('/api/news/station-news', { method: 'HEAD' })).text(), '');
  for (const [status, code] of [[404, 'news_not_found'], [410, 'news_expired'], [503, 'news_unavailable']]) {
    f.center.publicGet = async () => { throw new CmsError('PRIVATE_BACKEND_CODE', status); };
    for (const method of ['GET', 'HEAD']) {
      const response = await f.read('/api/news/station-news', { method });
      assert.equal(response.status, status); assert.equal(response.headers.get('Cache-Control'), 'no-store');
      if (method === 'GET') assert.deepEqual(await response.json(), { error: code });
      else assert.equal(await response.text(), '');
      assert.equal(response.headers.get('Retry-After'), status === 503 ? '60' : null);
    }
  }
  f.center.publicGet = async () => { throw new Error('PRIVATE_DATABASE_DETAILS'); };
  assert.deepEqual(await (await f.read('/api/news/station-news')).json(), { error: 'news_unavailable' });
  const response = await f.read('/api/news', { method: 'POST' });
  assert.equal(response.status, 405); assert.equal(response.headers.get('Allow'), 'GET, HEAD');
});

test('News API CORS allows station and same-origin reads but no credentials or arbitrary preflight headers', async () => {
  const f = fixture();
  const read = await f.read('/api/news', { headers: { Origin: SITE } });
  assert.equal(read.status, 200); assert.equal(read.headers.get('Access-Control-Allow-Origin'), SITE);
  assert.equal(read.headers.get('Access-Control-Allow-Credentials'), null);
  const www = await f.read('/api/news', { headers: { Origin: 'https://www.rayanfm.net' } });
  assert.equal(www.status, 200); assert.equal(www.headers.get('Access-Control-Allow-Origin'), 'https://www.rayanfm.net');
  const blocked = await f.read('/api/news', { headers: { Origin: 'https://evil.example' } });
  assert.equal(blocked.status, 403); assert.equal(blocked.headers.get('Access-Control-Allow-Origin'), null);
  for (const method of ['GET', 'HEAD']) {
    const preflight = await f.read('/api/news', { method: 'OPTIONS', headers: { Origin: SITE, 'Access-Control-Request-Method': method, 'Access-Control-Request-Headers': 'Accept' } });
    assert.equal(preflight.status, 204); assert.equal(await preflight.text(), '');
  }
  for (const headers of [{ Origin: SITE, 'Access-Control-Request-Method': 'POST' }, { Origin: SITE, 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'Authorization' }]) {
    assert.equal((await f.read('/api/news', { method: 'OPTIONS', headers })).status, 403);
  }
});

test('malformed or oversized public snapshots fail closed and unsafe image addresses are omitted', async () => {
  const f = fixture();
  for (const invalid of [null, { posts: Array(101).fill(post), total: 101, nextOffset: null },
    { posts: [post], total: 1, nextOffset: 1 }, { posts: [post], total: 0, nextOffset: null },
    { posts: [{ ...post, body: 'a'.repeat(80001) }], total: 1, nextOffset: null }]) {
    f.center.publicList = async () => invalid;
    assert.deepEqual(await (await f.read()).json(), { error: 'news_unavailable' });
  }
  for (const imageUrl of ['javascript:alert(1)', 'https://evil.example/media/news.jpg', 'https://admin.rayanfm.net/media/news.jpg?secret=private', 'https://user:private@admin.rayanfm.net/media/news.jpg']) {
    assert.equal(projectNewsPost({ ...post, imageUrl }).imageUrl, '');
  }
});

test('CMS dispatch exposes the public News API without authentication, preserving its CORS and sanitized status', async () => {
  const f = fixture();
  const worker = createCmsWorker({ publishingCenter: f.center, authenticate: async () => { throw new Error('Private authentication must not run'); }, logger: { error() {} } });
  const response = await worker.fetch(new Request('https://admin.rayanfm.net/api/news?lang=en', { headers: { Origin: SITE } }), {});
  assert.equal(response.status, 200); assert.equal(response.headers.get('Access-Control-Allow-Origin'), SITE);
  assert.equal((await response.json()).posts[0].title, post.translation.title);
  const blocked = await worker.fetch(new Request('https://admin.rayanfm.net/api/news', { headers: { Origin: 'https://evil.example' } }), {});
  assert.equal(blocked.status, 403);
});
