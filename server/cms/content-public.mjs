import { directoryHtml, directoryStyles, publicMarkdownStyles } from './programs-public.mjs';
import { renderArticleMarkdown } from '../../shared/article-markdown.mjs';
import { TEAM_DIRECTORY_COPY, teamDirectoryPath } from '../../shared/team-directory.mjs';

const SITE = 'https://rayanfm.net';
const CMS = SITE;
const PATHS = new Set(['/', '/en/', '/about/', '/en/about/']);
const ROBOTS = 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1';
const MAX_SHELL_BYTES = 2 * 1024 * 1024;
const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const COPY = {
  ar: { teamLink: 'تعرّف على الفريق', teamMore: 'اقرأ المزيد', teamLess: 'عرض أقل', chairman: 'كلمة رئيس مجلس الإدارة', position: 'رئيس مجلس الإدارة', published: 'تاريخ النشر' },
  en: { teamLink: 'View the team', teamMore: 'Read more', teamLess: 'Show less', chairman: 'Message from the chairman', position: 'Chairman of the board', published: 'Published' },
};
const STYLES = `
.cms-public-team,.cms-public-chairman{color:#25397c;line-height:1.8}
.cms-public-team{padding:26px 28px;border:1px solid #dee5f3;border-radius:20px;background:#fff}
.cms-public-team h2{font-weight:800;font-size:22px;margin:0 0 8px;line-height:1.5;overflow-wrap:anywhere}
.cms-public-team>p{max-width:80ch;margin:0;color:#4a5d82;font-size:15px;line-height:1.9;overflow-wrap:anywhere}
.cms-public-team-more{margin-top:16px}
.cms-public-team-more>summary{display:inline-flex;align-items:center;gap:10px;min-height:44px;padding:8px 16px;border:1px solid #f4d5bc;border-radius:10px;background:#fff7f0;color:#a8480d;font-size:14px;font-weight:700;cursor:pointer;list-style:none}
.cms-public-team-more>summary::-webkit-details-marker{display:none}
.cms-public-team-more>summary .cms-public-team-more-close,.cms-public-team-more[open]>summary .cms-public-team-more-open{display:none}
.cms-public-team-more[open]>summary .cms-public-team-more-close{display:inline}
.cms-public-team-more>summary::after{content:"+";font-size:18px;font-weight:700;line-height:1}
.cms-public-team-more[open]>summary::after{content:"−"}
.cms-public-team-more>summary:focus-visible{outline:2px solid #f57e20;outline-offset:3px}
.cms-public-team-more>.about-team-directory-link{display:inline-flex;align-items:center;gap:12px;min-height:44px;margin-top:16px;padding:10px 18px;border-radius:10px;background:#f57e20;color:#fff;font-weight:700;text-decoration:none}
.cms-public-team a:focus-visible{outline:2px solid #25397c;outline-offset:4px}
.cms-public-profile{overflow:hidden;border:1px solid #dee5f3;border-radius:18px;background:#fff}
.cms-public-profile>img{display:block;width:100%;aspect-ratio:4/3;object-fit:cover;background:#edf1fa}
.cms-public-profile h3{font-weight:800;font-size:22px;margin:12px 0}
.cms-public-profile p{white-space:pre-line;overflow-wrap:anywhere;color:#4a5d82}
.cms-public-profile-copy{padding:24px}
.cms-public-chairman{display:grid;grid-template-columns:minmax(0,.8fr) minmax(0,1.5fr);gap:28px}
.cms-public-statement{padding:8px;color:#435678;font-size:17px;line-height:2}
.cms-public-statement p{margin:0 0 20px}.cms-public-date{font-size:14px;color:#4a5d82}
@media(max-width:639px){.cms-public-chairman{grid-template-columns:minmax(0,1fr)}.cms-public-team{padding:24px}}
${publicMarkdownStyles}
`;


function image(value) {
  if (typeof value !== 'string' || !value) return '';
  try {
    const url = new URL(value, value.startsWith('/media/') ? CMS : SITE);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : '';
  } catch { return ''; }
}

function teamCardHtml(locale) {
  const copy = TEAM_DIRECTORY_COPY[locale], text = COPY[locale];
  // A details element keeps the read-more card usable before the app mounts.
  return `<h2 id="staff-team-title">${escape(copy.heading)}</h2><p>${escape(copy.description)}</p><details class="cms-public-team-more"><summary><span class="cms-public-team-more-open">${escape(text.teamMore)}</span><span class="cms-public-team-more-close">${escape(text.teamLess)}</span></summary><a class="about-team-directory-link" href="${teamDirectoryPath(locale)}">${escape(text.teamLink)} <span aria-hidden="true">↗</span></a></details>`;
}

