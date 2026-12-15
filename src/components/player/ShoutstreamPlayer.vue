<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, shallowRef, watch } from "vue";
import { useEventListener } from "@vueuse/core";
import { useI18n } from "vue-i18n";
import { usePlayerStore } from "../../store/usePlayerStore";
import { useSiteStore } from "../../store/useSiteStore";
import {
  createShoutstreamPlayer,
  DEFAULT_SHOUTSTREAM_CONFIG,
  IDLE_VISUALIZER_BARS,
  isLiveBroadcastTitle,
  type ShoutstreamPlaybackState,
} from "./shoutstream-player";
import { installRadioStatusPolling, type PublicRadioStatus } from "./radio-status";
import { createRadioMediaSession } from "./media-session";
import { SHOUTSTREAM_LINKS } from "../../data/shoutstream";
import { localizedPath, SITE_URL } from "../../seo/site";
import SmartShare from "../sharing/SmartShare.vue";
import { trackRadioEvent } from "../../utils/analytics";

const playerRef = ref<HTMLElement | null>(null);
const playerStore = usePlayerStore();
const siteStore = useSiteStore();
const { t, locale } = useI18n();
const playback = shallowRef<ShoutstreamPlaybackState | null>(null);
const radioStatus = shallowRef<PublicRadioStatus | null>(null);
const liveArtworkFailed = ref(false);
const PUBLIC_LISTENER_FACTOR = 7;
const bars = shallowRef(IDLE_VISUALIZER_BARS);
const stationName = computed(() => locale.value === "ar"
  ? siteStore.settings.siteName || "راديو الريان"
  : siteStore.settings.siteNameEn || "Rayan FM");
const broadcastTitle = computed(() => {
  const title = playback.value?.currentTrack?.title;
  if (title && title !== t("player.liveStream")) return title;
  return !radioStatus.value?.stale ? radioStatus.value?.currentSong || "" : "";
});
const hasLiveBroadcastTitle = computed(() => isLiveBroadcastTitle(broadcastTitle.value));
const trackTitle = computed(() => broadcastTitle.value || playback.value?.currentTrack?.title || t("player.liveStream"));
const artist = computed(() => playback.value?.artist || stationName.value);
const statusLabel = computed(() => t(`player.${playback.value?.status || "ready"}`));
const wantsPlayback = computed(() => Boolean(playback.value?.isPlaying || playback.value?.hasPlayIntent));
const effectiveVolume = computed(() => playerStore.isMuted ? 0 : playerStore.volume);
const artwork = computed(() => {
  const status = radioStatus.value;
  if (status?.stale || status?.online === false) return siteStore.settings.logo;
  if (hasLiveBroadcastTitle.value) return liveArtworkFailed.value ? siteStore.settings.logo : "/assets/images/live-studio.webp";
  return playback.value?.artwork ?? siteStore.settings.logo;
});
const isStationArtwork = computed(() => artwork.value === siteStore.settings.logo);
const radioLabels = computed(() => locale.value === "ar"
  ? { online: "مباشر", offline: "متوقف", stale: "بيانات متأخرة", unavailable: "غير متاح", listeners: "مستمعًا تقديريًا" }
  : { online: "On air", offline: "Offline", stale: "Delayed", unavailable: "Unavailable", listeners: "estimated listeners" });
const connectionLabel = computed(() => !radioStatus.value ? radioLabels.value.unavailable
  : radioStatus.value.stale ? radioLabels.value.stale
    : radioStatus.value.online ? radioLabels.value.online : radioLabels.value.offline);
const listenerCountVisible = computed(() => typeof radioStatus.value?.currentListeners === "number");
const listenerCount = computed(() => {
  const count = radioStatus.value?.stale ? null : radioStatus.value?.currentListeners;
  if (count === null || count === undefined) return "—";
  const estimate = count * PUBLIC_LISTENER_FACTOR;
  return Number.isSafeInteger(estimate)
    ? new Intl.NumberFormat(locale.value === "ar" ? "ar-u-nu-arab" : "en").format(estimate) : "—";
});
const radioStatusText = computed(() => listenerCountVisible.value
  ? `${connectionLabel.value} · ${listenerCount.value} ${radioLabels.value.listeners}`
  : connectionLabel.value);
