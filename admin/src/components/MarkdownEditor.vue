<script setup lang="ts">
import { computed, nextTick, ref } from 'vue';
import MarkdownContent from '../../../src/components/common/MarkdownContent.vue';
import { validateArticleMarkdown } from '../../../shared/article-markdown.mjs';
import { articleLinkMarkup, articleLinkUrl } from '../../../shared/article-links.mjs';

const props = withDefaults(defineProps<{
  modelValue: string;
  id: string;
  label?: string;
  maxLength?: number;
  direction?: 'auto' | 'rtl' | 'ltr';
  lang?: string;
  disabled?: boolean;
  required?: boolean;
  error?: string;
  invalid?: boolean;
  describedBy?: string;
  rows?: number;
  headingLevel?: 2 | 3 | 4;
}>(), { label: '', maxLength: 20000, direction: 'auto', lang: undefined, disabled: false, required: false, error: '', invalid: false, describedBy: '', rows: 8, headingLevel: 2 });
const emit = defineEmits<{ (event: 'update:modelValue', value: string): void }>();
const editor = ref<InstanceType<typeof window.HTMLTextAreaElement> | null>(null);
const preview = ref<InstanceType<typeof window.HTMLElement> | null>(null);
const checked = ref(false);
const previewVisible = ref(false);
const insertionError = ref('');
const value = computed({ get: () => props.modelValue, set: next => { insertionError.value = ''; emit('update:modelValue', next); } });
const issues = computed(() => validateArticleMarkdown(props.modelValue));
const descriptions = computed(() => [props.describedBy, `${props.id}-markdown-help`, insertionError.value && `${props.id}-format-error`].filter(Boolean).join(' '));
const tools = [['heading', 'Heading'], ['subheading', 'Subheading'], ['bold', 'Bold'], ['italic', 'Italic'], ['bullets', 'Bullet list'], ['numbered', 'Numbered list'], ['quote', 'Quote'], ['code', 'Code']] as const;
type Format = typeof tools[number][0];

async function replace(start: number, end: number, insertion: string, selectionStart: number, selectionEnd: number) {
  if (props.modelValue.length - (end - start) + insertion.length > props.maxLength) {
    insertionError.value = `This formatting would exceed the ${props.maxLength.toLocaleString('en')}-character limit.`;
    return;
  }
  value.value = props.modelValue.slice(0, start) + insertion + props.modelValue.slice(end);
  checked.value = true;
  await nextTick();
  editor.value?.focus();
  editor.value?.setSelectionRange(selectionStart, selectionEnd);
}

