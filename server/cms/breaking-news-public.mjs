import { readNewsroomAnnouncement } from './newsroom-access.mjs';
import { renderNewsroomAnnouncement, NEWSROOM_ANNOUNCEMENT_STYLES } from '../../shared/newsroom-announcement.mjs';
import { BREAKING_NEWS_CLIENT } from './breaking-news-client.mjs';

const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);

function allowNonce(policy, directive, nonce) {
  const parts = policy.split(';').map(part => part.trim()).filter(Boolean);
  // A nonce makes browsers ignore unsafe-inline. Preserve an existing legacy
  // inline allowance so unrelated scripts, styles and style attributes work.
  const permitsInline = source => /(?:^|\s)'unsafe-inline'(?:\s|$)/.test(source)
    && !/(?:^|\s)'(?:nonce-|sha(?:256|384|512)-)/.test(source);
  // Element-specific directives override script-src/style-src when supplied.
  const names = [directive, `${directive}-elem`];
  for (const name of names) {
    const index = parts.findIndex(part => part.split(/\s/, 1)[0].toLowerCase() === name);
    if (index >= 0) {
      if (!permitsInline(parts[index]) && !parts[index].split(/\s+/).includes(`'nonce-${nonce}'`)) parts[index] = parts[index].replace(/\s+'none'(?=\s|$)/g, '') + ` 'nonce-${nonce}'`;
    }
    else if (name === directive) {
      const fallback = parts.find(part => part.startsWith('default-src '));
      if (fallback && !permitsInline(fallback)) parts.push(`${name}${fallback.slice('default-src'.length).replace(/\s+'none'(?=\s|$)/g, '')} 'nonce-${nonce}'`);
    }
  }
  return parts.join('; ');
}

/** Add one live public banner to CMS HTML, including detail and error pages. */
export async function withPublicBreakingNews(request, env, response) {
  if (request.method !== 'GET' || !/^text\/html\b/i.test(response.headers.get('Content-Type') || '') || !response.body
    || response.status >= 300 && response.status < 400) return response;
  let html = await response.text();
  if (!/<main\b/i.test(html)) return new Response(html, { status: response.status, headers: response.headers });
  const url = new URL(request.url);
  const locale = /^\/(?:en)(?:\/|$)/i.test(url.pathname) || /^\/news(?:\/|$)/.test(url.pathname) && url.searchParams.get('lang') === 'en' ? 'en' : 'ar';
  const announcement = await readNewsroomAnnouncement(env).catch(() => null);
  const headers = new Headers(response.headers);
  // Reuse an existing trusted nonce, so standalone News keeps its strict policy.
  const nonce = /'nonce-([A-Za-z0-9+/_=-]+)'/.exec(headers.get('Content-Security-Policy') || '')?.[1]
    || btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(18))));
  for (const name of ['Content-Security-Policy', 'Content-Security-Policy-Report-Only']) {
    const policy = headers.get(name);
    if (policy) headers.set(name, allowNonce(allowNonce(policy, 'script-src', nonce), 'style-src', nonce));
  }
  html = html.replace(/<meta\b(?=[^>]*\bhttp-equiv\s*=\s*["']Content-Security-Policy["'])[^>]*>/gi, tag =>
    tag.replace(/\bcontent\s*=\s*(["'])([\s\S]*?)\1/i, (_attribute, _quote, policy) => {
      const decoded = policy.replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'").replace(/&amp;/gi, '&');
      return `content="${escape(allowNonce(allowNonce(decoded, 'script-src', nonce), 'style-src', nonce))}"`;
    }));
  // A source shell may itself contain a prerendered banner during a rolling
  // release. Its previous state/client must never produce a second banner.
  html = html.replace(/<aside\b[^>]*\bdata-breaking-news-root\b[^>]*>[\s\S]*?<\/aside\s*>/gi, '')
    .replace(/<script\b[^>]*\bdata-breaking-news-client\b[^>]*>[\s\S]*?<\/script\s*>/gi, '')
    .replace(/<style\b[^>]*\bdata-breaking-news-styles\b[^>]*>[\s\S]*?<\/style\s*>/gi, '');
  const slot = `<aside data-breaking-news-root data-breaking-news-locale="${locale}" data-breaking-news-initial="${escape(JSON.stringify(announcement))}">${renderNewsroomAnnouncement(announcement, locale)}</aside>`;
  html = html.replace(/(<main\b[^>]*>)/i, match => match + slot)
    .replace(/<\/head\s*>/i, () => `<style nonce="${nonce}" data-breaking-news-styles>${NEWSROOM_ANNOUNCEMENT_STYLES}</style></head>`)
    .replace(/<\/body\s*>/i, () => `<script nonce="${nonce}" data-breaking-news-client>${BREAKING_NEWS_CLIENT}</script></body>`);
  headers.delete('Content-Length');
  headers.delete('ETag');
  return new Response(html, { status: response.status, statusText: response.statusText, headers });
}
