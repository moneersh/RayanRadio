import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { NEWS_RADIO_CLIENT, NEWS_RADIO_STYLES } from '../../../server/cms/news-radio-client.mjs';
import { CmsError } from '../../../server/cms/errors.mjs';
import { renderPublishingPublic } from '../../../server/cms/publishing-public.mjs';
import { createPublishingCenter } from '../../../server/cms/publishing.mjs';
import { NEWS_FEEDS, NEWS_WEBSUB_HUB } from '../../../shared/news-discovery.mjs';
import { FOOTER_CHANNELS, FOOTER_COMMUNITY_COPY } from '../../../shared/footer-community.mjs';

function trustedRadioClient(document) {
  const scripts = [...document.querySelectorAll('script[data-news-radio-client]')];
  assert.equal(scripts.length, 1, 'Exactly one trusted radio client exists');
  assert.equal(scripts[0].textContent, NEWS_RADIO_CLIENT);
  assert.equal(scripts[0].getAttribute('nonce'), document.querySelector('style').getAttribute('nonce'));
  assert.equal(scripts[0].hasAttribute('src'), false);
}

function officialSocialLinks(document) {
  const links = [...document.querySelectorAll('.site-footer .social-link')];
  assert.equal(links.length, 9);
  const primary = [...document.querySelectorAll('.site-footer .social-link--primary')];
  assert.deepEqual(primary.map(link => link.getAttribute('aria-label')), ['Facebook', 'Instagram', 'YouTube']);
  const secondary = [...document.querySelectorAll('.site-footer .social-link--secondary')];
  assert.deepEqual(secondary.map(link => link.getAttribute('aria-label')), ['TikTok', 'WhatsApp Channel', 'LinkedIn']);
  const tertiary = [...document.querySelectorAll('.site-footer .social-link--tertiary')];
  assert.deepEqual(tertiary.map(link => link.getAttribute('aria-label')), ['Google Profile', 'X', 'Telegram']);
  assert.ok(links.every(link => link.querySelector('.social-copy .social-name')
    && link.querySelector('.social-copy .social-action')?.textContent.trim()), 'All nine social cards show the same name and action structure');
  assert.ok(links.every(link => link.textContent.includes(link.getAttribute('aria-label'))), 'Every social link shows its platform name');
  const community = document.querySelector('.site-footer > .footer-community');
  const legal = document.querySelector('.site-footer .footer-legal-links');
  assert.ok(community && legal);
  const locale = document.documentElement.lang;
  assert.equal(legal.querySelector('a[href="https://admin.rayanfm.net/#/publishing"]')?.textContent,
    locale === 'ar' ? 'دخول الموظفين' : 'Staff Login');
  const sharing = FOOTER_COMMUNITY_COPY[locale].sharing;
  assert.equal(community.dataset.footerLocale, locale);
  assert.ok(links.every(link => community.contains(link)));
  assert.ok(community.compareDocumentPosition(legal) & 4, 'Social section precedes footer legal links');
  for (const { key, name: label, url: href } of FOOTER_CHANNELS) {
    const link = links.find(item => item.getAttribute('aria-label') === label);
    assert.ok(link, `${label} has an accessible station footer link`);
    assert.equal(link.href, href);
    assert.equal(link.title, label);
    assert.ok(link.querySelector('svg[aria-hidden="true"] path'));
    const card = link.closest('.social-card');
    assert.ok(card, `${label} link belongs to a social card`);
    const share = card.querySelector(`button[data-footer-share="${key}"]`);
    assert.ok(share, `${label} has its own share button`);
    assert.equal(link.contains(share), false, 'Share is separate from the profile navigation link');
    assert.equal(share.type, 'button');
    assert.equal(share.getAttribute('aria-label'), sharing.shareChannel.replace('{channel}', label));
    assert.equal(share.title, share.getAttribute('aria-label'));
    assert.equal(share.querySelector('[data-footer-share-label]')?.textContent.trim(), sharing.share);
    assert.ok(share.querySelector('svg[aria-hidden="true"]'));
  }
  const shareAll = community.querySelector('button[data-footer-share="all"]');
  assert.ok(shareAll?.closest('.footer-community-header'), 'One compact share-all action belongs to the community header');
  assert.equal(shareAll.type, 'button');
  assert.equal(shareAll.getAttribute('aria-label'), sharing.shareAll);
  assert.equal(shareAll.querySelector('[data-footer-share-label]')?.textContent.trim(), sharing.shareAll);
  assert.equal(community.querySelectorAll('button[data-footer-share]').length, 10);
  const status = community.querySelector('[data-footer-share-status]');
  assert.ok(status);
  assert.equal(status.getAttribute('role'), 'status');
  assert.equal(status.getAttribute('aria-live'), 'polite');
  assert.equal(status.hidden, true);
  assert.ok(links.every(link => link.getAttribute('aria-label') && link.target === '_blank'
    && link.relList.contains('noopener') && link.relList.contains('noreferrer')));
  const feed = document.querySelector('.site-footer .footer-links + .footer-feed-link');
  assert.ok(feed, 'News RSS remains directly below utility navigation');
  assert.equal(feed.href, NEWS_FEEDS[locale]);
}

