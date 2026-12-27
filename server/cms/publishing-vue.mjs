import { STATION_HERO_STYLES } from '../../shared/station-hero.mjs';
import { PAGE_NAVIGATION_STYLES } from '../../shared/page-navigation.mjs';
import { renderPublishingPublic } from './publishing-public.mjs';
import { readContentShell } from './content-public.mjs';
import { NEWSROOM_ANNOUNCEMENT_STYLES } from '../../shared/newsroom-announcement.mjs';
import { withPublicBreakingNews } from './breaking-news-public.mjs';

const XML = /^\/news\/(?:rss\.xml|sitemap(?:-[1-9]\d{0,4})?\.xml)$/;
const INDEXABLE = 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1';
const FALLBACK_STYLES = `${PAGE_NAVIGATION_STYLES}
${NEWSROOM_ANNOUNCEMENT_STYLES}
.news-vue-fallback{color:#25397c;background:#f5f7fc;min-height:55vh;padding-bottom:48px}
.news-vue-fallback .container{width:min(1280px,100%);margin-inline:auto;padding-inline:24px}

.news-vue-fallback h1{font-size:clamp(28px,4vw,48px);font-weight:800;line-height:1.5;margin:0 0 20px;overflow-wrap:anywhere}
.news-vue-fallback h2,.news-vue-fallback h3{font-weight:700;line-height:1.5;margin:16px 0}
.news-vue-fallback p{line-height:1.8;margin:0 0 16px}.news-vue-fallback a{text-decoration:underline;text-underline-offset:4px}
.news-vue-fallback .news-content,.news-vue-fallback .article-wrap,.news-vue-fallback .error-page{padding-block:32px 48px}
.news-vue-fallback .news-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:24px}
.news-vue-fallback .card,.news-vue-fallback .news-article{min-width:0;overflow:hidden;background:#fff;border:1px solid #dce4f2;border-radius:16px}
.news-vue-fallback .card-content,.news-vue-fallback .article-head,.news-vue-fallback .article-body,.news-vue-fallback .article-end{padding:24px}
.news-vue-fallback .card-image-link,.news-vue-fallback .article-visual{display:block;margin:0;background:#edf2fb}
.news-vue-fallback img{display:block;max-width:100%;height:auto}.news-vue-fallback .card img{width:100%;aspect-ratio:4/3;object-fit:contain}
.news-vue-fallback .card-placeholder{min-height:120px;display:grid;place-items:center;padding:24px}
.news-vue-fallback .card-placeholder svg,.news-vue-fallback .radio-sidebar,.news-vue-fallback .hero-signature{display:none}
.news-vue-fallback .eyebrow,.news-vue-fallback .meta{font-size:13px;color:#657697}.news-vue-fallback .news-hero .eyebrow{color:#ffb47b}
.news-vue-fallback .section-heading,.news-vue-fallback .breadcrumb,.news-vue-fallback .pagination,.news-vue-fallback .card-bottom{display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap;margin-bottom:24px}
.news-vue-fallback .news-share-trigger{display:none}.news-vue-fallback .article-body ul,.news-vue-fallback .article-body ol{padding-inline-start:24px;list-style:revert}
.news-vue-fallback .article-body :is(h2,h3,h4,h5,h6){margin-top:28px}.news-vue-fallback .article-body pre{overflow:auto;white-space:pre;padding:16px;background:#edf2fb}
.news-vue-fallback .article-body .article-image{display:block;max-width:100%;height:auto;margin:1.2em auto;border-radius:10px}.news-vue-fallback .article-body .article-video{display:block;width:100%;margin:1.2em 0}.news-vue-fallback .article-body .article-video :is(iframe,video){display:block;width:100%;max-width:100%;aspect-ratio:16/9;border:0;border-radius:10px;background:#17233a}.news-vue-fallback .article-body .article-video video{object-fit:contain}
@media(max-width:639px){.news-vue-fallback .container{padding-inline:20px}.news-vue-fallback .news-grid{grid-template-columns:minmax(0,1fr)}}
${STATION_HERO_STYLES}
`;