async function format(kind: Format) {
  if (props.disabled) return;
  const body = props.modelValue;
  let start = editor.value?.selectionStart ?? body.length;
  let end = editor.value?.selectionEnd ?? start;
  const block = ['heading', 'subheading', 'bullets', 'numbered', 'quote'].includes(kind);
  const arabic = props.lang === 'ar' || props.direction === 'rtl';
  if (block) {
    start = start === 0 ? 0 : body.lastIndexOf('\n', start - 1) + 1;
    const nextBreak = body.indexOf('\n', end > start && body[end - 1] === '\n' ? end - 1 : end);
    end = nextBreak < 0 ? body.length : nextBreak;
    const placeholder = kind === 'heading' || kind === 'subheading' ? (arabic ? 'عنوان فرعي' : 'Section heading') : (arabic ? 'النص' : 'Text');
    let number = 0;
    const insertion = (body.slice(start, end) || placeholder).split('\n').map(line => {
      if (!line.trim()) return line;
      const clean = line.replace(/^\s*(?:#{1,6}\s+|[-+*]\s+|\d+[.)]\s+|>\s*)/u, '');
      const prefix = kind === 'heading' ? '## ' : kind === 'subheading' ? '### ' : kind === 'bullets' ? '- ' : kind === 'numbered' ? `${++number}. ` : '> ';
      return prefix + clean;
    }).join('\n');
    await replace(start, end, insertion, start, start + insertion.length);
  } else {
    const text = body.slice(start, end) || (arabic ? 'النص' : 'Text');
    const marker = kind === 'bold' ? '**' : kind === 'code' ? '`'.repeat((text.match(/`+/g) || []).reduce((longest, run) => Math.max(longest, run.length), 0) + 1) : '*';
    const padding = kind === 'code' && (text.startsWith('`') || text.endsWith('`') || /^ .+ $/s.test(text) && /\S/.test(text)) ? ' ' : '';
    const selectionStart = start + marker.length + padding.length;
    await replace(start, end, marker + padding + text + padding + marker, selectionStart, selectionStart + text.length);
  }
}

async function addLink() {
  if (props.disabled) return;
  let start = editor.value?.selectionStart ?? props.modelValue.length;
  let end = editor.value?.selectionEnd ?? start;
  const selected = props.modelValue.slice(start, end);
  if (selected.trim()) { start += selected.length - selected.trimStart().length; end -= selected.length - selected.trimEnd().length; }
  else start = end;
  const address = window.prompt('Link URL (http:// or https://)');
  if (address === null) return;
  const href = articleLinkUrl(address);
  if (!href) { insertionError.value = 'Enter a full HTTP or HTTPS URL without login details or spaces.'; return; }
  const markup = articleLinkMarkup(props.modelValue.slice(start, end), href);
  if (!markup) { insertionError.value = 'Select link text on one line, without brackets or backslashes, then add the link again.'; return; }
  const before = props.modelValue.slice(0, start), after = props.modelValue.slice(end);
  const insertion = `${start === end && before && !/\s$/.test(before) ? ' ' : ''}${markup}${start === end && after && !/^\s/.test(after) ? ' ' : ''}`;
  await replace(start, end, insertion, start + insertion.length, start + insertion.length);
}

function shortcut(event: InstanceType<typeof window.KeyboardEvent>) {
  if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return;
  const key = event.key.toLowerCase();
  if (!['b', 'i', 'k'].includes(key)) return;
  event.preventDefault();
  if (key === 'k') void addLink(); else void format(key === 'b' ? 'bold' : 'italic');
}

async function showPreview() {
  previewVisible.value = !previewVisible.value;
  checked.value = true;
  await nextTick();
  if (previewVisible.value) preview.value?.focus({ preventScroll: true });
}
</script>

<template>
  <div class="markdown-editor">
    <label
      v-if="label"
      :for="id"
    >{{ label }}</label>
    <div
      class="markdown-toolbar"
      role="group"
      :aria-label="`${label || 'Content'} Markdown formatting`"
    >
      <button
        v-for="tool in tools"
        :key="tool[0]"
        type="button"
        :disabled="disabled"
        @mousedown.prevent
        @click="format(tool[0])"
      >
        {{ tool[1] }}
      </button>
      <button
        type="button"
        :disabled="disabled"
        @mousedown.prevent
        @click="addLink"
      >
        Add link
      </button>
    </div>
    <textarea
      :id="id"
      ref="editor"
      v-model="value"
      :dir="direction"
      :lang="lang"
      :maxlength="maxLength"
      :rows="rows"
      :required="required"
      :disabled="disabled"
      :aria-invalid="invalid || Boolean(error || insertionError)"
      :aria-describedby="descriptions"
      @paste="checked = true"
      @keydown="shortcut"
    />
    <p
      :id="`${id}-markdown-help`"
      class="markdown-help"
    >
      Paste Markdown or plain text. Use ## for a section heading and ### for a subsection. Previews update as you type.
    </p>
    <p
      v-if="insertionError"
      :id="`${id}-format-error`"
      class="markdown-error"
      role="alert"
    >
      {{ insertionError }}
    </p>
    <div class="markdown-actions">
      <button
        type="button"
        :aria-expanded="previewVisible"
        :aria-controls="`${id}-preview`"
        @click="showPreview"
      >
        {{ previewVisible ? 'Hide preview' : 'Preview content' }}
      </button>
      <button
        type="button"
        @click="checked = true"
      >
        Check formatting
      </button>
      <details><summary>Markdown guide</summary><ul><li><code>## Heading</code> and <code>### Subheading</code></li><li><code>**Bold**</code>, <code>*italic*</code> and <code>~~strikethrough~~</code></li><li><code>- List item</code> or <code>1. Numbered item</code></li><li><code>&gt; Quote</code>, <code>`code`</code> and <code>---</code></li><li><code>[Link label](https://example.com)</code></li></ul><p>Separate paragraphs with a blank line. Use the image upload field for artwork. Formatting suggestions do not change the source text.</p></details>
    </div>
    <div
      v-if="checked && modelValue.trim()"
      class="markdown-check"
      :class="{ 'has-issues': issues.length }"
      role="status"
    >
      <template v-if="issues.length">
        <strong>Review these formatting suggestions:</strong><ul>
          <li
            v-for="(issue, index) in issues"
            :key="index"
          >
            Line {{ issue.line }}: {{ issue.message }}
          </li>
        </ul>
      </template>
      <span v-else>Markdown check passed. Review the preview before saving.</span>
    </div>
    <section
      v-if="previewVisible"
      :id="`${id}-preview`"
      ref="preview"
      class="markdown-preview"
      tabindex="-1"
      :aria-label="`${label || 'Content'} live preview`"
    >
      <p class="markdown-preview-title">
        <strong>Live preview</strong>
      </p>
      <MarkdownContent
        v-if="modelValue.trim()"
        :content="modelValue"
        :direction="direction"
        :heading-level="headingLevel"
        :lang="lang"
      />
      <p
        v-else
        class="markdown-help"
      >
        Your formatted content will appear here.
      </p>
    </section>
  </div>
</template>

<style scoped>
.markdown-editor { min-width: 0; }
.markdown-editor>label { display: block; margin-bottom: 8px; color: #354765; font-size: 13px; font-weight: 650; }
.markdown-toolbar { display: flex; flex-wrap: wrap; gap: 6px; margin: 8px 0; }
.markdown-toolbar button { min-height: 38px; padding: 7px 10px; border: 1px solid #d7dfea; border-radius: 7px; background: #fff; color: #354765; font: inherit; font-size: 12px; line-height: 1.5; }
.markdown-toolbar button:hover:not(:disabled) { background: #edf2fc; border-color: #bac8e2; }
.markdown-editor>textarea { display: block; width: 100%; min-height: 140px; padding: 12px 14px; border: 1px solid #cbd5e5; border-radius: 8px; background: #fcfdff; color: #253957; font: inherit; line-height: 1.9; resize: vertical; }
.markdown-help,.markdown-actions { color: #586b88; font-size: 12px; line-height: 1.8; }
.markdown-help { margin: 8px 0 0; }
.markdown-error { margin: 8px 0; color: #994b41; font-size: 13px; line-height: 1.8; }
.markdown-actions { display: flex; align-items: flex-start; flex-wrap: wrap; gap: 8px 18px; margin-top: 5px; }
.markdown-actions>button,.markdown-actions summary { display: inline-flex; align-items: center; min-height: 40px; padding: 7px 0; border: 0; background: none; color: #25397c; font: inherit; font-size: 12px; text-decoration: underline; text-underline-offset: 3px; cursor: pointer; }
.markdown-actions details { flex: 1; min-width: 150px; }
.markdown-actions ul,.markdown-check ul { margin: 7px 0; padding-inline-start: 20px; }
.markdown-editor :is(button,summary,textarea):focus-visible { outline: 3px solid #f57e20; outline-offset: 3px; }
.markdown-check { margin-top: 10px; padding: 12px 14px; border: 1px solid #d1e6dc; border-radius: 9px; background: #f1f9f5; color: #305f49; font-size: 12px; line-height: 1.8; }
.markdown-check.has-issues { border-color: #ecd6b1; background: #fff9ee; color: #765326; }
.markdown-preview { margin-top: 14px; padding: 18px; border: 1px solid #dce4f0; border-radius: 10px; background: #fafbfd; color: #465d80; font-size: 14px; }
.markdown-preview-title { margin: 0 0 14px; color: #25397c; font-size: 14px; }
</style>
