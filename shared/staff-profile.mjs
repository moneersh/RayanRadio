import { articleMarkdownPlainText } from './article-markdown.mjs';
import { STAFF_SOCIAL_PLATFORMS, normalizeStaffSocialLink } from './staff-social-links.mjs';

export const STAFF_PROFILE_ORIGIN = 'https://rayanfm.net';
const stationId = `${STAFF_PROFILE_ORIGIN}/#station`;
const text = value => typeof value === 'string' ? value.replace(/\s+/gu, ' ').trim() : '';
const date = value => typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(value)
  && Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : undefined;
const field = (member, ar, en, locale) => text(locale === 'en' ? member[en] || member[ar] : member[ar] || member[en]);

/** Stable CMS identities remain the canonical URLs when names or roles change. */
export function staffProfilePath(memberOrId, locale = 'ar') {
  const id = typeof memberOrId === 'string' ? memberOrId : memberOrId?.id;
  if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(id)) throw new TypeError('Invalid public staff profile ID');
  return `${locale === 'en' ? '/en' : ''}/team/${encodeURIComponent(id)}/`;
}

export const staffProfileName = (member, locale = 'ar') => field(member, 'nameAr', 'nameEn', locale);
export const staffProfilePosition = (member, locale = 'ar') => field(member, 'positionAr', 'positionEn', locale);
export const staffProfileBio = (member, locale = 'ar') => locale === 'en'
  ? member.bio?.en || member.bio?.ar || '' : member.bio?.ar || member.bio?.en || '';

/** Only a published station portrait is a Person image; missing photos stay absent. */
export function staffProfileImage(member) {
  const value = member.image;
  if (typeof value !== 'string' || !value || value.length > 2048 || /[\\?#]/.test(value)) return '';
  if (/^\/?images\/staff\/[\w.-]+\.(?:webp|png|jpe?g)$/i.test(value)) return new globalThis.URL(value.startsWith('/') ? value : `/${value}`, STAFF_PROFILE_ORIGIN).href;
  if (/^\/media\/[\w.-]+\.(?:webp|png|jpe?g)$/i.test(value)) return `https://admin.rayanfm.net${value}`;
  try {
    const url = new globalThis.URL(value);
    return url.protocol === 'https:' && !url.username && !url.password && !url.port
      && ['rayanfm.net', 'www.rayanfm.net', 'admin.rayanfm.net'].includes(url.hostname)
      && /\.(?:webp|png|jpe?g)$/i.test(url.pathname) ? url.href : '';
  } catch { return ''; }
}

function identityLinks(member) {
  return STAFF_SOCIAL_PLATFORMS.flatMap(platform => {
    const value = normalizeStaffSocialLink(platform, member.socialLinks?.[platform] || '');
    if (!value) return [];
    // A video or playlist is a public content link, not this person's identity.
    if (platform === 'youtube') {
      const url = new globalThis.URL(value);
      if (url.hostname === 'youtu.be' || /^\/(?:watch|playlist|shorts|live|embed)(?:\/|$)/i.test(url.pathname)) return [];
    }
    return [value];
  });
}

export function staffProfileGraph(member, locale = 'ar') {
  const url = STAFF_PROFILE_ORIGIN + staffProfilePath(member, locale);
  const name = staffProfileName(member, locale);
  const position = staffProfilePosition(member, locale);
  const description = articleMarkdownPlainText(staffProfileBio(member, locale));
  const image = staffProfileImage(member);
  const personId = `${STAFF_PROFILE_ORIGIN}${staffProfilePath(member)}#person`;
  const created = date(member.createdAt), modified = date(member.updatedAt);
  const links = identityLinks(member);
  return [{
    '@type': 'ProfilePage', '@id': `${url}#webpage`, url,
    name: `${name} | ${locale === 'en' ? 'Rayan FM team' : 'فريق إذاعة الريان'}`,
    inLanguage: locale === 'en' ? 'en' : 'ar', isPartOf: { '@id': `${STAFF_PROFILE_ORIGIN}/#website` },
    mainEntity: { '@id': personId }, publisher: { '@id': stationId }, isAccessibleForFree: true,
    ...(created ? { dateCreated: created } : {}), ...(modified ? { dateModified: modified } : {}),
    ...(image ? { primaryImageOfPage: { '@type': 'ImageObject', url: image } } : {}),
  }, {
    '@type': 'Person', '@id': personId, name, identifier: member.id, url,
    ...(position ? { jobTitle: position } : {}), ...(description ? { description } : {}),
    ...(image ? { image } : {}), ...(links.length ? { sameAs: [...new Set(links)] } : {}),
    affiliation: { '@type': 'RadioStation', '@id': stationId, name: 'Rayan FM 90.2', url: `${STAFF_PROFILE_ORIGIN}/` },
    mainEntityOfPage: { '@id': `${url}#webpage` },
  }];
}

/** Shared metadata for the Vue route, build and live Worker; never emits biography Markdown. */
export function staffProfileMeta(member, locale = 'ar') {
  const name = staffProfileName(member, locale), position = staffProfilePosition(member, locale);
  const title = `${name} | ${locale === 'en' ? 'Rayan FM team' : 'فريق إذاعة الريان'}`;
  const bio = articleMarkdownPlainText(staffProfileBio(member, locale));
  const description = Array.from([name, position, bio].filter(Boolean).join(' — ')).slice(0, 280).join('') || title;
  const portrait = staffProfileImage(member);
  const image = portrait || `${STAFF_PROFILE_ORIGIN}/assets/logos/rayan-preview.png`;
  return {
    title, description, ogTitle: title, ogDescription: description, ogType: 'profile',
    url: STAFF_PROFILE_ORIGIN + staffProfilePath(member, locale), image,
    imageAlt: portrait ? name : locale === 'en' ? 'Rayan FM 90.2 logo' : 'شعار إذاعة الريّان 90.2',
    imageWidth: portrait ? undefined : 1200, imageHeight: portrait ? undefined : 630,
    noindex: member.active === false, graph: staffProfileGraph(member, locale),
    alternates: [
      { hreflang: 'ar', href: STAFF_PROFILE_ORIGIN + staffProfilePath(member, 'ar') },
      { hreflang: 'en', href: STAFF_PROFILE_ORIGIN + staffProfilePath(member, 'en') },
      { hreflang: 'x-default', href: STAFF_PROFILE_ORIGIN + staffProfilePath(member, 'ar') },
    ],
  };
}