function unavailable(request, status = 503) {
  const english = new URL(request.url).searchParams.get('lang') === 'en';
  const title = status === 410 ? english ? 'This publication has expired' : 'انتهت مدة نشر هذا الخبر'
    : status === 404 ? english ? 'Article not found' : 'الخبر غير موجود'
      : english ? 'News temporarily unavailable' : 'الأخبار غير متاحة مؤقتاً';
  const headers = new Headers({ 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex, nofollow', 'Referrer-Policy': 'same-origin' });
  if (status === 503) headers.set('Retry-After', '60');
  return new Response(request.method === 'HEAD' ? null : `<!doctype html><html lang="${english ? 'en' : 'ar'}" dir="${english ? 'ltr' : 'rtl'}"><head><link rel="icon" type="image/png" sizes="1254x1254" href="https://rayanfm.net/assets/logos/rayan-player.png?v=rayan-player"><meta charset="utf-8"><meta name="robots" content="noindex,nofollow"><title>${title} | Rayan FM</title></head><body><main><h1>${title}</h1><a href="/news/${english ? '?lang=en' : ''}">${english ? 'Back to news' : 'العودة إلى الأخبار'}</a></main></body></html>`, { status, headers });
}

/** Keep current, crawlable News content inside the same Vue shell as every site page. */
async function renderPublishingVueContent(request, env, center, {
  fetcher = globalThis.fetch,
  HTMLRewriterClass = globalThis.HTMLRewriter,
} = {}) {
  const url = new URL(request.url);
  if (XML.test(url.pathname) || !['rayanfm.net', 'www.rayanfm.net'].includes(url.hostname)) {
    return renderPublishingPublic(request, env, center, { breakingNews: false });
  }
  // HEAD receives exactly the corresponding GET status and indexing headers.
  const publicRequest = request.method === 'HEAD'
    ? new Request(request.url, { method: 'GET', signal: request.signal }) : request;
  const publication = await renderPublishingPublic(publicRequest, env, center, { breakingNews: false });
  if (!['GET', 'HEAD'].includes(request.method)) return publication;
  if (publication.status >= 300 && publication.status < 400) return publication;
  if (!/^text\/html\b/i.test(publication.headers.get('Content-Type') || '')) return publication;
  try {
    if (!HTMLRewriterClass || request.signal.aborted) throw new Error('news_shell_unavailable');
    // This is bounded internal HTML from validated published CMS fields. Only its
    // content/metadata are retained, never its legacy header, player, or client.
    const html = await publication.text();
    const main = html.match(/<main\b[^>]*\bid="main-content"[^>]*>([\s\S]*?)<\/main\s*>/i)?.[1];
    const head = html.match(/<head\b[^>]*>([\s\S]*?)<\/head\s*>/i)?.[1];
    if (main === undefined || head === undefined) throw new Error('news_content_unavailable');
    const metadata = [...head.matchAll(/<title\b[^>]*>[\s\S]*?<\/title\s*>|<meta\b[^>]*>|<link\b[^>]*>|<script\b[^>]*type="application\/ld\+json"[^>]*>[\s\S]*?<\/script\s*>/gi)]
      .map(([tag]) => tag)
      .filter(tag => /^<title\b/i.test(tag) || /^<script\b/i.test(tag)
        || /^<meta\b/i.test(tag) && /\b(?:name="(?:description|robots|twitter:[^"]+)"|property="(?:og:|article:)[^"]+")/i.test(tag)
        || /^<link\b/i.test(tag) && /\brel="(?:canonical|alternate)"/i.test(tag))
      .map(tag => tag.replace(/^<(title|meta|link|script)\b/i, '<$1 data-seo-prerender'))
      .join('\n');
    const english = url.searchParams.getAll('lang').length === 1 && url.searchParams.get('lang') === 'en';
    const origin = await readContentShell(request, english ? '/en/programs/' : '/programs/', fetcher);
    // The API/CMS release can precede the new frontend. Until that shell
    // explicitly contains the News routes, retain the current working page.
    if (!/<meta\b(?=[^>]*\bname=["']rayan-news-renderer["'])(?=[^>]*\bcontent=["']vue["'])[^>]*>/i.test(origin.html)) {
      return new Response(request.method === 'HEAD' ? null : html, { status: publication.status, headers: publication.headers });
    }
    let appCount = 0, mainCount = 0, headCount = 0, moduleCount = 0;
    const rewriter = new HTMLRewriterClass()
      .on('html', { element(element) { element.setAttribute('lang', english ? 'en' : 'ar'); element.setAttribute('dir', english ? 'ltr' : 'rtl'); } })
      .on('#app', { element() { appCount++; } })
      .on('#app main', { element(element) {
        mainCount++;
        element.setAttribute('id', 'main-content');
        element.setInnerContent(`<div class="news-vue-fallback">${main}</div>`, { html: true });
      } })
      .on('script[type="module"][src]', { element(element) {
        const source = element.getAttribute('src');
        if (source && /^\/assets\/[A-Za-z0-9_.-]+\.js$/.test(source)) moduleCount++;
      } })
      .on('title, meta[name="description"], meta[name="robots"], meta[name="googlebot"], meta[property], meta[name^="twitter:"], link[rel="canonical"], link[rel="alternate"], script[type="application/ld+json"]', {
        element(element) { element.remove(); },
      })
      .on('head', { element(element) {
        headCount++;
        element.append(`${metadata}<style data-seo-prerender>${FALLBACK_STYLES}</style>`, { html: true });
      } });
    const transformed = await rewriter.transform(new Response(origin.html, { headers: { 'Content-Type': 'text/html; charset=utf-8' } })).text();
    if (appCount !== 1 || mainCount !== 1 || headCount !== 1 || moduleCount !== 1) throw new Error('news_shell_invalid');
    const headers = new Headers(publication.headers);
    headers.delete('Content-Security-Policy');
    headers.delete('Content-Length');
    // The app shell's policy must allow its own generated external JS/CSS. Never
    // transplant the former standalone News page's inline-only nonce policy.
    for (const name of ['Content-Security-Policy', 'Content-Security-Policy-Report-Only', 'Permissions-Policy']) {
      if (origin.headers.has(name)) headers.set(name, origin.headers.get(name));
    }
    headers.set('X-Robots-Tag', publication.status === 200 && url.hostname === 'rayanfm.net' ? INDEXABLE : 'noindex, nofollow');
    return new Response(request.method === 'HEAD' ? null : transformed, { status: publication.status, headers });
  } catch {
    return unavailable(request, [404, 410].includes(publication.status) ? publication.status : 503);
  }
}

export async function renderPublishingVue(request, env, center, options) {
  return withPublicBreakingNews(request, env, await renderPublishingVueContent(request, env, center, options));
}
