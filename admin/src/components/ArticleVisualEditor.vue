<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import { Editor, EditorContent, Node, Extension, type JSONContent } from '@tiptap/vue-3';
import StarterKit from '@tiptap/starter-kit';
import { EditorState, Plugin } from '@tiptap/pm/state';
import { articleLinkUrl, articleLinkMarkup } from '../../../shared/article-links.mjs';
import { articleImageUrl, articleImageMarkup, articleVideoUrl, articleVideoMarkup } from '../../../shared/article-media.mjs';
import { parseVisualArticle, serializeVisualArticle } from '../articleVisualDocument';

type Format = 'bold' | 'italic' | 'heading' | 'subheading' | 'bullets' | 'numbered' | 'quote';
export interface VisualSelection { from: number; to: number; text?: string }
export interface VisualEditorState { active: Partial<Record<Format, boolean>>; canUndo: boolean; canRedo: boolean }
const props = withDefaults(defineProps<{ modelValue: string; disabled?: boolean; locale?: 'ar' | 'en'; id: string; describedBy?: string; invalid?: boolean; placeholder?: string }>(), { disabled: false, locale: 'en', describedBy: '', invalid: false, placeholder: '' });
const emit = defineEmits<{ 'update:modelValue': [value: string]; 'state-change': [value: VisualEditorState]; 'request-link': []; 'format-error': [message: string] }>();
const editor = shallowRef<Editor>();
const error = ref('');
const empty = ref(true);
let lastEmitted = props.modelValue;
let loadingExternal = false;
const limitMessage = () => props.locale === 'ar' ? 'يتجاوز هذا التعديل حد الخبر البالغ 20,000 حرف.' : 'This edit would exceed the article’s 20,000 character limit.';

const ArticleImage = Node.create({
  name: 'articleImage', inline: true, group: 'inline', atom: true, draggable: true,
  addAttributes: () => ({ src: { default: '' }, alt: { default: 'Image' } }),
  parseHTML: () => [{ tag: 'img[src]', getAttrs: node => { const element = node as HTMLElement; const src = articleImageUrl(element.getAttribute('src')); return src ? { src, alt: element.getAttribute('alt') || 'Image' } : false; } }],
  renderHTML({ node }) {
    const src = articleImageUrl(node.attrs.src);
    return src ? ['img', { src, alt: node.attrs.alt || 'Image', class: 'article-image', loading: 'lazy', decoding: 'async', referrerpolicy: 'no-referrer' }] : ['span', {}, 'Image'];
  },
});
const ArticleVideo = Node.create({
  name: 'articleVideo', inline: true, group: 'inline', atom: true, draggable: true,
  addAttributes: () => ({ src: { default: '' }, title: { default: 'Video' } }),
  parseHTML: () => [{ tag: 'span[data-article-video]', getAttrs: node => { const element = node as HTMLElement; const source = articleVideoUrl(element.getAttribute('data-article-video')); return source ? { src: source.url, title: element.getAttribute('aria-label') || 'Video' } : false; } }],
  renderHTML({ node }) {
    const source = articleVideoUrl(node.attrs.src), title = String(node.attrs.title || 'Video');
    if (!source) return ['span', {}, title];
    const attributes = { class: 'article-video', 'data-article-video': source.url, 'aria-label': title, contenteditable: 'false' };
    if (source.kind === 'file') return ['span', attributes, ['video', { controls: 'controls', preload: 'metadata', 'aria-label': title }, ['source', { src: source.url, type: source.mimeType }]]];
    return ['span', attributes, ['iframe', { src: source.embedUrl, title, loading: 'lazy', referrerpolicy: 'strict-origin-when-cross-origin', allow: 'fullscreen; picture-in-picture', allowfullscreen: 'true' }]];
  },
});

