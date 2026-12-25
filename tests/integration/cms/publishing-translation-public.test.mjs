import { NEWS_RADIO_CLIENT } from '../../../server/cms/news-radio-client.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { renderPublishingPublic } from '../../../server/cms/publishing-public.mjs';
import { CmsError } from '../../../server/cms/errors.mjs';

const origin = 'https://rayanfm.net';
const image = 'https://admin.rayanfm.net/media/news.jpg';
const articleUrl = (post, language) => `${origin}/news/${post.slug}/${language === 'en' ? '?lang=en' : ''}`;
const arabic = {
  id: 'arabic-original', slug: 'arabic-original', sourceLanguage: 'ar',
  title: 'خبر الريان بالعربية', summary: 'ملخص الخبر العربي.', body: 'النص العربي الأصلي.\n\n[التفاصيل](https://example.com/?a=1&b=2)', author: 'الكاتب العربي',
  imageUrl: image, publishedAt: '2026-12-11T12:00:00.000Z', updatedAt: '2026-12-11T12:00:00.000Z',
  translation: { status: 'current', language: 'en', title: 'Rayan news in English', summary: 'An English article summary.',
    body: 'The complete English translation.\n\n[Details](https://example.com/?a=1&b=2)', author: 'The Arabic author' },
};
const english = {
  id: 'english-original', slug: 'english-original', sourceLanguage: 'en',
  title: 'Original English announcement', summary: 'The original English summary.', body: 'The original English body.', author: 'The English author',
  imageUrl: image, publishedAt: '2026-12-11T13:00:00.000Z', updatedAt: '2026-12-11T13:00:00.000Z',
  translation: { status: 'current', language: 'ar', title: 'الإعلان مترجم إلى العربية', summary: 'الملخص مترجم إلى العربية.',
    body: 'نص الإعلان مترجم إلى العربية.', author: 'الكاتب الإنجليزي' },
};

function fixture(posts = [arabic, english]) {
  const calls = [], untouched = structuredClone(posts);
  let aiCalls = 0;
  const env = { AI: { async run() { aiCalls++; throw new Error('Public reads must never use AI'); } } };
  const center = {
    async publicList(_env, { offset = 0 } = {}) {
      calls.push({ method: 'publicList', offset });
      return { posts: posts.slice(offset, offset + 100), total: posts.length, nextOffset: offset + 100 < posts.length ? offset + 100 : null };
    },
    async publicGet(_env, slug) {
      calls.push({ method: 'publicGet', slug });
      const post = posts.find(value => value.slug === slug);
      if (!post) throw new CmsError('publishing_not_found', 404);
      return post;
    },
  };
  return { posts, untouched, calls, center, aiCalls: () => aiCalls,
    read: (path, options = {}) => renderPublishingPublic(new Request(`${origin}${path}`, options), env, center) };
}

const htmlDocument = async response => new JSDOM(await response.text()).window.document;
const xmlDocument = async response => new JSDOM(await response.text(), { contentType: 'text/xml' }).window.document;
const alternateMap = document => Object.fromEntries([...document.querySelectorAll('head link[hreflang]')].map(link => [link.hreflang, link.href]));
const schemaOf = document => JSON.parse(document.querySelector('script[type="application/ld+json"]').textContent);

