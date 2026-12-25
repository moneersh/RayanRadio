/** Current public employee profiles, rendered inside the fixed About site shell. */
import { renderArticleMarkdown } from '../../shared/article-markdown.mjs';
import { STAFF_SOCIAL_PLATFORMS, normalizeStaffSocialLink } from '../../shared/staff-social-links.mjs';
import { STAFF_SOCIAL_ICONS } from '../../shared/staff-social-icons.mjs';
import { staffProfilePath, staffProfileMeta, staffProfileName, staffProfilePosition, staffProfileBio, staffProfileImage, assignStaffProfileSlugs, staffProfileMatches, isStaffProfileSlug } from '../../shared/staff-profile.mjs';
import { CONTENT_FEEDS } from '../../shared/content-discovery.mjs';
import { TEAM_DIRECTORY_COPY, teamDirectoryPath, teamDirectoryMeta } from '../../shared/team-directory.mjs';
import { publicMarkdownStyles } from './programs-public.mjs';
import { readContentShell, validatePublicStaff } from './content-public.mjs';

const SITE = 'https://rayanfm.net';
const ROBOTS = 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1';
const ID = /^[A-Za-z0-9_-]{1,80}$/;
const pick = (value, fields) => Object.fromEntries(fields.filter(key => value[key] !== undefined).map(key => [key, value[key]]));
const escape = value => String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
const safeJson = value => JSON.stringify(value).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
const COPY = {
  ar: { back: 'العودة إلى فريق الإذاعة', directoryBack: 'العودة إلى من نحن', about: 'عن', unavailable: 'معلومات الفريق غير متاحة مؤقتاً', missing: 'الصفحة غير موجودة', method: 'الطريقة غير مسموحة', home: 'الرئيسية', episodes: 'الحلقات على YouTube' },
  en: { back: 'Back to the team', directoryBack: 'Back to About', about: 'About', unavailable: 'Team information is temporarily unavailable', missing: 'Page not found', method: 'Method not allowed', home: 'Home', episodes: 'YouTube episodes' },
};

