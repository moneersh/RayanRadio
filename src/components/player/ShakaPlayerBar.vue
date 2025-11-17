<template>
  <!-- Enhanced Shaka Player Bar -->
  <div
    v-if="playerStore.currentTrack || showPlayer"
    class="fixed bottom-0 left-0 right-0 z-50 transform transition-all duration-500 ease-out"
    :class="{ 'translate-y-full': !isVisible }"
  >
    <!-- Backdrop Blur Background with Shaka Theme -->
    <div
      class="absolute inset-0 backdrop-blur-lg border-t shadow-2xl"
      style="
        background: linear-gradient(
          135deg,
          rgba(114, 86, 255, 0.95) 0%,
          rgba(99, 102, 241, 0.95) 100%
        );
      "
    />

    <!-- Animated Background Elements -->
    <div class="absolute inset-0 overflow-hidden">
      <div
        class="absolute -top-20 -left-20 w-40 h-40 bg-gradient-to-r from-white/10 to-purple-200/20 rounded-full blur-3xl animate-pulse"
      />
      <div
        class="absolute -top-20 -right-20 w-40 h-40 bg-gradient-to-r from-purple-200/20 to-white/10 rounded-full blur-3xl animate-pulse"
        style="animation-delay: 1s"
      />
    </div>

    <!-- Main Content with improved spacing -->
    <div class="relative container mx-auto px-4 sm:px-6 lg:px-8 py-4 sm:py-6">
      <div
        class="flex flex-col sm:flex-row items-center justify-between gap-4 sm:gap-6"
      >
        <!-- Shaka Player Section -->
        <div class="flex items-center gap-4 sm:gap-6 flex-1 min-w-0">
          <!-- Compact Shaka Player (native <video> with Shaka) -->
          <div class="relative group">
            <div
              class="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl overflow-hidden shadow-2xl ring-2 ring-white/30 group-hover:ring-white/50 transition-all duration-300 group-hover:scale-105 bg-black"
            >
              <video
                ref="videoRef"
                class="w-full h-full object-cover"
                :class="{ 'opacity-75': !isPlaying }"
                playsinline
                preload="auto"
                muted
              ></video>
            </div>
            <!-- Live Indicator Overlay -->
            <div
              class="absolute -top-1 -right-1 bg-white text-purple-600 text-xs px-2 py-1 rounded-full font-bold animate-pulse shadow-lg"
            >
              LIVE
            </div>
            <!-- Sound waves animation -->
            <div
              class="absolute inset-0 rounded-2xl border-2 border-white/20 animate-ping"
            />
          </div>

          <!-- Track Details -->
          <div class="flex-1 min-w-0">
            <h4 class="font-bold text-white text-base sm:text-lg truncate mb-1">
              {{ currentTitle }}
            </h4>
            <p class="text-purple-100 text-sm truncate mb-2">
              {{ currentArtist }}
            </p>
            <div
              class="flex items-center text-white text-xs sm:text-sm font-medium"
            >
              <div class="w-2 h-2 bg-white rounded-full mr-2 animate-pulse" />
              {{ $t("player.live") || "SHAKA LIVE" }}
            </div>
          </div>
        </div>

        <!-- Main Controls Section -->
        <div class="flex items-center gap-3 sm:gap-6">
          <!-- Previous Button -->
          <button
            class="group p-2 sm:p-3 rounded-full bg-white/10 hover:bg-white/20 transition-all duration-300 hover:scale-110 disabled:opacity-50"
            disabled
          >
            <svg
              class="w-4 h-4 sm:w-5 sm:h-5 text-white group-hover:text-purple-100 transition-colors duration-300"
              fill="currentColor"
              viewBox="0 0 24 24"
            >
              <path d="M6 6h2v12H6zm3.5 6l8.5 6V6z" />
            </svg>
          </button>

          <!-- Main Play/Pause Button -->
          <button
            class="group relative w-12 h-12 sm:w-14 sm:h-14 rounded-full bg-white shadow-2xl hover:shadow-white/30 transition-all duration-300 hover:scale-110 transform active:scale-95"
            @click="togglePlay()"
          >
            <!-- Button Glow Effect -->
            <div
              class="absolute inset-0 rounded-full bg-white opacity-0 group-hover:opacity-20 blur transition-opacity duration-300"
            />

            <!-- Play/Pause Icon -->
            <div
              class="relative flex items-center justify-center w-full h-full"
            >
              <svg
                v-if="!isPlaying"
                class="w-6 h-6 sm:w-7 sm:h-7 text-purple-600 ml-1 group-hover:scale-110 transition-transform duration-300"
                fill="currentColor"
                viewBox="0 0 24 24"
              >
                <path d="M8 5v14l11-7z" />
              </svg>
              <svg
                v-else
                class="w-5 h-5 sm:w-6 sm:h-6 text-purple-600 group-hover:scale-110 transition-transform duration-300"
                fill="currentColor"
                viewBox="0 0 24 24"
              >
                <path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z" />
              </svg>
            </div>
          </button>

          <!-- Stop Button -->
          <button
            class="group p-2 sm:p-3 rounded-full bg-white/10 hover:bg-white/20 transition-all duration-300 hover:scale-110"
            @click="stop()"
          >
            <svg
              class="w-4 h-4 sm:w-5 sm:h-5 text-white group-hover:text-purple-100"
              fill="currentColor"
              viewBox="0 0 24 24"
            >
              <path d="M6 6h12v12H6z" />
            </svg>
          </button>
        </div>

        <!-- Right Section: Volume & Utilities -->
        <div class="hidden sm:flex items-center gap-3 sm:gap-4">
          <!-- Volume Control -->
          <div
            class="flex items-center gap-2 sm:gap-3 bg-white/10 rounded-full px-3 sm:px-4 py-2 backdrop-blur-sm"
          >
            <svg
              class="w-4 h-4 sm:w-5 sm:h-5 text-white"
              fill="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                d="M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02z"
              />
            </svg>
            <input
              type="range"
              min="0"
              max="1"
              step="0.05"
              :value="volume"
              class="w-16 sm:w-20 h-2 bg-white/20 rounded-full appearance-none cursor-pointer volume-slider"
              @input="handleVolumeChange"
            />
          </div>

          <!-- Utility Buttons - adjusted spacing -->
          <div class="flex items-center gap-2 sm:gap-3">
            <!-- Expand Player Button -->
            <button
              class="group p-2 sm:p-3 rounded-full bg-white/10 hover:bg-white/20 transition-all duration-300 hover:scale-110"
              :title="$t('player.expand') || 'Expand Player'"
              @click="expandPlayer()"
            >
              <svg
                class="w-4 h-4 sm:w-5 sm:h-5 text-white group-hover:text-purple-100 transition-all duration-300"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  stroke-width="2"
                  d="M4 8V4m0 0h4M4 4l5 5m11-1V4m0 0h-4m4 0l-5 5M4 16v4m0 0h4m-4 0l5-5m11 5l-5-5m5 5v-4m0 4h-4"
                />
              </svg>
            </button>

            <!-- Minimize Button -->
            <button
              class="group p-2 sm:p-3 rounded-full bg-white/10 hover:bg-white/20 transition-all duration-300 hover:scale-110"
              @click="toggleVisibility()"
            >
              <svg
                class="w-4 h-4 sm:w-5 sm:h-5 text-white group-hover:text-purple-100 transition-all duration-300"
                :class="{ 'rotate-180': !isVisible }"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  stroke-width="2"
                  d="M19 9l-7 7-7-7"
                />
              </svg>
            </button>

            <!-- Close Button -->
            <button
              class="group p-2 sm:p-3 rounded-full bg-white/10 hover:bg-white/20 transition-all duration-300 hover:scale-110"
              @click="closePlayer()"
            >
              <svg
                class="w-4 h-4 sm:w-5 sm:h-5 text-white group-hover:text-purple-100"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  stroke-width="2"
                  d="M6 18L18 6M6 6l12 12"
                />
              </svg>
            </button>
          </div>
        </div>

        <!-- Mobile Volume Controls - show below on small screens -->
        <div
          class="sm:hidden w-full flex items-center justify-between gap-4 mt-3"
        >
          <!-- Mobile Volume Control -->
          <div
            class="flex items-center gap-3 bg-white/10 rounded-full px-4 py-2 backdrop-blur-sm flex-1"
          >
            <svg
              class="w-4 h-4 text-white"
              fill="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                d="M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02z"
              />
            </svg>
            <input
              type="range"
              min="0"
              max="1"
              step="0.05"
              :value="volume"
              class="flex-1 h-2 bg-white/20 rounded-full appearance-none cursor-pointer volume-slider"
              @input="handleVolumeChange"
            />
          </div>

          <!-- Mobile Utility Buttons -->
          <div class="flex items-center gap-2">
            <!-- Expand Player Button -->
            <button
              class="group p-2 rounded-full bg-white/10 hover:bg-white/20 transition-all duration-300 hover:scale-110"
              :title="$t('player.expand') || 'Expand Player'"
              @click="expandPlayer()"
            >
              <svg
                class="w-4 h-4 text-white group-hover:text-purple-100 transition-all duration-300"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  stroke-width="2"
                  d="M4 8V4m0 0h4M4 4l5 5m11-1V4m0 0h-4m4 0l-5 5M4 16v4m0 0h4m-4 0l5-5m11 5l-5-5m5 5v-4m0 4h-4"
                />
              </svg>
            </button>

            <!-- Close Button -->
            <button
              class="group p-2 rounded-full bg-white/10 hover:bg-white/20 transition-all duration-300 hover:scale-110"
              @click="closePlayer()"
            >
              <svg
                class="w-4 h-4 text-white group-hover:text-purple-100"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  stroke-width="2"
                  d="M6 18L18 6M6 6l12 12"
                />
              </svg>
            </button>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, watch } from "vue";