let controller: ReturnType<typeof createShoutstreamPlayer> | null = null;
let mediaSession: ReturnType<typeof createRadioMediaSession> | null = null;
let resizeObserver: InstanceType<typeof window.ResizeObserver> | null = null;
let stopRadioStatusPolling: (() => void) | undefined;
let lastFreshPublicSong: string | null = null;

const updateHeight = () => {
  const height = playerRef.value?.getBoundingClientRect().height;
  if (height) document.documentElement.style.setProperty("--radio-player-height", `${Math.ceil(height)}px`);
};
useEventListener(window, "resize", updateHeight);
const togglePlayback = () => { void controller?.togglePlay(); };
const onArtworkError = () => {
  if (hasLiveBroadcastTitle.value) liveArtworkFailed.value = true;
  else controller?.onArtworkError();
};
const toggleMute = () => {
  if (!controller) return;
  if (playerStore.volume === 0 && !playerStore.isMuted) controller.setVolume(0.8);
  else controller.setMuted(!playerStore.isMuted);
};
const changeVolume = (event: Event) => controller?.setVolume(Number((event.target as HTMLInputElement).value));
const syncMediaSession = () => {
  if (!mediaSession) return;
  const liveLabel = t("player.liveStream");
  // Hiding the page suspends public listener polling, not the ongoing broadcast.
  // Keep its last reported title on the lock screen until a new reading arrives.
  const title = document.visibilityState === "hidden" && trackTitle.value === liveLabel
    ? lastFreshPublicSong || trackTitle.value : trackTitle.value;
  mediaSession.update({
    title,
    artist: artist.value,
    stationName: `${stationName.value} 90.2`,
    liveLabel,
    artwork: isStationArtwork.value ? "/assets/logos/rayan-icon-512.png" : artwork.value,
    // Keep an established radio session resumable when a failed reconnect needs
    // a fresh lock-screen Play action. The bridge claims only confirmed audio.
    playbackState: playback.value?.isPlaying ? "playing" : "paused",
  });
};

onMounted(() => {
  controller = createShoutstreamPlayer({
    ...DEFAULT_SHOUTSTREAM_CONFIG,
    name: stationName.value,
    src: siteStore.settings.radioStream.liveUrl,
    logo: siteStore.settings.logo,
  }, {
    volume: playerStore.volume,
    muted: playerStore.isMuted,
    labels: { liveRadio: t("player.liveStream") },
    onState: state => {
      playback.value = state;
      playerStore.updatePlayback(state);
    },
    onVisualization: values => { bars.value = values; },
    onDiagnostic: event => {
      if (event.event === "playback-started") trackRadioEvent("radio_play");
      else if (event.event === "recovery-scheduled") trackRadioEvent("radio_reconnect");
      else if (event.event === "recovery-succeeded") trackRadioEvent("radio_recovery_success");
      else if (event.event === "playback-failed" && event.details.reason === "NotAllowedError") {
        trackRadioEvent("radio_autoplay_blocked");
      }
    },
  });
  mediaSession = createRadioMediaSession({
    play: () => controller?.play(),
    pause: () => controller?.pause(),
    stop: () => controller?.pause(),
  });
  syncMediaSession();
  playerStore.registerController(controller);
  stopRadioStatusPolling = installRadioStatusPolling(status => {
    if (status && !status.stale) lastFreshPublicSong = status.currentSong;
    else if (document.visibilityState !== "hidden") lastFreshPublicSong = null;
    radioStatus.value = status;
    syncMediaSession();
  });
  if (typeof window.ResizeObserver !== "undefined") {
    resizeObserver = new window.ResizeObserver(updateHeight);
    if (playerRef.value) resizeObserver.observe(playerRef.value, { box: "border-box" });
  }
  updateHeight();
});