export const staffProfileStyles = `
.staff-profile { min-height: 60vh; padding-block: 28px 64px; color: #25397c; background: #f5f7fc; }
.staff-profile-container { margin-inline: auto; max-width: 1240px; padding-inline: 24px; }
.staff-profile-back { display: inline-flex; align-items: center; justify-content: center; gap: 10px; min-height: 48px; margin-bottom: 24px; padding: 12px 22px; border: 1px solid transparent; border-radius: 12px; color: #fff; background: #25397C; font-size: 14px; font-weight: 700; text-decoration: none; transition: background 180ms ease; }
.staff-profile-back:hover { color: #fff; background: #1A4D9F; text-decoration: none; }
.staff-profile-back:focus-visible { outline: 2px solid #f57e20; outline-offset: 4px; }
.staff-profile-back-arrow { display: inline-block; }
[dir="rtl"] .staff-profile-back-arrow { transform: scaleX(-1); }
@media (prefers-reduced-motion: reduce) { .staff-profile-back { transition: none; } }
.staff-profile-layout { display: grid; grid-template-columns: minmax(0, .8fr) minmax(0, 1.4fr); align-items: start; gap: 40px; }
.staff-profile-portrait { margin: 0; overflow: hidden; aspect-ratio: 8 / 9; border: 1px solid #dee5f3; border-radius: 22px; background: linear-gradient(135deg, #e3ebfa, #f8eee7); }
.staff-profile-photo { display: block; width: 100%; height: 100%; object-fit: cover; object-position: center 25%; }
.staff-profile-initials { display: flex; align-items: center; justify-content: center; width: 100%; height: 100%; color: #25397c; font-size: clamp(64px, 8vw, 120px); font-weight: 800; }
.staff-profile-content { min-width: 0; padding: 32px; border: 1px solid #dee5f3; border-top: 3px solid #f57e20; border-radius: 20px; background: #fff; }
.staff-profile-eyebrow { display: inline-block; margin: 0 0 16px; color: #a8480d; font-size: 12px; font-weight: 700; letter-spacing: .1em; }
.staff-profile-name { margin: 0; font-size: clamp(30px, 4vw, 44px); font-weight: 800; line-height: 1.5; overflow-wrap: anywhere; }
.staff-profile-position { margin: 12px 0 0; color: #1a4d9f; font-size: 18px; font-weight: 600; line-height: 1.8; overflow-wrap: anywhere; }
.staff-profile-biography { margin-top: 28px; padding-top: 24px; border-top: 1px solid #e6ebf5; }
.staff-profile-biography h2 { margin: 0 0 16px; font-size: 20px; font-weight: 700; line-height: 1.6; overflow-wrap: anywhere; }
.staff-profile-bio { color: #4a5d82; font-size: 16px; line-height: 2; overflow-wrap: anywhere; }
.staff-profile-social { margin-top: 24px; }
.staff-profile-state { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 20px; padding-inline: 24px; text-align: center; }
.staff-profile-state h1 { margin: 0 0 12px; font-size: 28px; font-weight: 800; }
.staff-profile-state p { margin: 0 0 20px; color: #4a5d82; line-height: 1.8; }
.staff-profile-state button, .staff-profile-state a { display: inline-flex; align-items: center; justify-content: center; min-height: 44px; padding: 10px 20px; border-radius: 10px; font-size: 14px; font-weight: 600; }
.staff-profile-state button { border: 0; color: #fff; background: #25397c; cursor: pointer; }
.staff-profile :is(a, button):focus-visible { outline: 2px solid #f57e20; outline-offset: 4px; border-radius: 8px; }
@media (max-width: 900px) { .staff-profile-layout { gap: 24px; grid-template-columns: minmax(0, .8fr) minmax(0, 1.2fr); } .staff-profile-content { padding: 24px; } }
@media (max-width: 639px) { .staff-profile { padding-block: 20px 40px; } .staff-profile-container { padding-inline: 20px; } .staff-profile-layout { grid-template-columns: minmax(0, 1fr); } .staff-profile-portrait { max-width: 420px; width: 100%; justify-self: center; } .staff-profile-content { padding: 22px; } .staff-profile-position { font-size: 16px; } }
.staff-social-links { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; margin-top: 20px; }
.staff-social-link { display: inline-flex; flex-shrink: 0; align-items: center; justify-content: center; width: 44px; height: 44px; border: 1px solid #dee5f3; border-radius: 13px; background: #f5f7fc; color: #25397c; text-decoration: none; transition: color 180ms ease, background 180ms ease, border-color 180ms ease; }
.staff-social-link:hover { color: #a8480d; background: #fff0e4; border-color: #f5b98a; }
.staff-social-link:focus-visible { outline: 2px solid #f57e20; outline-offset: 3px; }
@media (prefers-reduced-motion: reduce) {
  .staff-social-link { transition: none; }
}
${publicMarkdownStyles}
`;

function profileLinks(member, locale) {
  const name = staffProfileName(member, locale);
  return STAFF_SOCIAL_PLATFORMS.flatMap(platform => {
    const href = normalizeStaffSocialLink(platform, member.socialLinks?.[platform] || '');
    const icon = STAFF_SOCIAL_ICONS[platform], label = `${icon[locale]} — ${name}${locale === 'ar' ? ' (يفتح في علامة تبويب جديدة)' : ' (opens in a new tab)'}`;
    return href ? [`<a class="staff-social-link" data-platform="${platform}" href="${escape(href)}" target="_blank" rel="noopener noreferrer" aria-label="${escape(label)}" title="${escape(label)}"><svg width="22" height="22" viewBox="0 0 24 24" fill="${icon.outline ? 'none' : 'currentColor'}"${icon.outline ? ' stroke="currentColor" stroke-width="1.7"' : ''} stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="${icon.path}"></path></svg></a>`] : [];
  });
}