test('Arabic and English source articles both select the requested version with reciprocal self-canonicals and accurate metadata', async () => {
  const f = fixture();
  for (const source of [arabic, english]) for (const language of ['ar', 'en']) {
    const translated = source.translation.language === language;
    const visible = translated ? source.translation : source;
    const response = await f.read(`/news/${source.slug}/${language === 'en' ? '?lang=en' : ''}`);
    assert.equal(response.status, 200); assert.equal(response.headers.get('X-Robots-Tag'), null);
    const document = await htmlDocument(response), article = document.querySelector('article');
    assert.equal(document.documentElement.lang, language); assert.equal(document.documentElement.dir, language === 'ar' ? 'rtl' : 'ltr');
    assert.equal(article.lang, language); assert.equal(article.dir, language === 'ar' ? 'rtl' : 'ltr');
    assert.equal(document.querySelector('h1').textContent, visible.title);
    assert.equal(document.querySelector('.lead').textContent, visible.summary);
    assert.equal(document.querySelector('.article-head .meta span').textContent, visible.author);
    assert.equal(document.querySelector('.article-body p').textContent, visible.body.split('\n\n')[0]);
    assert.equal(document.querySelector('link[rel="canonical"]').href, articleUrl(source, language));
    assert.deepEqual(alternateMap(document), { ar: articleUrl(source, 'ar'), en: articleUrl(source, 'en'), 'x-default': articleUrl(source, 'ar') });
    assert.equal(document.querySelector('meta[property="og:url"]').content, articleUrl(source, language));
    assert.equal(document.querySelector('meta[property="og:description"]').content, visible.summary);
    assert.equal(document.querySelector('meta[property="og:locale"]').content, language === 'ar' ? 'ar_SY' : 'en_US');
    assert.equal(document.querySelector('meta[name="twitter:image:alt"]').content, visible.title);
    const schema = schemaOf(document);
    assert.equal(schema.headline, visible.title); assert.equal(schema.description, visible.summary); assert.equal(schema.author.name, visible.author);
    assert.equal(schema.inLanguage, language); assert.equal(schema.url, articleUrl(source, language));
    assert.equal(schema.mainEntityOfPage, articleUrl(source, language));
    assert.equal(schema.datePublished, source.publishedAt); assert.equal(schema.dateModified, source.updatedAt);
    const note = document.querySelector('.translation-note');
    if (translated) {
      assert.ok(note); assert.equal(note.lang, language);
      assert.equal(note.querySelector('a').href, articleUrl(source, source.sourceLanguage));
    } else assert.equal(note, null);
    assert.equal(document.querySelector('.language-button').href, articleUrl(source, language === 'ar' ? 'en' : 'ar'));
  }
  assert.deepEqual(f.posts, f.untouched, 'Localization must not overwrite original public API fields');
  assert.equal(f.aiCalls(), 0);
});

test('translated HTML and link labels remain text while supported links retain their destinations and Arabic direction', async () => {
  const hostile = { ...english, translation: { ...english.translation,
    title: '<img src=x onerror=alert(1)> عنوان عربي', summary: '</script><script>alert(1)</script>', author: '<b>كاتب</b>',
    body: 'النص العربي.\n\n[<img src=x onerror=alert(1)>](https://example.com/?a=1&b=2)\n\n<script>alert(1)</script>\n\n[bad](javascript:alert(1))' } };
  const document = await htmlDocument(await fixture([hostile]).read(`/news/${hostile.slug}/`));
  const article = document.querySelector('article'), body = document.querySelector('.article-body');
  assert.equal(article.lang, 'ar'); assert.equal(article.dir, 'rtl');
  assert.equal(document.querySelector('h1').textContent, hostile.translation.title);
  assert.equal(document.querySelector('.lead').textContent, hostile.translation.summary);
  assert.equal(body.querySelectorAll('img,script,[onerror],[onclick]').length, 0);
  const link = body.querySelector('a');
  assert.equal(body.querySelectorAll('a').length, 1); assert.equal(link.href, 'https://example.com/?a=1&b=2');
  assert.equal(link.textContent, '<img src=x onerror=alert(1)>'); assert.equal(link.dir, 'auto'); assert.ok(link.querySelector('bdi'));
  assert.equal(link.target, '_blank'); assert.equal(link.rel, 'noopener noreferrer');
  assert.ok(body.textContent.includes('[bad](javascript:alert(1))'));
  assert.equal(document.querySelectorAll('script:not([data-news-radio-client]):not([data-breaking-news-client])').length, 1);
  const trustedClient = document.querySelectorAll('script[data-news-radio-client]');
  assert.equal(trustedClient.length, 1);
  assert.equal(trustedClient[0].textContent, NEWS_RADIO_CLIENT);
  assert.equal(trustedClient[0].getAttribute('nonce'), document.querySelector('style').getAttribute('nonce'));
  assert.equal(schemaOf(document).headline, hostile.translation.title);
});