watch(locale, () => controller?.setLabels({ liveRadio: t("player.liveStream") }));
watch(hasLiveBroadcastTitle, () => { liveArtworkFailed.value = false; }, { flush: "sync" });
watch([trackTitle, artist, stationName, artwork, () => playback.value?.isPlaying, () => playback.value?.mode], syncMediaSession, { flush: "sync" });

onUnmounted(() => {
  stopRadioStatusPolling?.();
  resizeObserver?.disconnect();
  if (controller) playerStore.unregisterController(controller);
  controller?.destroy();
  mediaSession?.destroy();
  mediaSession = null;
  controller = null;
  document.documentElement.style.removeProperty("--radio-player-height");
});
</script>

<template>
  <section
    ref="playerRef"
    class="radio-player"
    :class="{ 'is-playing': playback?.isPlaying, 'has-error': playback?.mode === 'error' }"
    :dir="locale === 'ar' ? 'rtl' : 'ltr'"
    :lang="locale"
    :aria-label="t('player.label')"
  >
    <div class="player-inner">
      <router-link
        class="player-artwork"
        :class="{ 'is-station-artwork': isStationArtwork }"
        :to="localizedPath('/live', locale)"
        :aria-label="t('player.expand')"
      >
        <img
          v-if="artwork"
          :src="artwork"
          :alt="t('player.stationArtwork')"
          width="56"
          height="56"
          decoding="async"
          @error="onArtworkError"
        >
        <svg
          v-else
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.5"
          aria-hidden="true"
        >
          <path d="M9 18V5l12-2v13M9 8l12-2" />
          <ellipse
            cx="6"
            cy="18"
            rx="3"
            ry="3"
          /><ellipse
            cx="18"
            cy="16"
            rx="3"
            ry="3"
          />
        </svg>
      </router-link>

      <button
        class="player-play"
        type="button"
        :aria-label="t(wantsPlayback ? 'player.pause' : 'player.play')"
        :aria-pressed="wantsPlayback"
        @click="togglePlayback"
      >
        <svg
          v-if="playback?.isLoading"
          class="player-spinner"
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
        >
          <circle
            cx="12"
            cy="12"
            r="8"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-dasharray="34 16"
          />
        </svg>
        <svg
          v-else-if="playback?.isPlaying"
          viewBox="0 0 24 24"
          fill="currentColor"
          aria-hidden="true"
        >
          <path d="M7 5h4v14H7zm6 0h4v14h-4z" />
        </svg>
        <svg
          v-else
          viewBox="0 0 24 24"
          fill="currentColor"
          aria-hidden="true"
        ><path d="m9 5 11 7-11 7z" /></svg>
      </button>

      <div class="player-meta">
        <router-link
          class="player-station"
          :to="localizedPath('/live', locale)"
        >
          <span
            class="station-dot"
            aria-hidden="true"
          /><span>{{ stationName }}</span><bdi class="station-frequency">90.2 FM</bdi>
        </router-link>
        <p
          class="player-title"
          :title="trackTitle"
          dir="auto"
        >
          {{ trackTitle }}
        </p>
        <p
          class="player-artist"
          :title="artist"
          dir="auto"
        >
          {{ artist }}
        </p>
        <p
          class="player-live-stats"
          :class="{ 'stats-unavailable': !radioStatus || radioStatus.stale }"
          :title="radioStatusText"
        >
          <span class="player-connection">{{ connectionLabel }}</span>
          <template v-if="listenerCountVisible">
            <span aria-hidden="true"> · </span>
            <bdi class="player-listener-count">{{ listenerCount }}</bdi>
            {{ radioLabels.listeners }}
          </template>
        </p>
      </div>

      <div
        class="player-soundbar"
        aria-hidden="true"
      >
        <span
          v-for="(bar, index) in bars"
          :key="index"
          class="player-soundbar-line"
          :style="{ height: `${bar.height}px`, opacity: bar.opacity }"
        />
      </div>

      <div class="player-volume">
        <button
          class="player-mute"
          type="button"
          :aria-label="t(effectiveVolume === 0 ? 'player.unmute' : 'player.mute')"
          :aria-pressed="effectiveVolume === 0"
          @click="toggleMute"
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.7"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path d="M11 5 6 9H3v6h3l5 4z" />
            <path
              v-if="effectiveVolume === 0"
              d="m16 9 5 6m0-6-5 6"
            />
            <path
              v-else-if="effectiveVolume < 0.5"
              d="M15 8a6 6 0 0 1 0 8"
            />
            <path
              v-else
              d="M15 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14"
            />
          </svg>
        </button>
        <input
          class="player-range"
          type="range"
          min="0"
          max="1"
          step="0.01"
          dir="ltr"
          :value="effectiveVolume"
          :style="{ '--volume': `${effectiveVolume * 100}%` }"
          :aria-label="t('player.volume')"
          @input="changeVolume"
        >
        <router-link
          class="player-expand"
          :to="localizedPath('/live', locale)"
          :aria-label="t('player.expand')"
          :title="t('player.expand')"
        >
          <svg
            width="19"
            height="19"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.8"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path d="M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7" />
          </svg>
        </router-link>
        <SmartShare
          id="live-radio"
          class="player-share"
          type="live"
          :title="t('share.liveTitle')"
          :description="t('share.liveDescription')"
          :image="`${SITE_URL}/assets/images/live-studio.webp`"
          :url="`${SITE_URL}${localizedPath('/', locale)}`"
          :stream-url="`${SITE_URL}/stream`"
          variant="icon"
        />
      </div>

      <div class="player-details">
        <span
          class="player-status"
          aria-hidden="true"
        ><span class="status-dot" />{{ statusLabel }}</span>
        <a
          class="player-credit"
          :href="SHOUTSTREAM_LINKS.website"
          target="_blank"
          rel="noopener noreferrer"
        >{{ t('player.poweredBy') }} <b>Shoutstream</b></a>
      </div>
      <span
        class="player-announcement"
        role="status"
        aria-live="polite"
        aria-atomic="true"
      >{{ statusLabel }}</span>
    </div>
  </section>
