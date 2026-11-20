<script setup lang="ts">
import { onMounted, onUnmounted, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import { usePlayerStore } from "../../store/usePlayerStore";
import { useSiteStore } from "../../store/useSiteStore";
import {
  DEFAULT_SHOUTSTREAM_CONFIG,
  mountShoutstreamPlayer,
} from "./shoutstream-player";

const hostRef = ref<HTMLElement | null>(null);
const playerStore = usePlayerStore();
const siteStore = useSiteStore();
const { t, locale } = useI18n();

let controller: ReturnType<typeof mountShoutstreamPlayer> | null = null;

const labels = () => ({
  play: t("player.play"),
  pause: t("player.pause"),
  mute: t("player.mute"),
  unmute: t("player.unmute"),
  volume: t("player.volume"),
  ready: t("player.ready"),
  connecting: t("player.connecting"),
  buffering: t("player.buffering"),
  reconnecting: t("player.reconnecting"),
  paused: t("player.paused"),
  onAir: t("player.onAir"),
  pressPlay: t("player.pressPlay"),
  streamError: t("player.streamError"),
  loadingInfo: t("player.loadingInfo"),
  stationArtwork: t("player.stationArtwork"),
  liveRadio: t("player.liveStream"),
  offline: t("player.offline"),
});

onMounted(() => {
  if (!hostRef.value) return;

  controller = mountShoutstreamPlayer(
    hostRef.value,
    {
      ...DEFAULT_SHOUTSTREAM_CONFIG,
      name: siteStore.settings.siteNameEn || DEFAULT_SHOUTSTREAM_CONFIG.name,
      src: siteStore.settings.radioStream.liveUrl,
    },
    {
      labels: labels(),
      onState: update => playerStore.updatePlayback(update),
    },
  );

  playerStore.registerController(controller);
});

watch(locale, () => controller?.setLabels(labels()));

onUnmounted(() => {
  if (controller) playerStore.unregisterController(controller);
  controller?.destroy();
  controller = null;
});
</script>

<template>
  <div
    ref="hostRef"
    :dir="locale === 'ar' ? 'rtl' : 'ltr'"
    aria-label="Rayan FM live radio player"
  />
</template>
