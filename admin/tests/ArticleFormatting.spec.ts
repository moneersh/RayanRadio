import { describe, expect, it } from 'vitest';
import { articleSelectionFormats, formatArticleSelection, type ArticleFormat } from '../src/articleFormatting';

function format(body: string, text: string, kind: ArticleFormat) {
  const start = body.indexOf(text);
  const result = formatArticleSelection(body, start, start + text.length, kind);
  if (!result) throw new Error('The formatting operation should fit the article limit.');
  return result;
}

describe('article source formatting', () => {
  it.each(['bold', 'italic'] as const)('toggles %s on the same inner selection and restores surrounding source', kind => {
    const body = 'Before\n\nSelected words\n\nAfter';
    const applied = format(body, 'Selected words', kind);
    expect(applied.body.slice(applied.start, applied.end)).toBe('Selected words');
    expect(articleSelectionFormats(applied.body, applied.start, applied.end)[kind]).toBe(true);
    const removed = formatArticleSelection(applied.body, applied.start, applied.end, kind);
    expect(removed?.body).toBe(body);
    expect(removed?.body.slice(removed.start, removed.end)).toBe('Selected words');
  });

  it('keeps the other emphasis when toggling either part of triple emphasis', () => {
    expect(format('Before ***both*** after', 'both', 'bold').body).toBe('Before *both* after');
    expect(format('Before ***both*** after', 'both', 'italic').body).toBe('Before **both** after');
    expect(format('Before **bold** after', 'bold', 'italic').body).toBe('Before ***bold*** after');
    expect(format('Before *italic* after', 'italic', 'bold').body).toBe('Before ***italic*** after');
    expect(articleSelectionFormats('***both***', 4, 4)).toMatchObject({ bold: true, italic: true });
  });

  it('recognizes complete formatted selections, underscore emphasis and nested styles without removing unrelated formatting', () => {
    expect(format('Before **bold** after', '**bold**', 'bold').body).toBe('Before bold after');
    expect(format('Before ***both*** after', '***both***', 'bold').body).toBe('Before *both* after');
    expect(format('Before __bold__ after', 'bold', 'bold').body).toBe('Before bold after');
    expect(format('Before **_both_** after', 'both', 'bold').body).toBe('Before _both_ after');
    expect(format('Before **_both_** after', 'both', 'italic').body).toBe('Before **both** after');
    expect(format('**Outside** plain *other*', 'plain', 'bold').body).toBe('**Outside** **plain** *other*');
  });

  it('preserves whitespace outside inline formatting and selects a localized placeholder on an empty caret', () => {
    const result = formatArticleSelection('Before  selected words  after', 6, 24, 'bold');
    expect(result?.body).toBe('Before  **selected words**  after');
    expect(result?.body.slice(result.start, result.end)).toBe('selected words');
    const arabic = formatArticleSelection('نص ', 3, 3, 'italic', 'ar');
    expect(arabic?.body).toBe('نص *النص*');
    expect(arabic?.body.slice(arabic.start, arabic.end)).toBe('النص');
  });

  it.each(['heading', 'subheading', 'bullets', 'numbered', 'quote'] as const)('toggles %s for whole selected lines without touching adjacent paragraphs', kind => {
    const body = 'Before\n\nFirst\nSecond\n\nAfter';
    const applied = format(body, 'First\nSecond', kind);
    expect(articleSelectionFormats(applied.body, applied.start, applied.end)[kind]).toBe(true);
    const removed = formatArticleSelection(applied.body, applied.start, applied.end, kind);
    expect(removed?.body).toBe(body);
    expect(removed?.body.slice(removed.start, removed.end)).toBe('First\nSecond');
  });

  it('switches existing block formats, preserves indentation/blank lines, and numbers nonblank lines consecutively', () => {
    const body = 'Before\n\n  ## First\n\n  > Second\n  - Third\n\nAfter';
    const result = format(body, '  ## First\n\n  > Second\n  - Third', 'numbered');
    expect(result.body).toBe('Before\n\n  1. First\n\n  2. Second\n  3. Third\n\nAfter');
    const removed = formatArticleSelection(result.body, result.start, result.end, 'numbered');
    expect(removed?.body).toBe('Before\n\n  First\n\n  Second\n  Third\n\nAfter');
    expect(formatArticleSelection('- First\nSecond', 0, 8, 'bullets')?.body).toBe('First\nSecond');
  });

  it('keeps CRLF paragraph separators and blank-line whitespace when changing block formatting', () => {
    const body = 'Before\r\n\r\n## First\r\n## Second\r\n\r\nAfter';
    const result = format(body, '## First\r\n## Second', 'heading');
    expect(result.body).toBe('Before\r\n\r\nFirst\r\nSecond\r\n\r\nAfter');
    const empty = formatArticleSelection('  \n  ', 0, 5, 'heading');
    expect(empty?.body).toBe('  \n  ## Section heading');
    const codeThenBold = '```\r\n**code**\r\n```\r\n\r\n**Bold**';
    const caret = codeThenBold.indexOf('Bold') + 1;
    expect(articleSelectionFormats(codeThenBold, caret, caret).bold).toBe(true);
  });

  it('reports caret formats without treating escaped markers, inline code, fenced code or intraword underscores as emphasis', () => {
    expect(articleSelectionFormats('**Bold text**', 5, 5).bold).toBe(true);
    expect(articleSelectionFormats('Plain **bold** and plain', 0, 24).bold).toBeUndefined();
    expect(articleSelectionFormats('\\**literal**', 4, 8).bold).toBeUndefined();
    expect(articleSelectionFormats('`**literal**`', 4, 8).bold).toBeUndefined();
    expect(articleSelectionFormats('```\n**literal**\n```', 7, 11).bold).toBeUndefined();
    expect(articleSelectionFormats('word_under_score', 7, 7).italic).toBeUndefined();
  });

  it('rejects edits beyond the article limit and permits removing formatting at the limit', () => {
    expect(formatArticleSelection('x'.repeat(20000), 0, 20000, 'bold')).toBeNull();
    expect(formatArticleSelection('x'.repeat(19998), 19998, 19998, 'heading')).toBeNull();
    const body = `**${'x'.repeat(19996)}**`;
    expect(formatArticleSelection(body, 2, 19998, 'bold')?.body).toHaveLength(19996);
  });
});
