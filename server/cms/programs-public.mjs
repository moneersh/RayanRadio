/** Public program HTML comes from the same published CMS rows as the Vue app. */
import { CONTENT_FEEDS } from '../../shared/content-discovery.mjs';
import { articleMarkdownPlainText, renderArticleMarkdown } from '../../shared/article-markdown.mjs';
import { staffProfilePath, staffProfileImage } from '../../shared/staff-profile.mjs';
import { CORE_INDEXABLE_PATHS } from '../../shared/indexable-pages.mjs';
import { withPublicBreakingNews } from './breaking-news-public.mjs';
const SITE = 'https://rayanfm.net';
const PREVIEW = `${SITE}/assets/logos/rayan-preview.png`;
const ROBOTS = 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1';
const SOCIAL = ['https://www.facebook.com/RayanFMRadio', 'https://www.youtube.com/@RayanFMRadio', 'https://www.instagram.com/rayanfm.90.2/', 'https://profile.google/@rayanfm.90.2', 'https://x.com/RayanFMRadio', 'https://www.tiktok.com/@rayanfmradio', 'https://whatsapp.com/channel/0029Vb8MaOv9xVJWrdfgYd2l', 'https://www.linkedin.com/company/rayanfm/posts/', 'https://t.me/RayanFM902'];
// These are the public route titles from src/i18n/{ar,en}.json, also used by Vue.
const SEO = {
  ar: { siteName: 'إذاعة الریّان', title: 'برامج إذاعة الريّان | FM 90.2', description: 'اكتشف برامج إذاعة الريّان FM 90.2 ومقدّميها ومواعيد بثها وموضوعاتها، من الشعر النبطي والتراث إلى الثقافة وقضايا المجتمع.', ogTitle: 'اكتشف برامج إذاعة الريّان FM 90.2', ogDescription: 'تعرّف إلى برامج إذاعة الريّان ومقدّميها ومواعيد بثها وموضوعاتها، من التراث الشعبي إلى الحوارات المجتمعية.' },
  en: { siteName: 'Rayan Radio', title: 'Radio Programs | Rayan FM 90.2', description: 'Explore Rayan FM 90.2 radio programs, presenters, broadcast schedules and topics, from poetry and heritage to culture and community conversations.', ogTitle: 'Explore Rayan FM 90.2 Programs', ogDescription: 'Discover Rayan FM radio programs, their presenters, broadcast schedules and topics, from folk heritage to community conversations.' },
};
const MAX_SHELL_BYTES = 2 * 1024 * 1024;
const CATEGORIES = { general: ['عام', 'General'], morning: ['صباحي', 'Morning'], interactive: ['تفاعلي', 'Interactive'], heritage: ['تراث', 'Heritage'], legal: ['قانوني', 'Legal'], lifestyle: ['منوعات', 'Lifestyle'] };
const COPY = {
  ar: { directory: 'برامج إذاعة الريّان', back: 'العودة إلى البرامج', host: 'يقدمه', category: 'الفئة', duration: 'المدة', frequency: 'التكرار', schedule: 'مواعيد البث', about: 'عن البرنامج', tags: 'وسوم البرنامج', episodes: 'حلقات البرنامج على YouTube', more: 'تفاصيل البرنامج', home: 'الرئيسية', empty: 'لا توجد برامج منشورة حالياً.' },
  en: { directory: 'Rayan FM radio programs', back: 'Back to programs', host: 'Hosted by', category: 'Category', duration: 'Duration', frequency: 'Frequency', schedule: 'Broadcast schedule', about: 'About the program', tags: 'Program hashtags', episodes: 'Program episodes on YouTube', more: 'Program details', home: 'Home', empty: 'No programs are currently published.' },
};

const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const translated = (value, key, locale) => String((locale === 'en' && value[`${key}En`]) || value[key] || '');
const pathFor = (slug, locale = 'ar') => `${locale === 'en' ? '/en' : ''}/programs/${slug ? `${encodeURIComponent(slug)}/` : ''}`;
const schemaJson = value => JSON.stringify(value).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
const timestamp = value => {
  if (value === undefined || value === null || value === '') return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.getTime() > 0 && date.getTime() <= Date.now() ? date.toISOString() : null;
};
const latest = values => values.map(timestamp).filter(Boolean).sort().at(-1);
const category = (program, locale) => translated(program, 'categoryLabel', locale) || CATEGORIES[program.category]?.[locale === 'en' ? 1 : 0] || String(program.category || '');

function image(program) {
  if (!program?.image) return PREVIEW;
  try {
    const url = new URL(program.image, SITE);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : PREVIEW;
  } catch { return PREVIEW; }
}

