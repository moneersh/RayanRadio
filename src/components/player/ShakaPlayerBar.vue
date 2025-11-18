<template>
  <!-- Audio Player Container -->
  <div
    v-if="playerStore.currentTrack || showPlayer"
    ref="shakaContainer"
    class="shaka-player-container fixed bottom-0 left-0 right-0 z-50 transition-transform duration-300"
    :class="[{ 'translate-y-full': !isVisible }, `shaka-theme-${currentTheme}`]"
  >
    <!-- Dynamic Background Gradient -->
    <div class="shaka-bg-gradient absolute inset-0" />

    <!-- Video Element (hidden for audio) -->
    <video ref="videoRef" class="hidden" playsinline preload="auto" muted />

    <!-- Player Controls Container -->
    <div
      class="shaka-controls-container container mx-auto px-4 sm:px-6 lg:px-8"
    >
      <!-- Station Info Section -->
      <div class="shaka-station-info flex items-center flex-1 min-w-0">
        <!-- Live Indicator -->
        <div class="flex items-center gap-2">
          <div
            class="shaka-live-indicator w-2.5 h-2.5 rounded-full animate-pulse shadow-lg"
          />
          <span
            class="shaka-text-light text-sm font-semibold uppercase tracking-wide"
          >
            {{ $t("player.live") }}
          </span>
        </div>

        <!-- Station Title -->
        <div class="flex-1 min-w-0">
          <h3 class="shaka-text-light font-bold text-lg truncate">
            {{ currentTitle }}
          </h3>
          <p class="shaka-text-secondary text-xs">FM 90.2 - إذاعة الریّان</p>
        </div>
      </div>

      <!-- Control Buttons Section -->
      <div class="shaka-controls-button-panel flex items-center">
        <!-- Play/Pause Button -->
        <button
          :aria-label="isPlaying ? $t('player.pause') : $t('player.play')"
          class="shaka-btn-primary shaka-play-button flex items-center justify-center transition-all duration-200"
          @click="togglePlay()"
        >
          <i v-if="!isPlaying" class="material-icons text-xl"> play_arrow </i>
          <i v-else class="material-icons text-xl"> pause </i>
        </button>

        <!-- Volume Controls -->
        <div class="shaka-volume-controls flex items-center">
          <button
            :aria-label="isMuted ? $t('player.unmute') : $t('player.mute')"
            class="shaka-btn-secondary shaka-mute-button flex items-center justify-center transition-all duration-200"
            @click="toggleMute()"
          >
            <i v-if="!isMuted" class="material-icons text-lg"> volume_up </i>
            <i v-else class="material-icons text-lg"> volume_off </i>
          </button>

          <!-- Volume Slider -->
          <div class="volume-control-container hidden md:flex">
            <input
              type="range"
              class="shaka-volume-slider"
              min="0"
              max="1"
              step="0.05"
              :value="volume"
              @input="handleVolumeChange"
            />
          </div>
        </div>

        <!-- Theme Selector Button -->
        <button
          :aria-label="'Current theme: ' + currentTheme"
          class="shaka-btn-secondary shaka-theme-button flex items-center justify-center transition-all duration-200"
          title="Change Theme"
          @click="cycleTheme()"
        >
          <i class="material-icons"> palette </i>
        </button>

        <!-- Close Button -->
        <button
          :aria-label="$t('player.close')"
          class="shaka-btn-close shaka-close-button flex items-center justify-center transition-all duration-200"
          @click="closePlayer()"
        >
          <i class="material-icons text-lg"> close </i>
        </button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
/* eslint-disable @typescript-eslint/no-explicit-any */
import { ref, computed, onMounted, watch } from "vue";
import { usePlayerStore } from "../../store/usePlayerStore";
import shaka from "shaka-player";

const playerStore = usePlayerStore();
const isVisible = ref(true);
const showPlayer = ref(false);
const isPlaying = ref(false);
const isMuted = ref(false);
const volume = ref(0.8);
const videoRef = ref(null);
const shakaContainer = ref<HTMLElement | null>(null);
let mediaPlayer: shaka.Player | null = null;
const playerReady = ref(false);
const currentTheme = ref("rayan"); // default theme

// Available themes
const availableThemes = [
  "rayan",
  "blue",
  "green",
  "red",
  "yellow",
  "youtube",
  "amsterdam-acid-blue",
  "amsterdam-acid-green",
  "amsterdam-acid-red",
  "amsterdam-acid-yellow",
];

// Computed properties
const currentTitle = computed(
  () => playerStore.currentTrack?.title || "Rayan FM 90.2 - Live Radio"
);

// Theme methods
const setTheme = (theme: string) => {
  if (availableThemes.includes(theme)) {
    currentTheme.value = theme;
  }
};

const cycleTheme = () => {
  const currentIndex = availableThemes.indexOf(currentTheme.value);
  const nextIndex = (currentIndex + 1) % availableThemes.length;
  currentTheme.value = availableThemes[nextIndex];
};

