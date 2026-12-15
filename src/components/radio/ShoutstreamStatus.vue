<script setup lang="ts">
import { onMounted, onUnmounted, ref } from "vue";
import { useI18n } from "vue-i18n";
import { radioConfig } from "../../config/radio";
import { parseShoutstreamStatus, type ShoutstreamStatusData } from "./shoutstream-status";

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
const { t } = useI18n();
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
      <div
        v-if="status?.coverArt"
        class="shoutstream-status-artwork"
      >
        <img
          :src="status.coverArt"
          :alt="status.serverName"
          width="72"
          height="72"
          decoding="async"
        >
      </div>
      <div class="min-w-0">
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
    </div>
    <dl
      v-if="status"
      class="shoutstream-status-stats"
    >
      <div>
        <dt>{{ t("radio.listeners") }}</dt>
        <dd>{{ status.connections }}</dd>
      </div>
      <div v-if="status.bitrate">
        <dt>{{ t("radio.bitrate") }}</dt>
        <dd>{{ status.bitrate }} kbps</dd>
      </div>
      <div v-if="status.format">
        <dt>{{ t("radio.format") }}</dt>
        <dd>{{ status.format }}</dd>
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
.shoutstream-status-main { display: flex; align-items: center; gap: 14px; min-width: 0; }
.shoutstream-status-artwork { width: 72px; height: 72px; flex: none; overflow: hidden; border-radius: 12px; background: #fff; }
.shoutstream-status-artwork img { display: block; width: 100%; height: 100%; object-fit: cover; }
.shoutstream-status-label { margin: 0 0 4px; color: #ffb47b; font-size: 10px; font-weight: 800; letter-spacing: .08em; text-transform: uppercase; }
.shoutstream-status h2 { margin: 0; color: #fff; font-size: 17px; line-height: 1.5; overflow-wrap: anywhere; }
.shoutstream-status-main p:not(.shoutstream-status-label) { margin: 3px 0 0; color: #dce5f7; font-size: 12px; }
.shoutstream-status-stats { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; margin: 16px 0 0; }
.shoutstream-status-stats > div { padding: 9px 10px; border: 1px solid rgb(255 255 255 / 16%); border-radius: 10px; background: rgb(255 255 255 / 5%); }
.shoutstream-status-stats dt { color: #dce5f7; font-size: 10px; line-height: 1.5; }
.shoutstream-status-stats dd { margin: 2px 0 0; color: #fff; font-size: 12px; font-weight: 800; line-height: 1.5; }
.shoutstream-status-message { margin: 12px 0 0; color: #dce5f7; font-size: 11px; line-height: 1.6; }
@media (max-width: 420px) {
  .shoutstream-status-stats { grid-template-columns: minmax(0, 1fr); }
}
</style>
