<script setup lang="ts">
import { onMounted, ref, onUnmounted } from "vue";
// Update the import paths below if your folder structure is different.
// For example, if your files are in 'src/store', 'src/composables', and 'src/components', use relative paths:
import { useSiteStore } from "./store/useSiteStore";
import { usePlayerStore } from "./store/usePlayerStore";
import { useRtl } from "./composables/useRtl";
import { useSeo } from "./composables/useSeo";
import AppHeader from "./components/layout/AppHeader.vue";
import AppFooter from "./components/layout/AppFooter.vue";
import ShakaPlayerBar from "./components/player/ShakaPlayerBar.vue";

const siteStore = useSiteStore();
const playerStore = usePlayerStore();
const { setLanguage } = useRtl();
const shakaPlayerRef = ref<InstanceType<typeof ShakaPlayerBar> | null>(null);

// Global SEO - This provides base metadata for all pages
useSeo({
  title: "", // Empty title means use base site name from i18n
  description: "", // Empty description means use base description from i18n
  type: "website",
});

// Flag to prevent recursive calls
let isShowingPlayer = false;
// Store the unsubscribe function
let unsubscribe: (() => void) | null = null;

// Method to show player when listen live is clicked
const showPlayer = async () => {
  try {
    if (shakaPlayerRef.value) {
      await shakaPlayerRef.value.showRadioPlayer();
    }
  } catch (error) {
    // eslint-disable-next-line no-console
    console.warn("Failed to show player:", error);
  }
};

// Watch for when live stream is played to automatically show player
const setupLiveStreamWatcher = () => {
  unsubscribe = playerStore.$subscribe(async (mutation, state) => {
    // Prevent recursive calls and only show player if not already showing
    if (
      state.isPlaying &&
      state.isLive &&
      shakaPlayerRef.value &&
      !isShowingPlayer
    ) {
      isShowingPlayer = true;
      try {
        await shakaPlayerRef.value.showRadioPlayer();
      } catch (error) {
        // eslint-disable-next-line no-console
        console.warn("Failed to show radio player:", error);
      } finally {
        // Reset flag after a delay to allow for proper state updates
        setTimeout(() => {
          isShowingPlayer = false;
        }, 500); // Reduced timeout to be more responsive
      }
    }
  });
};

onMounted(() => {
  // Initialize language and RTL settings
  setLanguage("ar");

  // Initialize site theme to use Rayan FM theme
  siteStore.setTheme("light");

  // Set DaisyUI theme attribute
  document.documentElement.setAttribute("data-theme", "rayanfm");

  // Start watching for live stream changes
  setupLiveStreamWatcher();
});

// Cleanup subscription on unmount
onUnmounted(() => {
  if (unsubscribe) {
    unsubscribe();
  }
});

// Expose showPlayer method globally for pages to use
defineExpose({
  showPlayer,
});
</script>

<template>
  <div
    id="app"
    class="bg-gradient-to-br from-rayan-light via-white to-rayan-gray min-h-screen"
  >
    <AppHeader />
    <main class="min-h-screen">
      <RouterView />
    </main>
    <AppFooter />
    <ShakaPlayerBar ref="shakaPlayerRef" />
  </div>
</template>

<style>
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