// Methods
const handleVolumeChange = (event: Event) => {
  const target = event.target as HTMLInputElement;
  volume.value = parseFloat(target.value);
  if (videoRef.value) {
    (videoRef.value as any).volume = volume.value;
  }
  playerStore.setVolume(volume.value);
};

const toggleMute = () => {
  isMuted.value = !isMuted.value;
  if (videoRef.value) {
    (videoRef.value as any).muted = isMuted.value;
  }
};

const togglePlay = async () => {
  if (mediaPlayer && videoRef.value) {
    if (isPlaying.value) {
      (videoRef.value as any).pause();
      isPlaying.value = false;
    } else {
      try {
        await (videoRef.value as any).play();
        isPlaying.value = true;
      } catch (error) {
        console.warn(
          "Unable to play live stream. Please check your internet connection.",
          error
        );
        isPlaying.value = false;
      }
    }
  } else {
    // fallback to store audio element if player not ready
    try {
      await playerStore.togglePlay();
      isPlaying.value = playerStore.isPlaying;
    } catch (error) {
      console.warn(
        "Unable to play live stream. Please check your internet connection.",
        error
      );
      isPlaying.value = false;
    }
  }
};

const stop = () => {
  if (videoRef.value) {
    (videoRef.value as any).pause();
    (videoRef.value as any).currentTime = 0;
  }
  isPlaying.value = false;
  playerStore.stop();
};

const closePlayer = () => {
  showPlayer.value = false;
  stop();
};

const initPlayer = async () => {
  if (!videoRef.value || !shakaContainer.value) return;

  try {
    // Check if browser supports media streaming
    if (!shaka.Player.isBrowserSupported()) {
      // eslint-disable-next-line no-console
      console.warn("Advanced streaming not supported, falling back to audio");
      return;
    }

    // Create media player instance
    mediaPlayer = new shaka.Player(videoRef.value as any);

    // Configure for live streaming
    mediaPlayer.configure({
      streaming: {
        bufferingGoal: 30,
        rebufferingGoal: 15,
        autoLowLatencyMode: true,
        lowLatencyMode: true,
      },
      abr: {
        enabled: true,
        defaultBandwidthEstimate: 1_000_000,
      },
    });

    // Set up event listeners
    mediaPlayer.addEventListener("error", (e) => {
      // eslint-disable-next-line no-console
      console.warn("Media player error", e);
    });

    (videoRef.value as any).addEventListener("play", () => {
      isPlaying.value = true;
    });

    (videoRef.value as any).addEventListener("pause", () => {
      isPlaying.value = false;
    });

    playerReady.value = true;
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error("Failed to initialize media player:", error);
  }
};

const loadLiveStream = async () => {
  if (!mediaPlayer || !videoRef.value) return;

  try {
    // Attempt to load stream
    await mediaPlayer.load(playerStore.streamUrl);
    // Don't set isPlaying here - let the event listeners handle it
    (videoRef.value as any).volume = volume.value;
    await (videoRef.value as any).play();
    // isPlaying will be set by the 'play' event listener
  } catch (err) {
    // eslint-disable-next-line no-console
    console.warn("Player could not load stream, falling back", err);
    // Fallback to store's audio element
    try {
      await playerStore.playLiveStream();
      // Don't set isPlaying here - the store's audio event listeners will handle it
      // and it should sync with our local state
    } catch (fallbackError) {
      // eslint-disable-next-line no-console
      console.warn("Fallback audio player also failed:", fallbackError);
      isPlaying.value = false;
      throw fallbackError; // Re-throw so caller can handle
    }
  }
};

const showRadioPlayer = async () => {
  // Don't show if already visible to prevent redundant calls
  if (showPlayer.value || playerStore.isLoading) {
    return;
  }

  showPlayer.value = true;
  isVisible.value = true;

  if (playerReady.value) {
    try {
      await loadLiveStream();
      // Don't set isPlaying here - let store and watchers handle it
    } catch (error) {
      // eslint-disable-next-line no-console
      console.warn("Failed to load live stream:", error);
      // Fallback to audio player
      try {
        await playerStore.playLiveStream();
        // Don't set isPlaying here - the watcher will sync it
      } catch (fallbackError) {
        // eslint-disable-next-line no-console
        console.warn("Fallback player also failed:", fallbackError);
        isPlaying.value = false;
      }
    }
  } else {
    try {
      await playerStore.playLiveStream();
      // Don't set isPlaying here - the watcher will sync it
    } catch (error) {
      // eslint-disable-next-line no-console
      console.warn("Failed to start live stream:", error);
      isPlaying.value = false;
    }
  }
};

onMounted(async () => {
  await initPlayer();
});

watch(volume, (val) => {
  if (videoRef.value) {
    (videoRef.value as any).volume = val;
  }
});

// Keep local playing state synced with store to prevent recursion
watch(
  () => playerStore.isPlaying,
  (newVal) => {
    if (isPlaying.value !== newVal) {
      isPlaying.value = newVal;
    }
  }
);

