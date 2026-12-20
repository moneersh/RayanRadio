<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { adSenseConfig, initializeAdvertisingPrivacy, isProductionAdvertisingOrigin, pauseAdRequests, requestAd } from './adsense';
import { eligibleArticle } from './config';
import { getGoogleConsentState, subscribeGoogleConsent } from './google-consent';

const props = defineProps<{ slug: string; body: string; language: string }>();
const mounted = ref(false);
const consentAllowed = ref(false);
const slot = ref<HTMLElement | null>(null);
const visible = computed(() => mounted.value && consentAllowed.value && eligibleArticle(adSenseConfig, props.slug, props.body));
let unsubscribe: (() => void) | undefined;
let generation = 0;
let request: AbortController | undefined;
onBeforeUnmount(() => {
  mounted.value = false;
  generation++;
  request?.abort();
  unsubscribe?.();
  pauseAdRequests();
});
onMounted(() => {
  if (!isProductionAdvertisingOrigin(window.location) || !eligibleArticle(adSenseConfig, props.slug, props.body)) return;
  mounted.value = true;
  unsubscribe = subscribeGoogleConsent(state => {
    consentAllowed.value = state.canRequestAds;
    if (!state.canRequestAds) pauseAdRequests();
  });
  initializeAdvertisingPrivacy();
});
watch([visible, () => props.slug, () => props.body], async () => {
  const attempt = ++generation;
  request?.abort();
  if (!visible.value) { pauseAdRequests(); return; }
  // Wait until the responsive ad element exists in the DOM.
  await nextTick();
  if (!visible.value || attempt !== generation || !slot.value || !getGoogleConsentState().canRequestAds) return;
  const pending = request = new AbortController();
  const requested = await requestAd(slot.value, props, adSenseConfig, pending.signal);
  if (!requested && attempt === generation) mounted.value = false;
});
</script>

<template>
  <aside
    v-if="visible"
    class="rayan-ad-banner"
    :aria-label="language === 'ar' ? 'إعلان' : 'Advertisement'"
  >
    <p>{{ language === 'ar' ? 'إعلانات' : 'Advertisements' }}</p>
    <ins
      ref="slot"
      class="adsbygoogle"
      style="display:block"
      :data-ad-client="adSenseConfig.publisherId"
      :data-ad-slot="adSenseConfig.slotId"
      data-ad-format="auto"
      data-full-width-responsive="true"
    />
  </aside>
</template>

<style scoped>
.rayan-ad-banner{margin:24px 32px 48px;padding:24px 0;border-block:1px solid #dee5f3;text-align:center;min-width:0}
.rayan-ad-banner p{margin:0 0 12px;font-size:12px;color:#52617b}
.rayan-ad-banner:has(ins[data-ad-status="unfilled"]){display:none}
@media(max-width:639px){.rayan-ad-banner{margin-inline:24px}}
</style>
