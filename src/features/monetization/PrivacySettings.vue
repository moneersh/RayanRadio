<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute } from 'vue-router';
import { initializeAdvertisingPrivacy, pauseAdRequests } from './adsense';
import { openGooglePrivacySettings, subscribeGoogleConsent } from './google-consent';

const { t } = useI18n();
const route = useRoute();
const unavailable = ref(false);
let unsubscribe: (() => void) | undefined;
const updatePage = () => {
  if (typeof window === 'undefined') return;
  if (!/^\/(?:en\/)?news\/[a-z0-9-]+\/?$/.test(window.location.pathname)) pauseAdRequests();
  initializeAdvertisingPrivacy();
};
onMounted(() => {
  unsubscribe = subscribeGoogleConsent(state => {
    if (state.privacySettingsKind) unavailable.value = false;
    if (!state.canRequestAds) pauseAdRequests();
  });
  updatePage();
});
watch(() => route?.fullPath, () => {
  unavailable.value = false;
  updatePage();
});
onBeforeUnmount(() => { unsubscribe?.(); });
const openSettings = () => { unavailable.value = !openGooglePrivacySettings(); };
</script>

<template>
  <span class="privacy-settings">
    <button
      type="button"
      class="privacy-settings-button"
      @click="openSettings"
    >{{ t('privacy.advertising.settingsLabel') }}</button>
    <span
      v-if="unavailable"
      role="status"
      class="privacy-settings-message"
    >{{ t('privacy.advertising.unavailableMessage') }}</span>
  </span>
</template>

<style scoped>
.privacy-settings { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.privacy-settings-button { min-height: 44px; padding: 4px 0; border: 0; background: transparent; color: inherit; font: inherit; cursor: pointer; text-decoration: underline; text-underline-offset: 4px; }
.privacy-settings-button:focus-visible { outline: 2px solid #f57e20; outline-offset: 4px; border-radius: 3px; }
.privacy-settings-message { max-width: 45ch; font-size: 12px; line-height: 1.7; }
</style>
