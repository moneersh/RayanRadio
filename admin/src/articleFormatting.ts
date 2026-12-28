export type ArticleFormat = 'bold' | 'italic' | 'heading' | 'subheading' | 'bullets' | 'numbered' | 'quote';
export interface ArticleSelection { body: string; start: number; end: number }

interface EmphasisRange {
  format: 'bold' | 'italic';
  openStart: number;
  openEnd: number;
  closeStart: number;
  closeEnd: number;
}
interface Delimiter { marker: string; start: number; remaining: number; length: number; canClose: boolean }

const MAX_LENGTH = 20000;
const punctuation = /[\p{P}\p{S}]/u;
const onlyEmphasis = (value: string) => /^[*_]*$/u.test(value);

function selection(body: string, start: number, end: number) {
  const clamp = (value: number) => Math.min(body.length, Math.max(0, Number.isFinite(value) ? Math.trunc(value) : 0));
  const left = clamp(start), right = clamp(end);
  return { start: Math.min(left, right), end: Math.max(left, right) };
}

function selectedLines(body: string, start: number, end: number) {
  const first = start ? body.lastIndexOf('\n', start - 1) + 1 : 0;
  const last = body.indexOf('\n', end > start && body[end - 1] === '\n' ? end - 1 : end);
  return { start: first, end: last < 0 ? body.length : last };
}

function lineParts(line: string) {
  const match = /^([ \t]*)(#{1,6}[ \t]+|[-+*][ \t]+|\d+[.)][ \t]+|>[ \t]?)([\s\S]*)$/u.exec(line);
  if (!match) {
    const indent = /^[ \t]*/u.exec(line)![0];
    return { indent, prefix: '', text: line.slice(indent.length), format: undefined };
  }
  const prefix = match[2];
  const format: ArticleFormat | undefined = /^##[ \t]/u.test(prefix) ? 'heading' : /^###[ \t]/u.test(prefix) ? 'subheading'
    : /^[-+*]/u.test(prefix) ? 'bullets' : /^\d/u.test(prefix) ? 'numbered' : prefix.startsWith('>') ? 'quote' : undefined;
  return { indent: match[1], prefix, text: match[3], format };
}

/** Locate matching emphasis pairs without treating code or escaped markers as formatting. */
function emphasisRanges(body: string): EmphasisRange[] {
  const ranges: EmphasisRange[] = [], stack: Delimiter[] = [];
  for (let index = 0; index < body.length;) {
    if (!index || body[index - 1] === '\n') {
      const end = body.indexOf('\n', index), lineEnd = end < 0 ? body.length : end;
      const line = body.slice(index, lineEnd);
      const fence = /^ {0,3}(`{3,}|~{3,})/u.exec(line)?.[1];
      if (fence) {
        stack.length = 0;
        let cursor = lineEnd + 1;
        while (cursor < body.length) {
          const next = body.indexOf('\n', cursor), nextEnd = next < 0 ? body.length : next;
          const closing = /^ {0,3}(`{3,}|~{3,})[ \t]*\r?$/u.exec(body.slice(cursor, nextEnd))?.[1];
          cursor = nextEnd + 1;
          if (closing?.[0] === fence[0] && closing.length >= fence.length) break;
        }
        index = cursor;
        continue;
      }
      if (!line.trim() || /^(?: {4}|\t)/u.test(line)) {
        stack.length = 0;
        index = lineEnd + 1;
        continue;
      }
    }
    if (body[index] === '\\') { index += 2; continue; }
    if (body[index] === '`') {
      let length = 1;
      while (body[index + length] === '`') length++;
      let closing = body.indexOf('`'.repeat(length), index + length);
      while (closing >= 0 && (body[closing - 1] === '`' || body[closing + length] === '`')) closing = body.indexOf('`'.repeat(length), closing + length);
      if (closing >= 0 && !/\n[ \t]*\n/u.test(body.slice(index, closing))) { index = closing + length; continue; }
      index += length;
      continue;
    }
    const marker = body[index];
    if (marker !== '*' && marker !== '_') { index++; continue; }
    let length = 1;
    while (body[index + length] === marker) length++;
    const previous = body[index - 1] || '\n', next = body[index + length] || '\n';
    const previousSpace = /\s/u.test(previous), nextSpace = /\s/u.test(next);
    const previousPunctuation = punctuation.test(previous), nextPunctuation = punctuation.test(next);
    const leftFlanking = !nextSpace && (!nextPunctuation || previousSpace || previousPunctuation);
    const rightFlanking = !previousSpace && (!previousPunctuation || nextSpace || nextPunctuation);
    const canOpen = leftFlanking && (marker === '*' || !rightFlanking || previousPunctuation);
    const canClose = rightFlanking && (marker === '*' || !leftFlanking || nextPunctuation);
    let remaining = length;
    while (canClose && remaining) {
      let match = stack.length - 1;
      while (match >= 0) {
        const opener = stack[match];
        const multipleOfThree = (opener.canClose || canOpen) && (opener.length + length) % 3 === 0
          && (opener.length % 3 !== 0 || length % 3 !== 0);
        if (opener.marker === marker && !multipleOfThree) break;
        match--;
      }
      if (match < 0) break;
      const opener = stack[match], used = opener.remaining >= 2 && remaining >= 2 ? 2 : 1;
      const openStart = opener.start + opener.remaining - used, closeStart = index + length - remaining;
      ranges.push({ format: used === 2 ? 'bold' : 'italic', openStart, openEnd: openStart + used, closeStart, closeEnd: closeStart + used });
      stack.splice(match + 1);
      opener.remaining -= used;
      remaining -= used;
      if (!opener.remaining) stack.splice(match, 1);
    }
    if (canOpen && remaining) stack.push({ marker, start: index + length - remaining, remaining, length, canClose });
    index += length;
  }
  return ranges;
}

