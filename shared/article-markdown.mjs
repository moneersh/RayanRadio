import MarkdownIt from 'markdown-it';
import { articleLinkUrl, articleTextSegments } from './article-links.mjs';
import { parseArticleMedia } from './article-media.mjs';

// Source articles are limited by the editor/API to 20,000 characters. A complete
// translated article may be longer and must never be silently truncated here.
const MAX_MARKDOWN_LENGTH = 80000;
const escape = value => String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
const sourceText = value => typeof value === 'string' ? value.replace(/\r\n?/g, '\n') : '';
const paragraphDirection = value => /\p{N}/u.test(value) && /^[+\p{N}\s().-]+$/u.test(value.trim()) || /^https?:\/\/\S+$/i.test(value.trim()) ? 'ltr' : 'auto';

/** Find one inline link/image candidate without repeatedly scanning its suffix. */
function bracketRange(source, start, image = false) {
  const labelStart = start + (image ? 2 : 1);
  let end = labelStart;
  while (end < source.length && source[end] !== '\n' && source[end] !== ']') end++;
  if (source[end] !== ']') return end;
  end++;
  if (source[end] !== '(') {
    if (image && source[end] === '[') {
      end++;
      while (end < source.length && source[end] !== '\n' && source[end] !== ']') end++;
      if (source[end] === ']') end++;
    }
    return end;
  }
  let depth = 1;
  for (end++; end < source.length && source[end] !== '\n'; end++) {
    if (source[end] === '(') depth++;
    if (source[end] === ')' && --depth === 0) return end + 1;
  }
  return end;
}

function strictNamedLink(value) {
  const segments = articleTextSegments(value);
  return segments.length === 1 && Boolean(segments[0].href) && value.startsWith('[');
}

const markdown = new MarkdownIt({ html: false, breaks: true, linkify: false, typographer: false, maxNesting: 20 });
markdown.disable(['table', 'image', 'reference']);
markdown.validateLink = value => articleLinkUrl(value) !== null;

