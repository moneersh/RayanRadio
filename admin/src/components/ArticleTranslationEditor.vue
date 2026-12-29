<script setup lang="ts">
import { computed } from 'vue';
import type { PublishingTranslationDraft } from '../publishing';
import MarkdownEditor from './MarkdownEditor.vue';

const props = withDefaults(defineProps<{
  modelValue: PublishingTranslationDraft;
  disabled?: boolean;
  locale?: 'ar' | 'en';
  errors?: Record<string, string>;
}>(), { disabled: false, locale: 'en', errors: () => ({}) });
const emit = defineEmits<{ 'update:modelValue': [value: PublishingTranslationDraft] }>();
const t = (en: string, ar: string) => props.locale === 'ar' ? ar : en;
const direction = computed(() => props.modelValue.language === 'ar' ? 'rtl' : 'ltr');
const heading = computed(() => props.modelValue.language === 'ar'
  ? t('Arabic translation', 'الترجمة العربية') : t('English translation', 'الترجمة الإنجليزية'));
type TranslationField = Exclude<keyof PublishingTranslationDraft, 'language'>;

function update(field: TranslationField, value: string) {
  if (!props.disabled) emit('update:modelValue', { ...props.modelValue, [field]: value });
}
function input(field: TranslationField, event: Event) {
  update(field, (event.target as HTMLInputElement).value);
}
</script>

<template>
  <section
    class="article-translation-editor"
    aria-labelledby="publishing-translation-heading"
  >
    <header>
      <h3 id="publishing-translation-heading">
        {{ heading }}
      </h3>
      <p>{{ t('Edit the translated website version, then save the draft.', 'عدّل النسخة المترجمة للموقع، ثم احفظ المسودة.') }}</p>
    </header>
    <div class="publishing-field">
      <label for="publishing-translation-title">{{ t('Title', 'العنوان') }} <span>{{ modelValue.title.length }} / 720</span></label>
      <input
        id="publishing-translation-title"
        :value="modelValue.title"
        :disabled="disabled"
        :lang="modelValue.language"
        :dir="direction"
        maxlength="720"
        :aria-invalid="Boolean(errors.translationTitle)"
        :aria-describedby="errors.translationTitle ? 'publishing-translation-title-error' : undefined"
        @input="input('title', $event)"
      >
      <p
        v-if="errors.translationTitle"
        id="publishing-translation-title-error"
        class="publishing-field-error"
      >
        {{ errors.translationTitle }}
      </p>
    </div>
    <div class="publishing-field">
      <label for="publishing-translation-summary">{{ t('Summary', 'الملخص') }} <span>{{ modelValue.summary.length }} / 1,280</span></label>
      <textarea
        id="publishing-translation-summary"
        :value="modelValue.summary"
        :disabled="disabled"
        :lang="modelValue.language"
        :dir="direction"
        maxlength="1280"
        rows="3"
        :aria-invalid="Boolean(errors.translationSummary)"
        :aria-describedby="errors.translationSummary ? 'publishing-translation-summary-error' : undefined"
        @input="input('summary', $event)"
      />
      <p
        v-if="errors.translationSummary"
        id="publishing-translation-summary-error"
        class="publishing-field-error"
      >
        {{ errors.translationSummary }}
      </p>
    </div>
    <div class="publishing-field">
      <label for="publishing-translation-body">{{ t('Article text', 'نص الخبر') }} <span>{{ modelValue.body.length.toLocaleString('en') }} / 80,000</span></label>
      <MarkdownEditor
        id="publishing-translation-body"
        :model-value="modelValue.body"
        :disabled="disabled"
        :lang="modelValue.language"
        :direction="direction"
        :max-length="80000"
        :rows="12"
        :error="errors.translationBody"
        :described-by="errors.translationBody ? 'publishing-translation-body-error' : ''"
        @update:model-value="update('body', $event)"
      />
      <p
        v-if="errors.translationBody"
        id="publishing-translation-body-error"
        class="publishing-field-error"
      >
        {{ errors.translationBody }}
      </p>
    </div>
    <div class="publishing-field">
      <label for="publishing-translation-author">{{ t('Author', 'الكاتب') }} <span>{{ modelValue.author.length }} / 480</span></label>
      <input
        id="publishing-translation-author"
        :value="modelValue.author"
        :disabled="disabled"
        :lang="modelValue.language"
        :dir="direction"
        maxlength="480"
        :aria-invalid="Boolean(errors.translationAuthor)"
        :aria-describedby="errors.translationAuthor ? 'publishing-translation-author-error' : undefined"
        @input="input('author', $event)"
      >
      <p
        v-if="errors.translationAuthor"
        id="publishing-translation-author-error"
        class="publishing-field-error"
      >
        {{ errors.translationAuthor }}
      </p>
    </div>
  </section>
</template>

<style scoped>
.article-translation-editor { display: grid; gap: 18px; min-width: 0; }
.article-translation-editor header h3 { margin: 0; color: #253957; font-size: 16px; }
.article-translation-editor header p { margin: 6px 0 0; color: #586b88; font-size: 13px; line-height: 1.8; }
.publishing-field { min-width: 0; }
.publishing-field>label { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 8px; margin-bottom: 8px; color: #354765; font-size: 13px; font-weight: 650; }
.publishing-field>label span { color: #586b88; font-size: 12px; font-weight: 400; }
.publishing-field>input,.publishing-field>textarea { display: block; box-sizing: border-box; width: 100%; min-height: 44px; padding: 12px 14px; border: 1px solid #cbd5e5; border-radius: 8px; background: #fcfdff; color: #253957; font: inherit; line-height: 1.9; }
.publishing-field>textarea { resize: vertical; }
.publishing-field>input:focus,.publishing-field>textarea:focus { outline: 2px solid #f57e20; outline-offset: 2px; }
.publishing-field>input:disabled,.publishing-field>textarea:disabled { background: #f2f5fa; color: #586b88; }
.publishing-field-error { margin: 8px 0 0; color: #994b41; font-size: 13px; line-height: 1.8; }
</style>