function includesRange(body: string, start: number, end: number, range: EmphasisRange) {
  return start >= range.openEnd && end <= range.closeStart
    || start <= range.openStart && end >= range.closeEnd
      && onlyEmphasis(body.slice(start, range.openStart)) && onlyEmphasis(body.slice(range.closeEnd, end));
}

/** Source selections keep the stored Markdown unchanged until a formatting command is applied. */
export function articleSelectionFormats(body: string, start: number, end: number): Partial<Record<ArticleFormat, boolean>> {
  const selected = selection(body, start, end), result: Partial<Record<ArticleFormat, boolean>> = {};
  for (const range of emphasisRanges(body)) if (includesRange(body, selected.start, selected.end, range)) result[range.format] = true;
  const lines = selectedLines(body, selected.start, selected.end);
  const nonblank = body.slice(lines.start, lines.end).split('\n').filter(line => line.trim());
  const format = nonblank.length ? lineParts(nonblank[0]).format : undefined;
  if (format && nonblank.every(line => lineParts(line).format === format)) result[format] = true;
  return result;
}

/** Apply or remove one selected format; null leaves an over-limit edit untouched. */
export function formatArticleSelection(body: string, start: number, end: number, format: ArticleFormat, language: 'en' | 'ar' = 'en'): ArticleSelection | null {
  const selected = selection(body, start, end);
  start = selected.start; end = selected.end;
  if (format === 'bold' || format === 'italic') {
    const text = body.slice(start, end);
    if (text.trim()) { start += text.length - text.trimStart().length; end -= text.length - text.trimEnd().length; }
    else start = end;
    const range = emphasisRanges(body).find(value => value.format === format && includesRange(body, start, end, value)
      && (start <= value.openStart || onlyEmphasis(body.slice(value.openEnd, start)) && onlyEmphasis(body.slice(end, value.closeStart))));
    if (range) {
      const edits = [{ start: range.openStart, end: range.openEnd }, { start: range.closeStart, end: range.closeEnd }];
      const move = (position: number) => position - edits.reduce((removed, edit) => removed + Math.max(0, Math.min(position, edit.end) - edit.start), 0);
      const updated = body.slice(0, range.openStart) + body.slice(range.openEnd, range.closeStart) + body.slice(range.closeEnd);
      return { body: updated, start: move(start), end: move(end) };
    }
    const marker = format === 'bold' ? '**' : '*', content = body.slice(start, end) || (language === 'ar' ? 'النص' : 'Text');
    const updated = body.slice(0, start) + marker + content + marker + body.slice(end);
    return updated.length > MAX_LENGTH ? null : { body: updated, start: start + marker.length, end: start + marker.length + content.length };
  }
  const lines = selectedLines(body, start, end), source = body.slice(lines.start, lines.end).split('\n');
  const nonblank = source.filter(line => line.trim());
  const remove = nonblank.length > 0 && nonblank.every(line => lineParts(line).format === format);
  let number = 0;
  const placeholder = format === 'heading' || format === 'subheading' ? language === 'ar' ? 'عنوان فرعي' : 'Section heading' : language === 'ar' ? 'نص القائمة' : 'List item';
  const content = nonblank.length ? source : source.map((line, index) => index === source.length - 1 ? line.replace(/\r?$/u, ending => placeholder + ending) : line);
  const updatedLines = content.map(line => {
    if (!line.trim()) return line;
    const parts = lineParts(line);
    if (remove) return parts.indent + parts.text;
    const prefix = format === 'heading' ? '## ' : format === 'subheading' ? '### ' : format === 'bullets' ? '- ' : format === 'numbered' ? `${++number}. ` : '> ';
    return parts.indent + prefix + parts.text;
  }).join('\n');
  const updated = body.slice(0, lines.start) + updatedLines + body.slice(lines.end);
  return updated.length > MAX_LENGTH ? null : { body: updated, start: lines.start, end: lines.start + updatedLines.length };
}