import { usePlayerStore } from "../../store/usePlayerStore";
import shaka from "shaka-player";

const playerStore = usePlayerStore();
const isVisible = ref(true);
const showPlayer = ref(false);
const isPlaying = ref(false);
const volume = ref(0.8);
const videoRef = ref<HTMLVideoElement | null>(null);
let shakaPlayer: shaka.Player | null = null;
const shakaReady = ref(false);

// Computed properties
const currentTitle = computed(
  () => playerStore.currentTrack?.title || "Shaka Player - Rayan FM 90.2"
);

const currentArtist = computed(
  () => playerStore.currentTrack?.artist || "Live Radio Stream"
);

// Methods
const handleVolumeChange = (event: Event) => {
  const target = event.target as HTMLInputElement;
  volume.value = parseFloat(target.value);
  playerStore.setVolume(volume.value);
};

const toggleVisibility = () => {
  isVisible.value = !isVisible.value;
};

const togglePlay = () => {
  if (shakaPlayer && videoRef.value) {
    if (isPlaying.value) {
      videoRef.value.pause();
      isPlaying.value = false;
    } else {
      videoRef.value.play();
      isPlaying.value = true;
    }
  } else {
    // fallback to store audio element if shaka not ready
    isPlaying.value = !isPlaying.value;
    playerStore.togglePlay();
  }
};

