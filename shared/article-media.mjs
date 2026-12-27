import { articleLinkUrl } from './article-links.mjs';

const controls = /[\p{Cc}\p{Cf}]/u;
const validLabel = (value, maximum = 300) => typeof value === 'string' && value.length <= maximum && !controls.test(value) && !['[', ']', '\\'].some(character => value.includes(character));

function mediaUrl(value) {
  if (typeof value !== 'string' || value.length > 2000) return null;
  const href = articleLinkUrl(value);
  if (!href || !href.startsWith('https://')) return null;
  try {
    const url = new globalThis.URL(href);
    const path = decodeURIComponent(url.pathname);
    if (controls.test(path) || path.includes('\\')) return null;
    return { url, path };
  } catch { return null; }
}

/** Image sources use HTTPS and a recognized raster-image file extension. */
export function articleImageUrl(value) {
  const media = mediaUrl(value);
  return media && /\.(?:jpe?g|png|gif|webp|avif)$/iu.test(media.path) ? media.url.href : null;
}

/** Only known video providers can create frames; file sources use native video. */
export function articleVideoUrl(value) {
  const media = mediaUrl(value);
  if (!media) return null;
  const { url, path } = media;
  const extension = /\.(mp4|webm|ogv|ogg)$/iu.exec(path)?.[1].toLowerCase();
  if (extension) return { url: url.href, embedUrl: url.href, kind: 'file', mimeType: extension === 'mp4' ? 'video/mp4' : extension === 'webm' ? 'video/webm' : 'video/ogg' };
  if (url.port) return null;
  const hostname = url.hostname.toLowerCase();
  let videoId;
  if (['youtu.be', 'www.youtu.be'].includes(hostname)) videoId = /^\/([A-Za-z0-9_-]{11})\/?$/u.exec(path)?.[1];
  else if (['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtube-nocookie.com', 'www.youtube-nocookie.com'].includes(hostname)) {
    videoId = /^\/(?:embed|shorts|live)\/([A-Za-z0-9_-]{11})\/?$/u.exec(path)?.[1];
    if (!videoId && path === '/watch' && url.searchParams.getAll('v').length === 1) {
      const candidate = url.searchParams.get('v');
      if (/^[A-Za-z0-9_-]{11}$/u.test(candidate || '')) videoId = candidate;
    }
  }
  if (videoId) return { url: url.href, embedUrl: `https://www.youtube-nocookie.com/embed/${videoId}`, kind: 'youtube' };
  if (['vimeo.com', 'www.vimeo.com', 'player.vimeo.com'].includes(hostname)) {
    const id = (hostname === 'player.vimeo.com' ? /^\/video\/(\d{1,12})\/?$/u : /^\/(\d{1,12})\/?$/u).exec(path)?.[1];
    if (id) return { url: url.href, embedUrl: `https://player.vimeo.com/video/${id}`, kind: 'vimeo' };
  }
  return null;
}

function markup(kind, label, value) {
  if (label != null && typeof label !== 'string') return null;
  const href = kind === 'image' ? articleImageUrl(value) : articleVideoUrl(value)?.url;
  const text = label?.trim() || (kind === 'image' ? 'Image' : 'Video');
  if (!href || !validLabel(text)) return null;
  const target = href.replace(/\(/gu, '%28').replace(/\)/gu, '%29');
  return `${kind === 'image' ? '!' : '@'}[${text}](${target})`;
}

export const articleImageMarkup = (label, value) => markup('image', label, value);
export const articleVideoMarkup = (label, value) => markup('video', label, value);

/** Parse one complete, deliberately small media syntax without enabling HTML. */
export function parseArticleMedia(value) {
  if (typeof value !== 'string') return null;
  const match = /^([!@])\[([^\]\r\n]*)\]\(([\s\S]*)\)$/u.exec(value);
  // Automatic translations have up to four times the source text capacity.
  if (!match || !validLabel(match[2], 1200)) return null;
  if (match[1] === '!') {
    const url = articleImageUrl(match[3]);
    return url ? { kind: 'image', label: match[2], url } : null;
  }
  const video = articleVideoUrl(match[3]);
  return video ? { kind: 'video', label: match[2], url: video.url, video } : null;
}

/** Exact ranges let translation preserve delimiters and sources while translating labels. */
export function articleMediaReferences(value) {
  if (typeof value !== 'string' || value.length > 80000) return [];
  const references = [], candidates = /[!@]\[/gu;
  let match;
  while ((match = candidates.exec(value))) {
    const start = match.index, labelStart = start + 2;
    let escapes = 0;
    for (let previous = start - 1; previous >= 0 && value[previous] === '\\'; previous--) escapes++;
    if (escapes % 2) continue;
    let labelEnd = labelStart;
    while (labelEnd < value.length && !/[\]\r\n]/u.test(value[labelEnd])) labelEnd++;
    let end = labelEnd;
    if (value[labelEnd] === ']' && value[labelEnd + 1] === '(') {
      let depth = 1;
      for (end = labelEnd + 2; end < value.length && !/[\r\n]/u.test(value[end]); end++) {
        if (value[end] === '(') depth++;
        else if (value[end] === ')' && --depth === 0) { end++; break; }
      }
      const media = parseArticleMedia(value.slice(start, end));
      if (media) references.push({ kind: media.kind, url: media.url, start, end, labelStart, labelEnd });
    }
    candidates.lastIndex = Math.max(candidates.lastIndex, end);
  }
  return references;
}

export const articleMediaStructure = value => articleMediaReferences(value).map(({ kind, url }) => ({ kind, url }));
