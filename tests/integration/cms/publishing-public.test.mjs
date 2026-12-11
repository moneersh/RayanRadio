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

test('expired articles return a branded 410 without content or retry instructions', async () => {
  const f = fixture();
  f.center.publicGet = async () => { throw new CmsError('publishing_expired', 410); };
  for (const path of ['/news/station-news/', '/news/station-news/?lang=en']) {
    const response = await f.read(path);
    assert.equal(response.status, 410);
    assert.match(response.headers.get('X-Robots-Tag'), /noindex/);
    assert.equal(response.headers.get('Retry-After'), null);
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
    const document = new JSDOM(await response.text()).window.document;
    assert.ok(document.querySelector('.site-header'));
    assert.ok(document.querySelector('.site-footer'));
    assert.equal(document.querySelector('article'), null);
    assert.equal(document.querySelector('script[type="application/ld+json"]'), null);
    assert.equal(document.body.textContent.includes(sample.body), false);
    assert.ok(document.querySelector('.error-code').textContent.includes('410'));
  }
  assert.equal(await (await f.read('/news/station-news/', { method: 'HEAD' })).text(), '');
});

test('article HTML is server-rendered, canonical, indexable and safe for Arabic content', async () => {
  const f = fixture();
  const response = await f.read('/news/station-news/');
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('X-Robots-Tag'), null);
  const html = await response.text();
  const document = new JSDOM(html).window.document;
  assert.equal(document.documentElement.lang, 'ar');
  assert.equal(document.documentElement.dir, 'rtl');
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
  assert.ok(response.headers.get('Content-Security-Policy').includes('https://fonts.googleapis.com'));
  assert.ok(response.headers.get('Content-Security-Policy').includes('font-src https://fonts.gstatic.com'));
  assert.ok(!response.headers.get('Content-Security-Policy').includes('unsafe-inline'));
});

test('hostile draft-like fields cannot inject HTML, JSON-LD or unsafe media into a published page', async () => {
  const f = fixture([{ ...sample, title: '</script><script>alert(1)</script>', author: '"><img src=x onerror=alert(1)>',
    imageUrl: 'https://evil.example/photo.jpg', facebookCaption: 'private-caption', channels: ['instagram'] }]);
  const response = await f.read('/news/station-news/');
  const html = await response.text();
  const document = new JSDOM(html).window.document;
  assert.equal(document.querySelectorAll('script').length, 1);
  assert.equal(document.querySelectorAll('article img').length, 0);
  assert.deepEqual([...document.querySelectorAll('img')].map(image => image.src), [
    'https://rayanfm.net/assets/logos/rayan-logo.png', 'https://rayanfm.net/assets/logos/rayan-logo.png',
  ]);
  assert.equal(document.querySelector('h1').textContent, '</script><script>alert(1)</script>');
  assert.equal(JSON.parse(document.querySelector('script').textContent).headline, '</script><script>alert(1)</script>');
  assert.equal(html.includes('private-caption'), false);
  assert.equal(html.includes('evil.example'), false);
});

test('news archive has real empty state, older-page navigation and independently canonical pages', async () => {
  const empty = await fixture([]).read('/news/');
  assert.ok((await empty.text()).includes('لا توجد أخبار منشورة حتى الآن'));
  const posts = Array.from({ length: 101 }, (_, index) => ({ ...sample, id: `post-${index}`, slug: `news-${index}`, title: `Article ${index}` }));
  const f = fixture(posts);
  const first = new JSDOM(await (await f.read('/news/')).text()).window.document;
  assert.equal(first.querySelectorAll('.card').length, 100);
  assert.equal(first.querySelector('.news-pagination a').href, 'https://rayanfm.net/news/?page=2');
  const second = new JSDOM(await (await f.read('/news/?page=2')).text()).window.document;
  assert.equal(second.querySelectorAll('.card').length, 1);
  assert.equal(second.querySelector('link[rel=canonical]').href, 'https://rayanfm.net/news/?page=2');
  assert.deepEqual(f.calls, [{ offset: 0 }, { offset: 100 }]);
  for (const path of ['/news/?page=0', '/news/?page=-1', '/news/?page=2&page=1', '/news/?page=3']) assert.equal((await f.read(path)).status, 404);
});