function profileHtml(member, locale) {
  const t = COPY[locale], name = staffProfileName(member, locale), bio = staffProfileBio(member, locale), picture = staffProfileImage(member);
  const initials = name.trim().split(/\s+/u).slice(0, 2).map(part => Array.from(part)[0] || '').join('');
  const links = profileLinks(member, locale);
  return `<section class="staff-profile" dir="${locale === 'ar' ? 'rtl' : 'ltr'}"><div class="staff-profile-container container mx-auto"><a class="staff-profile-back" href="${teamDirectoryPath(locale)}"><span class="staff-profile-back-arrow" aria-hidden="true">←</span>${t.back}</a><article class="staff-profile-layout"><figure class="staff-profile-portrait">${picture ? `<img class="staff-profile-photo" src="${escape(picture)}" alt="${escape(name)}" width="640" height="720" decoding="async" fetchpriority="high">` : `<span class="staff-profile-initials" aria-hidden="true">${escape(initials)}</span>`}</figure><div class="staff-profile-content"><p class="staff-profile-eyebrow" dir="ltr">RAYAN FM · 90.2</p><h1 class="staff-profile-name" dir="auto">${escape(name)}</h1><p class="staff-profile-position" dir="auto">${escape(staffProfilePosition(member, locale))}</p>${bio ? `<section class="staff-profile-biography" aria-labelledby="staff-profile-bio-title"><h2 id="staff-profile-bio-title">${t.about} ${escape(name)}</h2><div class="staff-profile-bio cms-markdown">${renderArticleMarkdown(bio, { headingLevel: 3 })}</div></section>` : ''}${links.length ? `<div class="staff-profile-social staff-social-links" role="group" aria-label="${escape(`${locale === 'ar' ? 'روابط' : 'Links for'} ${name}`)}">${links.join('')}</div>` : ''}</div></article></div></section>`;
}

export const staffDirectoryStyles = `
.staff-section { padding-block: 64px; color: #25397c; background: #f5f7fc; }
.staff-container { max-width: 1240px; margin-inline: auto; padding-inline: 24px; }
.staff-intro { display: grid; grid-template-columns: minmax(0, 1fr) minmax(180px, 260px); align-items: center; gap: 40px; margin-bottom: 36px; padding: 36px; border: 1px solid #dee5f3; border-radius: 24px; background: linear-gradient(120deg, #fff, #edf2fc); }
.staff-eyebrow { display: inline-flex; align-items: center; gap: 10px; margin-bottom: 14px; color: #a8480d; font-size: 14px; font-weight: 600; }
.staff-intro h1 { margin: 0 0 16px; font-size: clamp(26px, 3vw, 36px); font-weight: 800; line-height: 1.4; }
.staff-description { max-width: 76ch; margin: 0; color: #4a5d82; font-size: 16px; line-height: 1.9; }
.staff-summary { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 10px; margin-top: 22px; padding: 10px 16px; border: 1px solid #dee5f3; border-radius: 12px; background: #fff; font-size: 14px; }
.staff-summary strong { font-size: 20px; line-height: 1; }
.staff-intro-art { width: 100%; max-width: 260px; justify-self: center; text-align: center; }
.staff-intro-art svg { display: block; width: 100%; height: auto; }
.staff-station-label { display: inline-block; margin-top: 12px; color: #4a5d82; font-size: 12px; font-weight: 700; letter-spacing: .16em; }
.staff-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 28px; margin: 0; padding: 0; list-style: none; }
.staff-card-slot { display: flex; min-width: 0; }
.staff-card { display: flex; flex-direction: column; width: 100%; min-width: 0; overflow: hidden; border: 1px solid #dee5f3; border-radius: 22px; background: #fff; box-shadow: 0 4px 16px rgb(37 57 124 / 4%); }
.staff-portrait { position: relative; display: block; flex-shrink: 0; margin: 0; aspect-ratio: 8 / 9; overflow: hidden; background: linear-gradient(135deg, #e3ebfa, #f8eee7); }
.staff-portrait img { display: block; width: 100%; height: 100%; object-fit: cover; object-position: center 25%; }
.staff-photo-fallback { display: flex; align-items: center; justify-content: center; width: 100%; height: 100%; color: #25397c; font-size: 4rem; font-weight: 700; }
.staff-card-body { display: block; flex: 1; padding: 26px; border-top: 3px solid #f57e20; }
.staff-name { margin: 0; color: #25397c; font-size: 22px; line-height: 1.5; font-weight: 800; overflow-wrap: anywhere; }
.staff-name a { color: inherit; text-decoration: none; }
.staff-name a:hover { text-decoration: underline; text-underline-offset: 4px; }
.staff-profile-link { display: inline-flex; align-items: center; gap: 10px; min-height: 44px; margin-top: 16px; color: #25397c; font-size: 14px; font-weight: 700; text-decoration: underline; text-underline-offset: 4px; }
.staff-card a:focus-visible { outline: 2px solid #f57e20; outline-offset: 4px; border-radius: 8px; }
.staff-position { margin: 8px 0 0; color: #1a4d9f; font-size: 15px; line-height: 1.7; font-weight: 600; overflow-wrap: anywhere; }
.staff-bio { margin: 18px 0 0; padding-top: 18px; border-top: 1px solid #e6ebf5; color: #4a5d82; font-size: 16px; line-height: 1.85; overflow-wrap: anywhere; }
.staff-directory-back { display: inline-flex; align-items: center; justify-content: center; gap: 10px; min-height: 48px; margin: 0 0 16px; padding: 12px 22px; border: 1px solid transparent; border-radius: 12px; color: #fff; background: #25397C; font-size: 14px; font-weight: 700; text-decoration: none; transition: background 180ms ease; }
.staff-directory-back:hover { color: #fff; background: #1A4D9F; text-decoration: none; }
.staff-directory-back:focus-visible { outline: 2px solid #f57e20; outline-offset: 4px; }
.staff-directory-back-arrow { display: inline-block; }
[dir="rtl"] .staff-directory-back-arrow { display: inline-block; transform: scaleX(-1); }
.staff-empty { padding: 20px; margin: 0 0 24px; border: 1px solid #dee5f3; border-radius: 16px; color: #4a5d82; background: #fff; text-align: center; }
@media (max-width: 1100px) { .staff-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 24px; } .staff-intro { grid-template-columns: minmax(0, 1fr) 200px; gap: 24px; padding: 28px; } }
@media (max-width: 767px) { .staff-section { padding-block: 40px; } .staff-container { padding-inline: 20px; } .staff-intro { grid-template-columns: minmax(0, 1fr); padding: 24px; gap: 24px; } .staff-intro-art { max-width: 220px; } .staff-grid { gap: 20px; } .staff-card-body { padding: 22px; } }
@media (max-width: 639px) { .staff-grid { grid-template-columns: minmax(0, 1fr); } .staff-intro { padding: 22px; border-radius: 20px; } }
`;