function publicHeaders(type = 'text/html; charset=utf-8', status = 200) {
  return new Headers({ 'Content-Type': type, 'Cache-Control': status === 200 ? 'public, max-age=0, must-revalidate' : 'no-store',
    'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin',
    'X-Robots-Tag': status === 200 ? ROBOTS : 'noindex, nofollow' });
}

function failure(request, status) {
  const headers = publicHeaders('text/html; charset=utf-8', status);
  if (status === 503) headers.set('Retry-After', '60');
  if (status === 405) headers.set('Allow', 'GET, HEAD');
  const title = status === 404 ? 'Program not found | البرنامج غير موجود' : status === 405 ? 'Method not allowed' : 'Programs temporarily unavailable | البرامج غير متاحة مؤقتاً';
  return new Response(request.method === 'HEAD' ? null : `<!doctype html><html lang="en"><head><link rel="icon" type="image/png" sizes="1254x1254" href="https://rayanfm.net/assets/logos/rayan-player.png?v=rayan-player"><meta charset="utf-8"><meta name="robots" content="noindex,nofollow"><title>${title}</title></head><body><main><h1>${title}</h1><a href="${SITE}/programs/">Rayan FM programs</a></main></body></html>`, { status, headers });
}

function redirect(request, path, removeLanguage = false) {
  const url = new URL(request.url);
  // Keep campaign/referral parameters without incorporating them in canonicals.
  if (removeLanguage) url.searchParams.delete('lang');
  return new Response(null, { status: 301, headers: { Location: `${SITE}${path}${url.search}`, 'Cache-Control': 'public, max-age=0, must-revalidate' } });
}

function facts(program, locale, includeCategory = true) {
  const copy = COPY[locale];
  const fields = [...(includeCategory ? [['category', category(program, locale)]] : []), ['duration', translated(program, 'duration', locale)], ['frequency', translated(program, 'frequency', locale)]].filter(([, value]) => value);
  return fields.length ? `<dl class="cms-program-facts">${fields.map(([key, value]) => `<div><dt>${copy[key]}</dt><dd>${escape(value)}</dd></div>`).join('')}</dl>` : '';
}

function tags(program, locale, limit = Infinity) {
  const values = locale === 'en' && program.tagsEn?.length ? program.tagsEn : program.tags;
  return Array.isArray(values) && values.length ? `<ul class="cms-program-tags">${values.slice(0, limit).map(tag => `<li><bdi>#${escape(String(tag).trim().replace(/\s+/g, '_'))}</bdi></li>`).join('')}</ul>` : '';
}

export function directoryHtml(data, locale, pageHeader = false) {
  const copy = COPY[locale];
  const page = data.page || {};
  const heading = pageHeader ? 'h1' : 'h2';
  const cardHeading = pageHeader ? 'h2' : 'h3';
  return `<div class="cms-programs cms-program-directory" dir="${locale === 'ar' ? 'rtl' : 'ltr'}"><header class="cms-program-header">${pageHeader ? '<span class="cms-program-eyebrow" dir="ltr">RAYAN FM · 90.2</span>' : ''}<div class="cms-program-heading"><span class="cms-program-mark" aria-hidden="true"></span><${heading} id="station-programs-title">${escape(translated(page, 'title', locale) || copy.directory)}</${heading}></div>${translated(page, 'description', locale) ? `<div class="cms-program-intro cms-markdown">${renderArticleMarkdown(translated(page, 'description', locale), { headingLevel: pageHeader ? 2 : 3 })}</div>` : ''}</header><ul class="cms-program-grid">${data.programs.map(program => {
    const title = translated(program, 'title', locale);
    const host = translated(program, 'host', locale);
    const schedule = translated(program, 'schedule', locale);
    return `<li><article class="cms-program-card"><a href="${pathFor(program.slug, locale)}"><img src="${escape(image(program))}" alt="${escape(title)}" loading="lazy" decoding="async" width="640" height="640"><div class="cms-program-card-copy"><span class="cms-program-category">${escape(category(program, locale))}</span><${cardHeading}>${escape(title)}</${cardHeading}><p class="cms-program-description">${escape(articleMarkdownPlainText(translated(program, 'description', locale)))}</p>${host ? `<p class="cms-program-host">${copy.host} ${escape(host)}</p>` : ''}${schedule ? `<p class="cms-program-schedule">${escape(schedule)}</p>` : ''}${facts(program, locale, false)}${tags(program, locale, 3)}<span class="cms-program-more"><span>${copy.more}</span><span aria-hidden="true">↗</span></span></div></a></article></li>`;
  }).join('')}</ul>${!data.programs.length ? `<p>${copy.empty}</p>` : ''}${translated(page, 'note', locale) ? `<div class="cms-program-note cms-markdown">${renderArticleMarkdown(translated(page, 'note', locale), { headingLevel: pageHeader ? 2 : 3 })}</div>` : ''}</div>`;
}