test('archives localize card copy, authors and structured lists and preserve English page canonicals and navigation', async () => {
  const f = fixture();
  for (const language of ['ar', 'en']) {
    const document = await htmlDocument(await f.read(`/news/${language === 'en' ? '?lang=en' : ''}`));
    const cards = [...document.querySelectorAll('.card')];
    for (const [index, source] of [arabic, english].entries()) {
      const visible = source.translation.language === language ? source.translation : source;
      assert.equal(cards[index].lang, language); assert.equal(cards[index].dir, language === 'ar' ? 'rtl' : 'ltr');
      assert.equal(cards[index].querySelector('h3').textContent, visible.title);
      assert.equal(cards[index].querySelector('.card-summary').textContent, visible.summary);
      assert.equal(cards[index].querySelector('.card-author').textContent, visible.author);
      assert.equal(cards[index].querySelector('h3 a').href, articleUrl(source, language));
      assert.equal(schemaOf(document).mainEntity.itemListElement[index].name, visible.title);
      assert.equal(schemaOf(document).mainEntity.itemListElement[index].url, articleUrl(source, language));
    }
    assert.equal(document.querySelector('link[type="application/rss+xml"]').href, `${origin}/news/rss.xml${language === 'en' ? '?lang=en' : ''}`);
  }
  const posts = Array.from({ length: 101 }, (_, index) => ({ ...english, id: `post-${index}`, slug: `post-${index}` }));
  const paged = fixture(posts);
  const document = await htmlDocument(await paged.read('/news/?page=2&lang=en'));
  assert.equal(document.querySelectorAll('.card').length, 1);
  assert.equal(document.querySelector('link[rel="canonical"]').href, `${origin}/news/?page=2&lang=en`);
  assert.deepEqual(alternateMap(document), { ar: `${origin}/news/?page=2`, en: `${origin}/news/?page=2&lang=en`, 'x-default': `${origin}/news/?page=2` });
  assert.equal(document.querySelector('.news-pagination a').href, `${origin}/news/?lang=en`);
  assert.equal(document.querySelector('.language-button').href, `${origin}/news/?page=2`);
  assert.deepEqual(paged.calls, [{ method: 'publicList', offset: 100 }]);
  assert.equal(f.aiCalls(), 0); assert.equal(paged.aiCalls(), 0);
});

test('missing, failed, stale and malformed translation data fall back to the original with one canonical and no language claims', async () => {
  for (const source of [arabic, english]) for (const translation of [null, { ...source.translation, status: 'failed' },
    { ...source.translation, status: 'stale' }, { ...source.translation, body: '' }, { ...source.translation, language: source.sourceLanguage }]) {
    const unavailable = { ...source, translation }, f = fixture([unavailable]);
    const language = source.sourceLanguage === 'ar' ? 'en' : 'ar';
    const document = await htmlDocument(await f.read(`/news/${source.slug}/${language === 'en' ? '?lang=en' : ''}`));
    assert.equal(document.querySelector('h1').textContent, source.title);
    assert.equal(document.querySelector('.article-body p').textContent, source.body.split('\n\n')[0]);
    assert.equal(document.querySelector('article').lang, source.sourceLanguage);
    assert.equal(document.querySelector('link[rel="canonical"]').href, articleUrl(source, 'ar'));
    assert.deepEqual(alternateMap(document), {});
    assert.ok(document.querySelector('.translation-note').textContent.includes(language === 'en' ? 'Showing the original article' : 'يُعرض النص الأصلي'));
    assert.equal(document.querySelector('.translation-note a'), null);
    assert.equal(schemaOf(document).inLanguage, source.sourceLanguage);
    assert.equal(f.aiCalls(), 0);
  }
});

