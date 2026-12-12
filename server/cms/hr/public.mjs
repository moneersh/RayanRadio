import { HrStore } from './store.mjs';
import { richText, escape } from './validation.mjs';
import { publicSettings } from './api.mjs';
const SITE = 'https://rayanfm.net';
const PREVIEW = SITE + '/assets/logos/rayan-preview.png';
const SOCIAL = ['https://www.facebook.com/RayanFMRadio', 'https://www.youtube.com/@RayanFMRadio', 'https://www.instagram.com/rayanfm.90.2/', 'https://profile.google/@rayanfm.90.2', 'https://t.me/RayanFMRadio', 'https://whatsapp.com/channel/0029Vb8MaOv9xVJWrdfgYd2l'];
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
const style = `.hr-public{max-width:1120px;margin:auto;padding:48px 24px;color:#25397c;line-height:1.85}.hr-public h1{font-size:clamp(30px,5vw,48px);line-height:1.4;font-weight:800;margin:16px 0}.hr-public h2{font-size:23px;font-weight:700;margin:28px 0 12px}.hr-public p{margin:14px 0;white-space:pre-line}.hr-public ul,.hr-public ol{padding-inline-start:24px}.hr-public li{margin:8px 0}.hr-public a{color:#25397c;text-decoration:underline;text-underline-offset:4px}.hr-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:24px;margin:32px 0;list-style:none!important;padding:0!important}.hr-card{border:1px solid #dee5f3;border-radius:18px;background:white;padding:28px}.hr-card h2{margin-top:0}.hr-labels{color:#5b6786;font-size:14px;display:flex;flex-wrap:wrap;gap:14px}.hr-cta{display:inline-flex;align-items:center;min-height:44px;padding:10px 20px;border-radius:10px;background:#25397c;color:white!important;text-decoration:none!important;margin:12px 0}.hr-rich{overflow-wrap:anywhere}.hr-rich a{word-break:break-word}.hr-private{max-width:800px}.hr-public a:focus-visible{outline:3px solid #f57e20;outline-offset:4px}@media(max-width:650px){.hr-grid{grid-template-columns:1fr}.hr-public{padding:32px 20px}}`;
function body(items, item, locale, mode, now, accepting) {
    const copy = COPY[locale];
    if (mode === 'success')
        return `<section class="hr-public hr-private"><h1>${copy.success}</h1><p>${copy.successInfo}</p><a href="${pathFor('', locale)}">${copy.back}</a></section>`;
    if (mode === 'apply')
        return `<section class="hr-public hr-private"><a href="${pathFor(item.slug, locale)}">${copy.details}</a><h1>${copy.form}</h1><h2>${escape(text(item, 'title', locale))}</h2><p>${open(item, now) && accepting ? copy.formInfo : copy.closed}</p></section>`;
    if (item)
        return `<article class="hr-public"><a href="${pathFor('', locale)}">${copy.back}</a><h1>${escape(text(item, 'title', locale))}</h1><div class="hr-labels">${[item.department, item.opportunity_type, item.employment_type, item.work_arrangement, text(item, 'location', locale)].filter(Boolean).map(value => `<span>${escape(value)}</span>`).join('')}</div><div class="hr-rich">${richText(text(item, 'description', locale))}</div>${['responsibilities', 'qualifications'].map(key => text(item, key, locale) ? `<section class="hr-rich"><h2>${copy[key]}</h2>${richText(text(item, key, locale))}</section>` : '').join('')}<p>${copy.vacancies}: ${Number(item.vacancies) || 1}</p>${item.application_deadline ? `<p>${copy.deadline}: <time datetime="${escape(item.application_deadline)}">${escape(item.application_deadline)}</time></p>` : ''}${open(item, now) && accepting ? `<a class="hr-cta" rel="nofollow" href="${pathFor(item.slug, locale)}apply/">${copy.apply}</a>` : `<p>${copy.closed}</p>`}</article>`;
    return `<section class="hr-public"><h1>${copy.title}</h1><p>${copy.intro}</p>${items.length ? `<ul class="hr-grid">${items.map(entry => `<li class="hr-card"><h2><a href="${pathFor(entry.slug, locale)}">${escape(text(entry, 'title', locale))}</a></h2><div class="hr-labels">${[entry.department, entry.opportunity_type, text(entry, 'location', locale)].filter(Boolean).map(value => `<span>${escape(value)}</span>`).join('')}</div><p>${escape(plain(text(entry, 'description', locale)).slice(0, 250))}</p><a href="${pathFor(entry.slug, locale)}">${copy.details} ↗</a></li>`).join('')}</ul>` : `<p>${copy.empty}</p>`}</section>`;
}
function head(items, item, locale, mode, canonical, now) {
    const copy = COPY[locale], privatePage = ['apply', 'success'].includes(mode), indexable = !privatePage && (!item || open(item, now));
    const title = `${privatePage ? copy.form : item ? text(item, 'title', locale) : copy.title} | ${copy.site} FM 90.2`;
    const description = item ? plain(text(item, 'description', locale)).slice(0, 280) : copy.intro;
    const robots = indexable ? 'index, follow, max-image-preview:large' : 'noindex, nofollow';
    const ar = SITE + pathFor(item?.slug || '', 'ar'), en = SITE + pathFor(item?.slug || '', 'en');
    const station = { '@type': 'RadioStation', '@id': SITE + '/#station', name: copy.site, url: SITE + '/', sameAs: SOCIAL, logo: SITE + '/assets/logos/rayan-logo.png' };
    const graph = [station, { '@type': item ? 'WebPage' : 'CollectionPage', '@id': canonical + '#webpage', url: canonical, name: title, description, inLanguage: locale, publisher: { '@id': station['@id'] } }];
    if (!item && !privatePage)
        graph.push({ '@type': 'ItemList', '@id': canonical + '#opportunities', itemListElement: items.map((entry, index) => ({ '@type': 'ListItem', position: index + 1, name: text(entry, 'title', locale), url: SITE + pathFor(entry.slug, locale) })) });
    return { indexable, html: `<title data-seo-prerender>${escape(title)}</title><meta data-seo-prerender name="description" content="${escape(description)}"><meta data-seo-prerender name="robots" content="${robots}"><link data-seo-prerender rel="canonical" href="${escape(privatePage ? canonical : item ? SITE + pathFor(item.slug, locale) : SITE + pathFor('', locale))}">${privatePage ? '' : [['ar', ar], ['en', en], ['x-default', ar]].map(([language, href]) => `<link data-seo-prerender rel="alternate" hreflang="${language}" href="${escape(href)}">`).join('')}${[['og:title', title], ['og:description', description], ['og:url', canonical], ['og:image', PREVIEW], ['og:type', 'website']].map(([property, value]) => `<meta data-seo-prerender property="${property}" content="${escape(value)}">`).join('')}<script data-seo-prerender data-seo-schema type="application/ld+json">${json({ '@context': 'https://schema.org', '@graph': graph })}</script><style data-seo-prerender>${style}</style>` };
}
export function careersSitemap(items) {
    const entries = [{ slug: '', updated_at: items.map(item => modified(item.updated_at)).filter(Boolean).sort().at(-1) }, ...items];
    return `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">${entries.flatMap(item => ['ar', 'en'].map(locale => `<url><loc>${SITE + pathFor(item.slug, locale)}</loc>${modified(item.updated_at) ? `<lastmod>${modified(item.updated_at)}</lastmod>` : ''}${[['ar', 'ar'], ['en', 'en'], ['x-default', 'ar']].map(([lang, target]) => `<xhtml:link rel="alternate" hreflang="${lang}" href="${SITE + pathFor(item.slug, target)}"/>`).join('')}</url>`)).join('')}</urlset>`;
}
function failure(request, status) {
    return new Response(request.method === 'HEAD' ? null : `<!doctype html><html lang="en"><head><meta name="robots" content="noindex,nofollow"><title>Careers | Rayan FM</title></head><body><main><h1>${status === 404 ? 'Opportunity not found' : 'Careers temporarily unavailable'}</h1><a href="/careers/">Careers</a></main></body></html>`, { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow', ...(status === 503 ? { 'Retry-After': '60' } : {}) } });
}
export async function renderCareersPublic(request, env, { store = new HrStore(env.CMS_DB), fetcher = fetch, HTMLRewriterClass = globalThis.HTMLRewriter, now = Date.now } = {}) {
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
            return new Response(request.method === 'HEAD' ? null : careersSitemap(items), { headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'no-cache' } });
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