function chairmanHtml(message, locale) {
  if (!message) return '';
  const copy = COPY[locale], name = message[`name_${locale}`], picture = image(message.photo_url);
  const date = new Date(message.published_at);
  const published = Number.isFinite(date.getTime()) ? `<p class="cms-public-date">${copy.published}: <time datetime="${escape(date.toISOString())}">${escape(new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeZone: 'UTC' }).format(date))}</time></p>` : '';
  return `<div class="cms-public-chairman" dir="${locale === 'ar' ? 'rtl' : 'ltr'}"><aside class="cms-public-profile">${picture ? `<img src="${escape(picture)}" alt="${escape(name)}" width="480" height="600" loading="lazy" decoding="async">` : ''}<div class="cms-public-profile-copy"><h3>${escape(name)}</h3><p>${copy.position}</p></div></aside><div class="cms-public-statement"><div class="cms-markdown">${renderArticleMarkdown(message[`message_${locale}`], { headingLevel: 3 })}</div>${published}</div></div>`;
}

export function validatePublicStaff(data) {
  if (!data || !data.teamInfo || !Array.isArray(data.members)
    || !data.members.every(member => member && ['id', 'nameAr', 'nameEn', 'positionAr', 'positionEn', 'image'].every(key => typeof member[key] === 'string') && /^[A-Za-z0-9_-]{1,80}$/.test(member.id)
      && member.bio && typeof member.bio.ar === 'string' && typeof member.bio.en === 'string')) throw new Error('invalid_public_staff');
  return data;
}

function validateChairman(message) {
  if (message === null) return null;
  if (!message || !['name_ar', 'name_en', 'message_ar', 'message_en', 'photo_url', 'published_at', 'updated_at'].every(key => typeof message[key] === 'string')
    || message.status && message.status !== 'published') throw new Error('invalid_public_chairman');
  return message;
}

function validatePrograms(data) {
  if (!data || !data.page || typeof data.page !== 'object' || !Array.isArray(data.programs)
    || !data.programs.every(program => program && program.isActive === true && typeof program.slug === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(program.slug))) throw new Error('invalid_public_programs');
  return data;
}