defineExpose({
  showRadioPlayer,
  closePlayer,
  togglePlay,
  setTheme,
  cycleTheme,
  currentTheme,
  availableThemes,
});
</script>

<style scoped>
/* Import Material Icons */
@import url("https://fonts.googleapis.com/css2?family=Material+Icons");

/* ==========================================================================
   MEDIA PLAYER THEMES - MULTIPLE COLORFUL THEMES
   ========================================================================== */

/* Base Player Container */
.shaka-player-container {
  position: relative;
  display: flex;
  font-family: "Roboto", "Poppins", "Inter", sans-serif;
  font-weight: 500;
  -webkit-font-smoothing: antialiased;
  user-select: none;
  -webkit-user-select: none;
  box-shadow: 0 -4px 20px rgba(0, 0, 0, 0.3);
  backdrop-filter: blur(10px);
  height: 80px;
}

/* Controls Container */
.shaka-controls-container {
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: 80px;
  position: relative;
  z-index: 10;
}

/* Station Info Section */
.shaka-station-info {
  margin-right: clamp(16px, 4vw, 24px);
  padding-right: clamp(16px, 4vw, 24px);
  border-right: 1px solid rgba(255, 255, 255, 0.1);
  gap: clamp(8px, 2vw, 16px);
}

/* Controls Button Panel */
.shaka-controls-button-panel {
  gap: clamp(8px, 2vw, 16px);
}

.shaka-controls-button-panel > * {
  margin: 2px;
  padding: 0 clamp(4px, 1vw, 8px);
}

/* Button Base Styles */
.shaka-play-button {
  width: clamp(48px, 12vw, 56px);
  height: clamp(48px, 12vw, 56px);
  border-radius: 50%;
  margin-right: clamp(12px, 3vw, 20px);
}

.shaka-mute-button,
.shaka-theme-button,
.shaka-close-button {
  width: clamp(40px, 10vw, 48px);
  height: clamp(40px, 10vw, 48px);
  border-radius: 50%;
}

/* Volume Controls */
.shaka-volume-controls {
  margin-right: clamp(8px, 2vw, 16px);
  gap: clamp(8px, 2vw, 12px);
}

.volume-control-container {
  margin-left: clamp(8px, 2vw, 16px);
}

/* Icons */
.material-icons {
  font-size: clamp(18px, 4vw, 20px);
  line-height: 1;
}

.shaka-play-button .material-icons {
  font-size: clamp(22px, 5vw, 26px);
}

/* Live Indicator Spacing */
.shaka-live-indicator {
  margin-right: clamp(8px, 2vw, 12px);
}

/* Text Spacing */
.shaka-station-info h3 {
  margin: 0 0 clamp(2px, 0.5vw, 4px) 0;
  line-height: 1.2;
  font-size: clamp(16px, 3.5vw, 18px);
}

.shaka-station-info p {
  margin: 0;
  line-height: 1;
  font-size: clamp(12px, 2.5vw, 14px);
}

/* Range Input Styles */
.shaka-volume-slider {
  width: clamp(80px, 15vw, 120px);
  height: 4px;
  cursor: pointer;
  margin: 0 clamp(4px, 1vw, 8px);
}

/* Webkit slider styling */
.shaka-volume-slider::-webkit-slider-thumb {
  appearance: none;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  cursor: pointer;
  transition: all 0.2s ease;
}

.shaka-volume-slider::-webkit-slider-track {
  width: 100%;
  height: 4px;
  border-radius: 2px;
  background: rgba(255, 255, 255, 0.2);
}

/* Firefox slider styling */
.shaka-volume-slider::-moz-range-thumb {
  width: 16px;
  height: 16px;
  border-radius: 50%;
  cursor: pointer;
  border: none;
  transition: all 0.2s ease;
}

.shaka-volume-slider::-moz-range-track {
  width: 100%;
  height: 4px;
  border-radius: 2px;
  background: rgba(255, 255, 255, 0.2);
}

/* ==========================================================================
   THEME 1: RAYAN (Default Brand Theme)
   ========================================================================== */