function directoryHtml(data, locale) {
  const copy = TEAM_DIRECTORY_COPY[locale];
  const members = data.members.filter(item => item.active !== false && item.deleted !== true)
    .sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0));
  const view = locale === 'ar' ? 'الملف التعريفي' : 'View profile';
  const cards = members.map(member => {
    const name = staffProfileName(member, locale), path = staffProfilePath(member, locale), picture = staffProfileImage(member), bio = staffProfileBio(member, locale), links = profileLinks(member, locale);
    const initials = name.trim().split(/\s+/u).slice(0, 2).map(part => Array.from(part)[0] || '').join('');
    return `<li class="staff-card-slot" data-member-id="${escape(member.id)}"><article class="staff-card"><a class="staff-portrait" href="${path}" aria-label="${escape(`${view} — ${name}`)}">${picture ? `<img src="${escape(picture)}" alt="${escape(name)}" width="640" height="720" loading="lazy" decoding="async">` : `<span class="staff-photo-fallback" aria-hidden="true">${escape(initials)}</span>`}</a><div class="staff-card-body"><h2 class="staff-name" dir="auto"><a href="${path}">${escape(name)}</a></h2><p class="staff-position" dir="auto">${escape(staffProfilePosition(member, locale))}</p>${bio ? `<div class="staff-bio cms-markdown">${renderArticleMarkdown(bio, { headingLevel: 3 })}</div>` : ''}${links.length ? `<div class="staff-social-links" role="group" aria-label="${escape(`${locale === 'ar' ? 'روابط' : 'Links for'} ${name}`)}">${links.join('')}</div>` : ''}<a class="staff-profile-link" href="${path}">${view} ↗</a></div></article></li>`;
  });
  return `<section class="staff-section is-page-header" dir="${locale === 'ar' ? 'rtl' : 'ltr'}" aria-labelledby="staff-team-title"><div class="staff-container container mx-auto"><nav aria-label="${locale === 'ar' ? 'مسار التصفح' : 'Page navigation'}"><a class="staff-directory-back" href="${locale === 'en' ? '/en/about/' : '/about/'}"><span class="staff-directory-back-arrow" aria-hidden="true">←</span>${escape(COPY[locale].directoryBack)}</a></nav><header class="staff-intro"><div class="staff-intro-copy"><p class="staff-eyebrow" dir="ltr">RAYAN FM · 90.2</p><h1 id="staff-team-title">${escape(copy.heading)}</h1><p class="staff-description">${escape(copy.description)}</p><p class="staff-summary"><strong>${members.length.toLocaleString(locale)}</strong><span>${locale === 'ar' ? 'من فريق الإذاعة' : 'team members'}</span></p></div><div class="staff-intro-art" aria-hidden="true"><svg viewBox="0 0 280 200" fill="none" focusable="false"><path d="M30 123C12 77 46 29 102 23c39-5 46-14 83-2 56 17 87 62 68 111-16 42-60 48-113 47-51-1-94-14-110-56Z" fill="#E8EFFA"/><g stroke="#25397C" stroke-width="3" stroke-linecap="round"><circle cx="64" cy="79" r="17" fill="white"/><circle cx="216" cy="79" r="17" fill="white"/><path d="M34 137v-7a30 30 0 0 1 60 0v7m92 0v-7a30 30 0 0 1 60 0v7"/><rect x="125" y="56" width="30" height="65" rx="15" fill="white"/><path d="M114 104v5a26 26 0 0 0 52 0v-5m-26 31v18m-15 0h30"/></g><path d="M131 76h18m-18 12h18" stroke="#F57E20" stroke-width="3" stroke-linecap="round"/></svg><span class="staff-station-label" dir="ltr">RAYAN FM · 90.2</span></div></header>${members.length ? '' : `<p class="staff-empty">${locale === 'ar' ? 'لا توجد معلومات منشورة عن أعضاء الفريق حالياً.' : 'No staff profiles are currently published.'}</p>`}<ul class="staff-grid">${cards.join('')}</ul></div></section>`;
}

