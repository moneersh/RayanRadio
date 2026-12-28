<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, shallowRef, watch } from "vue";
import { useEventListener } from "@vueuse/core";
import { useI18n } from "vue-i18n";
import { usePlayerStore } from "../stores/usePlayerStore";
import { radioVisualization as bars } from "../stores/radioVisualization";
import { useSiteStore } from "../../../stores/useSiteStore";
import {
  createShoutstreamPlayer,
  DEFAULT_SHOUTSTREAM_CONFIG,
  IDLE_VISUALIZER_BARS,
  isLiveBroadcastTitle,
  type ShoutstreamPlaybackState,
} from "../services/shoutstream-player";
import { installRadioStatusPolling, type PublicRadioStatus } from "../services/radio-status";
import { createRadioMediaSession } from "../services/media-session";
import { SHOUTSTREAM_LINKS, shoutstreamFallbacks } from "../config/shoutstream";
import { radioConfig } from "../config/radio";
import { localizedPath, SITE_URL } from "../../../seo/site";
import SmartShare from "../../sharing/components/SmartShare.vue";
import { formatListenerEstimate } from "../utils/radioListeners";
import { usePlayerPreferences } from "../composables/usePlayerPreferences";
import { trackRadioPlaybackDiagnostic } from "../analytics/player-analytics";
import { publicAudience, publicListenerCount } from "../stores/publicAudience";
import { getAssetPath } from "../../../utils/assets";

const playerRef = ref<HTMLElement | null>(null);
const playerStore = usePlayerStore();
const playerPreferences = usePlayerPreferences(playerStore);
const siteStore = useSiteStore();
const { t, locale } = useI18n();
const playback = shallowRef<ShoutstreamPlaybackState | null>(null);
const radioStatus = shallowRef<PublicRadioStatus | null>(null);
const liveArtworkFailed = ref(false);
const stationName = computed(() => locale.value === "ar"
  ? siteStore.settings.siteName || "راديو الريان"
  : siteStore.settings.siteNameEn || "Rayan FM");
const broadcastTitle = computed(() => {
  const title = playback.value?.currentTrack?.title;
  if (title && title !== t("player.liveStream")) return title;
  return radioStatus.value?.online && !radioStatus.value.stale ? radioStatus.value.currentSong || "" : "";
});
const hasLiveBroadcastTitle = computed(() => isLiveBroadcastTitle(broadcastTitle.value));
const trackTitle = computed(() => broadcastTitle.value || playback.value?.currentTrack?.title || t("player.liveStream"));
const artist = computed(() => playback.value?.artist || stationName.value);
const statusLabel = computed(() => t(`player.${playback.value?.status || "ready"}`));
const wantsPlayback = computed(() => Boolean(!playback.value?.isAwaitingNativeResume
  && (playback.value?.isPlaying || playback.value?.hasPlayIntent)));
const canRestart = computed(() => Boolean(playback.value?.hasPlayIntent || playback.value?.mode === 'error'));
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
const listenerCount = computed(() => formatListenerEstimate(
  publicListenerCount(radioStatus.value?.currentListeners, radioStatus.value?.stale),
  locale.value,
));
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
const restartPlayback = () => { void controller?.restart(); };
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
    fallbackSrcs: shoutstreamFallbacks(siteStore.settings.radioStream.liveUrl),
    meta: radioConfig.jsonUrl,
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
    onDiagnostic: trackRadioPlaybackDiagnostic,
  });
  mediaSession = createRadioMediaSession({
    play: () => controller?.play('media-session'),
    pause: () => controller?.pause('media-session'),
    stop: () => controller?.pause('media-session'),
  }, { nativePauseWhilePlaying: true, nativePlaybackState: true });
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
  playerPreferences.stop();
  stopRadioStatusPolling?.();
  resizeObserver?.disconnect();
  if (controller) playerStore.unregisterController(controller);
  controller?.destroy();
  bars.value = IDLE_VISUALIZER_BARS;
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
    :class="{ 'is-playing': playback?.isPlaying, 'has-error': playback?.mode === 'error', 'has-restart': canRestart }"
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
          :class="{ 'stats-unavailable': !radioStatus || radioStatus.stale || publicAudience?.stale }"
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
          v-if="canRestart"
          class="player-restart"
          type="button"
          :aria-label="t('player.restart')"
          :title="t('player.restart')"
          @click="restartPlayback"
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
            <path d="M20 7v5h-5" />
            <path d="M19.1 12a7.2 7.2 0 1 0-1.8 5.5M20 12l-3.3-3.3" />
          </svg>
        </button>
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
          class="player-expand player-expand-branded"
          :to="localizedPath('/live', locale)"
          :aria-label="t('player.openPlayer')"
          :title="t('player.openPlayer')"
        >
          <img
            :src="getAssetPath('/assets/logos/rayan-player.png')"
            alt=""
            width="36"
            height="36"
            decoding="async"
          >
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

<style src="../styles/radio-player.css"></style>