function detailHtml(program, locale) {
  const copy = COPY[locale];
  const title = translated(program, 'title', locale);
  const host = translated(program, 'host', locale);
  const schedule = translated(program, 'schedule', locale);
  const playlist = typeof program.playlistId === 'string' && /^[A-Za-z0-9_-]{10,150}$/.test(program.playlistId) ? program.playlistId : null;
  return `<section class="cms-programs cms-program-detail" dir="${locale === 'ar' ? 'rtl' : 'ltr'}"><a class="cms-program-back" href="${pathFor('', locale)}#station-programs">${copy.back}</a><div class="cms-program-layout"><aside class="cms-program-artwork"><img src="${escape(image(program))}" alt="${escape(title)}" width="800" height="800" fetchpriority="high" decoding="async">${facts(program, locale)}</aside><article><span class="cms-program-category">${escape(category(program, locale))}</span><h1>${escape(title)}</h1>${host ? `<p class="cms-program-intro">${copy.host} <strong>${escape(host)}</strong></p>` : ''}${schedule ? `<section class="cms-program-panel"><h2>${copy.schedule}</h2><p>${escape(schedule)}</p></section>` : ''}<section class="cms-program-panel"><h2>${copy.about}</h2><div class="cms-markdown">${renderArticleMarkdown(translated(program, 'description', locale), { headingLevel: 3 })}</div></section>${tags(program, locale)}${playlist ? `<p><a class="cms-program-back" href="https://www.youtube.com/playlist?list=${escape(playlist)}" target="_blank" rel="noopener noreferrer">${copy.episodes} ↗</a></p>` : ''}</article></div></section>`;
}

export const publicMarkdownStyles = `
.cms-markdown{white-space:normal;overflow-wrap:anywhere}
.cms-markdown p{white-space:normal;margin:0 0 1em}
.cms-markdown :is(h2,h3,h4,h5,h6){font-weight:800;line-height:1.5;margin:1.25em 0 .55em;color:#25397c}
.cms-markdown h2{font-size:1.4em}.cms-markdown h3{font-size:1.2em}.cms-markdown :is(h4,h5,h6){font-size:1.05em}
.cms-markdown :is(ul,ol){margin:1em 0;padding-inline-start:1.5em}.cms-markdown li{margin:.35em 0}
.cms-markdown blockquote{margin:1em 0;padding:12px 16px;border-inline-start:3px solid #f57e20;background:#f5f7fc}
.cms-markdown pre{direction:ltr;text-align:left;max-width:100%;overflow:auto;white-space:pre;padding:16px;background:#edf1fa;border:1px solid #dee5f3;border-radius:10px}
.cms-markdown code{padding:2px 5px;background:#edf1fa;border-radius:4px;font-size:.88em}.cms-markdown pre code{padding:0;background:transparent}
.cms-markdown hr{border:0;border-top:1px solid #dee5f3;margin:1.5em 0}
.cms-markdown a{color:#25397c;text-decoration:underline;text-underline-offset:3px;overflow-wrap:anywhere}
.cms-markdown a:focus-visible{outline:2px solid #f57e20;outline-offset:3px}
.cms-markdown>:first-child{margin-top:0}.cms-markdown>:last-child{margin-bottom:0}
`;