function refreshProgramSchema(html, data, pathname, locale) {
  let scripts = 0;
  const canonical = SITE + pathname;
  const result = html.replace(/<script\b(?=[^>]*\bdata-seo-schema\b)(?=[^>]*\btype\s*=\s*["']application\/ld\+json["'])[^>]*>([\s\S]*?)<\/script\s*>/gi, (script, text) => {
    scripts++;
    const schema = JSON.parse(text);
    if (!schema || !Array.isArray(schema['@graph'])) throw new Error('invalid_program_schema');
    const directories = schema['@graph'].filter(node => node?.['@type'] === 'ItemList' && node['@id'] === `${canonical}#station-programs`);
    if (directories.length !== 1) throw new Error('invalid_program_schema');
    const directory = directories[0];
    directory.name = locale === 'en' ? data.page.titleEn || data.page.title : data.page.title;
    directory.numberOfItems = data.programs.length;
    directory.itemListElement = data.programs.map((program, index) => ({ '@type': 'ListItem', position: index + 1,
      name: locale === 'en' ? program.titleEn || program.title : program.title,
      url: `${SITE}${locale === 'en' ? '/en' : ''}/programs/${encodeURIComponent(program.slug)}/`,
      ...(image(program.image) ? { image: image(program.image) } : {}),
    }));
    const safe = JSON.stringify(schema).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
    return script.slice(0, script.indexOf('>') + 1) + safe + '</script>';
  });
  if (scripts !== 1) throw new Error('invalid_program_schema');
  return result;
}

function headers(status = 200) {
  return new Headers({ 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': status === 200 ? 'public, max-age=0, must-revalidate' : 'no-store',
    'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin', 'X-Robots-Tag': status === 200 ? ROBOTS : 'noindex, nofollow' });
}

function failure(request, status) {
  const responseHeaders = headers(status);
  if (status === 503) responseHeaders.set('Retry-After', '60');
  if (status === 405) responseHeaders.set('Allow', 'GET, HEAD');
  const title = status === 404 ? 'Page not found' : status === 405 ? 'Method not allowed' : 'Rayan FM content temporarily unavailable';
  return new Response(request.method === 'HEAD' ? null : `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="robots" content="noindex,nofollow"><title>${title}</title></head><body><main><h1>${title}</h1><a href="${SITE}/">Rayan FM</a></main></body></html>`, { status, headers: responseHeaders });
}

export async function readContentShell(request, pathname, fetcher) {
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (request.signal.aborted) abort();
  request.signal.addEventListener('abort', abort, { once: true });
  let timer, reader, response;
  const cancel = () => { if (reader) void reader.cancel().catch(() => {}); };
  controller.signal.addEventListener('abort', cancel, { once: true });
  try {
    return await Promise.race([
      (async () => {
        // Same-zone fetch bypasses the Worker route and reaches the static origin.
        // The public path is fixed; visitor queries and credentials never propagate.
        response = await fetcher(new Request(SITE + pathname, { method: 'GET', headers: { Accept: 'text/html' }, credentials: 'omit', redirect: 'manual', signal: controller.signal }));
        if (controller.signal.aborted || response.status !== 200 || response.redirected || !/^text\/html\b/i.test(response.headers.get('Content-Type') || '')
          || !response.body || Number(response.headers.get('Content-Length')) > MAX_SHELL_BYTES) throw new Error('content_shell_unavailable');
        reader = response.body.getReader();
        const decoder = new TextDecoder();
        let bytes = 0, html = '';
        for (;;) {
          const { value, done } = await reader.read();
          if (controller.signal.aborted) throw new Error('content_shell_timeout');
          if (done) break;
          bytes += value.byteLength;
          if (bytes > MAX_SHELL_BYTES) throw new Error('content_shell_too_large');
          html += decoder.decode(value, { stream: true });
        }
        return { html: html + decoder.decode(), headers: response.headers };
      })(),
      new Promise((_, reject) => { timer = setTimeout(() => { controller.abort(); reject(new Error('content_shell_timeout')); }, 8000); }),
    ]);
  } finally {
    clearTimeout(timer);
    controller.abort();
    cancel();
    if (!reader && response?.body) void response.body.cancel().catch(() => {});
    request.signal.removeEventListener('abort', abort);
    controller.signal.removeEventListener('abort', cancel);
  }
}

/** Refresh CMS portions of core pages for every reader while retaining the site shell. */
export async function renderContentPublic(request, _env, store, { programsStore, fetcher = globalThis.fetch, HTMLRewriterClass = globalThis.HTMLRewriter } = {}) {
  const url = new URL(request.url);
  if (!['rayanfm.net', 'www.rayanfm.net'].includes(url.hostname) || !PATHS.has(url.pathname)) return failure(request, 404);
  if (!['GET', 'HEAD'].includes(request.method)) return failure(request, 405);
  if (url.hostname !== 'rayanfm.net') return new Response(null, { status: 301, headers: { Location: SITE + url.pathname + url.search, 'Cache-Control': 'public, max-age=0, must-revalidate' } });
  const locale = url.pathname.startsWith('/en/') ? 'en' : 'ar', about = url.pathname.endsWith('/about/');
  try {
    if (!HTMLRewriterClass) throw new Error('html_rewriter_unavailable');
    const data = about ? validateChairman(await store.publicChairman(CMS))
      : validatePrograms(await programsStore.data({ publicOnly: true, origin: CMS }));
    const origin = await readContentShell(request, url.pathname, fetcher);
    let mains = 0, heads = 0, modules = 0, directories = 0, teams = 0, chairmen = 0, slots = 0, navigation = 0;
    const rewriter = new HTMLRewriterClass()
      .on('html', { element(element) { element.setAttribute('lang', locale); element.setAttribute('dir', locale === 'ar' ? 'rtl' : 'ltr'); } })
      .on('head meta[name="robots"], head meta[name="googlebot"]', { element(element) { element.remove(); } })
      .on('head', { element(element) { heads++; element.append(`<meta data-seo-prerender name="robots" content="${ROBOTS}"><style data-seo-prerender>${about ? STYLES : directoryStyles}</style>`, { html: true }); } })
      .on('main', { element() { mains++; } })
      .on('script[type="module"][src]', { element() { modules++; } });
    if (about) {
      const chairman = data;
      rewriter.on('#team', { element(element) { teams++; element.setAttribute('class', 'cms-public-team'); element.setAttribute('aria-labelledby', 'staff-team-title'); element.setInnerContent(teamCardHtml(locale), { html: true }); } })
        .on('.section-nav a[href="#team"]', { element(element) { element.setAttribute('href', teamDirectoryPath(locale)); } })
        .on('#chairman-message-panel', { element(element) { chairmen++; element.setInnerContent(chairmanHtml(chairman, locale), { html: true }); } })
        .on('[data-about-section="chairman-message"]', { element(element) { slots++; if (chairman) element.removeAttribute('style'); else element.setAttribute('style', 'display:none'); } })
        .on('.section-nav a[href="#chairman-message"]', { element(element) { element.remove(); } })
        .on('.section-nav', { element(element) { navigation++; if (chairman) element.append(`<a href="#chairman-message">${COPY[locale].chairman}</a>`, { html: true }); } });
    } else rewriter.on('#station-programs', { element(element) { directories++; element.setInnerContent(directoryHtml(data, locale), { html: true }); } });
    const html = about ? origin.html : refreshProgramSchema(origin.html, data, url.pathname, locale);
    const transformed = await rewriter.transform(new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8' } })).text();
    if (mains !== 1 || heads !== 1 || modules < 1 || (about ? teams !== 1 || chairmen !== 1 || slots !== 1 || navigation !== 1 : directories !== 1)) throw new Error('invalid_content_shell');
    const responseHeaders = headers();
    for (const name of ['Content-Security-Policy', 'Content-Security-Policy-Report-Only', 'Permissions-Policy']) if (origin.headers.has(name)) responseHeaders.set(name, origin.headers.get(name));
    return new Response(request.method === 'HEAD' ? null : transformed, { headers: responseHeaders });
  } catch { return failure(request, 503); }
}
