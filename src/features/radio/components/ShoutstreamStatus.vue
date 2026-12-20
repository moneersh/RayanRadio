<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from "vue";
import { useI18n } from "vue-i18n";
import RadioWaveform from "./RadioWaveform.vue";
import { radioConfig } from "../config/radio";
import { formatListenerEstimate } from "../utils/radioListeners";
import { fetchRadioMetadata, type PublicRadioMetadata } from "../services/radio-metadata";
import { publicAudience, publicListenerCount } from "../stores/publicAudience";

const props = withDefaults(defineProps<{
  fallbackTitle?: string;
  fallbackStation?: string;
  endpoint?: string;
}>(), {
  fallbackTitle: "",
  fallbackStation: "Rayan FM 90.2",
  endpoint: radioConfig.jsonUrl,
});

const emit = defineEmits<{
  load: [data: PublicRadioMetadata];
  error: [];
}>();
const { t, locale } = useI18n();
const status = ref<PublicRadioMetadata | null>(null);
const loading = ref(true);
const failed = ref(false);
const listenerCount = computed(() => publicListenerCount(status.value?.currentListeners, status.value?.stale));
const listenersDelayed = computed(() => Boolean(status.value?.stale
  || typeof status.value?.currentListeners === "number" && publicAudience.value?.stale));
let controller: AbortController | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
let active = true;
const visible = () => document.visibilityState !== "hidden";

const fetchStatus = async () => {
  if (!active || !visible()) return;
  clearTimeout(timer);
  controller?.abort();
  controller = new AbortController();
  const requestController = controller;
  try {
    const parsed = await fetchRadioMetadata(requestController.signal, props.endpoint);
    if (!active || requestController !== controller) return;
    status.value = parsed;
    loading.value = false;
    failed.value = false;
    emit("load", parsed);
  } catch {
    if (!active || requestController !== controller) return;
    loading.value = false;
    failed.value = true;
    status.value = null;
    emit("error");
  } finally {
    if (active && requestController === controller && visible()) {
      timer = setTimeout(() => { void fetchStatus(); }, 15000);
    }
  }
};

const onVisibility = () => {
  clearTimeout(timer);
  controller?.abort();
  controller = null;
  if (document.visibilityState === "visible") void fetchStatus();
};

onMounted(() => {
  void fetchStatus();
  document.addEventListener("visibilitychange", onVisibility);
});

onUnmounted(() => {
  active = false;
  controller?.abort();
  clearTimeout(timer);
  document.removeEventListener("visibilitychange", onVisibility);
});
</script>

<template>
  <section
    class="shoutstream-status"
    aria-live="polite"
  >
    <div class="shoutstream-status-main">
      <p class="shoutstream-status-label">
        {{ t("radio.nowPlaying") }}
      </p>
      <h2 dir="auto">
        {{ (!status?.stale && status?.online && status?.currentSong) || fallbackTitle || t("player.liveStream") }}
      </h2>
      <p dir="auto">
        {{ status?.station || fallbackStation }}
      </p>
    </div>
    <RadioWaveform class="shoutstream-status-wave" />
    <dl
      v-if="status"
      class="shoutstream-status-stats"
    >
      <div v-if="status.currentListeners !== null">
        <dt>{{ t("radio.estimatedListeners") }}</dt>
        <dd>{{ formatListenerEstimate(listenerCount, locale) }}</dd>
      </div>
      <div v-if="status.bitrateKbps !== null">
        <dt>{{ t("radio.bitrate") }}</dt>
        <dd><bdi>{{ status.bitrateKbps }} kbps</bdi></dd>
      </div>
      <div v-if="status.format">
        <dt>{{ t("radio.format") }}</dt>
        <dd dir="ltr">
          {{ status.format }}
        </dd>
      </div>
      <div v-if="status.sampleRateHz !== null">
        <dt>{{ t("radio.sampleRate") }}</dt>
        <dd><bdi>{{ (status.sampleRateHz / 1000).toLocaleString(locale) }} kHz</bdi></dd>
      </div>
    </dl>
    <p
      v-if="status && listenersDelayed"
      class="shoutstream-status-message"
      role="status"
    >
      {{ t("radio.statusDelayed") }}
    </p>
    <details
      v-if="status?.trackHistory.length"
      class="shoutstream-history"
    >
      <summary>{{ t("radio.recentlyPlayed") }}</summary>
      <p v-if="status.historyStale">
        {{ t("radio.historyDelayed") }}
      </p>
      <ol>
        <li
          v-for="(track, index) in status.trackHistory"
          :key="index"
          dir="auto"
        >
          {{ track }}
        </li>
      </ol>
    </details>
    <p
      v-if="loading"
      class="shoutstream-status-message"
      role="status"
    >
      {{ t("radio.loadingStatus") }}
    </p>
    <p
      v-else-if="failed"
      class="shoutstream-status-message"
      role="status"
    >
      {{ t("radio.statusUnavailable") }}
    </p>
  </section>
</template>

<style scoped>
.shoutstream-status { padding: 18px; border: 1px solid rgb(255 255 255 / 20%); border-radius: 16px; background: rgb(255 255 255 / 6%); }
.shoutstream-status-main { min-width: 0; }
.shoutstream-status-label { margin: 0 0 4px; color: #ffb47b; font-size: 10px; font-weight: 800; letter-spacing: .08em; text-transform: uppercase; }
.shoutstream-status h2 { margin: 0; color: #fff; font-size: 17px; line-height: 1.5; overflow-wrap: anywhere; }
.shoutstream-status-main p:not(.shoutstream-status-label) { margin: 3px 0 0; color: #dce5f7; font-size: 12px; }
.shoutstream-status-wave { display: block; width: 100%; height: 52px; margin: 12px auto 0; color: #f57e20; opacity: .9; }
.shoutstream-status-stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 96px), 1fr)); gap: 8px; margin: 16px 0 0; }
.shoutstream-status-stats > div { display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; min-width: 0; box-sizing: border-box; padding: 9px 10px; border: 1px solid rgb(255 255 255 / 16%); border-radius: 10px; background: rgb(255 255 255 / 5%); }
.shoutstream-status-stats dt { max-width: 100%; color: #dce5f7; font-size: 10px; line-height: 1.5; overflow-wrap: anywhere; }
.shoutstream-status-stats dd { max-width: 100%; margin: 2px 0 0; color: #fff; font-size: 12px; font-weight: 800; line-height: 1.5; overflow-wrap: anywhere; }
.shoutstream-status-message { margin: 12px 0 0; color: #dce5f7; font-size: 11px; line-height: 1.6; }
.shoutstream-history { margin-top: 16px; padding-top: 12px; border-top: 1px solid rgb(255 255 255 / 16%); color: #dce5f7; text-align: start; font-size: 12px; }
.shoutstream-history summary { min-height: 32px; padding-block: 6px; color: #ffb47b; font-weight: 700; cursor: pointer; }
.shoutstream-history summary:focus-visible { outline: 2px solid #ffb47b; outline-offset: 3px; border-radius: 4px; }
.shoutstream-history ol { margin: 8px 0 0; padding-inline-start: 22px; }
.shoutstream-history li { padding-block: 5px; overflow-wrap: anywhere; line-height: 1.7; }
</style>