</template>

<style scoped>
.radio-player {
  position: fixed;
  inset: auto 0 0;
  z-index: 60;
  padding-block: 12px calc(12px + env(safe-area-inset-bottom, 0px));
  color: #fff;
  background: linear-gradient(110deg, var(--rayan-blue, #25397c), var(--rayan-royal, #1a4d9f));
  border-top: 3px solid var(--rayan-orange, #f57e20);
  box-shadow: 0 -4px 24px rgb(37 57 124 / 14%);
  font-family: inherit;
  letter-spacing: normal;
}
.player-inner {
  display: grid;
  grid-template-columns: 56px 52px minmax(0, 1fr) 96px auto auto;
  align-items: center;
  gap: 18px;
  max-width: 1280px;
  min-height: 64px;
  padding-inline: max(24px, env(safe-area-inset-left, 0px)) max(24px, env(safe-area-inset-right, 0px));
  margin-inline: auto;
}
.player-artwork { display: grid; place-items: center; width: 56px; height: 56px; overflow: hidden; border: 1px solid rgb(255 255 255 / 24%); border-radius: 12px; color: #fff; background: rgb(255 255 255 / 10%); }
.player-artwork { text-decoration: none; }
.player-artwork img { display: block; width: 100%; height: 100%; object-fit: cover; }
.player-artwork.is-station-artwork { padding: 4px; background: #fff; }
.player-artwork.is-station-artwork img { object-fit: contain; }
.player-artwork > svg { width: 26px; height: 26px; }
.player-play, .player-mute { display: inline-flex; align-items: center; justify-content: center; flex: none; padding: 0; font: inherit; cursor: pointer; transition: background 180ms ease, transform 180ms ease; }
.player-play { width: 52px; height: 52px; min-width: 44px; min-height: 44px; border: 1px solid rgb(255 255 255 / 16%); border-radius: 50%; color: #172656; background: var(--rayan-orange, #f57e20); box-shadow: 0 3px 12px rgb(0 0 0 / 10%); }
.player-play:hover { background: #ffa356; transform: translateY(-1px); }
.player-play:active { transform: scale(.97); }
.player-play svg { width: 24px; height: 24px; }
.player-play:focus, .player-play:focus-visible { border-radius: 50%; }
.player-meta { display: grid; gap: 2px; min-width: 0; }
.player-station { display: flex; align-items: center; gap: 7px; min-width: 0; color: #dce5f7; font-size: 10px; font-weight: 600; line-height: 1.5; }
.player-station { text-decoration: none; }
.player-station > span:not(.station-dot) { min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.station-dot { flex: none; width: 5px; height: 5px; border-radius: 50%; background: var(--rayan-orange, #f57e20); }
.station-frequency { flex: none; font: 600 9px/1.5 "Inter", "Segoe UI", sans-serif; letter-spacing: .06em; color: #ffb47b; }
.player-title, .player-artist { margin: 0; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; text-align: start; }
.player-title { color: #fff; font-size: 15px; font-weight: 700; line-height: 1.5; }
.player-artist { color: #dce5f7; font-size: 11px; font-weight: 400; line-height: 1.5; }
.player-live-stats { min-width: 0; margin: 0; overflow: hidden; color: #e1e8f7; font-size: 0.875rem; font-weight: 400; line-height: 1.4; text-overflow: ellipsis; white-space: nowrap; }
.player-live-stats.stats-unavailable { color: #c6d3eb; }
.player-soundbar { display: flex; align-items: center; justify-content: center; gap: 4px; width: 96px; height: 38px; overflow: hidden; }
.player-soundbar-line { flex: 0 0 3px; width: 3px; min-height: 4px; max-height: 32px; border-radius: 3px; background: linear-gradient(#ffb47b, var(--rayan-orange, #f57e20)); transition: height 60ms linear, opacity 100ms ease; }
.player-volume { display: flex; align-items: center; gap: 12px; }
.player-expand { display: inline-flex; align-items: center; justify-content: center; flex: none; width: 44px; height: 44px; min-width: 44px; min-height: 44px; border: 1px solid rgb(255 255 255 / 22%); border-radius: 12px; background: rgb(255 255 255 / 5%); color: #fff; text-decoration: none; }
.player-expand:hover { border-color: var(--rayan-orange, #f57e20); background: rgb(255 255 255 / 12%); }
.player-volume :deep(.smart-share-trigger) { width: 44px; height: 44px; min-height: 44px; padding: 0; border-color: rgb(255 255 255 / 22%); border-radius: 12px; background: rgb(255 255 255 / 5%); color: #fff; }
.player-volume :deep(.smart-share-trigger:hover) { border-color: var(--rayan-orange, #f57e20); background: rgb(255 255 255 / 12%); }
.player-volume :deep(.smart-share-trigger:focus-visible) { outline: 2px solid #ffb47b; outline-offset: 4px; }
.player-mute { width: 44px; height: 44px; min-width: 44px; min-height: 44px; border: 1px solid rgb(255 255 255 / 22%); border-radius: 12px; background: rgb(255 255 255 / 5%); color: #fff; }
.player-mute:hover { border-color: var(--rayan-orange, #f57e20); background: rgb(255 255 255 / 12%); }
.player-mute svg { width: 19px; height: 19px; }
.player-range { width: 96px; height: 44px; min-height: 44px; margin: 0; padding: 0; appearance: none; border: 0; background: transparent; cursor: pointer; direction: ltr; }
.player-range::-webkit-slider-runnable-track { height: 4px; border-radius: 4px; background: linear-gradient(to right, #ffb47b var(--volume, 80%), rgb(255 255 255 / 22%) var(--volume, 80%)); }
.player-range::-moz-range-track { height: 4px; border-radius: 4px; background: linear-gradient(to right, #ffb47b var(--volume, 80%), rgb(255 255 255 / 22%) var(--volume, 80%)); }
.player-range::-webkit-slider-thumb { width: 14px; height: 14px; margin-top: -5px; appearance: none; border: 3px solid #fff; border-radius: 50%; background: var(--rayan-orange, #f57e20); box-shadow: 0 1px 4px rgb(0 0 0 / 15%); }
.player-range::-moz-range-thumb { box-sizing: border-box; width: 14px; height: 14px; border: 3px solid #fff; border-radius: 50%; background: var(--rayan-orange, #f57e20); }
.player-details { display: grid; justify-items: start; gap: 5px; }
.player-status { display: inline-flex; align-items: center; gap: 6px; min-height: 28px; padding: 3px 10px; border: 1px solid rgb(255 255 255 / 18%); border-radius: 20px; color: #e1e8f7; background: rgb(255 255 255 / 7%); font-size: 10px; font-weight: 600; line-height: 1.5; white-space: nowrap; }
.status-dot { width: 5px; height: 5px; border-radius: 50%; background: #b7c7e7; }
.is-playing .status-dot { background: #ffb47b; }
.has-error .player-status { color: #fecaca; }
.has-error .status-dot { background: #fecaca; }
.player-credit { min-height: 0; min-width: 0; color: #dce5f7; font-size: 10px; line-height: 1.5; text-decoration: none; white-space: nowrap; }
.player-credit:hover { color: #fff; text-decoration: underline; text-underline-offset: 3px; }
.player-credit b { color: #fff; font-weight: 600; }
.radio-player :is(button, input, a):focus-visible { outline: 2px solid #ffb47b; outline-offset: 4px; }
.radio-player :is(button, input, a):focus:not(:focus-visible) { outline: none; }
.player-announcement { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
.player-spinner { animation: player-spin .8s linear infinite; }
@keyframes player-spin { to { transform: rotate(360deg); } }
@media (max-width: 1100px) { .player-credit { display: none; } }
@media (max-width: 900px) {
  .radio-player { padding-block: 10px calc(10px + env(safe-area-inset-bottom, 0px)); }
  .player-inner { grid-template-columns: 52px 48px minmax(0, 1fr) 64px auto; gap: 12px; min-height: 60px; padding-inline: max(20px, env(safe-area-inset-left, 0px)) max(20px, env(safe-area-inset-right, 0px)); }
  .player-artwork { width: 52px; height: 52px; }
  .player-play { width: 48px; height: 48px; }
  .player-soundbar { width: 64px; }
  .player-soundbar-line:nth-child(n+9), .player-details { display: none; }
  .player-range { width: 84px; }
}
@media (max-width: 620px) {
  .player-inner { grid-template-columns: 44px 44px minmax(0, 1fr) 30px auto; gap: 10px; padding-inline: max(16px, env(safe-area-inset-left, 0px)) max(16px, env(safe-area-inset-right, 0px)); }
  .player-volume { gap: 8px; }
  .player-artwork, .player-play { width: 44px; height: 44px; }
  .player-artwork { border-radius: 10px; }
  .player-title { font-size: 14px; }
  .player-soundbar { width: 30px; height: 30px; gap: 3px; }
  .player-soundbar-line { flex-basis: 2px; width: 2px; max-height: 26px; }
  .player-soundbar-line:nth-child(n+7), .player-range { display: none; }
}
@media (max-width: 400px) {
  .player-inner { grid-template-columns: 44px 44px minmax(0, 1fr) 22px auto; gap: 8px; min-height: 56px; padding-inline: max(12px, env(safe-area-inset-left, 0px)) max(12px, env(safe-area-inset-right, 0px)); }
  .player-station { gap: 5px; font-size: 9px; }
  .station-frequency { display: none; }
  .player-title { font-size: 13px; }
  .player-artist { font-size: 10px; }
  .player-soundbar { width: 22px; height: 26px; gap: 2px; }
  .player-soundbar-line { max-height: 22px; }
  .player-soundbar-line:nth-child(n+6) { display: none; }
}
@media (prefers-reduced-motion: reduce) { .radio-player *, .radio-player *::before { animation: none !important; transition: none !important; } }
</style>
