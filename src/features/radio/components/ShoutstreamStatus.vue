<script setup lang="ts">
import { onMounted, onUnmounted, ref } from "vue";
import { useI18n } from "vue-i18n";
import RadioWaveform from "./RadioWaveform.vue";
import { radioConfig } from "../config/radio";
import { formatListenerEstimate } from "../utils/radioListeners";
import { parseShoutstreamStatus, type ShoutstreamStatusData } from "../services/shoutstream-status";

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
  load: [data: ShoutstreamStatusData];
  error: [];
}>();
const { t, locale } = useI18n();
const status = ref<ShoutstreamStatusData | null>(null);
const loading = ref(true);
const failed = ref(false);
let controller: AbortController | null = null;
let interval: number | null = null;
let active = true;

const fetchStatus = async () => {
  controller?.abort();
  controller = new AbortController();
  const requestController = controller;
  const timeout = setTimeout(() => requestController.abort(), 10000);
  try {
    const response = await fetch(props.endpoint, {
      method: "GET",
      credentials: "omit",
      cache: "no-store",
      headers: { Accept: "application/json" },
      signal: requestController.signal,
    });
    if (!response.ok) throw new Error("Station status unavailable");
    const text = await response.text();
    if (text.length > 65536) throw new Error("Station status response is too large");
    const parsed = parseShoutstreamStatus(JSON.parse(text));
    if (!parsed) throw new Error("Station status response is invalid");
    if (!active || requestController !== controller) return;
    status.value = parsed;
    loading.value = false;
    failed.value = false;
    emit("load", parsed);
  } catch {
    if (!active || requestController !== controller) return;
    loading.value = false;
    failed.value = true;
    emit("error");
  } finally {
    clearTimeout(timeout);
  }
};

const onVisibility = () => {
  if (document.visibilityState === "visible") void fetchStatus();
};

onMounted(() => {
  void fetchStatus();
  interval = window.setInterval(() => {
    if (document.visibilityState === "visible") void fetchStatus();
  }, 15000);
  document.addEventListener("visibilitychange", onVisibility);
});

onUnmounted(() => {
  active = false;
  controller?.abort();
  if (interval) window.clearInterval(interval);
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
        {{ status?.nowPlaying || fallbackTitle || t("player.liveStream") }}
      </h2>
      <p dir="auto">
        {{ status?.serverName || fallbackStation }}
      </p>
    </div>
    <RadioWaveform class="shoutstream-status-wave" />
    <dl
      v-if="status"
      class="shoutstream-status-stats"
    >
      <div>
        <dt>{{ t("radio.estimatedListeners") }}</dt>
        <dd>{{ formatListenerEstimate(status.connections, locale) }}</dd>
      </div>
      <div v-if="status.bitrate">
        <dt>{{ t("radio.bitrate") }}</dt>
        <dd>{{ status.bitrate }} kbps</dd>
      </div>
      <div v-if="status.format">
        <dt>{{ t("radio.format") }}</dt>
        <dd dir="ltr">
          {{ status.format }}
        </dd>
      </div>
    </dl>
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
</style>
