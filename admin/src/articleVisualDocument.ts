import MarkdownIt, { type Token } from 'markdown-it';
import type { Node as ProseMirrorNode, Schema } from '@tiptap/pm/model';
import { MarkdownParser, MarkdownSerializer, defaultMarkdownSerializer } from 'prosemirror-markdown';
import { articleMarkdownEditorTokens } from '../../shared/article-markdown.mjs';
import { parseArticleMedia, type ArticleMediaToken } from '../../shared/article-media.mjs';
import { articleLinkUrl } from '../../shared/article-links.mjs';

const mediaOf = (token: Token) => token.meta as unknown as ArticleMediaToken;

function editorTokens(tokens: Token[]): Token[] {
  for (const token of tokens) {
    if (token.type === 'article_literal') token.type = 'text';
    if (token.type === 'article_media') token.type = mediaOf(token).kind === 'image' ? 'article_image' : 'article_video';
    if (token.children) editorTokens(token.children);
  }
  return tokens;
}

/** Reuse the public parser, including its literal HTML and strict URL rules. */
export function parseVisualArticle(value: string, schema: Schema): ProseMirrorNode {
  const tokenizer = new MarkdownIt({ html: false });
  tokenizer.parse = source => editorTokens(articleMarkdownEditorTokens(source));
  return new MarkdownParser(schema, tokenizer, {
    paragraph: { block: 'paragraph' },
    blockquote: { block: 'blockquote' },
    bullet_list: { block: 'bulletList' },
    ordered_list: { block: 'orderedList', getAttrs: token => ({ start: Number(token.attrGet('start') || 1) }) },
    list_item: { block: 'listItem' },
    heading: { block: 'heading', getAttrs: token => ({ level: Number(token.tag.slice(1)) }) },
    fence: { block: 'codeBlock', getAttrs: token => ({ language: token.info || null }) },
    code_block: { block: 'codeBlock' },
    hr: { node: 'horizontalRule' },
    hardbreak: { node: 'hardBreak' },
    softbreak: { node: 'hardBreak' },
    em: { mark: 'italic' },
    strong: { mark: 'bold' },
    s: { mark: 'strike' },
    code_inline: { mark: 'code' },
    link: { mark: 'link', getAttrs: token => ({ href: token.attrGet('href') }) },
    article_image: { node: 'articleImage', getAttrs: token => ({ src: mediaOf(token).url, alt: mediaOf(token).label }) },
    article_video: { node: 'articleVideo', getAttrs: token => ({ src: mediaOf(token).url, title: mediaOf(token).label }) },
  }).parse(value);
}

function mediaSource(kind: 'image' | 'video', node: ProseMirrorNode): string | null {
  const label = String(node.attrs[kind === 'image' ? 'alt' : 'title'] || (kind === 'image' ? 'Image' : 'Video'));
  const target = String(node.attrs.src || '').replace(/\(/gu, '%28').replace(/\)/gu, '%29');
  const candidate = `${kind === 'image' ? '!' : '@'}[${label}](${target})`;
  return parseArticleMedia(candidate) ? candidate : null;
}

const defaults = defaultMarkdownSerializer;
const serializer = new MarkdownSerializer({
  paragraph: defaults.nodes.paragraph,
  blockquote: defaults.nodes.blockquote,
  heading: defaults.nodes.heading,
  horizontalRule: defaults.nodes.horizontal_rule,
  listItem: defaults.nodes.list_item,
  text: defaults.nodes.text,
  hardBreak(state) { state.write('\n'); },
  codeBlock(state, node) {
    const longest = (node.textContent.match(/`{3,}/gu) || []).reduce((length, run) => Math.max(length, run.length), 2);
    const fence = '`'.repeat(longest + 1);
    state.write(`${fence}${node.attrs.language || ''}\n`);
    state.text(node.textContent, false);
    state.write(`\n${fence}`);
    state.closeBlock(node);
  },
  bulletList(state, node) { state.renderList(node, '  ', () => '- '); },
  orderedList(state, node) {
    const start = Number(node.attrs.start) || 1;
    const width = String(start + node.childCount - 1).length;
    state.renderList(node, ' '.repeat(width + 2), index => `${' '.repeat(width - String(start + index).length)}${start + index}. `);
  },
  articleImage(state, node) {
    const value = mediaSource('image', node);
    if (value) state.write(value); else state.text(String(node.attrs.alt || 'Image'));
  },
  articleVideo(state, node) {
    const value = mediaSource('video', node);
    if (value) state.write(value); else state.text(String(node.attrs.title || 'Video'));
  },
}, {
  bold: defaults.marks.strong,
  italic: defaults.marks.em,
  code: defaults.marks.code,
  link: {
    open(_state, mark) { return articleLinkUrl(mark.attrs.href) ? '[' : ''; },
    close(_state, mark) {
      const href = articleLinkUrl(mark.attrs.href);
      return href ? `](${href.replace(/\(/gu, '%28').replace(/\)/gu, '%29')})` : '';
    },
    mixable: true,
  },
  strike: { open: '~~', close: '~~', mixable: true, expelEnclosingWhitespace: true },
}, { hardBreakNodeName: 'hardBreak', strict: true });

/** Saved text continues to use the site's established Markdown contract. */
export function serializeVisualArticle(document: ProseMirrorNode): string {
  return serializer.serialize(document, { tightLists: true });
}
