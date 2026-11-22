<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import type { PublishedChairmanMessage } from '../../types/chairman';
import { fetchPublicChairmanMessage } from '../../utils/chairmanApi';

const { t, locale } = useI18n();
const message = ref<PublishedChairmanMessage | null>(null);
const portraitFailed = ref(false);
const controller = new AbortController();
const name = computed(() => locale.value === 'ar' ? message.value?.name_ar : message.value?.name_en);
const paragraphs = computed(() => (locale.value === 'ar' ? message.value?.message_ar : message.value?.message_en)?.split(/\n\s*\n/).map(paragraph => paragraph.trim()).filter(Boolean) ?? []);
const publishedDate = computed(() => message.value ? new Intl.DateTimeFormat(locale.value, {
  dateStyle: 'long', timeZone: 'UTC',
}).format(new Date(message.value.published_at)) : '');
const initials = computed(() => name.value?.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join('') ?? '');

onMounted(async () => {
  try {
    const published = await fetchPublicChairmanMessage(controller.signal);
    if (!controller.signal.aborted) message.value = published;
  } catch {
    // A draft or unavailable feed must not create a public chairman statement.
  }
});
onBeforeUnmount(() => controller.abort());
</script>

<template>
  <section
    v-if="message"
    id="chairman-message"
    class="chairman-section"
    :dir="locale === 'ar' ? 'rtl' : 'ltr'"
    aria-labelledby="chairman-message-title"
  >
    <div class="chairman-container container mx-auto">
      <div class="chairman-heading">
        <span
          class="section-mark"
          aria-hidden="true"
        />
        <h2 id="chairman-message-title">
          {{ t('about.chairman.title') }}
        </h2>
      </div>
      <div class="chairman-layout">
        <aside class="chairman-profile">
          <img
            v-if="!portraitFailed"
            :src="message.photo_url"
            :alt="name"
            class="chairman-portrait"
            width="480"
            height="600"
            loading="lazy"
            decoding="async"
            @error="portraitFailed = true"
          >
          <div
            v-else
            class="chairman-portrait chairman-portrait-fallback"
            aria-hidden="true"
          >
            {{ initials }}
          </div>
          <h3>{{ name }}</h3>
          <p>{{ t('about.chairman.position') }}</p>
        </aside>
        <div class="chairman-statement">
          <div class="chairman-copy">
            <p
              v-for="(paragraph, index) in paragraphs"
              :key="index"
            >
              {{ paragraph }}
            </p>
          </div>
          <p class="chairman-date">
            {{ t('about.chairman.published') }}
            <time :datetime="message.published_at">{{ publishedDate }}</time>
          </p>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.chairman-section { padding-block: 64px; background: #fff; border-bottom: 1px solid #DEE5F3; color: #25397C; scroll-margin-top: 120px; }
.chairman-container { padding-inline: 24px; }
.chairman-heading { margin-bottom: 32px; }
.section-mark { display: block; width: 32px; height: 4px; border-radius: 3px; background: #F57E20; margin-bottom: 14px; }
.chairman-heading h2 { margin: 0; max-width: 30ch; font-size: clamp(24px, 3vw, 32px); font-weight: 800; line-height: 1.5; }
.chairman-layout { display: grid; grid-template-columns: minmax(0, 0.7fr) minmax(0, 2fr); gap: clamp(28px, 5vw, 64px); align-items: start; }
.chairman-profile { min-width: 0; max-width: 320px; }
.chairman-portrait { display: block; width: 100%; height: auto; aspect-ratio: 4 / 5; object-fit: cover; object-position: center top; border: 1px solid #DEE5F3; border-radius: 16px; background: #edf1fa; }
.chairman-portrait-fallback { display: flex; align-items: center; justify-content: center; font-size: 48px; font-weight: 700; }
.chairman-profile h3 { margin: 20px 0 4px; font-size: 22px; line-height: 1.6; font-weight: 800; overflow-wrap: anywhere; }
.chairman-profile p { margin: 0; font-size: 16px; line-height: 1.8; color: #4a5d82; }
.chairman-statement { min-width: 0; }
.chairman-copy p { margin: 0 0 22px; font-size: 17px; line-height: 2; color: #4a5d82; white-space: pre-line; overflow-wrap: anywhere; }
.chairman-copy p:last-child { margin-bottom: 0; }
.chairman-date { display: flex; flex-wrap: wrap; gap: 6px; margin: 28px 0 0; padding-top: 20px; border-top: 1px solid #DEE5F3; font-size: 14px; line-height: 1.8; color: #4a5d82; }
@media (max-width: 767px) {
  .chairman-section { padding-block: 40px; }
  .chairman-container { padding-inline: 20px; }
  .chairman-layout { grid-template-columns: minmax(0, 1fr); gap: 28px; }
  .chairman-profile { display: grid; grid-template-columns: 100px minmax(0, 1fr); column-gap: 20px; max-width: none; align-items: center; }
  .chairman-portrait { grid-row: span 2; border-radius: 12px; }
  .chairman-portrait-fallback { font-size: 32px; }
  .chairman-profile h3 { margin: 0; font-size: 20px; align-self: end; }
  .chairman-profile p { align-self: start; }
  .chairman-copy p { font-size: 16px; }
}
@media (max-width: 359px) {
  .chairman-profile { grid-template-columns: 80px minmax(0, 1fr); column-gap: 14px; }
}
</style>