const stop = () => {
  if (videoRef.value) {
    videoRef.value.pause();
    videoRef.value.currentTime = 0;
  }
  isPlaying.value = false;
  playerStore.stop();
};

const expandPlayer = () => {
  // Navigate to contact page where the full player is embedded
  window.open("/contact", "_blank");
};

const closePlayer = () => {
  showPlayer.value = false;
  stop();
};

// Expose methods for parent components
const initShaka = async () => {
  if (!videoRef.value) return;
  if (!shaka.Player.isBrowserSupported()) {
    return;
  }
  shakaPlayer = new shaka.Player(videoRef.value);
  // Standard baseline configuration (tuned for live audio streaming)
  shakaPlayer.configure({
    streaming: {
      bufferingGoal: 30,
      rebufferingGoal: 15,
      autoLowLatencyMode: true,
      lowLatencyMode: true,
      inaccurateManifestTolerance: 0,
    },
    abr: {
      enabled: true,
      defaultBandwidthEstimate: 1_000_000,
      switchInterval: 4,
      bandwidthUpgradeTarget: 0.85,
      bandwidthDowngradeTarget: 0.95,
      restrictions: {
        maxHeight: 1080,
        maxWidth: 1920,
      },
    },
    manifest: {
      retryParameters: {
        maxAttempts: 2,
        baseDelay: 1000,
        backoffFactor: 2,
        fuzzFactor: 0.5,
        timeout: 30000,
      },
    },
    drm: {
      retryParameters: {
        maxAttempts: 2,
        baseDelay: 1000,
        backoffFactor: 2,
        fuzzFactor: 0.5,
        timeout: 30000,
      },
    },
  });

  shakaPlayer.addEventListener("error", (e) => {
    // eslint-disable-next-line no-console
    console.warn("Shaka error", e);
  });

  shakaReady.value = true;
};