// Protect complete HTTP(S) addresses before emphasis can interpret underscores
// or asterisks in their query/path. Reuse the station's URL punctuation rules.
markdown.inline.ruler.before('linkify', 'article_bare_url', (state, silent) => {
  if (state.linkLevel || !state.src.startsWith('://', state.pos) || state.pending.includes('[')) return false;
  const protocol = /https?$/i.exec(state.pending)?.[0];
  if (!protocol) return false;
  const start = state.pos - protocol.length;
  if (/[\p{L}\p{N}_]/u.test(state.src[start - 1] || '')) return false;
  const tail = /^[^\s<>"'`]+/u.exec(state.src.slice(start, state.posMax))?.[0] || '';
  const segment = articleTextSegments(tail)[0];
  if (!segment?.href || !tail.startsWith(segment.text)) return false;
  let visible = segment.text, href = segment.href;
  const delimiter = state.delimiters.at(-1);
  if (delimiter?.open && !delimiter.close && [42, 95, 126].includes(delimiter.marker)) {
    const marker = String.fromCharCode(delimiter.marker), maximum = delimiter.marker === 126 ? 2 : delimiter.length;
    let count = 0;
    while (count < maximum && visible[visible.length - count - 1] === marker) count++;
    const candidate = count ? visible.slice(0, -count) : visible;
    const destination = articleLinkUrl(candidate);
    if (destination) { visible = candidate; href = destination; }
  }
  if (!silent) {
    state.pending = state.pending.slice(0, -protocol.length);
    const opening = state.push('link_open', 'a', 1);
    opening.attrSet('href', href);
    const text = state.push('text', '', 0);
    text.content = visible;
    state.push('link_close', 'a', -1);
  }
  state.pos = start + visible.length;
  return true;
});

markdown.inline.ruler.before('escape', 'article_escaped_bracket', (state, silent) => {
  const image = state.src.startsWith('\\![', state.pos) || state.src.startsWith('\\@[', state.pos);
  if (!image && !state.src.startsWith('\\[', state.pos)) return false;
  const start = state.pos + 1, end = bracketRange(state.src, start, image);
  if (!silent) { const token = state.push('article_literal', '', 0); token.content = state.src.slice(start, end); }
  state.pos = end;
  return true;
});

markdown.inline.ruler.before('autolink', 'article_literal_html', (state, silent) => {
  if (/^<https?:\/\//i.test(state.src.slice(state.pos, state.pos + 9))) return false;
  if (!/^<\/?[A-Za-z]/u.test(state.src.slice(state.pos, state.pos + 3))) return false;
  let end = state.pos + 1;
  while (end < state.posMax && state.src[end] !== '>' && state.src[end] !== '\n') end++;
  if (state.src[end] === '>') end++;
  const value = state.src.slice(state.pos, end);
  if (!silent) { const token = state.push('article_literal', '', 0); token.content = value; }
  state.pos = end;
  return true;
});

// Media remains an explicit Markdown token. Invalid candidates are inert text,
// and neither media URLs nor labels are ever interpreted as raw HTML.
markdown.inline.ruler.before('link', 'article_media', (state, silent) => {
  let start = state.pos;
  const pendingVideoMarker = state.src[start] === '[' && state.src[start - 1] === '@' && state.pending.endsWith('@');
  if (pendingVideoMarker) start--;
  if (!state.src.startsWith('![', start) && !state.src.startsWith('@[', start)) return false;
  let escapes = 0;
  for (let previous = start - 1; previous >= 0 && state.src[previous] === '\\'; previous--) escapes++;
  if (escapes % 2 || state.linkLevel) return false;
  const end = bracketRange(state.src, start, true);
  const source = state.src.slice(start, end), media = parseArticleMedia(source);
  if (!silent) {
    if (pendingVideoMarker) state.pending = state.pending.slice(0, -1);
    const token = state.push(media ? 'article_media' : 'article_literal', '', 0);
    token.content = source;
    if (media) token.meta = media;
  }
  state.pos = end;
  return true;
});

// Keep the previously supported named-link contract. Unsafe, unfinished or
// title-bearing targets stay visible as literal text, including embedded URLs.
markdown.inline.ruler.before('link', 'article_literal_link', (state, silent) => {
  const image = state.src.startsWith('![', state.pos);
  if (!image && state.src[state.pos] !== '[') return false;
  const end = bracketRange(state.src, state.pos, image);
  const value = state.src.slice(state.pos, end);
  if (!image && strictNamedLink(value)) return false;
  if (!silent) {
    const token = state.push('article_literal', '', 0);
    token.content = value;
  }
  state.pos = end;
  return true;
});

markdown.renderer.rules.article_literal = (tokens, index) => escape(tokens[index].content);
markdown.renderer.rules.article_media = (tokens, index) => {
  const media = tokens[index].meta;
  if (media.kind === 'image') return `<img class="article-image" src="${escape(media.url)}" alt="${escape(media.label)}" loading="lazy" decoding="async" referrerpolicy="no-referrer">`;
  const title = escape(media.label || 'Video');
  if (media.video.kind === 'file') return `<span class="article-video"><video controls preload="metadata" aria-label="${title}"><source src="${escape(media.url)}" type="${escape(media.video.mimeType)}"><a href="${escape(media.url)}" target="_blank" rel="noopener noreferrer">${title}</a></video></span>`;
  return `<span class="article-video"><iframe src="${escape(media.video.embedUrl)}" title="${title}" loading="lazy" referrerpolicy="strict-origin-when-cross-origin" allow="fullscreen; picture-in-picture" allowfullscreen></iframe></span>`;
};
markdown.renderer.rules.text = (tokens, index) => escape(tokens[index].content);
markdown.renderer.rules.link_open = (tokens, index, _options, env) => {
  const href = articleLinkUrl(tokens[index].attrGet('href'));
  env.articleLinks ||= [];
  env.articleLinks.push(Boolean(href));
  env.articleLinkDepth = env.articleLinks.length;
  return href ? `<a class="article-link" href="${escape(href)}" target="_blank" rel="noopener noreferrer" dir="auto"><bdi>` : '<bdi>';
};
markdown.renderer.rules.link_close = (_tokens, _index, _options, env) => {
  const linked = env.articleLinks?.pop();
  env.articleLinkDepth = env.articleLinks?.length || 0;
  return linked ? '</bdi></a>' : '</bdi>';
};
markdown.renderer.rules.paragraph_open = (tokens, index, options, _env, renderer) => {
  tokens[index].attrSet('dir', paragraphDirection(tokens[index + 1]?.content || ''));
  return renderer.renderToken(tokens, index, options);
};
markdown.renderer.rules.fence = (tokens, index) => `<pre dir="ltr"><code>${escape(tokens[index].content)}</code></pre>\n`;
markdown.renderer.rules.code_block = markdown.renderer.rules.fence;

function parsed(value, options = {}) {
  const tokens = markdown.parse(value, {});
  const stack = [];
  const base = [2, 3, 4].includes(options?.headingLevel) ? options.headingLevel : 2;
  let currentHeading = `h${base}`;
  for (const token of tokens) {
    if (token.type === 'heading_open') {
      const sourceLevel = Math.max(2, Number(token.tag.slice(1)));
      while (stack.length && stack.at(-1).source >= sourceLevel) stack.pop();
      const level = Math.min(6, stack.length ? stack.at(-1).level + 1 : base);
      stack.push({ source: sourceLevel, level });
      currentHeading = `h${level}`;
      token.tag = currentHeading;
    } else if (token.type === 'heading_close') token.tag = currentHeading;
  }
  return tokens;
}

/** The visual editor loads the same inert tokens used by public rendering. */
export function articleMarkdownEditorTokens(value) {
  const source = sourceText(value);
  if (source.length <= MAX_MARKDOWN_LENGTH) return parsed(source);
  // Match the public oversized-input fallback: retain every character as inert
  // text rather than parsing or silently cutting an invalid legacy document.
  const tokens = markdown.parse('text', {});
  tokens[1].content = source;
  tokens[1].children[0].content = source;
  return tokens;
}

/** Identical, escaped Markdown HTML for the live CMS preview and public news. */
export function renderArticleMarkdown(value, options = {}) {
  const source = sourceText(value);
  if (!source) return '';
  // Oversized invalid input remains readable inert text rather than being cut.
  if (source.length > MAX_MARKDOWN_LENGTH) return `<p dir="auto">${escape(source)}</p>`;
  return markdown.renderer.render(parsed(source, options), markdown.options, {});
}

function inlinePlain(tokens) {
  let result = '';
  const links = [];
  for (const token of tokens || []) {
    if (['text', 'article_literal', 'code_inline'].includes(token.type)) result += token.content;
    else if (token.type === 'article_media') result += token.meta.label ? `${token.meta.label} (${token.meta.url})` : token.meta.url;
    else if (['softbreak', 'hardbreak'].includes(token.type)) result += '\n';
    else if (token.type === 'link_open') links.push({ start: result.length, href: articleLinkUrl(token.attrGet('href')) });
    else if (token.type === 'link_close') {
      const opened = links.pop();
      if (opened?.href && articleLinkUrl(result.slice(opened.start)) !== opened.href) result += ` (${opened.href})`;
    }
  }
  return result;
}

/** Plain social captions retain named-link destinations without Markdown marks. */
export function articleMarkdownPlainText(value) {
  const source = sourceText(value);
  if (!source || source.length > MAX_MARKDOWN_LENGTH) return source;
  const blocks = [];
  for (const token of parsed(source)) {
    if (token.type === 'inline') blocks.push(inlinePlain(token.children));
    else if (['fence', 'code_block'].includes(token.type)) blocks.push(token.content.replace(/\n$/, ''));
  }
  return blocks.join('\n\n');
}

/** Exact original-source line ranges used to protect code during translation. */
export function articleMarkdownCodeRanges(value) {
  if (typeof value !== 'string' || !value || value.length > MAX_MARKDOWN_LENGTH) return { blocks: [], inline: [] };
  const offsets = [0];
  const breaks = /\r\n|\r|\n/g;
  let match;
  while ((match = breaks.exec(value))) offsets.push(match.index + match[0].length);
  const result = { blocks: [], inline: [] };
  for (const token of markdown.parse(sourceText(value), {})) {
    if (!token.map) continue;
    const range = { start: offsets[token.map[0]] ?? value.length, end: offsets[token.map[1]] ?? value.length };
    if (['fence', 'code_block'].includes(token.type)) result.blocks.push(range);
    else if (token.type === 'inline') result.inline.push(range);
  }
  return result;
}

/** Advisory editing checks; ordinary text and older saved posts remain valid. */
export function validateArticleMarkdown(value) {
  const source = sourceText(value);
  if (!source) return [];
  if (source.length > MAX_MARKDOWN_LENGTH) return [{ line: 1, message: 'This text is too long to format. Shorten the article before checking Markdown.' }];
  const issues = [], seen = new Set(), lines = source.split('\n');
  const add = (line, message) => {
    const key = `${line}:${message}`;
    if (issues.length < 100 && !seen.has(key)) { seen.add(key); issues.push({ line, message }); }
  };
  const tokens = markdown.parse(source, {}), codeLines = new Set();
  let previousHeading = 1;
  for (const token of tokens) {
    if (['fence', 'code_block'].includes(token.type) && token.map) {
      for (let line = token.map[0]; line < token.map[1]; line++) codeLines.add(line);
      if (token.type === 'fence') {
        const lastLine = token.map[1] - 1;
        const closing = (lines[lastLine] || '').trimStart().replace(/^(?:>\s*)+/, '');
        const marker = token.markup[0] === '`' ? '`' : '~';
        const closed = lastLine > token.map[0] && new RegExp(`^${marker}{${token.markup.length},}\\s*$`).test(closing);
        if (!closed) add(token.map[0] + 1, 'Close this code block with a matching line of backticks or tildes.');
      }
    }
    if (token.type === 'heading_open') {
      const level = Number(token.tag.slice(1)), line = (token.map?.[0] || 0) + 1;
      if (level === 1) add(line, 'The page already supplies H1. Use ## for sections; preview headings fit the surrounding content.');
      if (level > Math.max(2, previousHeading + 1)) add(line, 'Avoid skipping heading levels. Start with ##, then use ### for a subsection.');
      previousHeading = Math.max(2, level);
    }
  }
  for (const [index, line] of lines.entries()) {
    if (codeLines.has(index)) continue;
    const number = index + 1;
    if (/^ {0,3}#{1,6}[^#\s]/u.test(line)) add(number, 'Add a space after # to create a heading. Hashtags can remain ordinary text.');
    if (/<\/?[A-Za-z]/u.test(line)) add(number, 'HTML is displayed as text. Use Markdown for formatting.');
    const inline = markdown.parseInline(line, {})[0]?.children || [];
    for (const token of inline) {
      if (token.type !== 'text') continue;
      const unmatched = /(^|[\s([{>])(\*\*|~~)(?=\S)/u.exec(token.content);
      if (unmatched) {
        const markerStart = unmatched.index + unmatched[1].length;
        const candidate = token.content.slice(markerStart).match(/^(?:\*\*|~~)\S+/u)?.[0] || unmatched[2];
        const offset = line.indexOf(candidate);
        if (offset >= 0 && line[offset - 1] !== '\\') add(number, `Close both sides of ${unmatched[2]} to apply ${unmatched[2] === '**' ? 'bold' : 'strikethrough'} formatting.`);
      }
    }
    for (let cursor = 0; cursor < line.length; cursor++) {
      const image = line.startsWith('![', cursor), video = line.startsWith('@[', cursor);
      if (!image && !video && line[cursor] !== '[') continue;
      if (cursor && line[cursor - 1] === '\\') continue;
      const end = bracketRange(line, cursor, image || video), candidate = line.slice(cursor, end);
      if ((image || video) && parseArticleMedia(candidate)) { cursor = Math.max(cursor, end - 1); continue; }
      if (image) add(number, 'Use an HTTPS JPG, PNG, GIF, WebP or AVIF image URL and a description without brackets.');
      else if (video) add(number, 'Use a YouTube, Vimeo or HTTPS MP4, WebM or Ogg video URL and a description without brackets.');
      else if (candidate.includes('](') && !strictNamedLink(candidate)) add(number, 'Use [label](https://example.com) with a complete HTTP or HTTPS URL and no link title. This link stays as text.');
      cursor = Math.max(cursor, end - 1);
    }
  }
  return issues.sort((a, b) => a.line - b.line);
}