const sample = {
  id: 'article-1', slug: 'station-news', title: 'أخبار الريان & المجتمع', summary: 'Station news & community updates.',
  body: 'المقطع الأول.\n\nA second paragraph with <script>alert("x")</script> & quotations.',
  author: 'Rayan FM', imageUrl: 'https://admin.rayanfm.net/media/news.jpg',
  publishedAt: '2026-12-11T12:00:00.000Z', updatedAt: '2026-12-11T12:00:00.000Z',
};

test('News HTML includes the current bilingual announcement and live link as inert text before the archive', async () => {
  const env = { CMS_DB: { prepare: () => ({ async first() { return { announcement_ar: 'خبر عاجل <script>bad</script>', announcement_en: 'Station news <script>bad</script>', announcement_enabled: 1, live_now: 1 }; } }) } };
  const center = { async publicList() { return { posts: [], total: 0, nextOffset: null }; } };
  for (const locale of ['ar', 'en']) {
    const response = await renderPublishingPublic(new Request('https://rayanfm.net/news/' + (locale === 'en' ? '?lang=en' : '')), env, center);
    assert.equal(response.status, 200);
    const document = new JSDOM(await response.text()).window.document;
    const banner = document.querySelector('#main-content > [data-breaking-news-root] > .newsroom-banner');
    assert.ok(banner);
    assert.equal(banner.dir, locale === 'ar' ? 'rtl' : 'ltr');
    assert.equal(banner.querySelector('script'), null);
    assert.ok(banner.textContent.includes(locale === 'ar' ? 'خبر عاجل' : 'Station news'));
    assert.equal(banner.querySelector('a').getAttribute('href'), locale === 'ar' ? '/live/' : '/en/live/');
    assert.ok(banner.textContent.includes(locale === 'ar' ? 'مباشر الآن' : 'LIVE NOW'));
    assert.ok(document.querySelector('style').textContent.includes('.newsroom-banner'));
  }
});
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
  assert.equal(document.querySelectorAll('script:not([data-news-radio-client]):not([data-breaking-news-client])').length, 1);
  trustedRadioClient(document);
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