function metadata(member, locale, directory = false) {
  const meta = directory ? teamDirectoryMeta(member, locale) : staffProfileMeta(member, locale);
  const metas = [['name', 'description', meta.description], ['name', 'robots', ROBOTS], ['property', 'og:title', meta.ogTitle], ['property', 'og:description', meta.ogDescription], ['property', 'og:url', meta.url], ['property', 'og:image', meta.image], ['property', 'og:image:alt', meta.imageAlt], ['property', 'og:type', meta.ogType], ['property', 'og:site_name', 'Rayan FM'], ['property', 'og:locale', locale === 'ar' ? 'ar_SY' : 'en_US'], ['property', 'og:locale:alternate', locale === 'ar' ? 'en_US' : 'ar_SY'], ['name', 'twitter:card', 'summary_large_image'], ['name', 'twitter:title', meta.ogTitle], ['name', 'twitter:description', meta.ogDescription], ['name', 'twitter:image', meta.image], ['name', 'twitter:image:alt', meta.imageAlt]];
  if (meta.imageWidth) metas.push(['property', 'og:image:width', meta.imageWidth]);
  if (meta.imageHeight) metas.push(['property', 'og:image:height', meta.imageHeight]);
  return `<title data-seo-prerender>${escape(meta.title)}</title>${metas.map(([attribute, key, value]) => `<meta data-seo-prerender ${attribute}="${key}" content="${escape(value)}">`).join('')}<link data-seo-prerender rel="canonical" href="${escape(meta.url)}">${meta.alternates.map(item => `<link data-seo-prerender rel="alternate" hreflang="${escape(item.hreflang)}" href="${escape(item.href)}">`).join('')}<script data-seo-prerender data-seo-schema type="application/ld+json">${safeJson({ '@context': 'https://schema.org', '@graph': meta.graph })}</script><link data-seo-prerender rel="alternate" type="application/rss+xml" title="Rayan FM content updates" href="${escape(CONTENT_FEEDS[locale])}"><style data-seo-prerender>${staffProfileStyles}${directory ? staffDirectoryStyles : ''}</style>`;
}

function headers(status = 200) {
  return new Headers({ 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': status === 200 ? 'public, max-age=0, must-revalidate' : 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin', 'X-Robots-Tag': status === 200 ? ROBOTS : 'noindex, nofollow' });
}

function failure(request, status, locale = 'ar') {
  const t = COPY[locale], title = status === 404 ? t.missing : status === 405 ? t.method : t.unavailable, responseHeaders = headers(status);
  if (status === 503) responseHeaders.set('Retry-After', '60');
  if (status === 405) responseHeaders.set('Allow', 'GET, HEAD');
  return new Response(request.method === 'HEAD' ? null : `<!doctype html><html lang="${locale}" dir="${locale === 'ar' ? 'rtl' : 'ltr'}"><head><link rel="icon" type="image/png" sizes="1254x1254" href="https://rayanfm.net/assets/logos/rayan-player.png?v=rayan-player"><meta charset="utf-8"><meta name="robots" content="noindex,nofollow"><title>${title} | Rayan FM</title></head><body><main><h1>${title}</h1><a href="${locale === 'en' ? '/en' : ''}/">${t.home}</a></main></body></html>`, { status, headers: responseHeaders });
}