const STYLES = `
.cms-programs{padding:48px 24px;color:#25397c;max-width:1280px;margin:auto;line-height:1.8}
.cms-programs h1{font-size:clamp(30px,4vw,46px);font-weight:800;line-height:1.45;margin:0 0 16px}
.cms-programs h2{font-size:26px;font-weight:800;margin:0 0 16px}
.cms-program-intro{color:#4a5d82;white-space:pre-line;margin:16px 0 28px}
.cms-program-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:24px;list-style:none;margin:28px 0;padding:0}
.cms-program-grid>li{min-width:0}
.cms-program-card{height:100%;overflow:hidden;border:1px solid #dee5f3;border-radius:18px;background:#fff}
.cms-program-card>a{display:block;height:100%;color:inherit;text-decoration:none}
.cms-program-card img{display:block;width:100%;aspect-ratio:4/3;object-fit:contain;background:#edf1fa}
.cms-program-card-copy{padding:24px}
.cms-program-card h3{font-size:22px;font-weight:800;margin:12px 0}
.cms-program-card p,.cms-program-panel p{white-space:pre-line;overflow-wrap:anywhere;color:#4a5d82;margin:12px 0}
.cms-program-category{display:inline-flex;background:#fff0e4;color:#a8480d;padding:5px 12px;border-radius:8px;font-size:13px}
.cms-program-more,.cms-program-back{display:inline-flex;align-items:center;min-height:44px;font-weight:700;color:#25397c}
.cms-program-back{margin-bottom:24px;text-decoration:underline;text-underline-offset:5px}
.cms-program-layout{display:grid;grid-template-columns:minmax(0,.85fr) minmax(0,1.5fr);gap:48px}
.cms-program-artwork{overflow:hidden;align-self:start;border:1px solid #dee5f3;border-radius:20px;background:#fff}
.cms-program-artwork>img{display:block;width:100%;aspect-ratio:1;object-fit:contain}
.cms-program-facts{padding:16px 0;margin:0}
.cms-program-artwork .cms-program-facts{padding:24px}
.cms-program-facts>div{display:flex;justify-content:space-between;gap:16px;margin:8px 0}
.cms-program-facts dt{font-size:13px;color:#4a5d82}
.cms-program-facts dd{font-size:14px;font-weight:600;margin:0}
.cms-program-panel{padding:24px;background:#fff;border:1px solid #dee5f3;border-radius:16px;margin:24px 0}
.cms-program-panel h2{font-size:20px}
.cms-program-panel>.cms-markdown{color:#4a5d82;line-height:2}
.cms-program-tags{display:flex;flex-wrap:wrap;gap:8px;list-style:none;margin:20px 0;padding:0}
.cms-program-tags li{padding:6px 10px;border:1px solid #dee5f3;border-radius:8px;background:#fff;font-size:12px;overflow-wrap:anywhere}
.cms-programs a:focus-visible{outline:2px solid #f57e20;outline-offset:4px}
.cms-program-directory{padding:0 24px}
.cms-program-eyebrow{display:inline-flex;margin-bottom:14px;color:#a8480d;font:700 12px/1.5 "Inter",sans-serif;letter-spacing:.12em}
.cms-program-heading{display:flex;align-items:center;gap:12px}
.cms-program-mark{width:4px;height:32px;flex-shrink:0;border-radius:3px;background:#f57e20}
.cms-program-directory h1{font-size:clamp(30px,4vw,42px);font-weight:800;line-height:1.35;margin:0}
.cms-program-directory .cms-program-heading h2{font-size:clamp(24px,3vw,32px);font-weight:800;line-height:1.5;margin:0}
.cms-program-directory .cms-program-intro{max-width:75ch;margin:16px 0 32px;font-size:16px;line-height:1.8}
.cms-program-directory .cms-program-grid{margin:0}
.cms-program-directory .cms-program-card{border-radius:20px;box-shadow:0 4px 18px rgb(37 57 124 / 5%);transition:transform 180ms ease,border-color 180ms ease,box-shadow 180ms ease}
.cms-program-directory .cms-program-card:hover{border-color:#bac9e5;box-shadow:0 12px 28px rgb(37 57 124 / 12%);transform:translateY(-3px)}
.cms-program-directory .cms-program-card:focus-within{outline:2px solid #f57e20;outline-offset:4px}
.cms-program-directory .cms-program-card>a{display:flex;flex-direction:column}
.cms-program-directory .cms-program-card img{height:auto;aspect-ratio:1;border-bottom:1px solid #edf1fa}
.cms-program-directory .cms-program-card-copy{display:flex;flex:1;flex-direction:column;padding:24px}
.cms-program-directory .cms-program-category{align-self:flex-start;max-width:100%;margin-bottom:12px;padding:5px 10px;border-radius:7px;font-size:12px;font-weight:600;line-height:1.6;overflow-wrap:anywhere}
.cms-program-directory .cms-program-card :is(h2,h3){font-size:22px;font-weight:800;line-height:1.45;margin:0 0 12px;overflow-wrap:anywhere}
.cms-program-directory .cms-program-description{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:3;overflow:hidden;margin:0 0 14px;font-size:14px;line-height:1.8}
.cms-program-directory .cms-program-host{margin:0 0 12px;color:#25397c;font-size:13px;line-height:1.7}
.cms-program-directory .cms-program-schedule{margin:0 0 16px;padding:12px 14px;border-radius:10px;background:#f5f7fc;font-size:13px;line-height:1.8}
.cms-program-directory .cms-program-facts{display:flex;flex-wrap:wrap;gap:12px 24px;margin:0 0 18px;padding:14px 0;border-block:1px solid #edf1fa}
.cms-program-directory .cms-program-facts>div{display:grid;gap:3px;min-width:0;margin:0}
.cms-program-directory .cms-program-facts dt{color:#4a5d82;font-size:11px;line-height:1.6}
.cms-program-directory .cms-program-facts dd{color:#25397c;font-size:12px;font-weight:600;line-height:1.7;overflow-wrap:anywhere}
.cms-program-directory .cms-program-tags{gap:6px;margin:0 0 20px}
.cms-program-directory .cms-program-tags li{max-width:100%;padding:4px 8px;border:0;border-radius:6px;background:#f5f7fc;color:#4a5d82;font-size:11px;line-height:1.8}
.cms-program-directory .cms-program-more{display:flex;justify-content:space-between;gap:12px;margin-top:auto;padding-top:16px;border-top:1px solid #edf1fa;font-size:13px;font-weight:700}
.cms-program-directory .cms-program-more>span:last-child{color:#a8480d;flex-shrink:0}
.cms-program-note{margin:20px 0 0;color:#4a5d82;font-size:13px;line-height:1.9;white-space:pre-line}
@media(max-width:1023px){.cms-program-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.cms-program-layout{gap:28px}}
@media(max-width:639px){.cms-programs{padding:32px 20px}.cms-program-directory{padding:0 20px}.cms-program-grid,.cms-program-layout{grid-template-columns:minmax(0,1fr)}.cms-program-directory .cms-program-grid{gap:20px}.cms-program-directory .cms-program-card-copy{padding:20px}}
@media(prefers-reduced-motion:reduce){.cms-program-directory .cms-program-card{transition:none}.cms-program-directory .cms-program-card:hover{transform:none}}
${publicMarkdownStyles}
`;