function publishState() {
  const value = editor.value;
  if (!value) return;
  empty.value = value.isEmpty;
  emit('state-change', { active: { bold: value.isActive('bold'), italic: value.isActive('italic'), heading: value.isActive('heading', { level: 2 }), subheading: value.isActive('heading', { level: 3 }), bullets: value.isActive('bulletList'), numbered: value.isActive('orderedList'), quote: value.isActive('blockquote') }, canUndo: value.can().undo(), canRedo: value.can().redo() });
}
function focus() { if (!props.disabled) editor.value?.view.focus(); }
function selection(): VisualSelection {
  const value = editor.value;
  if (!value) return { from: 1, to: 1, text: '' };
  const { from, to } = value.state.selection;
  return { from, to, text: value.state.doc.textBetween(from, to, '\n') };
}
function restoreSelection(range: VisualSelection) {
  const value = editor.value;
  if (!value || props.disabled) return;
  const maximum = value.state.doc.content.size;
  value.commands.setTextSelection({ from: Math.max(0, Math.min(range.from, maximum)), to: Math.max(0, Math.min(range.to, maximum)) });
  focus();
}
function format(kind: Format) {
  const value = editor.value;
  if (!value || props.disabled) return;
  const commands = value.chain();
  if (kind === 'bold') commands.toggleBold();
  else if (kind === 'italic') commands.toggleItalic();
  else if (kind === 'heading' || kind === 'subheading') commands.toggleHeading({ level: kind === 'heading' ? 2 : 3 });
  else if (kind === 'bullets') commands.toggleBulletList();
  else if (kind === 'numbered') commands.toggleOrderedList();
  else commands.toggleBlockquote();
  commands.run();
  focus(); publishState();
}
function insert(kind: 'link' | 'image' | 'video', url: string, label: string, range: VisualSelection): boolean {
  const value = editor.value;
  if (!value || props.disabled || range.from < 0 || range.to > value.state.doc.content.size || range.from > range.to) return false;
  let content: JSONContent;
  if (kind === 'link') {
    const href = articleLinkUrl(url);
    if (!href || !articleLinkMarkup(label, href)) return false;
    content = { type: 'text', text: label.trim() || href, marks: [{ type: 'link', attrs: { href } }] };
  } else if (kind === 'image') {
    const src = articleImageUrl(url);
    if (!src || !articleImageMarkup(label, src)) return false;
    content = { type: 'articleImage', attrs: { src, alt: label.trim() || 'Image' } };
  } else {
    const source = articleVideoUrl(url);
    if (!source || !articleVideoMarkup(label, source.url)) return false;
    content = { type: 'articleVideo', attrs: { src: source.url, title: label.trim() || 'Video' } };
  }
  const before = value.state.doc;
  value.commands.insertContentAt({ from: range.from, to: range.to }, content);
  return !value.state.doc.eq(before);
}
function undo() { if (!props.disabled) { editor.value?.commands.undo(); focus(); } }
function redo() { if (!props.disabled) { editor.value?.commands.redo(); focus(); } }

function editorAttributes() {
  return { id: props.id, role: 'textbox', 'aria-label': props.locale === 'ar' ? 'نص الخبر' : 'Article text', 'aria-multiline': 'true', 'aria-disabled': String(props.disabled), 'aria-readonly': String(props.disabled), 'aria-invalid': String(props.invalid), 'aria-describedby': props.describedBy, 'data-placeholder': props.placeholder, dir: 'auto', tabindex: props.disabled ? '-1' : '0', class: 'article-visual-surface' };
}
function loadSource(source: string) {
  const value = editor.value;
  if (!value) return;
  loadingExternal = true;
  error.value = '';
  const document = parseVisualArticle(source, value.schema);
  // A source replacement starts a fresh document history. Echoes of this
  // editor's own updates never take this path and retain selection and Undo.
  value.view.updateState(EditorState.create({ schema: value.schema, doc: document, plugins: value.state.plugins }));
  loadingExternal = false;
  lastEmitted = source;
  publishState();
}

onMounted(() => {
  editor.value = new Editor({
    injectCSS: false,
    extensions: [StarterKit.configure({ heading: { levels: [2, 3, 4, 5, 6] }, underline: false, link: { openOnClick: false, autolink: false, linkOnPaste: false, isAllowedUri: url => Boolean(articleLinkUrl(url)) } }), ArticleImage, ArticleVideo,
      Extension.create({ name: 'articleEditorControls', addKeyboardShortcuts: () => ({ 'Mod-k': () => { if (!props.disabled) emit('request-link'); return true; } }), addProseMirrorPlugins: () => [new Plugin({ filterTransaction(transaction) {
        if (!transaction.docChanged || loadingExternal) return true;
        const valid = serializeVisualArticle(transaction.doc).length <= 20000;
        if (!valid) { error.value = limitMessage(); emit('format-error', error.value); }
        return valid;
      } })] }),
    ],
    editable: !props.disabled,
    content: '',
    editorProps: {
      attributes: editorAttributes(),
      handlePaste(_view, event) {
        if (props.disabled) return true;
        const text = event.clipboardData?.getData('text/plain') || '';
        event.preventDefault();
        if (!text || !editor.value) return true;
        const video = articleVideoUrl(text.trim());
        if (video) insert('video', video.url, '', selection());
        else editor.value.commands.insertContent(parseVisualArticle(text, editor.value.schema).toJSON().content || []);
        return true;
      },
      handleDrop: () => true,
    },
    onUpdate({ editor: value }) {
      if (loadingExternal) return;
      const markdown = serializeVisualArticle(value.state.doc);
      error.value = ''; emit('format-error', ''); lastEmitted = markdown;
      emit('update:modelValue', markdown); publishState();
    },
    onSelectionUpdate: publishState,
    onTransaction: publishState,
  });
  loadSource(props.modelValue);
});
watch(() => props.modelValue, value => {
  if (!editor.value || value === lastEmitted) return;
  loadSource(value);
});
watch(() => props.disabled, value => editor.value?.setEditable(!value, false));
watch(() => [props.id, props.describedBy, props.invalid, props.placeholder, props.disabled, props.locale] as const, () => {
  editor.value?.setOptions({ editorProps: { attributes: editorAttributes() } });
}, { flush: 'post' });
onBeforeUnmount(() => editor.value?.destroy());
defineExpose({ format, selection, insert, restoreSelection, focus, undo, redo });
</script>

