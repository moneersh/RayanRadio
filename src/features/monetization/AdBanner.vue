<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import { adSenseConfig, isProductionAdvertisingOrigin, requestAd } from './adsense';
import { eligibleArticle } from './config';

const props = defineProps<{ slug: string; body: string; language: string }>();
const mounted = ref(false);
const visible = computed(() => mounted.value && eligibleArticle(adSenseConfig, props.slug, props.body));
onBeforeUnmount(() => { mounted.value = false; });
onMounted(async () => {
  if (!isProductionAdvertisingOrigin(window.location) || !eligibleArticle(adSenseConfig, props.slug, props.body)) return;
  mounted.value = true;
  // Wait until the responsive ad element exists in the DOM.
  await nextTick();
  if (!visible.value) return;
  try { requestAd(); } catch { mounted.value = false; }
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