test('archive promotes one lead story and prioritizes its photo while keeping article links accessible', async () => {
  const posts = [sample, { ...sample, slug: 'second-story', imageUrl: 'https://admin.rayanfm.net/media/second.png' }, { ...sample, slug: 'without-photo', imageUrl: '' }];
  const response = await fixture(posts).read('/news/');
  const document = new JSDOM(await response.text()).window.document;
  const cards = [...document.querySelectorAll('.news-grid > .card')];
  assert.equal(cards.length, 3);
  assert.equal(document.querySelectorAll('.card-featured').length, 1);
  assert.ok(cards[0].classList.contains('card-featured'));
  assert.equal(cards[0].querySelector('.featured-label').textContent, 'أحدث الأخبار');
  for (const card of cards) {
    assert.equal(card.tagName, 'ARTICLE');
    assert.equal(document.getElementById(card.getAttribute('aria-labelledby')), card.querySelector('h3'));
    assert.equal(card.querySelector('.card-image-link').getAttribute('aria-hidden'), 'true');
    assert.equal(card.querySelector('h3 a').href, card.querySelector('.read-link').href);
  }
  const lead = cards[0].querySelector('img'), later = cards[1].querySelector('img');
  assert.equal(lead.src, sample.imageUrl);
  assert.equal(lead.loading || lead.getAttribute('loading'), 'eager');
  assert.equal(lead.getAttribute('fetchpriority'), 'high');
  assert.equal(lead.getAttribute('decoding'), 'async');
  assert.equal(later.getAttribute('loading'), 'lazy');
  assert.equal(later.getAttribute('fetchpriority'), null);
  assert.equal(lead.getAttribute('width'), null, 'Uploaded image dimensions are not guessed');
  assert.equal(lead.getAttribute('height'), null);
  assert.equal(cards[2].querySelector('img'), null);
  assert.ok(cards[2].querySelector('.card-placeholder'));
  assert.equal(document.querySelector('meta[name="robots"]').content, 'max-image-preview:large');
  assert.equal(document.querySelector('meta[property="og:image"]').content, sample.imageUrl);
});

test('older archive pages retain editorial hierarchy and expose only their actual visible articles in structured data', async () => {
  const posts = Array.from({ length: 102 }, (_, index) => ({ ...sample, slug: `news-${index}`, title: `Article ${index}` }));
  const response = await fixture(posts).read('/news/?page=2&lang=en');
  const document = new JSDOM(await response.text()).window.document;
  assert.equal(document.querySelector('.featured-label').textContent, 'From the archive');
  assert.equal(document.querySelectorAll('.news-grid > article').length, 2);
  assert.equal(document.querySelector('.card-featured h3 a').href, 'https://rayanfm.net/news/news-100/?lang=en');
  assert.equal(document.querySelector('meta[property="og:type"]').content, 'website');
  const structured = JSON.parse(document.querySelector('script[type="application/ld+json"]').textContent);
  assert.equal(structured['@type'], 'CollectionPage');
  assert.equal(structured.url, 'https://rayanfm.net/news/?page=2&lang=en');
  assert.equal(structured.mainEntity['@type'], 'ItemList');
  assert.equal(structured.mainEntity.numberOfItems, 2);
  assert.deepEqual(structured.mainEntity.itemListElement.map(item => [item.position, item.url]), [
    [101, 'https://rayanfm.net/news/news-100/'], [102, 'https://rayanfm.net/news/news-101/'],
  ]);
  assert.ok(document.querySelector('.news-pagination a').href.endsWith('/news/?lang=en'));
});

