import { articleMarkdownPlainText } from './article-markdown.mjs';
import { STAFF_SOCIAL_PLATFORMS, normalizeStaffSocialLink } from './staff-social-links.mjs';

export const STAFF_PROFILE_ORIGIN = 'https://rayanfm.net';
const stationId = `${STAFF_PROFILE_ORIGIN}/#station`;
const text = value => typeof value === 'string' ? value.replace(/\s+/gu, ' ').trim() : '';
const date = value => typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(value)
  && Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : undefined;
const field = (member, ar, en, locale) => text(locale === 'en' ? member[en] || member[ar] : member[ar] || member[en]);

/** Name words are readable URLs; the CMS persists the final unique allocation. */
export function staffSlugFromName(name) {
  return typeof name === 'string' ? name.normalize('NFKD').replace(/\p{M}+/gu, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 100).replace(/_+$/g, '') : '';
}

const staffId = /^[A-Za-z0-9_-]{1,80}$/;
export const isStaffProfileSlug = value => typeof value === 'string' && value.length <= 160 && /^[a-z0-9]+(?:_[a-z0-9]+)*$/.test(value);
const memberId = member => {
  if (typeof member?.id !== 'string' || !staffId.test(member.id)) throw new TypeError('Invalid public staff profile ID');
  return member.id;
};
const fallbackSlug = member => {
  const base = staffSlugFromName(member.nameEn);
  return !base ? `member_${staffSlugFromName(memberId(member)) || 'profile'}` : /^\d+$/.test(base) ? `member_${base}` : base;
};

export function allocateStaffProfileSlug(nameEn, id, occupied) {
  memberId({ id });
  const reserved = new Set([...occupied].map(value => String(value).toLowerCase()));
  const base = fallbackSlug({ id, nameEn });
  if (!reserved.has(base)) return base;
  const suffix = staffSlugFromName(id) || 'profile';
  let tail = `_${suffix}`;
  let candidate = `${base.slice(0, 160 - tail.length).replace(/_+$/g, '')}${tail}`;
  let counter = 2;
  while (reserved.has(candidate)) {
    tail = `_${suffix}_${counter++}`;
    candidate = `${base.slice(0, 160 - tail.length).replace(/_+$/g, '')}${tail}`;
  }
  return candidate;
}

/** The persisted slug is authoritative; older public feeds derive the same first allocation. */
export function staffProfileSlug(member) {
  memberId(member);
  const slug = member.profileSlug === undefined || member.profileSlug === null || member.profileSlug === '' ? fallbackSlug(member) : member.profileSlug;
  if (!isStaffProfileSlug(slug)) throw new TypeError('Invalid public staff profile slug');
  return slug;
}

/** Allocate missing legacy slugs deterministically while retaining saved URLs and aliases. */
export function assignStaffProfileSlugs(members) {
  if (!Array.isArray(members)) throw new TypeError('Invalid public staff roster');
  const ids = new Set(), reserved = new Set(), ownership = new Map();
  for (const member of members) {
    const id = memberId(member);
    if (ids.has(id)) throw new TypeError('Duplicate public staff profile ID');
    ids.add(id); reserved.add(id); reserved.add(id.toLowerCase());
    ownership.set(id.toLowerCase(), id);
  }
  const reserve = (slug, id) => {
    if (!isStaffProfileSlug(slug) || ownership.has(slug) && ownership.get(slug) !== id) throw new TypeError('Conflicting public staff profile slug');
    reserved.add(slug); ownership.set(slug, id);
  };
  for (const member of members) {
    if (member.profileSlug) reserve(member.profileSlug, member.id);
    if (member.profileAliases !== undefined && !Array.isArray(member.profileAliases)) throw new TypeError('Invalid public staff profile aliases');
    for (const alias of member.profileAliases || []) reserve(alias, member.id);
  }
  const allocated = new Map();
  const priority = member => member.active !== false && member.active !== 0 && !member.deleted ? 0 : 1;
  const legacy = members.filter(member => !member.profileSlug).sort((a, b) => priority(a) - priority(b) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  for (const member of legacy) {
    const candidate = allocateStaffProfileSlug(member.nameEn, member.id, reserved);
    reserve(candidate, member.id); allocated.set(member.id, candidate);
  }
  return members.map(member => ({ ...member, profileSlug: member.profileSlug || allocated.get(member.id), profileAliases: [...new Set(member.profileAliases || [])] }));
}

/** Object arguments use canonical name URLs; strings retain literal legacy ID paths. */
export function staffProfilePath(memberOrId, locale = 'ar') {
  const identifier = typeof memberOrId === 'string' ? memberId({ id: memberOrId }) : staffProfileSlug(memberOrId);
  return `${locale === 'en' ? '/en' : ''}/team/${encodeURIComponent(identifier)}/`;
}

export function staffProfileMatches(member, identifier) {
  if (typeof identifier !== 'string' || !staffId.test(identifier) && !isStaffProfileSlug(identifier.toLowerCase())) return false;
  return identifier === member.id || identifier.toLowerCase() === staffProfileSlug(member)
    || (member.profileAliases || []).some(alias => alias === identifier.toLowerCase());
}

export function staffProfileAliasPaths(member, locale = 'ar') {
  const canonical = staffProfileSlug(member);
  return [...new Set([memberId(member), ...(member.profileAliases || [])])].filter(identifier => identifier !== canonical)
    .map(identifier => `${locale === 'en' ? '/en' : ''}/team/${encodeURIComponent(identifier)}/`);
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
  const personId = `${STAFF_PROFILE_ORIGIN}${staffProfilePath(member.id)}#person`;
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
