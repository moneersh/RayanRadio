import { HrStore } from './store.mjs';
import { richText, escape } from './validation.mjs';
import { publicSettings } from './api.mjs';
import { renderPageNavigation, PAGE_NAVIGATION_STYLES } from '../../../shared/page-navigation.mjs';
import { CONTENT_FEEDS } from '../../../shared/content-discovery.mjs';
import { withPublicBreakingNews } from '../breaking-news-public.mjs';
const SITE = 'https://rayanfm.net';
const PREVIEW = SITE + '/assets/logos/rayan-preview.png';
const SOCIAL = ['https://www.facebook.com/RayanFMRadio', 'https://www.youtube.com/@RayanFMRadio', 'https://www.instagram.com/rayanfm.90.2/', 'https://profile.google/@rayanfm.90.2', 'https://x.com/RayanFMRadio', 'https://www.tiktok.com/@rayanfmradio', 'https://whatsapp.com/channel/0029Vb8MaOv9xVJWrdfgYd2l', 'https://www.linkedin.com/company/rayanfm/posts/', 'https://t.me/RayanFM902'];
const COPY = {
    ar: { site: 'إذاعة الریّان', title: 'فرص العمل والتطوع', intro: 'اكتشف فرص العمل والتطوع والتدريب والعمل الحر في إذاعة الريان، وتعرّف إلى متطلبات الفرص المتاحة وكيفية التقديم.', empty: 'لا توجد فرص مفتوحة حالياً. تابع هذه الصفحة للاطلاع على الفرص الجديدة.', details: 'تفاصيل الفرصة', apply: 'قدّم طلبك', back: 'العودة إلى الفرص', responsibilities: 'المسؤوليات', qualifications: 'المؤهلات', deadline: 'آخر موعد للتقديم', vacancies: 'عدد الشواغر', closed: 'التقديم مغلق لهذه الفرصة.', form: 'تقديم طلب', formInfo: 'تُحمّل استمارة التقديم الآمنة هنا. يلزم JavaScript والتحقق من مكافحة الرسائل المزعجة لإرسال الطلب. لا تُحمّل مستنداتك قبل ظهور إشعار الخصوصية والموافقة عليه.', success: 'شكراً لاهتمامك بالانضمام إلى فريقنا', successInfo: 'إذا أرسلت طلبك بنجاح، فاحتفظ برقم الطلب الذي ظهر بعد الإرسال. تُرسل رسالة تأكيد إلى عنوان بريدك عند اكتمال تسليمها.' },
    en: { site: 'Rayan Radio', title: 'Careers & Opportunities', intro: 'Explore employment, volunteering, internships and freelance opportunities at Rayan FM, with current requirements and application details.', empty: 'There are no open opportunities right now. Visit this page again for new opportunities.', details: 'Opportunity details', apply: 'Apply now', back: 'Back to opportunities', responsibilities: 'Responsibilities', qualifications: 'Qualifications', deadline: 'Application deadline', vacancies: 'Vacancies', closed: 'Applications for this opportunity are closed.', form: 'Application', formInfo: 'The secure application form loads here. JavaScript and anti-spam verification are required to submit. Review the recruitment privacy notice before uploading documents.', success: 'Thank you for your interest in joining our team', successInfo: 'If your application was submitted successfully, keep the reference shown after submission. A confirmation will be sent to your email when delivery completes.' },
};
const text = (item, key, locale) => String(locale === 'ar' ? item[`${key}_ar`] || item[key] || '' : item[key] || item[`${key}_ar`] || '');
const pathFor = (slug = '', locale = 'ar') => `${locale === 'en' ? '/en' : ''}/careers/${slug ? `${encodeURIComponent(slug)}/` : ''}`;
const plain = value => String(value).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
const json = value => JSON.stringify(value).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
const open = (item, now) => item.status === 'published' && (!item.application_deadline || Date.parse(item.application_deadline) > now);
const modified = value => typeof value === 'string' && Number.isFinite(Date.parse(value)) && Date.parse(value) <= Date.now() ? new Date(value).toISOString() : null;
const style = `${PAGE_NAVIGATION_STYLES}
.hr-public{background:#f5f7fc;color:#25397c;min-height:65vh;line-height:1.85;padding-bottom:64px}.hr-public *{box-sizing:border-box}.hr-public .hr-container{width:min(1200px,100%);margin-inline:auto;padding-inline:24px}.hr-public .hr-hero{padding-block:64px 56px;color:#fff;background-color:#25397c;background-image:linear-gradient(110deg,rgb(15 29 71 / 95%),rgb(37 57 124 / 87%),rgb(26 77 159 / 72%)),url('/images/background/backgroundMic.webp');background-size:cover;background-position:center}.hr-public[dir="rtl"] .hr-hero{background-image:linear-gradient(250deg,rgb(15 29 71 / 95%),rgb(37 57 124 / 87%),rgb(26 77 159 / 72%)),url('/images/background/backgroundMic.webp')}.hr-public .hr-eyebrow{display:flex;align-items:center;gap:10px;color:#ffb47b;font-size:12px;font-weight:600;letter-spacing:.1em;margin-bottom:20px}.hr-public .hr-eyebrow::before{content:'';width:24px;height:3px;flex-shrink:0;background:#f57e20;border-radius:2px}.hr-public[dir="rtl"] .hr-eyebrow{letter-spacing:0}.hr-public h1{font-size:clamp(34px,4.5vw,56px);font-weight:800;line-height:1.4;margin:0 0 20px;max-width:900px;overflow-wrap:anywhere}.hr-public h2{font-size:clamp(24px,2.5vw,30px);font-weight:800;line-height:1.5;margin:0 0 20px}.hr-public h3{font-size:21px;font-weight:700;line-height:1.5;margin:12px 0}.hr-public .hr-intro{font-size:17px;line-height:1.95;color:#e0e8f7;max-width:800px;margin:12px 0 0;white-space:pre-line}.hr-public .hr-body{padding-top:56px}.hr-public p{margin:0 0 16px;white-space:pre-line}.hr-public ul,.hr-public ol{padding-inline-start:24px;list-style:revert}.hr-public li{margin:8px 0}.hr-public a{color:#25397c;text-decoration:underline;text-underline-offset:5px}.hr-public .hr-back{display:flex;width:fit-content;min-height:44px;align-items:center;margin-bottom:20px;color:#e0e8f7;font-size:14px;font-weight:600}.hr-public .hr-back:hover{color:#ffb47b}.hr-public .hr-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:24px;margin:24px 0;list-style:none;padding:0}.hr-public .hr-card,.hr-public .hr-panel{border:1px solid #dee5f3;border-radius:20px;background:#fff;padding:32px;box-shadow:0 8px 28px rgb(37 57 124 / 4%);min-width:0}.hr-public .hr-card{display:flex;flex-direction:column;gap:12px;margin:0}.hr-public .hr-card h2{font-size:24px;margin:8px 0}.hr-public .hr-card h2 a{text-decoration:none}.hr-public .hr-card h2 a:hover{text-decoration:underline}.hr-public .hr-card p{color:#4a5d82;margin:0}.hr-public .hr-labels{display:flex;gap:8px;flex-wrap:wrap;font-size:13px}.hr-public .hr-labels span{background:#edf1fa;border-radius:8px;padding:4px 10px}.hr-public .hr-hero .hr-labels span{background:rgb(255 255 255 / 10%);color:#eef2fc;border:1px solid rgb(255 255 255 / 22%)}.hr-public .hr-link,.hr-public .hr-cta{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:48px;padding:12px 20px;border-radius:12px;border:1px solid #c5cfe1;color:#25397c;background:#fff;font-weight:700;font-size:14px;text-decoration:none;transition:background 180ms ease,border-color 180ms ease}.hr-public .hr-link:hover{background:#edf1fa;border-color:#25397c}.hr-public .hr-cta,.hr-public .hr-primary{color:#172656;background:#f57e20;border-color:transparent}.hr-public .hr-cta:hover,.hr-public .hr-primary:hover{background:#ffa356;border-color:transparent}.hr-public .hr-card-footer{margin-top:auto;padding-top:20px;border-top:1px solid #edf1fa}.hr-public .hr-state{padding:48px 32px;text-align:center}.hr-public .hr-state::before,.hr-public .hr-section>h2::before{content:'';display:block;width:32px;height:4px;border-radius:3px;background:#f57e20;margin:0 auto 20px}.hr-public .hr-state p{color:#4a5d82;margin:12px auto 24px;max-width:680px}.hr-public .hr-detail-grid{display:grid;grid-template-columns:minmax(0,2fr) minmax(260px,1fr);gap:32px;align-items:start}.hr-public .hr-section{margin-bottom:28px}.hr-public .hr-section>h2::before{margin:0 0 16px}.hr-public .hr-rich{overflow-wrap:anywhere;color:#4a5d82}.hr-public .hr-rich h2,.hr-public .hr-rich h3{color:#25397c}.hr-public .hr-rich a{word-break:break-word}.hr-public .hr-facts{margin:0}.hr-public .hr-facts>div{padding:12px 0;border-bottom:1px solid #edf1fa}.hr-public .hr-facts>div:first-child{padding-top:0}.hr-public .hr-facts dt{font-size:13px;color:#4a5d82}.hr-public .hr-facts dd{margin:4px 0;font-weight:700;white-space:pre-line;overflow-wrap:anywhere}.hr-public .hr-facts+.hr-cta{margin-top:24px}.hr-public .hr-notice{background:#fff5e9;border:1px solid #f3d2af;border-radius:12px;padding:20px;color:#784315;margin:24px 0}.hr-public .hr-private{max-width:850px}.hr-public .hr-success-icon{display:grid;place-items:center;width:72px;height:72px;border-radius:50%;background:#e9f5ef;color:#137947;font-size:36px;margin:0 auto 24px}.hr-public a:focus-visible{outline:3px solid #f57e20;outline-offset:4px}@media(max-width:1000px){.hr-public .hr-detail-grid{grid-template-columns:minmax(0,1.5fr) minmax(240px,1fr);gap:24px}}@media(max-width:767px){.hr-public{padding-bottom:40px}.hr-public .hr-hero{padding-block:44px 40px}.hr-public .hr-container{padding-inline:20px}.hr-public .hr-body{padding-top:40px}.hr-public .hr-grid,.hr-public .hr-detail-grid{grid-template-columns:minmax(0,1fr)}.hr-public .hr-card,.hr-public .hr-panel{padding:24px;border-radius:16px}.hr-public .hr-state{padding:32px 24px}.hr-public .hr-intro{font-size:16px}}@media(prefers-reduced-motion:reduce){.hr-public *{transition:none!important}}`;
function body(items, item, locale, mode, now, accepting) {
    const copy = COPY[locale];
    const direction = locale === 'ar' ? 'rtl' : 'ltr';
    const hero = (heading, intro = '', back = '', labels = '') => `<header class="hr-hero"><div class="hr-container">${back}<span class="hr-eyebrow"><bdi dir="ltr">RAYAN FM · 90.2</bdi></span><h1>${escape(heading)}</h1>${intro ? `<p class="hr-intro">${escape(intro)}</p>` : ''}${labels}</div></header>`;
    if (mode === 'success')
        return `<section class="hr-public" dir="${direction}">${hero(copy.success)}<div class="hr-container hr-body hr-private"><section class="hr-panel hr-state"><div class="hr-success-icon" aria-hidden="true">✓</div><p>${copy.successInfo}</p><a class="hr-link hr-primary" href="${pathFor('', locale)}">${copy.back}</a></section></div></section>`;
    if (mode === 'apply')
        return `<section class="hr-public" dir="${direction}">${hero(copy.form, text(item, 'title', locale), `<a class="hr-back" href="${pathFor(item.slug, locale)}">${copy.details}</a>`)}<div class="hr-container hr-body hr-private"><section class="hr-panel hr-state"><p>${open(item, now) && accepting ? copy.formInfo : copy.closed}</p></section></div></section>`;
    if (item)
        return `<article class="hr-public" dir="${direction}">${hero(text(item, 'title', locale), '', `<a class="hr-back" href="${pathFor('', locale)}">${copy.back}</a>`, `<div class="hr-labels">${[item.department, item.opportunity_type, item.employment_type, item.work_arrangement, text(item, 'location', locale)].filter(Boolean).map(value => `<span>${escape(value)}</span>`).join('')}</div>`)}<div class="hr-container hr-body hr-detail-grid"><div><section class="hr-panel hr-section hr-rich">${richText(text(item, 'description', locale))}</section>${['responsibilities', 'qualifications'].map(key => text(item, key, locale) ? `<section class="hr-panel hr-section hr-rich"><h2>${copy[key]}</h2>${richText(text(item, key, locale))}</section>` : '').join('')}</div><aside class="hr-panel"><dl class="hr-facts"><div><dt>${copy.vacancies}</dt><dd>${Number(item.vacancies) || 1}</dd></div>${item.application_deadline ? `<div><dt>${copy.deadline}</dt><dd><time datetime="${escape(item.application_deadline)}">${escape(item.application_deadline)}</time></dd></div>` : ''}</dl>${open(item, now) && accepting ? `<a class="hr-cta" rel="nofollow" href="${pathFor(item.slug, locale)}apply/">${copy.apply}</a>` : `<p class="hr-notice">${copy.closed}</p>`}</aside></div></article>`;
    return `<section class="hr-public" dir="${direction}">${hero(copy.title, copy.intro)}<div class="hr-container hr-body">${items.length ? `<ul class="hr-grid">${items.map(entry => `<li class="hr-card"><h2><a href="${pathFor(entry.slug, locale)}">${escape(text(entry, 'title', locale))}</a></h2><div class="hr-labels">${[entry.department, entry.opportunity_type, text(entry, 'location', locale)].filter(Boolean).map(value => `<span>${escape(value)}</span>`).join('')}</div><p>${escape(plain(text(entry, 'description', locale)).slice(0, 250))}</p><div class="hr-card-footer"><a class="hr-link" href="${pathFor(entry.slug, locale)}">${copy.details} <span aria-hidden="true">↗</span></a></div></li>`).join('')}</ul>` : `<section class="hr-panel hr-state"><p>${copy.empty}</p></section>`}</div></section>${renderPageNavigation('policies', locale)}`;
}
function head(items, item, locale, mode, canonical, now) {
    const copy = COPY[locale], privatePage = ['apply', 'success'].includes(mode), indexable = !privatePage && (!item || open(item, now));
    const feed = privatePage ? '' : `<link data-seo-prerender rel="alternate" type="application/rss+xml" title="Rayan FM Programs and Careers" href="${escape(CONTENT_FEEDS[locale])}">`;
    const title = `${privatePage ? copy.form : item ? text(item, 'title', locale) : copy.title} | ${copy.site} FM 90.2`;
    const description = item ? plain(text(item, 'description', locale)).slice(0, 280) : copy.intro;
    const robots = indexable ? 'index, follow, max-image-preview:large' : 'noindex, nofollow';
    const ar = SITE + pathFor(item?.slug || '', 'ar'), en = SITE + pathFor(item?.slug || '', 'en');
    const station = { '@type': 'RadioStation', '@id': SITE + '/#station', name: copy.site, url: SITE + '/', sameAs: SOCIAL, logo: SITE + '/assets/logos/rayan-logo.png' };
    const graph = [station, { '@type': item ? 'WebPage' : 'CollectionPage', '@id': canonical + '#webpage', url: canonical, name: title, description, inLanguage: locale, publisher: { '@id': station['@id'] } }];
    if (!item && !privatePage)
        graph.push({ '@type': 'ItemList', '@id': canonical + '#opportunities', itemListElement: items.map((entry, index) => ({ '@type': 'ListItem', position: index + 1, name: text(entry, 'title', locale), url: SITE + pathFor(entry.slug, locale) })) });
    return { indexable, html: `<link data-seo-prerender rel="preload" as="image" href="/images/background/backgroundMic.webp" fetchpriority="high"><title data-seo-prerender>${escape(title)}</title><meta data-seo-prerender name="description" content="${escape(description)}"><meta data-seo-prerender name="robots" content="${robots}"><link data-seo-prerender rel="canonical" href="${escape(privatePage ? canonical : item ? SITE + pathFor(item.slug, locale) : SITE + pathFor('', locale))}">${privatePage ? '' : [['ar', ar], ['en', en], ['x-default', ar]].map(([language, href]) => `<link data-seo-prerender rel="alternate" hreflang="${language}" href="${escape(href)}">`).join('')}${[['og:title', title], ['og:description', description], ['og:url', canonical], ['og:image', PREVIEW], ['og:type', 'website']].map(([property, value]) => `<meta data-seo-prerender property="${property}" content="${escape(value)}">`).join('')}<script data-seo-prerender data-seo-schema type="application/ld+json">${json({ '@context': 'https://schema.org', '@graph': graph })}</script>${feed}<style data-seo-prerender>${style}</style>` };
}
export function careersSitemap(items, updatedAt = null) {
    const entries = [{ slug: '', updated_at: updatedAt }, ...items];
    return `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">${entries.flatMap(item => ['ar', 'en'].map(locale => `<url><loc>${SITE + pathFor(item.slug, locale)}</loc>${modified(item.updated_at) ? `<lastmod>${modified(item.updated_at)}</lastmod>` : ''}${[['ar', 'ar'], ['en', 'en'], ['x-default', 'ar']].map(([lang, target]) => `<xhtml:link rel="alternate" hreflang="${lang}" href="${SITE + pathFor(item.slug, target)}"/>`).join('')}</url>`)).join('')}</urlset>`;
}
function failure(request, status) {
    return new Response(request.method === 'HEAD' ? null : `<!doctype html><html lang="en"><head><link rel="icon" type="image/png" sizes="1254x1254" href="https://rayanfm.net/assets/logos/rayan-player.png?v=rayan-player"><meta name="robots" content="noindex,nofollow"><title>Careers | Rayan FM</title></head><body><main><h1>${status === 404 ? 'Opportunity not found' : 'Careers temporarily unavailable'}</h1><a href="/careers/">Careers</a></main></body></html>`, { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow', ...(status === 503 ? { 'Retry-After': '60' } : {}) } });
}
async function renderCareersPublicContent(request, env, { store = new HrStore(env.CMS_DB), fetcher = fetch, HTMLRewriterClass = globalThis.HTMLRewriter, now = Date.now } = {}) {
    const url = new URL(request.url);
    if (!['rayanfm.net', 'www.rayanfm.net'].includes(url.hostname))
        return failure(request, 404);
    if (!['GET', 'HEAD'].includes(request.method))
        return failure(request, 405);
    const sitemap = url.pathname === '/careers-sitemap.xml';
    const match = url.pathname.match(/^(\/en)?\/careers(?:\/([^/]+))?(\/apply)?\/?$/);
    if (!sitemap && !match)
        return failure(request, 404);
    try {
        if (request.signal.aborted)
            throw Error('cancelled');
        const locale = match?.[1] ? 'en' : 'ar', identifier = match?.[2], mode = identifier === 'success' ? 'success' : match?.[3] ? 'apply' : 'public';
        if (mode === 'success' && match?.[3])
            return failure(request, 404);
        const items = mode === 'success' ? [] : await store.publicList();
        const accepting = mode !== 'success' && publicSettings(await store.settings(), env).accepting_applications;
        if (sitemap)
            return new Response(request.method === 'HEAD' ? null : careersSitemap(items, await store.publicUpdatedAt()), { headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'no-cache' } });
        const item = identifier && identifier !== 'success' ? await store.publicGet(identifier) : null;
        if (identifier && identifier !== 'success' && !item)
            return failure(request, 404);
        const path = mode === 'success' ? pathFor('success', locale) : pathFor(item?.slug || '', locale) + (mode === 'apply' ? 'apply/' : '');
        if (url.hostname !== 'rayanfm.net' || url.pathname !== path)
            return new Response(null, { status: 301, headers: { Location: SITE + path + url.search } });
        const privatePage = mode === 'apply' || mode === 'success';
        const controller = new AbortController();
        let timer, reader;
        const cancel = () => { controller.abort(); if (reader)
            void reader.cancel().catch(() => { }); };
        request.signal.addEventListener('abort', cancel, { once: true });
        let html;
        try {
            html = await Promise.race([(async () => {
                    const response = await fetcher(new Request(SITE + (locale === 'en' ? '/en' : '') + '/programs/', { headers: { Accept: 'text/html' }, credentials: 'omit', redirect: 'manual', signal: controller.signal }));
                    if (response.status !== 200 || !/^text\/html/i.test(response.headers.get('Content-Type') || ''))
                        throw Error('shell_unavailable');
                    reader = response.body.getReader();
                    let total = 0, result = '';
                    const decoder = new TextDecoder();
                    for (;;) {
                        const { value, done } = await reader.read();
                        if (controller.signal.aborted)
                            throw Error('cancelled');
                        if (done)
                            break;
                        total += value.byteLength;
                        if (total > 2 * 1024 * 1024)
                            throw Error('shell_too_large');
                        result += decoder.decode(value, { stream: true });
                    }
                    return result + decoder.decode();
                })(), new Promise((_, reject) => { timer = setTimeout(() => { cancel(); reject(Error('shell_timeout')); }, 8000); })]);
        }
        finally {
            clearTimeout(timer);
            cancel();
            request.signal.removeEventListener('abort', cancel);
        }
        const seo = head(items, item, locale, mode, SITE + path, now());
        let mains = 0, modules = 0;
        const rewriter = new HTMLRewriterClass().on('html', { element(element) { element.setAttribute('lang', locale); element.setAttribute('dir', locale === 'ar' ? 'rtl' : 'ltr'); } })
            .on('head > [data-seo-prerender], head title, head meta[name="description"], head meta[name="robots"], head meta[property^="og:"], head meta[name^="twitter:"], head link[rel="canonical"], head link[rel="alternate"][hreflang], head script[type="application/ld+json"]', { element(element) { element.remove(); } })
            .on('head', { element(element) { element.append(seo.html, { html: true }); } })
            .on('script[type="module"][src]', { element() { modules++; } })
            .on('main', { element(element) { mains++; element.setInnerContent(body(items, item, locale, mode, now(), accepting), { html: true }); } });
        if (privatePage)
            rewriter.on('noscript, script:not([type="module"]):not([type="application/ld+json"]), iframe, script[src*="googletagmanager"], script[src*="google-analytics"], script[src*="clarity.ms"], iframe[src*="googletagmanager"], script[data-analytics-bootstrap]', { element(element) { element.remove(); } })
                .on('meta[http-equiv="Referrer-Policy"]', { element(element) { element.setAttribute('content', 'no-referrer'); } })
                .on('head', { element(element) { element.prepend('<script>window.__RAYAN_HR_PRIVATE__=true;</script>', { html: true }); } });
        const transformed = await rewriter.transform(new Response(html)).text();
        if (mains !== 1 || !modules)
            throw Error('invalid_shell');
        return new Response(request.method === 'HEAD' ? null : transformed, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': seo.indexable ? 'index, follow' : 'noindex, nofollow', 'Referrer-Policy': privatePage ? 'no-referrer' : 'strict-origin-when-cross-origin', ...(privatePage ? { 'Content-Security-Policy': "default-src 'self'; script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self' https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com; form-action 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'" } : {}) } });
    }
    catch {
        return failure(request, 503);
    }
}

export async function renderCareersPublic(request, env, options) {
    return withPublicBreakingNews(request, env, await renderCareersPublicContent(request, env, options));
}
