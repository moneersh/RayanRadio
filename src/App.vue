<script setup lang="ts">
import { onMounted } from "vue";
import { useSiteStore } from "./store/useSiteStore";
import { useRtl } from "./composables/useRtl";
import AppHeader from "./components/layout/AppHeader.vue";
import AppFooter from "./components/layout/AppFooter.vue";
import ShoutstreamPlayer from "./components/player/ShoutstreamPlayer.vue";

const siteStore = useSiteStore();
const { setLanguage } = useRtl();

onMounted(() => {
  setLanguage(window.location.pathname.startsWith("/en/") || window.location.pathname === "/en" ? "en" : "ar");
  siteStore.setTheme("light");
  document.documentElement.setAttribute("data-theme", "rayanfm");
});
</script>

<template>
  <div
    class="app-shell bg-gradient-to-br from-rayan-light via-white to-rayan-gray"
  >
    <div class="app-content" data-page-scroll>
      <AppHeader />
      <main class="min-h-screen">
        <RouterView />
      </main>
      <AppFooter />
    </div>
    <ShoutstreamPlayer />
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
  padding-bottom: var(--radio-player-height, calc(82px + env(safe-area-inset-bottom)));
}
.app-content {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  scroll-padding-bottom: 16px;
}
@media (max-width: 900px) {
  .app-shell {
    padding-bottom: var(--radio-player-height, calc(78px + env(safe-area-inset-bottom)));
  }
}
@media (max-width: 620px) {
  .app-shell {
    padding-bottom: var(--radio-player-height, calc(70px + env(safe-area-inset-bottom)));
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
