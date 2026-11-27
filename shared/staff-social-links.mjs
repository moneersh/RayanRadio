/** Shared by the public website, CMS editor, and Worker; contains no credentials. */
export const STAFF_SOCIAL_PLATFORMS = Object.freeze(['facebook', 'instagram', 'linkedin', 'github', 'youtube']);

const hosts = {
  facebook: ['facebook.com', 'www.facebook.com', 'm.facebook.com'],
  instagram: ['instagram.com', 'www.instagram.com'],
  linkedin: ['linkedin.com', 'www.linkedin.com'],
  github: ['github.com', 'www.github.com'],
  youtube: ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be'],
};
const reservedInstagram = new Set(['accounts', 'direct', 'explore', 'p', 'reel', 'reels', 'stories', 'about', 'developer', 'legal', 'privacy', 'terms', 'challenge']);
const reservedGitHub = new Set(['login', 'logout', 'join', 'settings', 'sessions', 'session', 'account', 'notifications', 'search', 'features', 'topics', 'orgs', 'organizations', 'marketplace', 'explore', 'enterprise', 'pricing', 'security', 'contact', 'collections', 'sponsors', 'apps', 'pulls', 'issues', 'site', 'readme', 'customer-stories']);
const videoId = /^[A-Za-z0-9_-]{11}$/;
const playlistId = /^[A-Za-z0-9_-]{2,150}$/;
const unsafeCharacters = value => /[\s\\]/u.test(value)
  || [...value].some(character => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127);

export function emptyStaffSocialLinks() {
  return Object.fromEntries(STAFF_SOCIAL_PLATFORMS.map(platform => [platform, '']));
}

/** Blank is valid; invalid or unrelated links must never become profile buttons. */
export function normalizeStaffSocialLink(platform, raw = '') {
  if (!STAFF_SOCIAL_PLATFORMS.includes(platform) || typeof raw !== 'string' || raw.length > 2048) return null;
  const value = raw.trim();
  if (!value) return '';
  if (unsafeCharacters(value)) return null;
  let url;
  try { url = new globalThis.URL(value); } catch { return null; }
  if (url.protocol !== 'https:' || url.username || url.password || url.port || !hosts[platform].includes(url.hostname)) return null;
  let pathname;
  try { pathname = decodeURIComponent(url.pathname); } catch { return null; }
  if (unsafeCharacters(pathname)) return null;
  const segments = pathname.replace(/\/+$/, '').split('/').slice(1);
  if (!segments[0] || segments.some(segment => !segment)) return null;
  const first = segments[0].toLowerCase();

  if (platform === 'facebook') {
    if (/^(?:login(?:\.php)?|logout(?:\.php)?|dialog|sharer(?:\.php)?|share(?:\.php)?|l\.php|plugins|flx|redirect|help|recover|checkpoint|privacy|policies)$/i.test(first)) return null;
    if (first === 'profile.php' && !/^\d+$/.test(url.searchParams.get('id') || '')) return null;
  } else if (platform === 'instagram') {
    if (segments.length !== 1 || reservedInstagram.has(first) || !/^[A-Za-z0-9._]+$/.test(segments[0])) return null;
  } else if (platform === 'github') {
    if (segments.length !== 1 || reservedGitHub.has(first) || !/^[A-Za-z0-9-]+$/.test(segments[0])) return null;
  } else if (platform === 'linkedin') {
    if (!['in', 'pub', 'company'].includes(first) || !segments[1]) return null;
  } else if (url.hostname === 'youtu.be') {
    if (segments.length !== 1 || !videoId.test(segments[0])) return null;
  } else {
    const valid = first === 'watch' && segments.length === 1 && videoId.test(url.searchParams.get('v') || '')
      || first === 'playlist' && segments.length === 1 && playlistId.test(url.searchParams.get('list') || '')
      || ['shorts', 'live', 'embed'].includes(first) && segments.length === 2 && videoId.test(segments[1])
      || ['channel', 'c', 'user'].includes(first) && segments.length >= 2 && segments.length <= 3 && /^[A-Za-z0-9_-]+$/.test(segments[1])
      || segments[0].startsWith('@') && segments[0].length > 1 && segments.length <= 2
        && (segments.length === 1 || ['videos', 'streams', 'shorts', 'playlists', 'featured', 'about'].includes(segments[1]));
    if (!valid) return null;
  }
  return url.href.length <= 2048 ? url.href : null;
}