function publicSnapshot(data) {
  const members = data.members.filter(member => member.active !== false && member.deleted !== true).map(member => ({
    ...pick(member, ['id', 'nameAr', 'nameEn', 'positionAr', 'positionEn', 'sortOrder', 'revision', 'active', 'createdAt', 'updatedAt', 'profileSlug', 'profileAliases']),
    image: staffProfileImage(member), bio: pick(member.bio, ['ar', 'en']),
    socialLinks: Object.fromEntries(STAFF_SOCIAL_PLATFORMS.map(platform => [platform, normalizeStaffSocialLink(platform, member.socialLinks?.[platform] || '') || ''])),
    ...(typeof member.speciality === 'string' ? { speciality: member.speciality } : {}),
    ...(typeof member.experience === 'string' ? { experience: member.experience } : {}),
    ...(Array.isArray(member.programs) ? { programs: member.programs.filter(value => typeof value === 'string') } : {}),
  }));
  const ids = new Set(members.map(member => member.id));
  return {
    teamInfo: pick(data.teamInfo, ['titleAr', 'titleEn', 'descriptionAr', 'descriptionEn']), members,
    departments: (Array.isArray(data.departments) ? data.departments : []).map(department => ({
      ...pick(department, ['nameAr', 'nameEn']), memberIds: (Array.isArray(department.memberIds) ? department.memberIds : []).filter(id => ids.has(id)),
    })),
    metadata: { ...pick(data.metadata || {}, ['lastUpdated', 'version']), totalMembers: members.length, departments: Array.isArray(data.departments) ? data.departments.length : 0 },
  };
}

function sitemap(data) {
  const saved = data.metadata?.lastUpdated;
  const modified = typeof saved === 'string' && Number.isFinite(Date.parse(saved)) ? new Date(saved).toISOString() : '';
  const directories = ['ar', 'en'].map(locale => {
    const meta = teamDirectoryMeta(data.members, locale);
    return `<url><loc>${escape(meta.url)}</loc>${modified ? `<lastmod>${modified}</lastmod>` : ''}${meta.alternates.map(alternate => `<xhtml:link rel="alternate" hreflang="${alternate.hreflang}" href="${escape(alternate.href)}"/>`).join('')}</url>`;
  });
  const entries = data.members.filter(member => member.active !== false && member.deleted !== true).flatMap(member => ['ar', 'en'].map(locale => {
    const meta = staffProfileMeta(member, locale), modified = meta.graph.find(node => node['@type'] === 'ProfilePage')?.dateModified;
    return `<url><loc>${escape(meta.url)}</loc>${modified ? `<lastmod>${escape(modified)}</lastmod>` : ''}${meta.alternates.map(alternate => `<xhtml:link rel="alternate" hreflang="${alternate.hreflang}" href="${escape(alternate.href)}"/>`).join('')}${staffProfileImage(member) ? `<image:image><image:loc>${escape(staffProfileImage(member))}</image:loc></image:image>` : ''}</url>`;
  }));
  return `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">${directories.join('')}${entries.join('')}</urlset>`;
}

