<template>
  <!-- Audio Player Container - Always Visible at Bottom -->
  <div
    ref="shakaContainer"
    class="shaka-player-container fixed bottom-0 left-0 right-0 z-[9999] transition-transform duration-300"
    :class="`shaka-theme-${currentTheme}`"
    style="
      display: flex !important;
      visibility: visible !important;
      position: fixed !important;
      bottom: 0 !important;
      z-index: 9999 !important;
    "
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
          <p class="shaka-text-secondary text-xs">FM 90.2</p>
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
              :class="{ 'rtl-slider': isArabic }"
              min="0"
              max="1"
              step="0.05"
              :value="
                isMuted ? (isArabic ? 1 : 0) : isArabic ? 1 - volume : volume
              "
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
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
/* eslint-disable @typescript-eslint/no-explicit-any */
import { ref, computed, onMounted, watch } from "vue";
import { usePlayerStore } from "../../store/usePlayerStore";
import { useI18n } from "vue-i18n";
import shaka from "shaka-player";

const { locale } = useI18n();
const playerStore = usePlayerStore();
const isPlaying = ref(false);
// Use store mute state instead of local state
const isMuted = computed(() => playerStore.isMuted);
const volume = ref(0.8);

// Check if current language is Arabic for RTL support
const isArabic = computed(() => locale.value === "ar");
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
  () => playerStore.currentTrack?.title || "Live Radio"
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
  let volumeValue = parseFloat(target.value);

  // For Arabic (RTL), invert the volume value since slider is flipped
  if (isArabic.value) {
    volumeValue = 1 - volumeValue;
  }

  volume.value = volumeValue;

  // If we're changing volume, unmute if currently muted
  if (playerStore.isMuted && volume.value > 0) {
    playerStore.setMuted(false);
  }

  playerStore.setVolume(volume.value);

  // Sync video element
  if (videoRef.value) {
    (videoRef.value as any).volume = playerStore.isMuted ? 0 : volume.value;
  }
};

const toggleMute = () => {
  // Toggle mute in store which will handle audio element
  playerStore.toggleMute();

  // Sync video element with store state
  if (videoRef.value) {
    (videoRef.value as any).muted = playerStore.isMuted;
  }
};

