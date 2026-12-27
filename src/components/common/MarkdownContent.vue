<script setup lang="ts">
import { computed } from 'vue';
import { renderArticleMarkdown } from '../../../shared/article-markdown.mjs';

const props = withDefaults(defineProps<{
  content: string;
  headingLevel?: 2 | 3 | 4;
  direction?: 'auto' | 'rtl' | 'ltr';
}>(), { headingLevel: 2, direction: 'auto' });
const html = computed(() => renderArticleMarkdown(props.content, { headingLevel: props.headingLevel }));
</script>

<template>
  <!-- eslint-disable vue/no-v-html -- The shared renderer escapes source HTML and validates every link. -->
  <div
    class="markdown-content"
    :dir="direction"
    v-html="html"
  />
  <!-- eslint-enable vue/no-v-html -->
</template>

<style scoped>
.markdown-content { min-width: 0; line-height: 1.9; overflow-wrap: anywhere; white-space: normal; }
.markdown-content :deep(p) { margin: 0 0 1em; }
.markdown-content :deep(:is(h2,h3,h4,h5,h6)) { margin: 1.4em 0 .55em; color: #25397c; font-weight: 750; line-height: 1.6; }
.markdown-content :deep(h2) { font-size: 1.4em; }
.markdown-content :deep(h3) { font-size: 1.25em; }
.markdown-content :deep(:is(h4,h5,h6)) { font-size: 1.1em; }
.markdown-content :deep(:is(ul,ol)) { margin: .7em 0 1.1em; padding-inline-start: 1.7em; }
.markdown-content :deep(li) { margin: .3em 0; }
.markdown-content :deep(blockquote) { margin: 1.1em 0; padding: .65em 1em; border-inline-start: 3px solid #f57e20; background: #f0f3fa; }
.markdown-content :deep(pre) { max-width: 100%; overflow: auto; padding: 1em; border: 1px solid #dce4f0; border-radius: 8px; background: #f0f3fa; direction: ltr; text-align: left; white-space: pre; }
.markdown-content :deep(code) { padding: .12em .3em; border-radius: 4px; background: #edf1f8; font-size: .86em; }
.markdown-content :deep(pre code) { padding: 0; background: transparent; }
.markdown-content :deep(hr) { margin: 1.5em 0; border: 0; border-top: 1px solid #d5deec; }
.markdown-content :deep(a) { color: #25397c; text-decoration: underline; text-underline-offset: 3px; overflow-wrap: anywhere; }
.markdown-content :deep(a:focus-visible) { outline: 2px solid #b3561e; outline-offset: 3px; }
.markdown-content :deep(.article-image) { display: block; max-width: 100%; height: auto; margin: 1.2em auto; border-radius: 10px; }
.markdown-content :deep(.article-video) { display: block; width: 100%; margin: 1.2em 0; }
.markdown-content :deep(.article-video iframe), .markdown-content :deep(.article-video video) { display: block; width: 100%; max-width: 100%; aspect-ratio: 16 / 9; border: 0; border-radius: 10px; background: #17233a; }
.markdown-content :deep(.article-video video) { object-fit: contain; }
.markdown-content :deep(> :first-child) { margin-top: 0; }
.markdown-content :deep(> :last-child), .markdown-content :deep(blockquote p:last-child) { margin-bottom: 0; }
</style>