export const directoryStyles = STYLES;

function metadata(data, program, locale) {
  const copy = COPY[locale];
  const page = data.page || {};
  const name = program ? translated(program, 'title', locale) : translated(page, 'title', locale) || copy.directory;
  const title = program ? `${name} | ${SEO[locale].siteName} FM 90.2` : SEO[locale].title;
  const description = program ? articleMarkdownPlainText(translated(program, 'seoDescription', locale) || translated(program, 'description', locale)) || title : SEO[locale].description;
  const ogTitle = program ? title : SEO[locale].ogTitle;
  const ogDescription = program ? description : SEO[locale].ogDescription;
  const canonical = SITE + pathFor(program?.slug || '', locale);
  const artwork = image(program);
  const alternates = [['ar', SITE + pathFor(program?.slug || '')], ['en', SITE + pathFor(program?.slug || '', 'en')], ['x-default', SITE + pathFor(program?.slug || '')]];
  const station = { '@type': 'RadioStation', '@id': `${SITE}/#station`, name: SEO[locale].siteName, alternateName: ['Rayan FM', 'Rayan Radio', 'إذاعة الريان'], url: `${SITE}/`, logo: `${SITE}/assets/logos/rayan-logo.png`, sameAs: SOCIAL };
  const graph = [station, { '@type': 'WebPage', '@id': `${canonical}#webpage`, url: canonical, name: title, description, inLanguage: locale, isPartOf: { '@id': `${SITE}/#website` }, ...(timestamp(program?.updatedAt || data.updatedAt || page.updatedAt) ? { dateModified: timestamp(program?.updatedAt || data.updatedAt || page.updatedAt) } : {}) }];
  if (program) graph.push({ '@type': 'RadioSeries', '@id': `${canonical}#program`, url: canonical, name, description: articleMarkdownPlainText(translated(program, 'description', locale)), inLanguage: 'ar', image: artwork, publisher: { '@id': station['@id'] }, productionCompany: { '@id': station['@id'] }, mainEntityOfPage: { '@id': `${canonical}#webpage` }, keywords: locale === 'en' && program.tagsEn?.length ? program.tagsEn : program.tags, ...(translated(program, 'host', locale) ? { actor: { '@type': 'Person', name: translated(program, 'host', locale) } } : {}), ...(category(program, locale) ? { genre: category(program, locale) } : {}), ...(timestamp(program.updatedAt) ? { dateModified: timestamp(program.updatedAt) } : {}) });
  else graph.push({ '@type': 'ItemList', '@id': `${canonical}#programs`, name, numberOfItems: data.programs.length, itemListElement: data.programs.map((entry, index) => ({ '@type': 'ListItem', position: index + 1, url: SITE + pathFor(entry.slug, locale), name: translated(entry, 'title', locale), image: image(entry) })) });
  const crumbs = [{ name: copy.home, item: `${SITE}${locale === 'en' ? '/en' : ''}/` }, { name: copy.directory, item: SITE + pathFor('', locale) }, ...(program ? [{ name, item: canonical }] : [])];
  graph.push({ '@type': 'BreadcrumbList', '@id': `${canonical}#breadcrumbs`, itemListElement: crumbs.map((entry, index) => ({ '@type': 'ListItem', position: index + 1, ...entry })) });
  const imageAlt = program ? name : locale === 'ar' ? 'شعار إذاعة الريّان 90.2' : 'Rayan FM 90.2 logo';
  const feed = `<link data-seo-prerender rel="alternate" type="application/rss+xml" title="Rayan FM Programs and Careers" href="${escape(CONTENT_FEEDS[locale])}">`;
  const metas = [['name', 'description', description], ['name', 'robots', ROBOTS], ['property', 'og:title', ogTitle], ['property', 'og:description', ogDescription], ['property', 'og:url', canonical], ['property', 'og:image', artwork], ['property', 'og:image:alt', imageAlt], ['property', 'og:type', 'website'], ['property', 'og:site_name', 'Rayan FM'], ['property', 'og:locale', locale === 'ar' ? 'ar_SY' : 'en_US'], ['property', 'og:locale:alternate', locale === 'ar' ? 'en_US' : 'ar_SY'], ['name', 'twitter:card', 'summary_large_image'], ['name', 'twitter:title', ogTitle], ['name', 'twitter:description', ogDescription], ['name', 'twitter:image', artwork], ['name', 'twitter:image:alt', imageAlt]];
  if (!program) metas.push(['property', 'og:image:width', '1200'], ['property', 'og:image:height', '630']);
  const preload = program ? artwork : "/images/background/backgroundMic.webp";
  const initial = `<script type="application/json" id="rayan-initial-programs" data-seo-prerender>${schemaJson(data)}</script>`;
  return `<link data-seo-prerender rel="preload" as="image" href="${escape(preload)}" fetchpriority="high">${initial}<title data-seo-prerender>${escape(title)}</title>${metas.map(([attribute, key, value]) => `<meta data-seo-prerender ${attribute}="${key}" content="${escape(value)}">`).join('')}<link data-seo-prerender rel="canonical" href="${escape(canonical)}">${alternates.map(([lang, href]) => `<link data-seo-prerender rel="alternate" hreflang="${lang}" href="${escape(href)}">`).join('')}<script data-seo-prerender data-seo-schema type="application/ld+json">${schemaJson({ '@context': 'https://schema.org', '@graph': graph })}</script>${feed}<style data-seo-prerender>${STYLES}</style>`;
}