test('article photographs use the same uncropped large frame and missing images stay absent', async () => {
  const document = new JSDOM(await (await fixture().read('/news/station-news/')).text()).window.document;
  const hero = document.querySelector('.article-visual .hero');
  assert.equal(hero.src, sample.imageUrl);
  assert.equal(hero.getAttribute('loading'), 'eager');
  assert.equal(hero.getAttribute('fetchpriority'), 'high');
  assert.equal(hero.getAttribute('width'), null);
  assert.match(document.querySelector('style').textContent, /\.article-visual \.hero\{[^}]*object-fit:contain/);
  const missing = new JSDOM(await (await fixture([{ ...sample, imageUrl: 'https://untrusted.example/photo.jpg' }]).read('/news/station-news/')).text()).window.document;
  assert.equal(missing.querySelector('.article-visual'), null);
  assert.equal(missing.querySelector('meta[property="og:image"]'), null);
  assert.equal(missing.querySelector('meta[name="twitter:card"]').content, 'summary');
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

test('Arabic archive and empty state share the station logo, navigation, social links and accessible footer', async () => {
  const response = await fixture([]).read('/news/');
  assert.equal(response.status, 200);
  const document = new JSDOM(await response.text()).window.document;
  assert.equal(document.documentElement.lang, 'ar');
  assert.equal(document.documentElement.dir, 'rtl');
  assert.equal(document.querySelector('main h1').textContent, 'أخبار الريّان');
  assert.equal(document.querySelectorAll('h1').length, 1);
  assert.equal(document.querySelector('.skip-link').getAttribute('href'), '#main-content');
  assert.equal(document.querySelector('main').id, 'main-content');
  assert.deepEqual([...document.querySelectorAll('.main-nav a')].map(link => link.href), [
    'https://rayanfm.net/', 'https://rayanfm.net/about/', 'https://rayanfm.net/programs/', 'https://rayanfm.net/contact/', 'https://rayanfm.net/news/',
  ]);
  assert.equal(document.querySelector('.main-nav [aria-current="page"]').textContent, 'الأخبار');
  for (const image of document.querySelectorAll('.brand-logo img')) {
    assert.equal(image.src, 'https://rayanfm.net/assets/logos/rayan-logo.png');
    assert.equal(image.alt, 'Rayan FM');
    assert.ok(Number(image.width) > 0 && Number(image.height) > 0);
  }
  const social = [...document.querySelectorAll('.social-link')];
  assert.equal(social.length, 6);
  assert.ok(social.some(link => link.href === 'https://www.facebook.com/RayanFMRadio'));
  assert.ok(social.some(link => link.href === 'https://www.instagram.com/rayanfm.90.2/'));
  assert.ok(social.every(link => link.getAttribute('aria-label') && link.rel.includes('noopener')));
  assert.equal(document.querySelector('.footer-referral a').href, 'https://clients.shoutstream.co.uk/aff.php?aff=36');
  assert.ok(document.querySelector('.footer-referral a').rel.includes('sponsored'));
  assert.ok(document.querySelector('.footer-referral').textContent.includes('قد نحصل على عمولة'));
  assert.ok(document.querySelector('.footer-legal-links a[href="https://rayanfm.net/terms-of-service/"]'));
  assert.equal(document.querySelectorAll('.card').length, 0);
  assert.equal(document.querySelectorAll('script').length, 0);
  assert.equal(document.querySelectorAll('audio,iframe').length, 0);
  assert.ok(document.querySelector('link[rel="stylesheet"]').href.startsWith('https://fonts.googleapis.com/css2?family=Cairo'));
});

test('English interface preserves pagination and falls back to the original when no translation is available', async () => {
  const posts = Array.from({ length: 101 }, (_, index) => ({ ...sample, slug: `news-${index}` }));
  const f = fixture(posts);
  const english = new JSDOM(await (await f.read('/news/?page=2&lang=en')).text()).window.document;
  assert.equal(english.documentElement.lang, 'en');
  assert.equal(english.documentElement.dir, 'ltr');
  assert.equal(english.querySelector('h1').textContent, 'News & Updates');
  assert.equal(english.querySelector('.main-nav a').href, 'https://rayanfm.net/en/');
  assert.equal(english.querySelector('.language-button').href, 'https://rayanfm.net/news/?page=2');
  assert.equal(english.querySelector('.news-pagination a').href, 'https://rayanfm.net/news/?lang=en');
  assert.equal(english.querySelector('.card h3 a').href, 'https://rayanfm.net/news/news-100/?lang=en');
  assert.equal(english.querySelector('link[rel="canonical"]').href, 'https://rayanfm.net/news/?page=2&lang=en');
  const arabic = new JSDOM(await (await f.read('/news/?page=2')).text()).window.document;
  assert.equal(arabic.querySelector('.language-button').href, 'https://rayanfm.net/news/?page=2&lang=en');
  const article = new JSDOM(await (await f.read('/news/news-0/?lang=en')).text()).window.document;
  assert.equal(article.documentElement.lang, 'en');
  assert.equal(article.querySelector('article').lang, 'ar');
  assert.equal(article.querySelector('article').dir, 'rtl');
  assert.equal(article.querySelector('h1').textContent, sample.title);
  assert.equal(article.querySelector('.article-body p').textContent, 'المقطع الأول.');
  assert.equal(article.querySelector('link[rel="canonical"]').href, 'https://rayanfm.net/news/news-0/');
  assert.equal(article.querySelector('.language-button').href, 'https://rayanfm.net/news/news-0/');
  assert.equal(article.querySelector('.article-end a').href, 'https://rayanfm.net/news/?lang=en');
});

test('standalone phone numbers and URLs retain left-to-right order inside Arabic articles', async () => {
  const phone = '+963 940 780 144';
  const url = 'https://rayanfm.net/contact/?a=1&b=2';
  const response = await fixture([{ ...sample, body: `للتواصل بشأن الخبر:\n\n${phone}\n\n${url}\n\nنهاية الخبر.` }]).read('/news/station-news/');
  const document = new JSDOM(await response.text()).window.document;
  const paragraphs = [...document.querySelectorAll('.article-body p')];
  assert.equal(paragraphs[0].dir, 'auto');
  assert.equal(paragraphs[1].dir, 'ltr');
  assert.equal(paragraphs[1].textContent, phone);
  assert.equal(paragraphs[2].dir, 'ltr');
  assert.equal(paragraphs[2].textContent, url);
  assert.equal(paragraphs[3].dir, 'auto');
  const link = document.querySelector('.article-body a');
  assert.equal(document.querySelectorAll('.article-body a').length, 1);
  assert.equal(link.href, url); assert.equal(link.textContent, url);
  assert.equal(link.target, '_blank'); assert.equal(link.rel, 'noopener noreferrer');
  assert.equal(link.dir, 'auto'); assert.equal(link.querySelector('bdi').textContent, url);
});

test('named and automatic article links are escaped, isolated and clickable while hostile markup stays inert', async () => {
  const body = 'تفاصيل [اقرأ المزيد](https://example.com/news?a=1&b=2).\n\nhttps://rayanfm.net/contact/،\n\n'
    + '[<img src=x onerror=alert(1)>](https://example.com/quoted?text=%22value%22)\n\n'
    + '[Unsafe](javascript:alert(1);https://evil.example/)\n\n![Image](https://example.com/image.jpg)\n\n'
    + '[broken](https://example.com "onclick=alert(1)")\n\n<script>alert(1)</script>';
  const response = await fixture([{ ...sample, body }]).read('/news/station-news/');
  assert.equal(response.status, 200);
  const html = await response.text(), document = new JSDOM(html).window.document;
  const article = document.querySelector('.article-body'), links = [...article.querySelectorAll('a')];
  assert.deepEqual(links.map(link => link.href), [
    'https://example.com/news?a=1&b=2', 'https://rayanfm.net/contact/', 'https://example.com/quoted?text=%22value%22',
  ]);
  assert.deepEqual(links.map(link => link.textContent), ['اقرأ المزيد', 'https://rayanfm.net/contact/', '<img src=x onerror=alert(1)>']);
  assert.ok(links.every(link => link.target === '_blank' && link.rel === 'noopener noreferrer' && link.dir === 'auto' && link.querySelector('bdi')));
  assert.equal(article.querySelectorAll('img,script,[onclick],[onerror]').length, 0);
  assert.equal(document.querySelectorAll('script').length, 1, 'Only escaped JSON-LD exists');
  assert.ok(article.textContent.includes('[Unsafe](javascript:alert(1);https://evil.example/)'));
  assert.ok(article.textContent.includes('![Image](https://example.com/image.jpg)'));
  assert.ok(article.textContent.includes('[broken](https://example.com "onclick=alert(1)")'));
  assert.ok(article.textContent.includes('<script>alert(1)</script>'));
  assert.match(document.querySelector('style').textContent, /\.article-body \.article-link\{[^}]*text-decoration:underline/);
  assert.match(document.querySelector('style').textContent, /unicode-bidi:isolate/);
  assert.ok(html.includes('href="https://example.com/news?a=1&amp;b=2"'));
});

test('branded missing, unavailable and unsupported-method pages preserve real statuses and disclose no private error', async () => {
  const f = fixture([]);
  const missing = await f.read('/news/missing/');
  assert.equal(missing.status, 404);
  assert.match(missing.headers.get('X-Robots-Tag'), /noindex/);
  const missingDocument = new JSDOM(await missing.text()).window.document;
  assert.equal(missingDocument.querySelector('h1').textContent, 'الخبر غير موجود');
  assert.ok(missingDocument.querySelector('.site-header .brand-logo img'));
  assert.ok(missingDocument.querySelector('.site-footer .footer-legal-links'));
  f.center.publicList = async () => { throw new Error('PRIVATE_BACKEND_DETAILS'); };
  const unavailable = await f.read('/news/?lang=en');
  assert.equal(unavailable.status, 503);
  assert.equal(unavailable.headers.get('Retry-After'), '60');
  assert.equal(unavailable.headers.get('Cache-Control'), 'no-store');
  const html = await unavailable.text();
  const unavailableDocument = new JSDOM(html).window.document;
  assert.equal(unavailableDocument.querySelector('h1').textContent, 'News temporarily unavailable');
  assert.equal(unavailableDocument.documentElement.lang, 'en');
  assert.equal(html.includes('PRIVATE_BACKEND_DETAILS'), false);
  const method = await f.read('/news/', { method: 'POST' });
  assert.equal(method.status, 405);
  assert.equal(method.headers.get('Allow'), 'GET, HEAD');
  assert.equal(new JSDOM(await method.text()).window.document.querySelector('h1').textContent, 'طريقة الطلب غير مدعومة');
});

test('canonical redirects retain the requested language and pagination query', async () => {
  const f = fixture();
  for (const [path, host, target] of [
    ['/news?lang=en', 'rayanfm.net', '/news/?lang=en'],
    ['/news/?page=2&lang=en', 'www.rayanfm.net', '/news/?page=2&lang=en'],
    ['/news/station-news?lang=en', 'rayanfm.net', '/news/station-news/?lang=en'],
  ]) {
    const response = await f.read(path, {}, host);
    assert.equal(response.status, 308);
    assert.equal(response.headers.get('Location'), 'https://rayanfm.net' + target);
  }
});
