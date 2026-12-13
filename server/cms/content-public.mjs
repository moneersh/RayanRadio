import { directoryHtml, directoryStyles, publicMarkdownStyles } from './programs-public.mjs';
import { renderArticleMarkdown } from '../../shared/article-markdown.mjs';
import { STAFF_SOCIAL_PLATFORMS, normalizeStaffSocialLink } from '../../shared/staff-social-links.mjs';
import { staffProfilePath } from '../../shared/staff-profile.mjs';

const SITE = 'https://rayanfm.net';
const CMS = SITE;
const PATHS = new Set(['/', '/en/', '/about/', '/en/about/']);
const ROBOTS = 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1';
const MAX_SHELL_BYTES = 2 * 1024 * 1024;
const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const localized = (value, key, locale) => String(value[`${key}${locale === 'en' ? 'En' : 'Ar'}`] || '');
const COPY = {
  ar: { team: 'فريق إذاعة الريان', empty: 'لا توجد معلومات منشورة عن أعضاء الفريق حالياً.', chairman: 'كلمة رئيس مجلس الإدارة', position: 'رئيس مجلس الإدارة', published: 'تاريخ النشر', profile: 'الملف الشخصي' },
  en: { team: 'Meet the Rayan FM team', empty: 'No staff profiles are currently published.', chairman: 'Message from the chairman', position: 'Chairman of the board', published: 'Published', profile: 'View profile' },
};
const STYLES = `.cms-public-team,.cms-public-chairman{color:#25397c;line-height:1.8}.cms-public-team>p,.cms-public-profile p{white-space:pre-line;overflow-wrap:anywhere}.cms-public-team h3,.cms-public-profile h3{font-weight:800;font-size:22px;margin:12px 0}.cms-public-staff-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:24px;list-style:none;padding:0;margin:24px 0}.cms-public-profile{overflow:hidden;border:1px solid #dee5f3;border-radius:18px;background:#fff}.cms-public-profile>img{display:block;width:100%;aspect-ratio:4/3;object-fit:cover;background:#edf1fa}.cms-public-profile-copy{padding:24px}.cms-public-profile-copy p{color:#4a5d82}.cms-public-socials{display:flex;gap:16px;flex-wrap:wrap;list-style:none;padding:0}.cms-public-socials a{color:#25397c;text-decoration:underline;text-underline-offset:4px}.cms-public-chairman{display:grid;grid-template-columns:minmax(0,.8fr) minmax(0,1.5fr);gap:28px}.cms-public-statement{padding:8px;color:#435678;font-size:17px;line-height:2}.cms-public-bio{color:#4a5d82}.cms-public-statement p{margin:0 0 20px}.cms-public-date{font-size:14px;color:#4a5d82}@media(max-width:1023px){.cms-public-staff-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}@media(max-width:639px){.cms-public-staff-grid,.cms-public-chairman{grid-template-columns:minmax(0,1fr)}}${publicMarkdownStyles}`;

function image(value) {
  if (typeof value !== 'string' || !value) return '';
  try {
    const url = new URL(value, value.startsWith('/media/') ? CMS : SITE);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : '';
  } catch { return ''; }
}

function staffHtml(data, locale) {
  const copy = COPY[locale];
  const members = data.members.filter(member => member.active !== false).sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0));
  return `<div class="cms-public-team" dir="${locale === 'ar' ? 'rtl' : 'ltr'}"><h3>${escape(localized(data.teamInfo, 'title', locale) || copy.team)}</h3>${localized(data.teamInfo, 'description', locale) ? `<div class="cms-markdown">${renderArticleMarkdown(localized(data.teamInfo, 'description', locale), { headingLevel: 4 })}</div>` : ''}${!members.length ? `<p>${copy.empty}</p>` : ''}<ul class="cms-public-staff-grid">${members.map(member => {
    const name = localized(member, 'name', locale), picture = image(member.image), profilePath = staffProfilePath(member, locale);
    const links = STAFF_SOCIAL_PLATFORMS.flatMap(platform => {
      const href = normalizeStaffSocialLink(platform, member.socialLinks?.[platform] || '');
      return href ? [`<li><a href="${escape(href)}" target="_blank" rel="noopener noreferrer" aria-label="${escape(`${name} — ${platform}`)}">${escape(platform[0].toUpperCase() + platform.slice(1))}</a></li>`] : [];
    });
    return `<li><article class="cms-public-profile" data-member-id="${escape(member.id)}">${picture ? `<img src="${escape(picture)}" alt="${escape(name)}" width="640" height="480" loading="lazy" decoding="async">` : ''}<div class="cms-public-profile-copy"><h3><a href="${escape(profilePath)}">${escape(name)}</a></h3><p>${escape(localized(member, 'position', locale))}</p>${member.bio?.[locale] ? `<div class="cms-markdown cms-public-bio">${renderArticleMarkdown(member.bio[locale], { headingLevel: 4 })}</div>` : ''}${links.length ? `<ul class="cms-public-socials">${links.join('')}</ul>` : ''}<a class="cms-public-profile-link" href="${escape(profilePath)}">${copy.profile} ↗</a></div></article></li>`;
  }).join('')}</ul></div>`;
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
    const data = about ? await Promise.all([store.publicData(CMS).then(validatePublicStaff), store.publicChairman(CMS).then(validateChairman)])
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
      const [staff, chairman] = data;
      rewriter.on('#team-panel', { element(element) { teams++; element.setInnerContent(staffHtml(staff, locale), { html: true }); } })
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