function sitemap(data, programsOnly) {
  const entries = [];
  if (!programsOnly) {
    for (const route of CORE_INDEXABLE_PATHS) {
      const path = route === '/' ? '/' : route + '/';
      const alternate = `/en${path}`;
      const modified = path === '/programs/' ? latest([data.updatedAt, data.page?.updatedAt, ...data.programs.map(program => program.updatedAt)]) : ['/about/', '/about/chairman-message/'].includes(path) ? data.aboutUpdatedAt : path === '/careers/' ? timestamp(data.careersUpdatedAt) : path === '/team/' ? data.staffUpdatedAt : null;
      if (route === '/about/chairman-message' && !data.chairmanPublished) continue;
      const portrait = route === '/about/chairman-message' ? data.chairmanImage : undefined;
      entries.push({ path, alternate, locale: 'ar', modified, image: portrait }, { path: alternate, alternate: path, locale: 'en', modified, image: portrait });
    }
    entries.push({ path: '/news/', alternate: '/news/?lang=en', locale: 'ar' }, { path: '/news/?lang=en', alternate: '/news/', locale: 'en' });
  }
  for (const program of data.programs) {
    const ar = pathFor(program.slug), en = pathFor(program.slug, 'en'), modified = timestamp(program.updatedAt);
    entries.push({ path: ar, alternate: en, locale: 'ar', modified, image: image(program) }, { path: en, alternate: ar, locale: 'en', modified, image: image(program) });
  }
  if (!programsOnly) for (const opportunity of data.opportunities || []) {
    const path = `/careers/${encodeURIComponent(opportunity.slug)}/`, alternate = `/en${path}`;
    const modified = timestamp(opportunity.updated_at);
    entries.push({ path, alternate, locale: 'ar', modified }, { path: alternate, alternate: path, locale: 'en', modified });
  }
  if (!programsOnly) for (const member of data.members || []) {
    const path = staffProfilePath(member), alternate = staffProfilePath(member, 'en'), modified = timestamp(member.updatedAt), picture = staffProfileImage(member);
    entries.push({ path, alternate, locale: 'ar', modified, image: picture }, { path: alternate, alternate: path, locale: 'en', modified, image: picture });
  }
  return `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">${entries.map(entry => `<url><loc>${escape(SITE + entry.path)}</loc>${entry.modified ? `<lastmod>${entry.modified}</lastmod>` : ''}${entry.alternate ? `<xhtml:link rel="alternate" hreflang="${entry.locale}" href="${escape(SITE + entry.path)}"/><xhtml:link rel="alternate" hreflang="${entry.locale === 'ar' ? 'en' : 'ar'}" href="${escape(SITE + entry.alternate)}"/><xhtml:link rel="alternate" hreflang="x-default" href="${escape(SITE + (entry.locale === 'ar' ? entry.path : entry.alternate))}"/>` : ''}${entry.image ? `<image:image><image:loc>${escape(entry.image)}</image:loc></image:image>` : ''}</url>`).join('')}</urlset>`;
}