test('localized RSS remains valid XML and uses the requested visible titles, summaries and public URLs', async () => {
  const f = fixture();
  for (const language of ['ar', 'en']) {
    const response = await f.read(`/news/rss.xml${language === 'en' ? '?lang=en' : ''}`);
    assert.equal(response.status, 200); assert.match(response.headers.get('Content-Type'), /application\/rss\+xml/);
    const document = await xmlDocument(response), items = [...document.querySelectorAll('item')];
    assert.equal(document.querySelector('channel > language').textContent, language);
    assert.equal(document.querySelector('channel > link').textContent, `${origin}/news/${language === 'en' ? '?lang=en' : ''}`);
    const self = document.getElementsByTagNameNS('http://www.w3.org/2005/Atom', 'link')[0];
    assert.equal(self.getAttribute('href'), `${origin}/news/rss.xml${language === 'en' ? '?lang=en' : ''}`);
    for (const [index, source] of [arabic, english].entries()) {
      const visible = source.translation.language === language ? source.translation : source;
      assert.equal(items[index].querySelector('title').textContent, visible.title);
      assert.equal(items[index].querySelector('description').textContent, visible.summary);
      assert.equal(items[index].querySelector('link').textContent, articleUrl(source, language));
      assert.equal(items[index].querySelector('guid').textContent, articleUrl(source, language));
    }
  }
  assert.equal(f.aiCalls(), 0);
});

test('news sitemap advertises reciprocal article languages only for current valid translations and keeps real image URLs', async () => {
  const failed = { ...arabic, id: 'failed', slug: 'failed', translation: { ...arabic.translation, status: 'failed' } };
  const missing = { ...english, id: 'missing', slug: 'missing', translation: null };
  const f = fixture([arabic, english, failed, missing]);
  const response = await f.read('/news/sitemap-1.xml');
  assert.equal(response.status, 200);
  const document = await xmlDocument(response), nodes = [...document.querySelectorAll('url')];
  const links = nodes.map(node => node.querySelector('loc').textContent);
  assert.deepEqual(links, [
    `${origin}/news/`, `${origin}/news/?lang=en`,
    articleUrl(arabic, 'ar'), articleUrl(arabic, 'en'), articleUrl(english, 'ar'), articleUrl(english, 'en'),
    articleUrl(failed, 'ar'), articleUrl(missing, 'ar'),
  ]);
  for (const node of nodes.slice(0, 6)) {
    const alternates = [...node.getElementsByTagNameNS('http://www.w3.org/1999/xhtml', 'link')];
    assert.deepEqual(alternates.map(link => link.getAttribute('hreflang')), ['ar', 'en', 'x-default']);
    assert.ok(alternates.every(link => link.getAttribute('rel') === 'alternate'));
    assert.ok(alternates.some(link => link.getAttribute('href') === node.querySelector('loc').textContent));
  }
  for (const node of nodes.slice(6)) assert.equal(node.getElementsByTagNameNS('http://www.w3.org/1999/xhtml', 'link').length, 0);
  const images = [...document.getElementsByTagNameNS('http://www.google.com/schemas/sitemap-image/1.1', 'loc')];
  assert.equal(images.length, 6); assert.ok(images.every(node => node.textContent === image));
  assert.equal(f.aiCalls(), 0); assert.deepEqual(f.posts, f.untouched);
});

test('language variants retain HEAD and expiry exclusions without rendering private text or starting translations', async () => {
  const f = fixture();
  const head = await f.read(`/news/${arabic.slug}/?lang=en`, { method: 'HEAD' });
  assert.equal(head.status, 200); assert.equal(await head.text(), '');
  const redirect = await f.read(`/news/${english.slug}?lang=en`);
  assert.equal(redirect.status, 308); assert.equal(redirect.headers.get('Location'), articleUrl(english, 'en'));
  const missing = await f.read('/news/not-published/?lang=en');
  assert.equal(missing.status, 404); assert.match(missing.headers.get('X-Robots-Tag'), /noindex/);
  assert.equal((await htmlDocument(missing)).querySelector('article'), null);
  f.center.publicGet = async () => { throw new CmsError('publishing_expired', 410); };
  const expired = await f.read(`/news/${arabic.slug}/?lang=en`);
  assert.equal(expired.status, 410); assert.match(expired.headers.get('X-Robots-Tag'), /noindex/);
  const document = await htmlDocument(expired);
  assert.equal(document.querySelector('article'), null); assert.equal(document.querySelector('script[type="application/ld+json"]'), null);
  assert.deepEqual(alternateMap(document), {}); assert.equal(document.body.textContent.includes(arabic.translation.body), false);
  assert.equal(f.aiCalls(), 0);
});