<template>
  <div
    class="article-visual-editor"
    :class="{ 'is-empty': empty }"
    :data-placeholder="placeholder"
  >
    <EditorContent :editor="editor" />
    <p
      v-if="error"
      class="article-visual-error"
      role="alert"
    >
      {{ error }}
    </p>
  </div>
</template>

<style scoped>
.article-visual-editor { min-width: 0; }
.article-visual-editor :deep(.ProseMirror) { position: relative; white-space: pre-wrap; white-space: break-spaces; word-wrap: break-word; font-variant-ligatures: none; }
.article-visual-editor :deep([contenteditable=false]) { white-space: normal; }
.article-visual-editor :deep(img.ProseMirror-separator) { display: inline !important; width: 0 !important; height: 0 !important; margin: 0 !important; padding: 0 !important; border: 0 !important; }
.article-visual-editor :deep(.ProseMirror-gapcursor) { display: none; position: absolute; margin: 0; pointer-events: none; }
.article-visual-editor :deep(.ProseMirror-gapcursor::after) { content: ''; position: absolute; top: -2px; width: 18px; border-top: 1px solid #25397c; }
.article-visual-editor :deep(.ProseMirror-focused .ProseMirror-gapcursor) { display: block; }
.article-visual-editor :deep(.ProseMirror-hideselection) { caret-color: transparent; }
.article-visual-editor :deep(.article-visual-surface) { min-height: 360px; padding: 18px; border: 1px solid #dbe2ed; border-radius: 0 0 8px 8px; color: #293c60; background: #fff; font-size: 1rem; line-height: 1.9; overflow-wrap: anywhere; outline-offset: 2px; }
.article-visual-editor :deep(.article-visual-surface:focus) { outline: 2px solid #f57e20; }
.article-visual-editor :deep(.article-visual-surface[contenteditable=false]) { background: #f9fafc; color: #66738a; }
.article-visual-editor :deep(p) { margin: 0 0 1em; }
.article-visual-editor :deep(p:last-child) { margin-bottom: 0; }
.article-visual-editor :deep(:is(h2,h3,h4,h5,h6)) { margin: 1.1em 0 .5em; color: #25397c; font-weight: 750; line-height: 1.6; }
.article-visual-editor :deep(h2) { font-size: 1.4em; }
.article-visual-editor :deep(h3) { font-size: 1.2em; }
.article-visual-editor :deep(:is(ul,ol)) { padding-inline-start: 1.8em; margin: 1em 0; list-style: revert; }
.article-visual-editor :deep(li) { margin: .25em 0; }
.article-visual-editor :deep(blockquote) { margin: 1em 0; padding: .5em 1em; border-inline-start: 3px solid #f57e20; background: #f0f3fa; }
.article-visual-editor :deep(pre) { max-width: 100%; padding: 16px; overflow: auto; white-space: pre; direction: ltr; border-radius: 8px; background: #edf1f8; }
.article-visual-editor :deep(code) { padding: .1em .25em; border-radius: 4px; background: #edf1f8; }
.article-visual-editor :deep(pre code) { padding: 0; background: transparent; }
.article-visual-editor :deep(a) { color: #25397c; text-decoration: underline; }
.article-visual-editor :deep(.article-image) { display: block; max-width: 100%; max-height: 560px; width: auto; height: auto; object-fit: contain; margin: 1em auto; border-radius: 8px; }
.article-visual-editor :deep(.article-video) { display: block; width: 100%; margin: 1em 0; aspect-ratio: 16 / 9; overflow: hidden; border: 1px solid #dce3ef; border-radius: 8px; background: #14213d; }
.article-visual-editor :deep(.article-video iframe), .article-visual-editor :deep(.article-video video) { display: block; width: 100%; height: 100%; border: 0; object-fit: contain; }
.article-visual-editor :deep(.ProseMirror-selectednode) { outline: 3px solid #f57e20; outline-offset: 3px; }
.article-visual-editor.is-empty { position: relative; }
.article-visual-editor.is-empty::before { position: absolute; z-index: 1; inset-inline-start: 19px; top: 19px; color: #9aa5b6; content: attr(data-placeholder); pointer-events: none; line-height: 1.9; }
.article-visual-error { margin: 10px 0; font-size: .8125rem; color: #a94f44; }
</style>