async function shell(request, locale, fetcher) {
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (request.signal.aborted) abort();
  request.signal.addEventListener('abort', abort, { once: true });
  let timer, reader, response, stop;
  const cancel = () => { if (reader) void reader.cancel().catch(() => {}); };
  const interrupted = new Promise((_, reject) => {
    stop = () => { cancel(); reject(new Error('program_shell_interrupted')); };
    controller.signal.addEventListener('abort', stop, { once: true });
    if (controller.signal.aborted) stop();
  });
  try {
    timer = setTimeout(abort, 8000);
    return await Promise.race([
      (async () => {
        // A same-zone Route fetch reaches the static DNS origin, avoiding this Worker.
        // Never forward visitor cookies, authorization, path, or query to that origin.
        response = await fetcher(new Request(SITE + pathFor('', locale), { method: 'GET', headers: { Accept: 'text/html' }, credentials: 'omit', redirect: 'manual', signal: controller.signal }));
        if (controller.signal.aborted || response.status !== 200 || response.redirected || !/^text\/html\b/i.test(response.headers.get('Content-Type') || '') || !response.body || Number(response.headers.get('Content-Length')) > MAX_SHELL_BYTES) throw new Error('program_shell_unavailable');
        reader = response.body.getReader();
        const decoder = new TextDecoder();
        let bytes = 0, html = '';
        while (true) {
          const { value, done } = await reader.read();
          if (controller.signal.aborted) throw new Error('program_shell_interrupted');
          if (done) break;
          bytes += value.byteLength;
          if (bytes > MAX_SHELL_BYTES) throw new Error('program_shell_too_large');
          html += decoder.decode(value, { stream: true });
        }
        return { html: html + decoder.decode(), headers: response.headers };
      })(),
      interrupted,
    ]);
  } finally {
    clearTimeout(timer);
    controller.abort();
    cancel();
    if (!reader && response?.body) void response.body.cancel().catch(() => {});
    request.signal.removeEventListener('abort', abort);
    controller.signal.removeEventListener('abort', stop);
  }
}