test('published Arabic and English articles render the same safe Markdown structure as the CMS preview', async () => {
  const body = label => [
    `# ${label}`, '', `**${label}** _${label}_ ~~${label}~~`, '',
    `## ${label}`, '', `- ${label}`, `- ${label}`, '', `1. ${label}`, `2. ${label}`, '',
    `### ${label}`, '', `> ${label}`, '', '`<radio>`', '', '```html', '<script>untrusted()</script>', '```', '',
    `[${label}](https://rayanfm.net/careers/)`, '', '---', '', '<iframe src="https://evil.example/"></iframe>',
  ].join('\n');
  const source = { ...sample, sourceLanguage: 'ar', body: body('تفاصيل الفرصة'), translation: {
    language: 'en', status: 'current', title: 'Station opportunity', summary: 'A public opportunity.',
    body: body('Opportunity details'), author: 'Rayan FM',
  } };
  for (const locale of ['ar', 'en']) {
    const response = await fixture([source]).read(`/news/station-news/${locale === 'en' ? '?lang=en' : ''}`);
    assert.equal(response.status, 200);
    const document = new JSDOM(await response.text()).window.document;
    const article = document.querySelector('.article-body'), label = locale === 'ar' ? 'تفاصيل الفرصة' : 'Opportunity details';
    assert.equal(document.querySelectorAll('h1').length, 1, 'The article title remains the only H1');
    assert.equal(article.querySelectorAll('h2').length, 2);
    assert.equal(article.querySelector('h3').textContent, label);
    assert.equal(article.querySelector('strong').textContent, label);
    assert.equal(article.querySelector('em').textContent, label);
    assert.equal(article.querySelector('s').textContent, label);
    assert.equal(article.querySelectorAll('ul > li').length, 2);
    assert.equal(article.querySelectorAll('ol > li').length, 2);
    assert.equal(article.querySelector('blockquote').textContent.trim(), label);
    assert.equal(article.querySelector('code').textContent, '<radio>');
    assert.ok(article.querySelector('pre code').textContent.includes('<script>untrusted()</script>'));
    assert.equal(article.querySelector('a').href, 'https://rayanfm.net/careers/');
    assert.equal(article.querySelectorAll('hr').length, 1);
    assert.equal(article.querySelectorAll('script,iframe,img,[onerror],[onclick]').length, 0);
    assert.ok(article.textContent.includes('<iframe src="https://evil.example/"></iframe>'));
    assert.equal(document.querySelector('article').dir, locale === 'ar' ? 'rtl' : 'ltr');
    assert.equal(document.querySelector('link[rel="canonical"]').href, `https://rayanfm.net/news/station-news/${locale === 'en' ? '?lang=en' : ''}`);
  }
});

test('published inline images and videos keep their article positions with responsive styles and a constrained frame policy', async () => {
  const source = { ...sample, imageUrl: '', body: [
    'تقرير من المجتمع.', '', '![صورة التقرير](https://cdn.example.test/report.jpg)', '',
    '@[الحوار الكامل](https://www.youtube.com/watch?v=AbCdEfGhI_1)', '',
    '@[تقرير آخر](https://vimeo.com/123456789)', '', '@[فيديو التقرير](https://cdn.example.test/report.mp4)', '', 'ختام التقرير.',
  ].join('\n') };
  const response = await fixture([source]).read('/news/station-news/');
  assert.equal(response.status, 200);
  const document = new JSDOM(await response.text()).window.document, article = document.querySelector('.article-body');
  const image = article.querySelector('img.article-image');
  assert.equal(image.src, 'https://cdn.example.test/report.jpg'); assert.equal(image.alt, 'صورة التقرير');
  assert.equal(article.querySelectorAll('.article-video').length, 3);
  assert.equal(article.querySelectorAll('iframe').length, 2);
  assert.deepEqual([...article.querySelectorAll('iframe')].map(frame => new URL(frame.src).hostname), ['www.youtube-nocookie.com', 'player.vimeo.com']);
  assert.equal(article.querySelector('video').hasAttribute('controls'), true);
  assert.equal(article.querySelector('video').hasAttribute('autoplay'), false);
  assert.match(document.querySelector('style').textContent, /\.article-video[^}]*display:block/u);
  const policy = response.headers.get('Content-Security-Policy');
  assert.ok(policy.includes("img-src 'self' https:;")); assert.ok(policy.includes('media-src https:;'));
  assert.ok(policy.includes('frame-src https://www.youtube-nocookie.com https://player.vimeo.com;'));
  assert.equal(policy.includes('frame-src https:;'), false);
  assert.equal(article.querySelectorAll('script,[onerror],[onclick]').length, 0);
});