const loadLiveStream = async () => {
  if (!shakaPlayer || !videoRef.value) return;
  try {
    // Attempt to load as DASH/HLS; if fails we fallback to native/audio element via store
    await shakaPlayer.load(playerStore.streamUrl);
    isPlaying.value = true;
    videoRef.value.volume = volume.value;
    await videoRef.value.play();
  } catch (err) {
    // eslint-disable-next-line no-console
    console.warn("Shaka could not load stream, falling back", err);
    playerStore.playLiveStream();
    isPlaying.value = true;
  }
};

const showShakaPlayer = () => {
  showPlayer.value = true;
  isVisible.value = true;
  // Prefer Shaka; fallback handled in loadLiveStream
  if (shakaReady.value) {
    loadLiveStream();
  } else {
    playerStore.playLiveStream();
    isPlaying.value = true;
  }
};

onMounted(async () => {
  await initShaka();
});

watch(volume, (val) => {
  if (videoRef.value) videoRef.value.volume = val;
});

defineExpose({
  showShakaPlayer,
  closePlayer,
  togglePlay,
  expandPlayer,
});
</script>

<style scoped>
/* Shaka Player Custom Volume Slider Styles */
.volume-slider {
  background: linear-gradient(to right, #ffffff 0%, #e5e7eb 100%);
  background-size: var(--value, 80%) 100%;
  background-repeat: no-repeat;
}

.volume-slider::-webkit-slider-thumb {
  appearance: none;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: linear-gradient(135deg, #ffffff, #f3f4f6);
  cursor: pointer;
  box-shadow: 0 2px 8px rgba(255, 255, 255, 0.4);
  transition: all 0.3s ease;
}

.volume-slider::-webkit-slider-thumb:hover {
  transform: scale(1.2);
  box-shadow: 0 4px 12px rgba(255, 255, 255, 0.6);
}

.volume-slider::-moz-range-thumb {
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: linear-gradient(135deg, #ffffff, #f3f4f6);
  cursor: pointer;
  border: none;
  box-shadow: 0 2px 8px rgba(255, 255, 255, 0.4);
  transition: all 0.3s ease;
}

.volume-slider::-moz-range-thumb:hover {
  transform: scale(1.2);
  box-shadow: 0 4px 12px rgba(255, 255, 255, 0.6);
}

/* Animation for the player bar entrance */
@keyframes slideUpShaka {
  from {
    transform: translateY(100%);
    opacity: 0;
  }
  to {
    transform: translateY(0);
    opacity: 1;
  }
}

/* Glassmorphism effects for Shaka theme */
.backdrop-blur-lg {
  backdrop-filter: blur(20px);
}

/* Enhanced hover effects for buttons */
.group:hover .group-hover\:scale-110 {
  transform: scale(1.1);
}

.group:active .active\:scale-95 {
  transform: scale(0.95);
}

/* Shaka-specific animations */
@keyframes shakaGlow {
  0%,
  100% {
    opacity: 1;
    transform: scale(1);
  }
  50% {
    opacity: 0.8;
    transform: scale(1.02);
  }
}

.animate-shaka-glow {
  animation: shakaGlow 3s ease-in-out infinite;
}

/* Zeno player integration */
zeno-player {
  --primary-color: #7256ff;
  --secondary-color: #6366f1;
  --accent-color: #8b5cf6;
  --background-color: transparent;
}
</style>