/** Own program routes, sitemaps, and the published program snapshot. */
async function renderProgramsPublicContent(request, _env, programsStore, { fetcher = globalThis.fetch, HTMLRewriterClass = globalThis.HTMLRewriter, contentStore, hrStore } = {}) {
  const url = new URL(request.url);
  if (!['rayanfm.net', 'www.rayanfm.net'].includes(url.hostname)) return failure(request, 404);
  if (!['GET', 'HEAD'].includes(request.method)) return failure(request, 405);
  const isSitemap = ['/sitemap.xml', '/programs-sitemap.xml'].includes(url.pathname);
  const isSnapshot = url.pathname === '/programs-snapshot.json';
  const match = url.pathname.match(/^(\/en)?\/programs(?:\/([^/]+))?\/?$/);
  if (!isSitemap && !isSnapshot && !match) return failure(request, 404);
  const queryLanguage = isSitemap || isSnapshot ? null : url.searchParams.get('lang');
  const legacyLanguage = queryLanguage === 'ar' || queryLanguage === 'en';
  const locale = legacyLanguage ? queryLanguage : match?.[1] ? 'en' : 'ar';
  try {
    const source = await programsStore.data({ publicOnly: true, origin: SITE });
    // A broken source must be a temporary failure, never an empty successful sitemap.
    if (!source || !Array.isArray(source.programs) || !source.page || typeof source.page !== 'object') throw new Error('programs_unavailable');
    const data = { ...source, programs: source.programs.filter(program => program.isActive === true && typeof program.slug === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(program.slug)) };
    if (data.programs.length !== source.programs.length) throw new Error('invalid_public_programs');
    if (isSnapshot) {
      if (url.hostname !== 'rayanfm.net') return redirect(request, url.pathname);
      const headers = publicHeaders('application/json; charset=utf-8');
      headers.set('X-Robots-Tag', 'noindex, nofollow');
      return new Response(request.method === 'HEAD' ? null : JSON.stringify(data), { headers });
    }
    if (isSitemap) {
      if (url.hostname !== 'rayanfm.net') return redirect(request, url.pathname);
      if (url.pathname === '/sitemap.xml') {
        const [staff, chairman] = await Promise.all([contentStore.publicData(SITE), contentStore.publicChairman(SITE)]);
        if (!staff?.metadata || !Array.isArray(staff.members) || chairman !== null && typeof chairman !== 'object') throw new Error('public_content_unavailable');
        data.members = staff.members.filter(member => member?.active !== false && member?.deleted !== true);
        if (data.members.some(member => !member || typeof member.id !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(member.id))) throw new Error('invalid_public_staff');
        data.aboutUpdatedAt = timestamp(chairman?.updated_at);
        data.chairmanPublished = Boolean(chairman);
        data.chairmanImage = staffProfileImage({ image: chairman?.photo_url });
        data.staffUpdatedAt = latest([staff.metadata.lastUpdated, ...data.members.map(member => member.updatedAt)]);
        data.opportunities = hrStore ? await hrStore.publicList() : [];
        data.careersUpdatedAt = hrStore ? await hrStore.publicUpdatedAt() : null;
      }
      return new Response(request.method === 'HEAD' ? null : sitemap(data, url.pathname === '/programs-sitemap.xml'), { headers: publicHeaders('application/xml; charset=utf-8') });
    }
    const identifier = match[2];
    const program = identifier ? data.programs.find(entry => entry.slug === identifier) || data.programs.find(entry => String(entry.id) === identifier) : null;
    if (identifier && !program) return failure(request, 404);
    const canonicalPath = pathFor(program?.slug || '', locale);
    if (legacyLanguage || url.hostname !== 'rayanfm.net' || url.pathname !== canonicalPath) return redirect(request, canonicalPath, legacyLanguage);
    if (!HTMLRewriterClass) throw new Error('html_rewriter_unavailable');
    const origin = await shell(request, locale, fetcher);
    let mains = 0, directories = 0, heads = 0, modules = 0, hasPageHero = false;
    const remove = { element(element) { element.remove(); } };
    const rewriter = new HTMLRewriterClass()
      .on('html', { element(element) { element.setAttribute('lang', locale); element.setAttribute('dir', locale === 'ar' ? 'rtl' : 'ltr'); } })
      .on('head > [data-seo-prerender], head title, head meta[name="description"], head meta[name="robots"], head meta[name="googlebot"], head meta[property^="og:"], head meta[name^="twitter:"], head link[rel="canonical"], head link[rel="alternate"][hreflang], head script[type="application/ld+json"]', remove)
      .on('head', { element(element) { heads++; element.append(metadata(data, program, locale), { html: true }); } })
      .on('script[type="module"][src]', { element() { modules++; } })
      .on('main', { element(element) { mains++; if (program) element.setInnerContent(detailHtml(program, locale), { html: true }); } })
      .on('section#programs[aria-labelledby="programs-title"], #youtube-catalog', remove)
      .on('#programs-hero', { element() { hasPageHero = true; } })
      .on('#station-programs', { element(element) { directories++; if (!program) element.setInnerContent(directoryHtml(data, locale, !hasPageHero), { html: true }); } });
    const transformed = await rewriter.transform(new Response(origin.html, { headers: { 'Content-Type': 'text/html; charset=utf-8' } })).text();
    if (mains !== 1 || heads !== 1 || modules < 1 || (!program && directories !== 1)) throw new Error('invalid_program_shell');
    const headers = publicHeaders();
    // Retain an origin CSP if configured, while replacing its stale indexing headers.
    for (const name of ['Content-Security-Policy', 'Content-Security-Policy-Report-Only', 'Permissions-Policy']) if (origin.headers.has(name)) headers.set(name, origin.headers.get(name));
    return new Response(request.method === 'HEAD' ? null : transformed, { headers });
  } catch {
    return failure(request, 503);
  }
}

export async function renderProgramsPublic(request, env, store, options) {
  return withPublicBreakingNews(request, env, await renderProgramsPublicContent(request, env, store, options));
}
