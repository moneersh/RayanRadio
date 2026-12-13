// Shared HTTP(S) link validation. All other syntax stays literal in this module.
const controls = /[\p{Cc}\p{Cf}]/u;
const validLabel = value => typeof value === 'string' && value.trim() !== '' && !controls.test(value)
  && !['[', ']', '\\'].some(character => value.includes(character));

/** Return a browser-normalized absolute web address, or null for unsafe input. */
export function articleLinkUrl(value) {
  if (typeof value !== 'string' || controls.test(value) || value.includes('\\')) return null;
  const candidate = value.trim();
  if (!/^https?:\/\/[^/]/i.test(candidate) || /[\s<>"`]/u.test(candidate)) return null;
  const authority = candidate.slice(candidate.indexOf('//') + 2).split(/[/?#]/u)[0];
  if (authority.includes('@')) return null;
  try {
    const url = new globalThis.URL(candidate);
    return ['http:', 'https:'].includes(url.protocol) && url.hostname && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}

/** Build the supported named-link syntax without ambiguous URL parentheses. */
export function articleLinkMarkup(label, url) {
  const href = articleLinkUrl(url);
  if (!href || label != null && typeof label !== 'string') return null;
  const target = href.replace(/\(/g, '%28').replace(/\)/g, '%29');
  const text = label?.trim();
  // An omitted label is an ordinary URL, including URLs with query brackets.
  // This also keeps the plain social version from repeating the same address.
  if (!text) return target;
  if (!validLabel(text)) return null;
  return `[${text}](${target})`;
}

function trimUrlPunctuation(value) {
  const counts = { '(': 0, ')': 0, '[': 0, ']': 0, '{': 0, '}': 0 };
  for (const character of value) if (Object.hasOwn(counts, character)) counts[character]++;
  let end = value.length;
  while (end) {
    const last = value[end - 1];
    if (/[.,!?;:،؛؟۔…»”’]/u.test(last)) { end--; continue; }
    const opening = { ')': '(', ']': '[', '}': '{' }[last];
    if (opening && counts[last] > counts[opening]) {
      counts[last]--; end--; continue;
    }
    break;
  }
  return value.slice(0, end);
}

function tokens(value) {
  if (typeof value !== 'string' || !value) return [];
  const result = [];
  const plain = text => {
    if (!text) return;
    const previous = result[result.length - 1];
    if (previous && !previous.href) previous.text += text;
    else result.push({ text });
  };
  const candidates = /!\[|\[|https?:\/\//gi;
  const lineBreaks = /[\r\n]/g;
  let cursor = 0, lineEnd = 0, match;
  while ((match = candidates.exec(value))) {
    const start = match.index;
    plain(value.slice(cursor, start));
    let end;
    if (match[0].endsWith('[')) {
      const labelStart = start + match[0].length;
      if (lineEnd < labelStart) {
        lineBreaks.lastIndex = labelStart;
        lineEnd = lineBreaks.exec(value)?.index ?? value.length;
      }
      let labelEnd = labelStart;
      while (labelEnd < lineEnd && value[labelEnd] !== ']') labelEnd++;
      end = labelEnd >= lineEnd ? lineEnd : labelEnd + 1;
      if (labelEnd < lineEnd && value[labelEnd + 1] === '(') {
        let depth = 1, close = labelEnd + 2;
        for (; close < lineEnd; close++) {
          if (value[close] === '(') depth++;
          else if (value[close] === ')' && --depth === 0) break;
        }
        end = close < lineEnd ? close + 1 : lineEnd;
        const label = value.slice(labelStart, labelEnd);
        const href = close < lineEnd ? articleLinkUrl(value.slice(labelEnd + 2, close)) : null;
        if (match[0] === '[' && validLabel(label) && href) result.push({ text: label, href, named: true });
        else plain(value.slice(start, end));
      } else plain(value.slice(start, end));
    } else {
      const tail = /^[^\s<>"'`]+/u.exec(value.slice(start))?.[0] || match[0];
      const visible = trimUrlPunctuation(tail);
      const href = articleLinkUrl(visible);
      const preceding = value[start - 1] || '';
      end = start + tail.length;
      if (href && !/[\p{L}\p{N}_]/u.test(preceding)) {
        result.push({ text: visible, href });
        plain(tail.slice(visible.length));
      } else plain(tail);
    }
    cursor = end;
    candidates.lastIndex = end;
  }
  plain(value.slice(cursor));
  return result;
}

/** Preserve text and paragraphs; only validated targets receive an href. */
export function articleTextSegments(value) {
  return tokens(value).map(({ text, href }) => href ? { text, href } : { text });
}

/** Ordered destinations and link forms used to verify translated article text. */
export function articleLinkStructure(value) {
  return tokens(value).filter(segment => segment.href).map(({ href, named }) => ({ href, named: named === true }));
}

/** Social captions retain named link destinations without exposing link markup. */
export function articlePlainText(value) {
  return tokens(value).map(segment => segment.named ? `${segment.text} (${segment.href})` : segment.text).join('');
}