test('hostile draft-like fields cannot inject HTML, JSON-LD or unsafe media into a published page', async () => {
  const f = fixture([{ ...sample, title: '</script><script>alert(1)</script>', author: '"><img src=x onerror=alert(1)>',
    imageUrl: 'https://evil.example/photo.jpg', facebookCaption: 'private-caption', channels: ['instagram'] }]);
  const response = await f.read('/news/station-news/');
  const html = await response.text();
  const document = new JSDOM(html).window.document;
  assert.equal(document.querySelectorAll('script:not([data-news-radio-client]):not([data-breaking-news-client])').length, 1);
  trustedRadioClient(document);
  assert.equal(document.querySelectorAll('article img').length, 0);
  assert.deepEqual([...document.querySelectorAll('img')].map(image => image.src), [
    'https://rayanfm.net/assets/logos/rayan-logo.png', 'https://rayanfm.net/assets/languages/english.png', 'https://rayanfm.net/assets/logos/rayan-logo.png',
    'https://rayanfm.net/assets/logos/rayan-logo.png',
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

test('both localized RSS feeds declare canonical self and WebSub hub discovery without contacting the hub', async t => {
  t.mock.method(globalThis, 'fetch', () => { assert.fail('Rendering feed discovery must not send a network request'); });
  const bilingual = { ...sample, sourceLanguage: 'ar', translation: { status: 'current', language: 'en', title: 'News from Rayan FM', summary: 'Public English summary.', body: 'Public English body.', author: 'Rayan FM' } };
  const original = structuredClone(bilingual), f = fixture([bilingual]);
  for (const language of ['ar', 'en']) {
    const path = `/news/rss.xml${language === 'en' ? '?lang=en&tracking=ignored' : ''}`;
    const response = await f.read(path);
    assert.equal(response.status, 200);
    const document = new JSDOM(await response.text(), { contentType: 'text/xml' }).window.document;
    const links = [...document.querySelector('channel').getElementsByTagNameNS('http://www.w3.org/2005/Atom', 'link')];
    assert.equal(links.length, 2);
    assert.equal(links.filter(link => link.getAttribute('rel') === 'self').length, 1);
    assert.equal(links.find(link => link.getAttribute('rel') === 'self').getAttribute('href'), NEWS_FEEDS[language]);
    assert.equal(links.find(link => link.getAttribute('rel') === 'hub').getAttribute('href'), NEWS_WEBSUB_HUB);
    assert.equal(document.querySelector('channel > language').textContent, language);
    assert.equal(document.querySelector('item title').textContent, language === 'en' ? bilingual.translation.title : bilingual.title);
    assert.equal(document.querySelector('item link').textContent, `https://rayanfm.net/news/station-news/${language === 'en' ? '?lang=en' : ''}`);
    assert.equal(response.headers.get('Link'), `<${NEWS_WEBSUB_HUB}>; rel="hub", <${NEWS_FEEDS[language]}>; rel="self"; type="application/rss+xml"`);
    const head = await f.read(path, { method: 'HEAD' });
    assert.equal(head.headers.get('Link'), response.headers.get('Link'));
    assert.equal(await head.text(), '');
  }
  assert.deepEqual(bilingual, original);
  assert.deepEqual(f.calls, Array.from({ length: 4 }, () => ({ offset: 0 })));
  assert.equal((await f.read('/news/station-news/')).headers.get('Link'), null);
  const preview = await f.read('/news/rss.xml?lang=en', {}, 'admin.rayanfm.net');
  assert.match(preview.headers.get('X-Robots-Tag'), /noindex/);
  assert.ok(!preview.headers.get('Link').includes('admin.rayanfm.net'));
});

test('WebSub-discoverable feeds retain real public filters and never expose draft, expired, deleted or social-only rows', async t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  for (const file of ['0013_publishing.sql', '0014_publication_expiry.sql', '0015_publication_archive.sql', '0016_publication_translations.sql']) {
    db.exec(readFileSync(new URL(`../../../deployment/cms/migrations/${file}`, import.meta.url), 'utf8'));
  }
  const at = Date.parse('2026-12-11T12:00:00.000Z');
  const rows = [
    { id: 'visible', state: 'scheduled', status: 'published' },
    { id: 'draft-private', state: 'draft', status: null },
    { id: 'waiting-publication', state: 'scheduled', status: 'queued' },
    { id: 'expired-private', state: 'scheduled', status: 'published', removeAt: at - 1 },
    { id: 'deleted-private', state: 'scheduled', status: 'published', deletedAt: at - 1 },
    { id: 'social-only', state: 'scheduled', status: 'published', channel: 'facebook' },
    { id: 'removed-private', state: 'scheduled', status: 'published', removed: true },
  ];
  for (const row of rows) {
    const channel = row.channel || 'website';
    db.prepare(`INSERT INTO cms_publishing_posts(id,title,slug,body,channels_json,state,created_at,updated_at,updated_by,mutation_token,remove_at,deleted_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`).run(row.id, row.id, row.id, `Editorial text: ${row.id}`, JSON.stringify([channel]), row.state, at, at, 'fixture', row.id, row.removeAt ?? null, row.deletedAt ?? null);
    if (row.status) db.prepare(`INSERT INTO cms_publishing_deliveries(id,post_id,channel,status,next_attempt_at,published_at,created_at,updated_at,mutation_token)
      VALUES(?,?,?,?,?,?,?,?,?)`).run(`delivery-${row.id}`, row.id, channel, row.status, at, row.status === 'published' ? at : null, at, at, row.id);
    if (row.removed) db.prepare(`INSERT INTO cms_publishing_removals(delivery_id,due_at,status,next_attempt_at,removed_at,created_at,updated_at,mutation_token)
      VALUES(?,?,'removed',?,?,?,?,?)`).run(`delivery-${row.id}`, at - 1, at, at, at, at, row.id);
  }
  const queries = [];
  const statement = (sql, args = []) => ({ bind: (...values) => statement(sql, values),
    async first() { queries.push(sql); return db.prepare(sql).get(...args) || null; },
    async all() { queries.push(sql); return { results: db.prepare(sql).all(...args) }; } });
  const env = { CMS_DB: { prepare: sql => statement(sql), batch: () => assert.fail('Public feed reads must not mutate publications') } };
  const center = createPublishingCenter({ now: () => at, translate: () => assert.fail('Public feed reads must not translate') });
  for (const language of ['ar', 'en']) {
    const response = await renderPublishingPublic(new Request(NEWS_FEEDS[language]), env, center);
    assert.equal(response.status, 200);
    const document = new JSDOM(await response.text(), { contentType: 'text/xml' }).window.document;
    assert.deepEqual([...document.querySelectorAll('item title')].map(item => item.textContent), ['visible']);
    assert.deepEqual([...document.querySelectorAll('item link')].map(item => item.textContent), ['https://rayanfm.net/news/visible/']);
    assert.equal(document.getElementsByTagNameNS('http://www.w3.org/2005/Atom', 'link').length, 2);
  }
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM cms_publishing_posts').get().count, rows.length);
  assert.ok(queries.length >= 4 && queries.every(sql => /^SELECT\b/.test(sql)));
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
    'https://rayanfm.net/', 'https://rayanfm.net/live/', 'https://rayanfm.net/about/', 'https://rayanfm.net/programs/', 'https://rayanfm.net/contact/', 'https://rayanfm.net/news/',
  ]);
  assert.equal(document.querySelector('.main-nav [aria-current="page"]').textContent, 'الأخبار');
  for (const image of document.querySelectorAll('.brand-logo img')) {
    assert.equal(image.src, 'https://rayanfm.net/assets/logos/rayan-logo.png');
    assert.equal(image.alt, 'Rayan FM');
    assert.ok(Number(image.width) > 0 && Number(image.height) > 0);
  }
  const social = [...document.querySelectorAll('.social-link')];
  officialSocialLinks(document);
  assert.ok(social.some(link => link.href === 'https://www.facebook.com/RayanFMRadio'));
  assert.ok(social.some(link => link.href === 'https://www.instagram.com/rayanfm.90.2/'));
  assert.equal(document.querySelector('.footer-referral'), null, 'Global footer has no advertising placement');
  assert.equal(document.querySelector('a[href*="aff.php"]'), null);
  assert.ok(document.querySelector('.footer-legal-links a[href="https://rayanfm.net/terms-of-service/"]'));
  assert.equal(document.querySelectorAll('.card').length, 0);
  assert.equal(document.querySelectorAll('script:not([data-news-radio-client]):not([data-breaking-news-client])').length, 0);
  trustedRadioClient(document);
  assert.equal(document.querySelectorAll('audio,iframe').length, 0);
  assert.ok(document.querySelector('link[rel="stylesheet"]').href.startsWith('https://fonts.googleapis.com/css2?family=Cairo'));
});

test('English interface preserves pagination and falls back to the original when no translation is available', async () => {
  const posts = Array.from({ length: 101 }, (_, index) => ({ ...sample, slug: `news-${index}` }));
  const f = fixture(posts);
  const english = new JSDOM(await (await f.read('/news/?page=2&lang=en')).text()).window.document;
  assert.equal(english.documentElement.lang, 'en');
  assert.equal(english.documentElement.dir, 'ltr');
  officialSocialLinks(english);
  assert.equal(english.querySelector('h1').textContent, 'News & Updates');
  assert.equal(english.querySelector('.main-nav a').href, 'https://rayanfm.net/en/');
  assert.equal([...english.querySelectorAll('.main-nav a')][1].href, 'https://rayanfm.net/en/live/');
  assert.equal(english.querySelector('.language-button').href, 'https://rayanfm.net/news/?page=2');
  assert.equal(english.querySelector('.language-button img').getAttribute('src'), 'https://rayanfm.net/assets/languages/arabic.png');
  assert.equal(english.querySelector('.news-pagination a').href, 'https://rayanfm.net/news/?lang=en');
  assert.equal(english.querySelector('.card h3 a').href, 'https://rayanfm.net/news/news-100/?lang=en');
  assert.equal(english.querySelector('link[rel="canonical"]').href, 'https://rayanfm.net/news/?page=2&lang=en');
  const arabic = new JSDOM(await (await f.read('/news/?page=2')).text()).window.document;
  assert.equal(arabic.querySelector('.language-button').href, 'https://rayanfm.net/news/?page=2&lang=en');
  assert.equal(arabic.querySelector('.language-button img').getAttribute('src'), 'https://rayanfm.net/assets/languages/english.png');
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
    + '[Unsafe](javascript:alert(1);https://evil.example/)\n\n![Image](https://example.com/image.svg)\n\n'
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
  assert.equal(document.querySelectorAll('script:not([data-news-radio-client]):not([data-breaking-news-client])').length, 1, 'Only escaped JSON-LD exists outside the fixed trusted radio client');
  trustedRadioClient(document);
  assert.ok(article.textContent.includes('[Unsafe](javascript:alert(1);https://evil.example/)'));
  assert.ok(article.textContent.includes('![Image](https://example.com/image.svg)'));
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


test('Arabic and English News controls have a fixed nonced client and a working navigation fallback', async () => {
  for (const locale of ['ar', 'en']) {
    const response = await fixture([]).read('/news/' + (locale === 'en' ? '?lang=en' : ''));
    const document = new JSDOM(await response.text()).window.document;
    trustedRadioClient(document);
    const player = document.querySelector('#news-radio-player');
    assert.equal(player.hidden, true, 'The JS-only player is hidden without client enhancement');
    const link = document.querySelector('a[data-news-radio-toggle]');
    assert.equal(link.href, 'https://rayanfm.net/' + (locale === 'en' ? 'en/' : '') + '#home-listen-title');
    assert.equal(link.getAttribute('role'), null, 'Fallback remains a native navigation link without JS');
    const playButton = player.querySelector('button.news-radio-play');
    assert.equal(playButton, player.querySelector('button'));
    assert.equal(playButton.getAttribute('aria-pressed'), 'false');
    assert.equal(player.querySelector('.news-radio-artwork img').getAttribute('src'), 'https://rayanfm.net/assets/logos/rayan-logo.png');
    assert.equal(document.querySelectorAll('audio').length, 0, 'No audio resource is created before a listener action');
    const policy = response.headers.get('Content-Security-Policy');
    assert.equal(document.querySelector('link[rel="manifest"]').href, 'https://rayanfm.net/manifest.json');
    assert.ok(document.querySelector('meta[name="viewport"]').content.includes('interactive-widget=resizes-content'));
    assert.ok(policy.includes("manifest-src 'self' https://rayanfm.net;"));
    assert.ok(policy.includes('media-src https:;'));
    assert.ok(policy.includes("img-src 'self' https:;"));
    assert.ok(policy.includes('frame-src https://www.youtube-nocookie.com https://player.vimeo.com;'));
    assert.ok(policy.includes('connect-src \'self\' https://broadcast.shoutstream.co.uk https://admin.rayanfm.net;'));
    assert.ok(!policy.includes('unsafe-inline'));
    assert.ok(!NEWS_RADIO_CLIENT.toLowerCase().includes('</script'));
    assert.ok(NEWS_RADIO_CLIENT.includes('data-news-share-dialog'));
  }
});

test('News uses the shared player layout, localized controls and live sharing on archive and article pages', async () => {
  for (const locale of ['ar', 'en']) {
    const playerCopy = JSON.parse(readFileSync(new URL(`../../../src/i18n/${locale}.json`, import.meta.url), 'utf8'));
    for (const path of ['/news/', '/news/station-news/']) {
      const document = new JSDOM(await (await fixture().read(path + (locale === 'en' ? '?lang=en' : ''))).text()).window.document;
      const player = document.querySelector('#news-radio-player.radio-player');
      assert.ok(player);
      assert.equal(player.lang, locale);
      assert.equal(player.dir, locale === 'ar' ? 'rtl' : 'ltr');
      assert.equal(player.getAttribute('aria-label'), playerCopy.player.label);
      assert.ok(document.querySelector('style').textContent.includes(NEWS_RADIO_STYLES), 'News receives the same responsive player CSS as the Vue shell');
      assert.equal(player.querySelector('.player-play').getAttribute('aria-label'), playerCopy.player.play);
      assert.equal(player.querySelector('[data-news-radio-play-icon]').hasAttribute('hidden'), false);
      assert.equal(player.querySelector('[data-news-radio-pause-icon]').hasAttribute('hidden'), true);
      assert.equal(player.querySelector('[data-news-radio-spinner]').hasAttribute('hidden'), true);
      assert.equal(player.querySelector('[data-news-radio-mute]').getAttribute('aria-label'), playerCopy.player.mute);
      const volume = player.querySelector('input[data-news-radio-volume]');
      assert.equal(volume.type, 'range');
      assert.equal(volume.min, '0');
      assert.equal(volume.max, '1');
      assert.equal(volume.step, '0.01');
      assert.equal(volume.getAttribute('aria-label'), playerCopy.player.volume);
      const livePath = `https://rayanfm.net/${locale === 'en' ? 'en/' : ''}live/`;
      for (const selector of ['.player-artwork', '.player-station', '.player-expand']) {
        assert.equal(player.querySelector(selector).href, livePath);
      }
      assert.equal(player.querySelectorAll('[data-news-radio-bar]').length, 14);
      assert.ok(player.querySelector('.player-live-stats [data-news-radio-connection]'));
      assert.equal(player.querySelector('[data-news-radio-listener-copy]').hidden, true, 'Unknown listener counts are initially hidden');
      const share = player.querySelector('.player-volume [data-news-share]');
      assert.equal(share.getAttribute('data-share-type'), 'live');
      assert.equal(share.getAttribute('data-share-id'), 'live-radio');
      assert.equal(share.getAttribute('data-share-title'), playerCopy.share.liveTitle);
      assert.equal(share.getAttribute('data-share-url'), `https://rayanfm.net/${locale === 'en' ? 'en/' : ''}`);
      assert.equal(share.getAttribute('data-share-stream-url'), 'https://rayanfm.net/stream');
      assert.equal(share.querySelector('svg').getAttribute('width'), '18');
      assert.equal(share.querySelector('svg').getAttribute('height'), '18');
      assert.equal(player.querySelector('[role="status"]').getAttribute('aria-live'), 'polite');
    }
  }
});

test('archive and articles expose Smart Share triggers, canonical share URLs and one shared dialog without extra media', async () => {
  const f = fixture([sample]);
  const archive = new JSDOM(await (await f.read('/news/')).text()).window.document;
  const hero = archive.querySelector('.news-share-trigger-hero');
  assert.ok(hero);
  assert.equal(hero.getAttribute('data-share-type'), 'page');
  assert.equal(hero.getAttribute('data-share-id'), 'news');
  assert.equal(hero.getAttribute('data-share-url'), 'https://rayanfm.net/news/');
  assert.equal(hero.getAttribute('data-share-image'), sample.imageUrl);
  const card = archive.querySelector('.news-share-trigger-card');
  assert.ok(card);
  assert.equal(card.getAttribute('data-share-type'), 'news');
  assert.equal(card.getAttribute('data-share-id'), 'station-news');
  assert.equal(card.getAttribute('data-share-title'), sample.title);
  assert.equal(card.getAttribute('data-share-description'), sample.summary);
  assert.equal(card.getAttribute('data-share-url'), 'https://rayanfm.net/news/station-news/');
  assert.equal(card.getAttribute('data-share-image'), sample.imageUrl);
  const dialog = archive.querySelector('#news-share-dialog');
  assert.ok(dialog);
  assert.equal(dialog.hidden, true);
  assert.equal(dialog.querySelectorAll('[data-news-share-platform]').length, 6);
  assert.equal(dialog.querySelectorAll('[data-news-share-copy]').length, 4);
  assert.equal(dialog.querySelector('[data-news-share-copy="stream"]').hidden, true);
  assert.ok(dialog.querySelector('[data-news-share-qr]'));
  assert.equal(archive.querySelectorAll('[data-news-share-dialog]').length, 1);
  officialSocialLinks(archive);
  assert.equal(archive.querySelectorAll('script:not([data-news-radio-client]):not([data-breaking-news-client])').length, 1);

  const article = new JSDOM(await (await f.read('/news/station-news/')).text()).window.document;
  officialSocialLinks(article);
  const articleTrigger = article.querySelector('.news-share-trigger-article');
  assert.ok(articleTrigger);
  assert.equal(articleTrigger.getAttribute('data-share-type'), 'news');
  assert.equal(articleTrigger.getAttribute('data-share-id'), 'station-news');
  assert.equal(articleTrigger.getAttribute('data-share-title'), sample.title);
  assert.equal(articleTrigger.getAttribute('data-share-description'), sample.summary);
  assert.equal(articleTrigger.getAttribute('data-share-url'), 'https://rayanfm.net/news/station-news/');
  assert.equal(articleTrigger.getAttribute('data-share-image'), sample.imageUrl);
  assert.equal(articleTrigger.getAttribute('data-share-full'), 'true');
  const { articleMarkdownPlainText } = await import('../../../shared/article-markdown.mjs');
  assert.equal(articleTrigger.getAttribute('data-share-content'), articleMarkdownPlainText(sample.body));
  assert.equal(article.querySelectorAll('.news-share-trigger').length, 2, 'Article and player share controls use one dialog');
  assert.equal(article.querySelectorAll('img').length, 5, 'Only header (including language image), footer, radio and article images remain');
  const english = new JSDOM(await (await f.read('/news/station-news/?lang=en')).text()).window.document;
  officialSocialLinks(english);
  const englishTrigger = english.querySelector('.news-share-trigger-article');
  assert.equal(englishTrigger.getAttribute('data-share-url'), 'https://rayanfm.net/news/station-news/');
  assert.ok(englishTrigger.getAttribute('aria-label').startsWith('Share '));
});