.shaka-theme-rayan .shaka-bg-gradient {
  background: linear-gradient(135deg, #652b91 0%, #1a0b2e 50%, #652b91 100%);
  opacity: 0.95;
}

.shaka-theme-rayan .shaka-live-indicator {
  background: #f28c00;
}

.shaka-theme-rayan .shaka-text-light {
  color: #f9f5ff;
}

.shaka-theme-rayan .shaka-text-secondary {
  color: #e3d9f5;
}

.shaka-theme-rayan .shaka-btn-primary {
  background: linear-gradient(135deg, #f28c00 0%, #ff9500 100%);
  color: #ffffff;
  border: none;
  box-shadow: 0 4px 15px rgba(242, 140, 0, 0.4);
}

.shaka-theme-rayan .shaka-btn-primary:hover {
  background: linear-gradient(135deg, #ff9500 0%, #ffaa00 100%);
  box-shadow: 0 6px 20px rgba(242, 140, 0, 0.6);
}

.shaka-theme-rayan .shaka-btn-secondary {
  background: rgba(233, 217, 245, 0.1);
  color: #e9d9f5;
  border: 1px solid rgba(233, 217, 245, 0.2);
}

.shaka-theme-rayan .shaka-btn-secondary:hover {
  background: rgba(233, 217, 245, 0.2);
  color: #f28c00;
  border-color: rgba(242, 140, 0, 0.3);
}

.shaka-theme-rayan .shaka-btn-close {
  background: rgba(255, 255, 255, 0.1);
  color: #e9d9f5;
  border: 1px solid rgba(255, 255, 255, 0.1);
}

.shaka-theme-rayan .shaka-btn-close:hover {
  background: rgba(239, 68, 68, 0.2);
  color: #f87171;
}

/* Range Input Theme Colors */
.shaka-theme-rayan .shaka-volume-slider::-webkit-slider-thumb {
  background: #f28c00;
}

.shaka-theme-rayan .shaka-volume-slider::-moz-range-thumb {
  background: #f28c00;
}

/* ==========================================================================
   THEME 2: BLUE THEME
   ========================================================================== */
.shaka-theme-blue .shaka-bg-gradient {
  background: linear-gradient(135deg, #1e3a8a 0%, #0f172a 50%, #1e40af 100%);
  opacity: 0.95;
}

.shaka-theme-blue .shaka-live-indicator {
  background: #3b82f6;
}

.shaka-theme-blue .shaka-text-light {
  color: #dbeafe;
}

.shaka-theme-blue .shaka-text-secondary {
  color: #93c5fd;
}

.shaka-theme-blue .shaka-btn-primary {
  background: linear-gradient(135deg, #2563eb 0%, #3b82f6 100%);
  color: #ffffff;
  box-shadow: 0 4px 15px rgba(37, 99, 235, 0.4);
}

.shaka-theme-blue .shaka-btn-primary:hover {
  background: linear-gradient(135deg, #1d4ed8 0%, #2563eb 100%);
  box-shadow: 0 6px 20px rgba(37, 99, 235, 0.6);
}

.shaka-theme-blue .shaka-volume-slider::-webkit-slider-thumb {
  background: #3b82f6;
}

.shaka-theme-blue .shaka-volume-slider::-moz-range-thumb {
  background: #3b82f6;
}

.shaka-theme-blue .shaka-btn-secondary {
  background: rgba(147, 197, 253, 0.1);
  color: #dbeafe;
  border: 1px solid rgba(147, 197, 253, 0.2);
}

.shaka-theme-blue .shaka-btn-secondary:hover {
  background: rgba(147, 197, 253, 0.2);
  color: #3b82f6;
}

.shaka-theme-blue .shaka-btn-close {
  background: rgba(255, 255, 255, 0.1);
  color: #dbeafe;
}

.shaka-theme-blue .shaka-btn-close:hover {
  background: rgba(239, 68, 68, 0.2);
  color: #f87171;
}

/* ==========================================================================
   THEME 3: GREEN THEME  
   ========================================================================== */
.shaka-theme-green .shaka-bg-gradient {
  background: linear-gradient(135deg, #166534 0%, #0f172a 50%, #15803d 100%);
  opacity: 0.95;
}

.shaka-theme-green .shaka-live-indicator {
  background: #22c55e;
}

.shaka-theme-green .shaka-text-light {
  color: #dcfce7;
}

.shaka-theme-green .shaka-text-secondary {
  color: #86efac;
}

.shaka-theme-green .shaka-btn-primary {
  background: linear-gradient(135deg, #16a34a 0%, #22c55e 100%);
  color: #ffffff;
  box-shadow: 0 4px 15px rgba(22, 163, 74, 0.4);
}

.shaka-theme-green .shaka-btn-primary:hover {
  background: linear-gradient(135deg, #15803d 0%, #16a34a 100%);
  box-shadow: 0 6px 20px rgba(22, 163, 74, 0.6);
}

.shaka-theme-green .shaka-volume-slider::-webkit-slider-thumb {
  background: #22c55e;
}

.shaka-theme-green .shaka-volume-slider::-moz-range-thumb {
  background: #22c55e;
}

.shaka-theme-green .shaka-btn-secondary {
  background: rgba(134, 239, 172, 0.1);
  color: #dcfce7;
  border: 1px solid rgba(134, 239, 172, 0.2);
}

.shaka-theme-green .shaka-btn-secondary:hover {
  background: rgba(134, 239, 172, 0.2);
  color: #22c55e;
}

.shaka-theme-green .shaka-btn-close {
  background: rgba(255, 255, 255, 0.1);
  color: #dcfce7;
}

.shaka-theme-green .shaka-btn-close:hover {
  background: rgba(239, 68, 68, 0.2);
  color: #f87171;
}

/* ==========================================================================
   THEME 4: RED THEME
   ========================================================================== */
.shaka-theme-red .shaka-bg-gradient {
  background: linear-gradient(135deg, #991b1b 0%, #0f172a 50%, #dc2626 100%);
  opacity: 0.95;
}

.shaka-theme-red .shaka-live-indicator {
  background: #ef4444;
}

.shaka-theme-red .shaka-text-light {
  color: #fee2e2;
}

.shaka-theme-red .shaka-text-secondary {
  color: #fca5a5;
}

.shaka-theme-red .shaka-btn-primary {
  background: linear-gradient(135deg, #dc2626 0%, #ef4444 100%);
  color: #ffffff;
  box-shadow: 0 4px 15px rgba(220, 38, 38, 0.4);
}

.shaka-theme-red .shaka-btn-primary:hover {
  background: linear-gradient(135deg, #dc2626 0%, #ef4444 100%);
  box-shadow: 0 6px 20px rgba(239, 68, 68, 0.6);
}

.shaka-theme-red .shaka-volume-slider::-webkit-slider-thumb {
  background: #ef4444;
}

.shaka-theme-red .shaka-volume-slider::-moz-range-thumb {
  background: #ef4444;
}

.shaka-theme-red .shaka-volume-slider::-webkit-slider-thumb {
  background: #ef4444;
}

.shaka-theme-red .shaka-volume-slider::-moz-range-thumb {
  background: #ef4444;
}

.shaka-theme-red .shaka-btn-secondary {
  background: rgba(252, 165, 165, 0.1);
  color: #fee2e2;
  border: 1px solid rgba(252, 165, 165, 0.2);
}

.shaka-theme-red .shaka-btn-secondary:hover {
  background: rgba(252, 165, 165, 0.2);
  color: #ef4444;
}

.shaka-theme-red .shaka-btn-close {
  background: rgba(255, 255, 255, 0.1);
  color: #fee2e2;
}

.shaka-theme-red .shaka-btn-close:hover {
  background: rgba(239, 68, 68, 0.3);
  color: #ffffff;
}

/* ==========================================================================
   THEME 5: YELLOW THEME
   ========================================================================== */
.shaka-theme-yellow .shaka-bg-gradient {
  background: linear-gradient(135deg, #a16207 0%, #0f172a 50%, #ca8a04 100%);
  opacity: 0.95;
}

.shaka-theme-yellow .shaka-live-indicator {
  background: #eab308;
}

.shaka-theme-yellow .shaka-text-light {
  color: #fef3c7;
}

.shaka-theme-yellow .shaka-text-secondary {
  color: #fde68a;
}

.shaka-theme-yellow .shaka-btn-primary {
  background: linear-gradient(135deg, #ca8a04 0%, #eab308 100%);
  color: #ffffff;
  box-shadow: 0 4px 15px rgba(202, 138, 4, 0.4);
}

.shaka-theme-yellow .shaka-btn-primary:hover {
  background: linear-gradient(135deg, #d97706 0%, #f59e0b 100%);
  box-shadow: 0 6px 20px rgba(245, 158, 11, 0.6);
}

.shaka-theme-yellow .shaka-volume-slider::-webkit-slider-thumb {
  background: #f59e0b;
}

.shaka-theme-yellow .shaka-volume-slider::-moz-range-thumb {
  background: #f59e0b;
}

.shaka-theme-yellow .shaka-btn-secondary {
  background: rgba(253, 230, 138, 0.1);
  color: #fef3c7;
  border: 1px solid rgba(253, 230, 138, 0.2);
}

.shaka-theme-yellow .shaka-btn-secondary:hover {
  background: rgba(253, 230, 138, 0.2);
  color: #eab308;
}

.shaka-theme-yellow .shaka-btn-close {
  background: rgba(255, 255, 255, 0.1);
  color: #fef3c7;
}

.shaka-theme-yellow .shaka-btn-close:hover {
  background: rgba(239, 68, 68, 0.2);
  color: #f87171;
}

/* ==========================================================================
   THEME 6: YOUTUBE THEME
   ========================================================================== */
.shaka-theme-youtube .shaka-bg-gradient {
  background: linear-gradient(135deg, #0f0f0f 0%, #212121 50%, #0f0f0f 100%);
  opacity: 0.98;
}

.shaka-theme-youtube .shaka-live-indicator {
  background: #ff0000;
  box-shadow: 0 0 10px rgba(255, 0, 0, 0.5);
}

.shaka-theme-youtube .shaka-text-light {
  color: #ffffff;
}

.shaka-theme-youtube .shaka-text-secondary {
  color: #aaaaaa;
}

.shaka-theme-youtube .shaka-btn-primary {
  background: linear-gradient(135deg, #ff0000 0%, #cc0000 100%);
  color: #ffffff;
  box-shadow: 0 4px 15px rgba(255, 0, 0, 0.3);
}

.shaka-theme-youtube .shaka-btn-primary:hover {
  background: linear-gradient(135deg, #cc0000 0%, #990000 100%);
  box-shadow: 0 6px 20px rgba(255, 0, 0, 0.5);
}

.shaka-theme-youtube .shaka-btn-secondary {
  background: rgba(255, 255, 255, 0.1);
  color: #ffffff;
  border: 1px solid rgba(255, 255, 255, 0.1);
}

.shaka-theme-youtube .shaka-btn-secondary:hover {
  background: rgba(255, 255, 255, 0.2);
  color: #ff0000;
}

.shaka-theme-youtube .shaka-btn-close {
  background: rgba(255, 255, 255, 0.1);
  color: #ffffff;
}

.shaka-theme-youtube .shaka-btn-close:hover {
  background: rgba(255, 255, 255, 0.2);
  color: #ff0000;
}

/* ==========================================================================
   AMSTERDAM-ACID THEMES (Vibrant Neon Variants)
   ========================================================================== */

/* Amsterdam-Acid Blue */
.shaka-theme-amsterdam-acid-blue .shaka-bg-gradient {
  background: linear-gradient(
    135deg,
    #0a0a23 0%,
    #1a1a4a 25%,
    #2d2d5f 50%,
    #4d4d8a 75%,
    #0a0a23 100%
  );
  opacity: 0.95;
  animation: acidPulse 4s ease-in-out infinite;
}

.shaka-theme-amsterdam-acid-blue .shaka-live-indicator {
  background: #00ffff;
  box-shadow: 0 0 20px #00ffff;
  animation: neonPulse 2s ease-in-out infinite;
}

.shaka-theme-amsterdam-acid-blue .shaka-text-light {
  color: #e0e0ff;
  text-shadow: 0 0 10px #00ffff;
}

.shaka-theme-amsterdam-acid-blue .shaka-text-secondary {
  color: #b0b0ff;
}

.shaka-theme-amsterdam-acid-blue .shaka-btn-primary {
  background: linear-gradient(135deg, #0066ff 0%, #00ccff 100%);
  color: #ffffff;
  box-shadow: 0 4px 20px rgba(0, 204, 255, 0.5);
  border: 2px solid #00ffff;
}

.shaka-theme-amsterdam-acid-blue .shaka-btn-primary:hover {
  background: linear-gradient(135deg, #0055dd 0%, #00aadd 100%);
  box-shadow: 0 6px 30px rgba(0, 204, 255, 0.8);
  transform: scale(1.1);
}

.shaka-theme-amsterdam-acid-blue .shaka-btn-secondary {
  background: rgba(0, 255, 255, 0.1);
  color: #e0e0ff;
  border: 1px solid rgba(0, 255, 255, 0.3);
}

.shaka-theme-amsterdam-acid-blue .shaka-btn-secondary:hover {
  background: rgba(0, 255, 255, 0.2);
  color: #00ffff;
  box-shadow: 0 0 15px rgba(0, 255, 255, 0.5);
}

/* Amsterdam-Acid Green */
.shaka-theme-amsterdam-acid-green .shaka-bg-gradient {
  background: linear-gradient(
    135deg,
    #0a230a 0%,
    #1a4a1a 25%,
    #2d5f2d 50%,
    #4d8a4d 75%,
    #0a230a 100%
  );
  opacity: 0.95;
  animation: acidPulse 4s ease-in-out infinite;
}

.shaka-theme-amsterdam-acid-green .shaka-live-indicator {
  background: #00ff00;
  box-shadow: 0 0 20px #00ff00;
  animation: neonPulse 2s ease-in-out infinite;
}

.shaka-theme-amsterdam-acid-green .shaka-text-light {
  color: #e0ffe0;
  text-shadow: 0 0 10px #00ff00;
}

.shaka-theme-amsterdam-acid-green .shaka-text-secondary {
  color: #b0ffb0;
}

.shaka-theme-amsterdam-acid-green .shaka-btn-primary {
  background: linear-gradient(135deg, #00cc00 0%, #00ff66 100%);
  color: #ffffff;
  box-shadow: 0 4px 20px rgba(0, 255, 102, 0.5);
  border: 2px solid #00ff00;
}

.shaka-theme-amsterdam-acid-green .shaka-btn-primary:hover {
  background: linear-gradient(135deg, #00aa00 0%, #00dd55 100%);
  box-shadow: 0 6px 30px rgba(0, 255, 102, 0.8);
  transform: scale(1.1);
}

.shaka-theme-amsterdam-acid-green .shaka-btn-secondary {
  background: rgba(0, 255, 0, 0.1);
  color: #e0ffe0;
  border: 1px solid rgba(0, 255, 0, 0.3);
}

.shaka-theme-amsterdam-acid-green .shaka-btn-secondary:hover {
  background: rgba(0, 255, 0, 0.2);
  color: #00ff00;
  box-shadow: 0 0 15px rgba(0, 255, 0, 0.5);
}

/* Amsterdam-Acid Red */
.shaka-theme-amsterdam-acid-red .shaka-bg-gradient {
  background: linear-gradient(
    135deg,
    #230a0a 0%,
    #4a1a1a 25%,
    #5f2d2d 50%,
    #8a4d4d 75%,
    #230a0a 100%
  );
  opacity: 0.95;
  animation: acidPulse 4s ease-in-out infinite;
}

.shaka-theme-amsterdam-acid-red .shaka-live-indicator {
  background: #ff0040;
  box-shadow: 0 0 20px #ff0040;
  animation: neonPulse 2s ease-in-out infinite;
}

.shaka-theme-amsterdam-acid-red .shaka-text-light {
  color: #ffe0e0;
  text-shadow: 0 0 10px #ff0040;
}

.shaka-theme-amsterdam-acid-red .shaka-text-secondary {
  color: #ffb0b0;
}

.shaka-theme-amsterdam-acid-red .shaka-btn-primary {
  background: linear-gradient(135deg, #ff0040 0%, #ff6600 100%);
  color: #ffffff;
  box-shadow: 0 4px 20px rgba(255, 0, 64, 0.5);
  border: 2px solid #ff0040;
}

.shaka-theme-amsterdam-acid-red .shaka-btn-primary:hover {
  background: linear-gradient(135deg, #dd0035 0%, #dd5500 100%);
  box-shadow: 0 6px 30px rgba(255, 0, 64, 0.8);
  transform: scale(1.1);
}

.shaka-theme-amsterdam-acid-red .shaka-btn-secondary {
  background: rgba(255, 0, 64, 0.1);
  color: #ffe0e0;
  border: 1px solid rgba(255, 0, 64, 0.3);
}

.shaka-theme-amsterdam-acid-red .shaka-btn-secondary:hover {
  background: rgba(255, 0, 64, 0.2);
  color: #ff0040;
  box-shadow: 0 0 15px rgba(255, 0, 64, 0.5);
}

/* Amsterdam-Acid Yellow */
.shaka-theme-amsterdam-acid-yellow .shaka-bg-gradient {
  background: linear-gradient(
    135deg,
    #23230a 0%,
    #4a4a1a 25%,
    #5f5f2d 50%,
    #8a8a4d 75%,
    #23230a 100%
  );
  opacity: 0.95;
  animation: acidPulse 4s ease-in-out infinite;
}

.shaka-theme-amsterdam-acid-yellow .shaka-live-indicator {
  background: #ffff00;
  box-shadow: 0 0 20px #ffff00;
  animation: neonPulse 2s ease-in-out infinite;
}

.shaka-theme-amsterdam-acid-yellow .shaka-text-light {
  color: #ffffe0;
  text-shadow: 0 0 10px #ffff00;
}

.shaka-theme-amsterdam-acid-yellow .shaka-text-secondary {
  color: #ffffb0;
}

.shaka-theme-amsterdam-acid-yellow .shaka-btn-primary {
  background: linear-gradient(135deg, #ffcc00 0%, #ffff66 100%);
  color: #333333;
  box-shadow: 0 4px 20px rgba(255, 255, 102, 0.5);
  border: 2px solid #ffff00;
}

.shaka-theme-amsterdam-acid-yellow .shaka-btn-primary:hover {
  background: linear-gradient(135deg, #ddaa00 0%, #dddd55 100%);
  box-shadow: 0 6px 30px rgba(255, 255, 102, 0.8);
  transform: scale(1.1);
}

.shaka-theme-amsterdam-acid-yellow .shaka-btn-secondary {
  background: rgba(255, 255, 0, 0.1);
  color: #ffffe0;
  border: 1px solid rgba(255, 255, 0, 0.3);
}

.shaka-theme-amsterdam-acid-yellow .shaka-btn-secondary:hover {
  background: rgba(255, 255, 0, 0.2);
  color: #ffff00;
  box-shadow: 0 0 15px rgba(255, 255, 0, 0.5);
}

/* ==========================================================================
   SHARED BUTTON STYLES
   ========================================================================== */
.shaka-btn-primary,
.shaka-btn-secondary,
.shaka-btn-close {
  cursor: pointer;
  transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1);
  border: none;
}

.shaka-btn-primary:active,
.shaka-btn-secondary:active,
.shaka-btn-close:active {
  transform: scale(0.98);
}

/* ==========================================================================
   VOLUME SLIDER STYLES (Theme-Adaptive)
   ========================================================================== */
.shaka-volume-slider {
  width: 100%;
  height: 4px;
  border-radius: 2px;
  appearance: none;
  cursor: pointer;
  outline: none;
  transition: all 0.3s ease;
}

/* Volume slider for regular themes */
.shaka-theme-rayan .shaka-volume-slider,
.shaka-theme-blue .shaka-volume-slider,
.shaka-theme-green .shaka-volume-slider,
.shaka-theme-red .shaka-volume-slider,
.shaka-theme-yellow .shaka-volume-slider,
.shaka-theme-youtube .shaka-volume-slider {
  background: rgba(255, 255, 255, 0.3);
}

.shaka-theme-rayan .shaka-volume-slider::-webkit-slider-thumb,
.shaka-theme-blue .shaka-volume-slider::-webkit-slider-thumb,
.shaka-theme-green .shaka-volume-slider::-webkit-slider-thumb,
.shaka-theme-red .shaka-volume-slider::-webkit-slider-thumb,
.shaka-theme-yellow .shaka-volume-slider::-webkit-slider-thumb,
.shaka-theme-youtube .shaka-volume-slider::-webkit-slider-thumb {
  appearance: none;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  cursor: pointer;
  transition: all 0.2s ease;
}

/* Volume slider for Amsterdam-Acid themes */
.shaka-theme-amsterdam-acid-blue .shaka-volume-slider,
.shaka-theme-amsterdam-acid-green .shaka-volume-slider,
.shaka-theme-amsterdam-acid-red .shaka-volume-slider,
.shaka-theme-amsterdam-acid-yellow .shaka-volume-slider {
  background: rgba(255, 255, 255, 0.2);
  box-shadow: 0 0 10px rgba(255, 255, 255, 0.1);
}

.shaka-theme-amsterdam-acid-blue .shaka-volume-slider::-webkit-slider-thumb {
  background: linear-gradient(135deg, #00ffff 0%, #0066ff 100%);
  box-shadow: 0 0 10px #00ffff;
}

.shaka-theme-amsterdam-acid-green .shaka-volume-slider::-webkit-slider-thumb {
  background: linear-gradient(135deg, #00ff00 0%, #00cc00 100%);
  box-shadow: 0 0 10px #00ff00;
}

.shaka-theme-amsterdam-acid-red .shaka-volume-slider::-webkit-slider-thumb {
  background: linear-gradient(135deg, #ff0040 0%, #ff6600 100%);
  box-shadow: 0 0 10px #ff0040;
}

.shaka-theme-amsterdam-acid-yellow .shaka-volume-slider::-webkit-slider-thumb {
  background: linear-gradient(135deg, #ffff00 0%, #ffcc00 100%);
  box-shadow: 0 0 10px #ffff00;
}

/* ==========================================================================
   ANIMATIONS
   ========================================================================== */
@keyframes acidPulse {
  0%,
  100% {
    background-size: 100% 100%;
  }
  50% {
    background-size: 110% 110%;
  }
}

@keyframes neonPulse {
  0%,
  100% {
    opacity: 1;
    transform: scale(1);
  }
  50% {
    opacity: 0.8;
    transform: scale(1.1);
  }
}

@keyframes pulse-orange {
  0%,
  100% {
    opacity: 1;
    transform: scale(1);
  }
  50% {
    opacity: 0.8;
    transform: scale(1.05);
  }
}

.animate-pulse {
  animation: pulse-orange 2s cubic-bezier(0.4, 0, 0.6, 1) infinite;
}

/* ==========================================================================
   MATERIAL ICONS
   ========================================================================== */
.material-icons {
  font-family: "Material Icons";
  font-weight: normal;
  font-style: normal;
  line-height: 1;
  letter-spacing: normal;
  text-transform: none;
  display: inline-block;
  white-space: nowrap;
  word-wrap: normal;
  direction: ltr;
  -webkit-font-feature-settings: "liga";
  font-feature-settings: "liga";
  -webkit-font-smoothing: antialiased;
}

/* ==========================================================================
   RESPONSIVE DESIGN
   ========================================================================== */
@media (max-width: 640px) {
  .volume-control-container {
    display: none;
  }

  .shaka-controls-container {
    padding-left: 1rem;
    padding-right: 1rem;
    height: 72px;
  }

  .shaka-controls-button-panel {
    gap: 0.5rem;
  }

  .shaka-play-button {
    width: 44px;
    height: 44px;
    margin-right: 8px;
  }

  .shaka-mute-button,
  .shaka-theme-button,
  .shaka-close-button {
    width: 36px;
    height: 36px;
  }

  .material-icons {
    font-size: 16px;
  }

  .shaka-play-button .material-icons {
    font-size: 20px;
  }

  .shaka-station-info {
    margin-right: 12px;
    padding-right: 12px;
  }
}

/* RTL Support */
[dir="rtl"] .flex {
  flex-direction: row-reverse;
}

/* Focus States for Accessibility */
.shaka-btn-primary:focus,
.shaka-btn-secondary:focus,
.shaka-btn-close:focus,
.shaka-volume-slider:focus {
  outline: 2px solid currentColor;
  outline-offset: 2px;
}

/* Reduced Motion Support */
@media (prefers-reduced-motion: reduce) {
  * {
    animation-duration: 0.01ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.01ms !important;
    scroll-behavior: auto !important;
  }
}
</style>