/** Only active public CMS rows can produce a profile, never draft/admin records. */
async function renderStaffPublicContent(request, _env, store, { fetcher = globalThis.fetch, HTMLRewriterClass = globalThis.HTMLRewriter } = {}) {
  const url = new URL(request.url), isDirectory = /^(\/en)?\/team\/?$/.test(url.pathname), isSnapshot = url.pathname === '/staff-snapshot.json', isSitemap = url.pathname === '/team/sitemap.xml', match = /^(\/en)?\/team\/([^/]+)\/?$/.exec(url.pathname), locale = url.pathname.startsWith('/en/') ? 'en' : 'ar';
  if (!['rayanfm.net', 'www.rayanfm.net'].includes(url.hostname) || !isSnapshot && !isSitemap && !isDirectory && !match) return failure(request, 404, locale);
  let id;
  try { if (match) id = decodeURIComponent(match[2]); } catch { return failure(request, 404, locale); }
  if (!isSnapshot && !isSitemap && !isDirectory && !ID.test(id) && !isStaffProfileSlug(id)) return failure(request, 404, locale);
  if (!['GET', 'HEAD'].includes(request.method)) return failure(request, 405, locale);
  try {
    if (isDirectory) {
      const language = url.searchParams.get('lang');
      const canonicalPath = teamDirectoryPath(['ar', 'en'].includes(language) ? language : locale);
      if (['ar', 'en'].includes(language)) url.searchParams.delete('lang');
      if (url.hostname !== 'rayanfm.net' || url.pathname !== canonicalPath || ['ar', 'en'].includes(language)) return new Response(null, { status: 308, headers: { Location: SITE + canonicalPath + url.search, 'Cache-Control': 'public, max-age=0, must-revalidate' } });
    }
    const source = validatePublicStaff(await store.publicData(SITE));
    const data = { ...source, members: assignStaffProfileSlugs(source.members) };
    if (isSitemap) {
      if (url.hostname !== 'rayanfm.net') return new Response(null, { status: 308, headers: { Location: `${SITE}/team/sitemap.xml`, 'Cache-Control': 'public, max-age=0, must-revalidate' } });
      const responseHeaders = headers(); responseHeaders.set('Content-Type', 'application/xml; charset=utf-8'); responseHeaders.set('X-Robots-Tag', 'noindex, follow');
      return new Response(request.method === 'HEAD' ? null : sitemap(data), { headers: responseHeaders });
    }
    if (isSnapshot) {
      if (url.hostname !== 'rayanfm.net') return new Response(null, { status: 308, headers: { Location: `${SITE}/staff-snapshot.json${url.search}`, 'Cache-Control': 'public, max-age=0, must-revalidate' } });
      const responseHeaders = headers(); responseHeaders.set('Content-Type', 'application/json; charset=utf-8'); responseHeaders.set('X-Robots-Tag', 'noindex, nofollow');
      return new Response(request.method === 'HEAD' ? null : JSON.stringify(publicSnapshot(data)), { headers: responseHeaders });
    }
    const member = isDirectory ? null : data.members.find(item => staffProfileMatches(item, id) && item.active !== false && item.deleted !== true);
    if (!isDirectory && !member) return failure(request, 404, locale);
    const canonicalPath = isDirectory ? teamDirectoryPath(locale) : staffProfilePath(member, locale);
    if (url.hostname !== 'rayanfm.net' || url.pathname !== canonicalPath) return new Response(null, { status: 308, headers: { Location: SITE + canonicalPath + url.search, 'Cache-Control': 'public, max-age=0, must-revalidate' } });
    if (!HTMLRewriterClass) throw Error('html_rewriter_unavailable');
    const origin = await readContentShell(request, `${locale === 'en' ? '/en' : ''}/about/`, fetcher);
    let mains = 0, heads = 0, modules = 0;
    const rewriter = new HTMLRewriterClass()
      .on('html', { element(element) { element.setAttribute('lang', locale); element.setAttribute('dir', locale === 'ar' ? 'rtl' : 'ltr'); } })
      .on('head > [data-seo-prerender], head title, head meta[name="description"], head meta[name="robots"], head meta[name="googlebot"], head meta[property^="og:"], head meta[name^="twitter:"], head link[rel="canonical"], head link[rel="alternate"][hreflang], head script[type="application/ld+json"]', { element(element) { element.remove(); } })
      .on('head', { element(element) { heads++; element.append(metadata(isDirectory ? data.members : member, locale, isDirectory), { html: true }); } })
      .on('script[type="module"][src]', { element() { modules++; } })
      .on('main', { element(element) { mains++; element.setInnerContent(isDirectory ? directoryHtml(data, locale) : profileHtml(member, locale), { html: true }); } });
    const transformed = await rewriter.transform(new Response(origin.html, { headers: { 'Content-Type': 'text/html; charset=utf-8' } })).text();
    if (mains !== 1 || heads !== 1 || modules < 1) throw Error('invalid_staff_shell');
    const responseHeaders = headers();
    for (const name of ['Content-Security-Policy', 'Content-Security-Policy-Report-Only', 'Permissions-Policy']) if (origin.headers.has(name)) responseHeaders.set(name, origin.headers.get(name));
    return new Response(request.method === 'HEAD' ? null : transformed, { headers: responseHeaders });
  } catch { return failure(request, 503, locale); }
}
import { withPublicBreakingNews } from './breaking-news-public.mjs';

export async function renderStaffPublic(request, env, store, options) {
  return withPublicBreakingNews(request, env, await renderStaffPublicContent(request, env, store, options));
}
