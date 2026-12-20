<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import { RECENTLY_PLAYED_MESSAGE, recentlyPlayedDocument } from "../services/recently-played-widget";

const props = withDefaults(defineProps<{
  active?: boolean;
  fallbackTracks?: readonly string[];
}>(), { active: false, fallbackTracks: () => [] });
const { t, locale } = useI18n();
const frame = ref<globalThis.HTMLIFrameElement | null>(null);
const ready = ref(false);
const failed = ref(false);
const height = ref(320);
const frameDocument = computed(() => recentlyPlayedDocument(locale.value));
const fallbackTracks = computed(() => props.fallbackTracks.slice(0, 5));
let timeout: ReturnType<typeof setTimeout> | undefined;

const onMessage = (event: globalThis.MessageEvent) => {
  if (!props.active || !frame.value || !event.source || event.source !== frame.value.contentWindow
    || !event.data || event.data.type !== RECENTLY_PLAYED_MESSAGE || event.data.ready !== true) return;
  if (typeof event.data.height !== "number" || !Number.isFinite(event.data.height)) return;
  height.value = Math.max(58, Math.min(400, Math.ceil(event.data.height)));
  ready.value = true;
  failed.value = false;
  clearTimeout(timeout);
};
watch([() => props.active, frameDocument], ([active]) => {
  clearTimeout(timeout);
  ready.value = false;
  failed.value = false;
  if (active) timeout = setTimeout(() => { failed.value = true; }, 10000);
}, { immediate: true });
onMounted(() => window.addEventListener("message", onMessage));
onUnmounted(() => {
  clearTimeout(timeout);
  window.removeEventListener("message", onMessage);
});
</script>

<template>
  <div class="recently-played-widget">
    <iframe
      v-if="active"
      :key="locale"
      ref="frame"
      class="recently-played-frame"
      :class="{ 'is-ready': ready }"
      :srcdoc="frameDocument"
      :title="t('radio.recentlyPlayed')"
      :height="height"
      width="100%"
      sandbox="allow-scripts"
      allowtransparency="true"
      referrerpolicy="no-referrer"
    />
    <ol
      v-if="!ready && fallbackTracks.length"
      class="recently-played-fallback"
    >
      <li
        v-for="(track, index) in fallbackTracks"
        :key="index"
        dir="auto"
      >
        {{ track }}
      </li>
    </ol>
    <p
      v-else-if="active && !ready"
      class="recently-played-message"
      role="status"
    >
      {{ t(failed ? 'radio.historyUnavailable' : 'radio.historyLoading') }}
    </p>
  </div>
</template>

<style scoped>
.recently-played-widget { position: relative; min-width: 0; margin-top: 10px; }
.recently-played-frame { position: absolute; display: block; width: 100%; border: 0; background: transparent; visibility: hidden; pointer-events: none; }
.recently-played-frame.is-ready { position: static; visibility: visible; pointer-events: auto; }
.recently-played-fallback { display: grid; gap: 6px; margin: 0; padding: 0; list-style: none; }
.recently-played-fallback li { padding: 9px 11px; border: 1px solid rgb(255 255 255 / 14%); border-radius: 10px; color: #e1e8f7; background: rgb(255 255 255 / 5%); font-size: 12px; line-height: 1.7; overflow-wrap: anywhere; }
.recently-played-message { margin: 0; padding-block: 10px; color: #dce5f7; font-size: 12px; line-height: 1.7; }
</style>
