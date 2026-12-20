<script setup lang="ts">
import { inject, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import ChairmanMessage from '../../features/about/components/ChairmanMessage.vue';
import { useSeo } from '../../composables/useSeo';
import { localizedPath } from '../../seo/site';
import { trackChairmanEvent } from '../../services/analytics/analytics';
import type { PublishedChairmanMessage } from '../../features/about/types/chairman';

const { t, locale } = useI18n();
let readTracked = false;
const chairmanMessage = ref(inject<PublishedChairmanMessage | null>('prerender-chairman-message', null));

useSeo();

const checkReadThreshold = () => {
  if (readTracked) return;
  const statement = document.querySelector<HTMLElement>('.chairman-statement');
  if (!statement) return;
  const rect = statement.getBoundingClientRect();
  if (rect.top <= window.innerHeight * 0.75 && rect.bottom >= window.innerHeight * 0.25) {
    readTracked = true;
    trackChairmanEvent('chairman_message_read');
  }
};

const onPublished = (message: PublishedChairmanMessage | null) => {
  chairmanMessage.value = message;
};

watch(locale, () => trackChairmanEvent('chairman_language_change'));

onMounted(() => {
  trackChairmanEvent('page_view');
  window.addEventListener('scroll', checkReadThreshold, { passive: true });
  checkReadThreshold();
});

onBeforeUnmount(() => {
  window.removeEventListener('scroll', checkReadThreshold);
});
</script>

<template>
  <div
    class="chairman-page"
    :dir="locale === 'ar' ? 'rtl' : 'ltr'"
  >
    <nav
      class="chairman-breadcrumb container mx-auto"
      :aria-label="locale === 'ar' ? 'مسار الصفحة' : 'Breadcrumb'"
    >
      <router-link :to="localizedPath('/', locale)">
        {{ t('nav.home') }}
      </router-link>
      <span aria-hidden="true">/</span>
      <router-link :to="localizedPath('/about', locale)">
        {{ t('nav.about') }}
      </router-link>
      <span aria-hidden="true">/</span>
      <span>{{ t('about.chairman.title') }}</span>
    </nav>
    <h1 class="chairman-page-title container mx-auto">
      {{ t('about.chairman.title') }}
    </h1>
    <p
      v-if="!chairmanMessage"
      class="chairman-page-fallback"
    >
      {{ t('share.chairmanUnavailable') }}
    </p>
    <ChairmanMessage
      dedicated
      @published="onPublished"
    />
  </div>
</template>

<style scoped>
.chairman-page { min-height: calc(100dvh - var(--radio-player-height, 108px)); background: #f5f7fc; }
.chairman-breadcrumb { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 22px 24px 0; color: #4a5d82; font-size: 13px; line-height: 1.7; }
.chairman-breadcrumb a { color: #25397c; font-weight: 700; text-decoration: none; }
.chairman-breadcrumb a:hover { color: #a8480d; text-decoration: underline; text-underline-offset: 3px; }
.chairman-page-title { margin: 18px auto 0; padding-inline: 24px; color: #25397c; font-size: clamp(30px, 4vw, 42px); line-height: 1.35; }
.chairman-page-fallback { max-width: 80ch; margin: 24px auto 0; padding-inline: 24px; color: #4a5d82; font-size: 16px; line-height: 1.9; }
@media (max-width: 639px) {
  .chairman-breadcrumb { padding-inline: 20px; }
  .chairman-page-title { padding-inline: 20px; }
  .chairman-page-fallback { padding-inline: 20px; }
}
</style>
