<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { safeRichText } from './richText';

const props = withDefaults(defineProps<{ modelValue: string; id: string; label: string; lang?: 'ar' | 'en'; disabled?: boolean; required?: boolean }>(), { lang: 'en', disabled: false, required: false });
const emit = defineEmits<{ 'update:modelValue': [value: string] }>();
const surface = ref<HTMLElement | null>(null);
const tooLong = computed(() => props.modelValue.length > 40000);
function changed() {
  const value = surface.value?.innerHTML || '';
  const clean = safeRichText(value);
  if (surface.value && clean !== value) surface.value.innerHTML = clean;
  emit('update:modelValue', clean);
}
function format(command: string) {
  surface.value?.focus();
  document.execCommand(command, false);
  changed();
}
function paste(event: Event) {
  event.preventDefault();
  const clipboard = (event as Event & { clipboardData?: { getData(type: string): string } }).clipboardData;
  document.execCommand('insertText', false, clipboard?.getData('text/plain') || '');
  changed();
}
watch(() => props.modelValue, value => {
  if (surface.value && safeRichText(surface.value.innerHTML) !== safeRichText(value)) surface.value.innerHTML = safeRichText(value);
}, { immediate: true, flush: 'post' });
watch(surface, value => { if (value) value.innerHTML = safeRichText(props.modelValue); });
</script>

<template>
  <div class="hr-rich-editor">
    <label :id="`${id}-label`">{{ label }} <span v-if="required">*</span></label>
    <div
      class="hr-rich-controls"
      role="toolbar"
      :aria-label="`${label} formatting`"
    >
      <button
        type="button"
        :disabled="disabled"
        aria-label="Bold"
        @mousedown.prevent
        @click="format('bold')"
      >
        <strong>B</strong>
      </button>
      <button
        type="button"
        :disabled="disabled"
        aria-label="Italic"
        @mousedown.prevent
        @click="format('italic')"
      >
        <em>I</em>
      </button>
      <button
        type="button"
        :disabled="disabled"
        @mousedown.prevent
        @click="format('insertUnorderedList')"
      >
        Bullet list
      </button>
      <button
        type="button"
        :disabled="disabled"
        @mousedown.prevent
        @click="format('insertOrderedList')"
      >
        Numbered list
      </button>
      <button
        type="button"
        :disabled="disabled"
        @mousedown.prevent
        @click="format('removeFormat')"
      >
        Clear formatting
      </button>
    </div>
    <div
      :id="id"
      ref="surface"
      class="hr-rich-surface"
      role="textbox"
      :aria-labelledby="`${id}-label`"
      aria-multiline="true"
      :aria-required="required"
      :aria-disabled="disabled"
      :aria-invalid="tooLong"
      :contenteditable="!disabled"
      :tabindex="disabled ? -1 : 0"
      :dir="lang === 'ar' ? 'rtl' : 'ltr'"
      :lang="lang"
      @input="changed"
      @paste="paste"
      @drop.prevent
    />
    <p
      v-if="tooLong"
      class="field-error"
      role="alert"
    >
      Keep this field within 40,000 characters.
    </p>
  </div>
</template>
