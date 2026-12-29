<script setup lang="ts">
import { computed, defineAsyncComponent, onMounted, onUnmounted, ref, watch } from "vue";
import { useRoute } from "vue-router";
import { useSiteStore } from "../stores/useSiteStore";
import { useRtl } from "../composables/useRtl";
import { installChannelClickTracking, installContentScrollTracking } from "../services/analytics/analytics";
import AppHeader from "../components/layout/AppHeader.vue";
import AppFooter from "../components/layout/AppFooter.vue";
import ShoutstreamPlayer from "../features/radio/components/ShoutstreamPlayer.vue";
import { isPrivateRecruitmentPath } from "../features/careers/utils/recruitmentPrivacy";
import { isNewsPath, newsRouteLocale } from "../features/news/utils/newsRoutes";
import NewsroomAnnouncementBar from "../features/news/components/NewsroomAnnouncementBar.vue";
import { useSeasonalTheme } from "../features/seasonal/useSeasonalTheme";

const SeasonalDecorations = defineAsyncComponent(() => import("../features/seasonal/components/SeasonalDecorations.vue"));
const { isActive: seasonalActive, remainingSeconds, isDocumentVisible } = useSeasonalTheme();

const siteStore = useSiteStore();
const { setLanguage } = useRtl();
const route = useRoute();
const privateRecruitment = computed(() => isPrivateRecruitmentPath(route.path));
const publicLocale = computed(() => isNewsPath(route.path) ? newsRouteLocale(route.path, route.query.lang)
  : /^\/en(?:\/|$)/.test(route.path) ? 'en' : 'ar');
const contentRef = ref<HTMLElement | null>(null);
let pageView = 0;
let stopScrollTracking: (() => void) | undefined;
let stopChannelTracking: (() => void) | undefined;

// Returning through history starts a new view, even if the URL was seen before.
watch(() => route.fullPath, () => { pageView++; }, { flush: "sync" });
watch(publicLocale, locale => { setLanguage(locale); });

onMounted(() => {
  setLanguage(publicLocale.value);
  siteStore.setTheme("light");
  document.documentElement.setAttribute("data-theme", "rayanfm");
  if (contentRef.value) {
    const options = {
      enabled: import.meta.env.PROD && !isPrivateRecruitmentPath(route.path),
      getPage: () => ({
        key: String(pageView),
        location: window.location.origin + route.path,
        title: document.title,
        language: document.documentElement.lang,
      }),
    };
    stopScrollTracking = installContentScrollTracking(contentRef.value, options);
    stopChannelTracking = installChannelClickTracking(contentRef.value, options);
  }
});

onUnmounted(() => {
  stopScrollTracking?.();
  stopChannelTracking?.();
});
</script>

<template>
  <div
    class="app-shell bg-gradient-to-br from-rayan-light via-white to-rayan-gray"
    :class="{ 'recruitment-private': privateRecruitment }"
  >
    <div
      ref="contentRef"
      class="app-content"
      data-page-scroll
    >
      <AppHeader />
      <main class="min-h-screen">
        <NewsroomAnnouncementBar
          :locale="publicLocale"
        />
        <RouterView />
      </main>
      <AppFooter />
    </div>
    <ShoutstreamPlayer v-if="!privateRecruitment" />
    <SeasonalDecorations
      v-if="seasonalActive && !privateRecruitment"
      :locale="publicLocale"
      :remaining-seconds="remainingSeconds"
      :is-document-visible="isDocumentVisible"
    />
  </div>
</template>

<style>
.app-shell {
  display: flex;
  flex-direction: column;
  height: 100vh;
  height: 100dvh;
  min-height: 0;
  overflow: hidden;
  padding-bottom: var(--radio-player-height, calc(108px + env(safe-area-inset-bottom)));
}
.app-shell.recruitment-private { padding-bottom: 0; }
.app-content {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  scroll-padding-bottom: 16px;
}
@media (max-width: 900px) {
  .app-shell {
    padding-bottom: var(--radio-player-height, calc(103px + env(safe-area-inset-bottom)));
  }
}
@media (max-width: 400px) {
  .app-shell {
    padding-bottom: var(--radio-player-height, calc(97px + env(safe-area-inset-bottom)));
  }
}

/* RTL Support */
[dir="rtl"] {
  text-align: right;
}

[dir="ltr"] {
  text-align: left;
}

/* Custom scrollbar for RTL */
[dir="rtl"] ::-webkit-scrollbar {
  width: 8px;
}

[dir="rtl"] ::-webkit-scrollbar-track {
  background: #f1f1f1;
}

[dir="rtl"] ::-webkit-scrollbar-thumb {
  background: #888;
  border-radius: 4px;
}

[dir="rtl"] ::-webkit-scrollbar-thumb:hover {
  background: #555;
}
</style>
