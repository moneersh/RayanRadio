export const SHARE_ORIGIN = 'https://rayanfm.net';

export const SHARE_PLATFORMS = Object.freeze(['facebook', 'whatsapp', 'telegram', 'x', 'linkedin', 'email']);

export const SHARE_PLATFORM_LABELS = Object.freeze({
  facebook: 'Facebook',
  whatsapp: 'WhatsApp',
  telegram: 'Telegram',
  x: 'X',
  linkedin: 'LinkedIn',
  email: 'Email',
});

export function cleanShareText(value, maximum = 5000) {
  return String(value ?? '').replace(/\0/g, '').trim().slice(0, maximum);
}

const LOCAL_SHARE_HOSTS = new Set(['localhost', '127.0.0.1', '0.0.0.0', '[::1]']);

/** Only ordinary web addresses can become share destinations; local routes map to the public site. */
export function normalizeShareUrl(value) {
  const text = String(value ?? '').trim();
  if (!text) return '';
  try {
    const url = /^\/(?!\/)/.test(text)
      ? new globalThis.URL(text, SHARE_ORIGIN)
      : new globalThis.URL(text);
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return '';
    if (LOCAL_SHARE_HOSTS.has(url.hostname.toLowerCase())) {
      const path = `${url.pathname}${url.search}${url.hash}`;
      return new globalThis.URL(path.startsWith('/') ? path : `/${path}`, SHARE_ORIGIN).href;
    }
    return url.href;
  } catch { return ''; }
}

/**
 * @param {{url?: string,title?: string,description?: string,content?: string,image?: string,streamUrl?: string,type?: string,id?: string,attribution?: string}} input
 * @returns {{url:string,title:string,description:string,content:string,image:string,streamUrl:string,type:string,id:string,attribution:string}}
 */
export function normalizeSharePayload(input = {}) {
  const url = normalizeShareUrl(input.url);
  return {
    url,
    title: cleanShareText(input.title, 300),
    description: cleanShareText(input.description, 1200),
    content: cleanShareText(input.content, 100000),
    image: normalizeShareUrl(input.image),
    streamUrl: normalizeShareUrl(input.streamUrl),
    type: cleanShareText(input.type || 'page', 24).toLowerCase() || 'page',
    id: cleanShareText(input.id, 180),
    attribution: cleanShareText(input.attribution || 'Rayan FM 90.2', 180),
  };
}

export function shareHeadline(payload) {
  const value = normalizeSharePayload(payload);
  if (!value.url) return value.title;
  return value.title ? `${value.title}\n${value.url}` : value.url;
}

/**
 * @param {string} kind
 * @param {{url?: string,title?: string,description?: string,content?: string,image?: string,streamUrl?: string,type?: string,id?: string,attribution?: string}} input
 */
export function shareCopyText(kind = 'link', input = {}) {
  const value = normalizeSharePayload(input);
  if (kind === 'link') return value.url;
  if (kind === 'stream') return value.streamUrl;
  if (kind === 'headline') return shareHeadline(value);
  const body = value.content || value.description;
  return [value.title, body, value.attribution, value.url].filter(Boolean).join('\n\n');
}

/** Direct destinations that need no SDK, account token, or third-party widget. */
export function buildShareLinks(input) {
  const payload = normalizeSharePayload(input);
  const url = payload.url;
  const title = payload.title;
  const encodedUrl = encodeURIComponent(url);
  const encodedTitle = encodeURIComponent(title);
  const message = encodeURIComponent([title, url].filter(Boolean).join('\n'));
  const emailBody = encodeURIComponent([payload.description, url].filter(Boolean).join('\n\n'));
  return {
    facebook: url ? `https://www.facebook.com/sharer/sharer.php?u=${encodedUrl}` : '',
    whatsapp: url ? `https://wa.me/?text=${message}` : '',
    telegram: url ? `https://t.me/share/url?url=${encodedUrl}&text=${encodedTitle}` : '',
    x: url ? `https://x.com/intent/tweet?url=${encodedUrl}&text=${encodedTitle}` : '',
    linkedin: url ? `https://www.linkedin.com/sharing/share-offsite/?url=${encodedUrl}` : '',
    email: url ? `mailto:?subject=${encodedTitle || encodeURIComponent('Rayan FM 90.2')}&body=${emailBody}` : '',
  };
}