const togglePlay = async () => {
  if (isPlaying.value) {
    // Pause current playback
    if (mediaPlayer && videoRef.value) {
      (videoRef.value as any).pause();
    }
    await playerStore.stop();
    isPlaying.value = false;
  } else {
    // Start playback - try Shaka player first, then fallback
    try {
      if (playerReady.value && mediaPlayer && videoRef.value) {
        // Load and play with Shaka player
        await loadLiveStream();
      } else {
        // Fallback to audio element
        await playerStore.playLiveStream();
        isPlaying.value = true;
      }
    } catch (error) {
      console.warn(
        "Unable to play live stream. Please check your internet connection.",
        error
      );
      // Try fallback player as last resort
      try {
        await playerStore.playLiveStream();
        isPlaying.value = true;
      } catch (fallbackError) {
        console.warn("Fallback player also failed:", fallbackError);
        isPlaying.value = false;
      }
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
  // Player remains visible, just stop playback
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

    // Create media player instance using the new attach method
    mediaPlayer = new shaka.Player();
    await mediaPlayer.attach(videoRef.value as any);

    // Configure for live streaming with better compatibility
    mediaPlayer.configure({
      streaming: {
        bufferingGoal: 10, // Reduced for live streams
        rebufferingGoal: 5, // Reduced for live streams
        lowLatencyMode: false, // Use lowLatencyMode instead of deprecated autoLowLatencyMode
        alwaysStreamText: false,
        startAtSegmentBoundary: false,
      },
      abr: {
        enabled: true,
        defaultBandwidthEstimate: 500_000, // Conservative estimate
        switchInterval: 8,
      },
      manifest: {
        retryParameters: {
          timeout: 30000,
          maxAttempts: 3,
          baseDelay: 1000,
          backoffFactor: 2,
        },
      },
      drm: {
        retryParameters: {
          timeout: 30000,
          maxAttempts: 3,
          baseDelay: 1000,
          backoffFactor: 2,
        },
      },
    });

    // Set up event listeners
    mediaPlayer.addEventListener("error", (e: any) => {
      // eslint-disable-next-line no-console
      console.warn("Shaka player error:", e.detail || e);
    });

    (videoRef.value as any).addEventListener("play", () => {
      isPlaying.value = true;
    });

    (videoRef.value as any).addEventListener("pause", () => {
      isPlaying.value = false;
    });

    (videoRef.value as any).addEventListener("error", (e: any) => {
      // eslint-disable-next-line no-console
      console.warn("Video element error:", e);
    });

    playerReady.value = true;
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error("Failed to initialize Shaka player:", error);
    playerReady.value = false;
  }
};

const loadLiveStream = async () => {
  if (!mediaPlayer || !videoRef.value) {
    throw new Error("Media player not initialized");
  }

  try {
    // Set up video element properties
    (videoRef.value as any).volume = playerStore.isMuted ? 0 : volume.value;
    (videoRef.value as any).muted = playerStore.isMuted;

    const streamUrl = playerStore.streamUrl;

    // For direct MP3/AAC streams, Shaka might not work well
    // Check if it's a direct audio stream
    if (
      streamUrl.includes("/stream") ||
      streamUrl.includes(".mp3") ||
      streamUrl.includes(".aac")
    ) {
      // Direct audio stream - fallback to HTML5 audio immediately
      throw new Error("Direct audio stream detected, using HTML5 audio");
    }

    // Try to load with Shaka player (for HLS, DASH, etc.)
    console.log("Loading stream with Shaka:", streamUrl);
    await mediaPlayer.load(streamUrl);

    // Start playback
    await (videoRef.value as any).play();

    console.log("Shaka player: Stream loaded and playing successfully");
  } catch (err) {
    console.warn("Shaka player could not load stream:", err);
    throw err; // Re-throw to allow fallback handling
  }
};
const showRadioPlayer = async () => {
  // Player is now always visible, ensure playback starts
  if (playerStore.isLoading) {
    return;
  }

  try {
    if (playerReady.value && mediaPlayer && videoRef.value) {
      // Use Shaka player for better streaming support
      await loadLiveStream();
    } else {
      // Fallback to store's audio player
      await playerStore.playLiveStream();
      isPlaying.value = true;
    }
  } catch (error) {
    // eslint-disable-next-line no-console
    console.warn("Failed to start live stream:", error);
    // Final fallback attempt
    try {
      await playerStore.playLiveStream();
      isPlaying.value = true;
    } catch (fallbackError) {
      // eslint-disable-next-line no-console
      console.warn("All playback methods failed:", fallbackError);
      isPlaying.value = false;
    }
  }
};
onMounted(async () => {
  await initPlayer();
  // Sync initial volume from store
  volume.value = playerStore.volume;

  // If player is ready and should be playing, load the stream
  if (playerStore.isPlaying && playerReady.value) {
    try {
      await loadLiveStream();
    } catch (error) {
      console.warn("Failed to auto-load stream on mount:", error);
    }
  }
});

watch(volume, (val) => {
  if (videoRef.value) {
    // Respect mute state when setting volume
    (videoRef.value as any).volume = playerStore.isMuted ? 0 : val;
  }
});

// Watch for volume changes from store
watch(
  () => playerStore.volume,
  (newVal) => {
    if (volume.value !== newVal) {
      volume.value = newVal;
    }
  }
);

// Watch for mute state changes to sync video element
watch(
  () => playerStore.isMuted,
  (newVal) => {
    if (videoRef.value) {
      (videoRef.value as any).muted = newVal;
      // Update volume to reflect mute state
      (videoRef.value as any).volume = newVal ? 0 : volume.value;
    }
  }
);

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
/* Material Icons - Optimized loading with font-display: swap */
@import url("https://fonts.googleapis.com/css2?family=Material+Icons&display=swap");

/* ==========================================================================
   MEDIA PLAYER THEMES - MULTIPLE COLORFUL THEMES
   ========================================================================== */

/* Base Player Container */
.shaka-player-container {
  position: fixed !important;
  bottom: 0 !important;
  left: 0 !important;
  right: 0 !important;
  display: flex !important;
  visibility: visible !important;
  opacity: 1 !important;
  z-index: 9999 !important;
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

/* RTL Support for Arabic - Flip the slider direction */
.shaka-volume-slider.rtl-slider {
  direction: rtl;
  transform: scaleX(-1);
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
  background: linear-gradient(135deg, #25397C 0%, #1A4D9F 50%, #25397C 100%);
  opacity: 0.95;
}

.shaka-theme-rayan .shaka-text-light {
  color: #F5F7FC;
}

.shaka-theme-rayan .shaka-text-secondary {
  color: #DEE5F3;
}

.shaka-theme-rayan .shaka-btn-primary {
  background: linear-gradient(135deg, #F57E20 0%, #F06225 100%);
  color: #ffffff;
  border: none;
  box-shadow: 0 4px 15px rgba(245, 126, 32, 0.4);
}

.shaka-theme-rayan .shaka-btn-primary:hover {
  background: linear-gradient(135deg, #F06225 0%, #F57E20 100%);
  box-shadow: 0 6px 20px rgba(245, 126, 32, 0.6);
}

.shaka-theme-rayan .shaka-btn-secondary {
  background: rgba(222, 229, 243, 0.1);
  color: #DEE5F3;
  border: 1px solid rgba(222, 229, 243, 0.2);
}

.shaka-theme-rayan .shaka-btn-secondary:hover {
  background: rgba(222, 229, 243, 0.2);
  color: #F57E20;
  border-color: rgba(245, 126, 32, 0.3);
}

.shaka-theme-rayan .shaka-btn-close {
  background: rgba(255, 255, 255, 0.1);
  color: #DEE5F3;
  border: 1px solid rgba(255, 255, 255, 0.1);
}

.shaka-theme-rayan .shaka-btn-close:hover {
  background: rgba(239, 68, 68, 0.2);
  color: #f87171;
}

/* Range Input Theme Colors */
.shaka-theme-rayan .shaka-volume-slider::-webkit-slider-thumb {
  background: #F57E20;
}

.shaka-theme-rayan .shaka-volume-slider::-moz-range-thumb {
  background: #F57E20;
}

/* ==========================================================================
   THEME 2: BLUE THEME
   ========================================================================== */
.shaka-theme-blue .shaka-bg-gradient {
  background: linear-gradient(135deg, #1e3a8a 0%, #0f172a 50%, #1e40af 100%);
  opacity: 0.95;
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
  font-family:
    "Material Icons", "Segoe UI Symbol", "Apple Color Emoji", sans-serif;
  font-weight: normal;
  font-style: normal;
  font-display: swap;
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
