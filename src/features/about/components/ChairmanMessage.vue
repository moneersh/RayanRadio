<script setup lang="ts">
import { computed, inject, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { RouterLink } from 'vue-router';
import type { PublishedChairmanMessage } from '../types/chairman';
import { fetchPublicChairmanMessage } from '../services/chairmanApi';
import { localizedPath, setPublishedChairman, SITE_URL } from '../../../seo/site';
import MarkdownContent from '../../../components/common/MarkdownContent.vue';
import SmartShare from '../../sharing/components/SmartShare.vue';

const { t, locale } = useI18n();
const props = withDefaults(defineProps<{ embedded?: boolean; dedicated?: boolean }>(), { embedded: false, dedicated: false });
const emit = defineEmits<{
  availability: [available: boolean];
  published: [message: PublishedChairmanMessage | null];
}>();
const message = ref(inject<PublishedChairmanMessage | null>('prerender-chairman-message', null));
watch(message, value => {
  emit('availability', Boolean(value));
  emit('published', value);
  setPublishedChairman(value);
}, { immediate: true });
const portraitFailed = ref(false);
const controller = new AbortController();
const name = computed(() => locale.value === 'ar' ? message.value?.name_ar : message.value?.name_en);
const statement = computed(() => (locale.value === 'ar' ? message.value?.message_ar : message.value?.message_en) || '');
const publishedDate = computed(() => message.value ? new Intl.DateTimeFormat(locale.value, {
  dateStyle: 'long', timeZone: 'UTC',
}).format(new Date(message.value.first_published_at || message.value.published_at)) : '');
const updatedDate = computed(() => message.value ? new Intl.DateTimeFormat(locale.value, {
  dateStyle: 'long', timeZone: 'UTC',
}).format(new Date(message.value.last_published_at || message.value.updated_at)) : '');
const shareTitle = computed(() => t('share.chairmanTitle'));
const shareDescription = computed(() => t('share.chairmanDescription'));
const shareUrl = computed(() => `${SITE_URL}${localizedPath('/about/chairman-message', locale.value)}`);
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
  <component
    :is="props.embedded ? 'div' : 'section'"
    v-if="message"
    :id="props.embedded ? undefined : 'chairman-message'"
    class="chairman-section"
    :class="{ 'is-embedded': props.embedded }"
    :dir="locale === 'ar' ? 'rtl' : 'ltr'"
    :aria-labelledby="props.embedded ? undefined : 'chairman-message-title'"
  >
    <div class="chairman-container container mx-auto">
      <div
        v-if="!props.embedded"
        class="chairman-heading"
      >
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
          <div class="chairman-portrait-frame">
            <div class="chairman-portrait-mat">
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
            </div>
            <span
              class="chairman-portrait-seal"
              aria-hidden="true"
            >
              <svg
                width="26"
                height="26"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="1.7"
                stroke-linecap="round"
                stroke-linejoin="round"
                focusable="false"
              >
                <path d="M9 5a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0V5Z" />
                <path d="M5 10v1a7 7 0 0 0 14 0v-1M12 18v4m-4 0h8" />
              </svg>
            </span>
          </div>
          <h3>{{ name }}</h3>
          <p class="chairman-position">
            {{ t('about.chairman.position') }}
          </p>
        </aside>
        <div class="chairman-statement">
          <svg
            class="chairman-quote"
            width="44"
            height="36"
            viewBox="0 0 44 36"
            fill="currentColor"
            aria-hidden="true"
            focusable="false"
          >
            <path d="M18 4C8 6 3 13 3 23v9h15V17h-7c1-4 3-6 7-7V4Zm23 0C31 6 26 13 26 23v9h15V17h-7c1-4 3-6 7-7V4Z" />
          </svg>
          <MarkdownContent
            class="chairman-copy"
            :content="statement"
            :heading-level="3"
          />
          <div class="chairman-dates mt-6 flex flex-wrap gap-3">
            <div class="chairman-date inline-flex min-w-0 items-center gap-3 rounded-xl border border-rayan-blue/10 bg-white px-4 py-3">
              <span
                class="chairman-calendar inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-rayan-orange/10 text-rayan-orange"
                aria-hidden="true"
              >
                <svg
                  width="20"
                  height="20"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.7"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  focusable="false"
                >
                  <path d="M4 5h16v16H4V5Zm0 5h16M8 3v4m8-4v4m-9 7h3m4 0h3m-10 4h3" />
                </svg>
              </span>
              <div class="min-w-0">
                <span class="chairman-date-label block text-xs font-semibold text-rayan-blue/60">{{ t('about.chairman.published') }}</span>
                <time
                  class="block text-sm font-bold text-rayan-blue"
                  :datetime="message.first_published_at || message.published_at"
                >{{ publishedDate }}</time>
              </div>
            </div>
            <div
              v-if="props.dedicated && (message.last_published_at || message.updated_at)"
              class="chairman-date inline-flex min-w-0 items-center gap-3 rounded-xl border border-rayan-blue/10 bg-white px-4 py-3"
            >
              <span
                class="h-2 w-2 shrink-0 rounded-full bg-rayan-orange"
                aria-hidden="true"
              />
              <div class="min-w-0">
                <span class="chairman-date-label block text-xs font-semibold text-rayan-blue/60">{{ t('about.chairman.updated') }}</span>
                <time
                  class="block text-sm font-bold text-rayan-blue"
                  :datetime="message.last_published_at || message.updated_at"
                >{{ updatedDate }}</time>
              </div>
            </div>
          </div>
          <div
            v-if="props.dedicated"
            class="chairman-actions mt-6 flex flex-wrap items-center gap-3"
          >
            <SmartShare
              id="chairman-message"
              class="chairman-share [&_.smart-share-trigger]:!h-12 [&_.smart-share-trigger]:!min-h-[48px] [&_.smart-share-trigger]:!w-12"
              type="chairman-message"
              :title="shareTitle"
              :description="shareDescription"
              :content="statement"
              :image="message.photo_url"
              :url="shareUrl"
              variant="icon"
            />
            <RouterLink
              class="chairman-back inline-flex min-h-[48px] max-w-full items-center justify-center gap-3 rounded-xl border border-transparent bg-rayan-blue px-5 py-3 text-sm font-bold text-white no-underline transition-colors hover:bg-rayan-royal focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-rayan-orange motion-reduce:transition-none"
              :to="localizedPath('/about', locale)"
            >
              <svg
                class="h-5 w-5 shrink-0"
                :class="locale === 'ar' ? 'rotate-180' : ''"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="1.8"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              ><path d="M20 12H4m6-6-6 6 6 6" /></svg>
              {{ t('about.chairman.backToAbout') }}
            </RouterLink>
          </div>
        </div>
      </div>
    </div>
  </component>
</template>

<style scoped>
.chairman-section { padding-block: 64px; background: #fff; border-bottom: 1px solid #DEE5F3; color: #25397C; scroll-margin-top: 120px; }
.chairman-container { padding-inline: 24px; }
.chairman-section.is-embedded { padding-block: 0; border-bottom: 0; background: transparent; }
.is-embedded .chairman-container { padding-inline: 0; }
.chairman-heading { margin-bottom: 40px; }
.section-mark { display: block; width: 32px; height: 4px; border-radius: 3px; background: #F57E20; margin-bottom: 14px; }
.chairman-heading h2 { margin: 0; max-width: 30ch; font-size: clamp(24px, 3vw, 32px); font-weight: 800; line-height: 1.5; }
.chairman-layout { display: grid; grid-template-columns: clamp(280px, 32vw, 400px) minmax(0, 1fr); gap: clamp(28px, 5vw, 64px); align-items: start; }
.chairman-profile { min-width: 0; max-width: 400px; padding: 8px; }
.chairman-portrait-frame { position: relative; padding: 12px; border: 1px solid #25397c; border-radius: 28px; background: linear-gradient(145deg, #25397c, #1a4d9f 65%, #25397c); box-shadow: 0 18px 40px rgb(37 57 124 / 14%); }
.chairman-portrait-frame::before { content: ""; position: absolute; inset: -8px; border: 1px solid #dce4f2; border-radius: 35px; pointer-events: none; }
.chairman-portrait-frame::after { content: ""; position: absolute; inset-block-start: -2px; inset-inline-start: -2px; width: 72px; height: 72px; border-block-start: 3px solid #f57e20; border-inline-start: 3px solid #f57e20; border-start-start-radius: 29px; pointer-events: none; }
.chairman-portrait-mat { overflow: hidden; border: 1px solid rgb(255 255 255 / 55%); border-radius: 17px; background: #edf1fa; }
.chairman-portrait { display: block; width: 100%; height: auto; aspect-ratio: 4 / 5; object-fit: cover; object-position: center top; background: #edf1fa; }
.chairman-portrait-fallback { display: flex; align-items: center; justify-content: center; font-size: 48px; font-weight: 700; }
.chairman-portrait-seal { position: absolute; inset-inline-end: 22px; bottom: -24px; display: inline-flex; align-items: center; justify-content: center; width: 54px; height: 54px; border: 4px solid #fff; border-radius: 50%; color: #25397c; background: #fff0e4; box-shadow: 0 4px 14px rgb(37 57 124 / 12%); }
.chairman-profile h3 { margin: 38px 0 12px; font-size: clamp(2.5rem, 4vw, 3.5rem); line-height: 1.2; font-weight: 800; letter-spacing: -0.025em; overflow-wrap: anywhere; }
.chairman-position { margin: 0; padding-inline-start: 16px; border-inline-start: 3px solid #f57e20; font-size: clamp(1.125rem, 1.8vw, 1.375rem); line-height: 1.6; font-weight: 600; color: #1a4d9f; }
.chairman-statement { min-width: 0; padding: clamp(24px, 3vw, 40px); border: 1px solid #e0e7f3; border-radius: 24px; background: linear-gradient(145deg, #f5f8fe, #fff); }
.chairman-quote { display: block; margin-bottom: 20px; color: #f57e20; }
.chairman-statement .chairman-copy { font-size: 17px; line-height: 2; color: #435678; }
.chairman-copy :deep(p) { margin: 0 0 22px; }
.chairman-copy :deep(p:last-child) { margin-bottom: 0; }
[dir="rtl"] .chairman-profile h3 { letter-spacing: normal; }
@media (max-width: 767px) {
  .chairman-section { padding-block: 40px; }
  .chairman-container { padding-inline: 20px; }
  .chairman-layout { grid-template-columns: minmax(0, 1fr); gap: 28px; }
  .chairman-profile { width: 100%; max-width: 360px; margin-inline: auto; text-align: center; }
  .chairman-portrait-frame { width: min(100%, 300px); margin-inline: auto; padding: 10px; border-radius: 24px; }
  .chairman-portrait-frame::before { border-radius: 31px; }
  .chairman-portrait-frame::after { border-start-start-radius: 25px; }
  .chairman-portrait-fallback { font-size: 48px; }
  .chairman-profile h3 { font-size: clamp(2.25rem, 8vw, 2.875rem); }
  .chairman-position { display: inline-block; padding-inline: 0; padding-top: 12px; border-inline-start: 0; border-top: 3px solid #f57e20; font-size: 20px; }
  .chairman-statement { padding: 24px 20px; border-radius: 20px; }
  .chairman-statement .chairman-copy { font-size: 16px; }
}
</style>
