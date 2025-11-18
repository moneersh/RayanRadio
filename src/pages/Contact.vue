<template>
  <!-- Hero Section - President's Message -->
  <section
    class="hero py-16 sm:py-20 lg:py-24 bg-cover bg-center bg-no-repeat relative"
    :style="{ backgroundImage: `url('${currentBackground}')` }"
  >
    <!-- Background overlay -->
    <div class="absolute inset-0" />
    <div class="hero-content text-center text-white relative z-10">
      <div class="max-w-4xl mx-auto px-4">
        <h1
          class="mb-6 sm:mb-8 text-4xl sm:text-6xl font-black leading-tight sm:leading-loose bg-gradient-to-r from-rayan-orange via-white to-rayan-purple bg-clip-text text-transparent arabic-title"
          :class="{ 'arabic-font': $i18n.locale === 'ar' }"
        >
          {{ $t("contact.presidentTitle") }}
        </h1>

        <p
          class="mb-4 sm:mb-5 text-xl sm:text-2xl font-semibold text-transparent bg-gradient-to-r from-yellow-300 via-yellow-100 to-rayan-light bg-clip-text arabic-subtitle"
          :class="{ 'arabic-font': $i18n.locale === 'ar' }"
        >
          {{ $t("contact.presidentMessage") }}
        </p>

        <div
          class="prose prose-lg mx-auto text-center leading-relaxed space-y-4 sm:space-y-6"
        >
          <p
            class="mb-4 sm:mb-5 text-base sm:text-lg leading-relaxed text-white/90 arabic-description backdrop-blur-sm bg-black/20 rounded-2xl px-6 py-4 border border-white/10"
            :class="{ 'arabic-font text-right': $i18n.locale === 'ar' }"
          >
            {{ $t("contact.presidentMessage2") }}
          </p>

          <p
            class="mb-4 sm:mb-5 text-base sm:text-lg leading-relaxed text-white/90 arabic-description backdrop-blur-sm bg-black/20 rounded-2xl px-6 py-4 border border-white/10"
            :class="{ 'arabic-font text-right': $i18n.locale === 'ar' }"
          >
            {{ $t("contact.presidentMessage3") }}
          </p>

          <div class="text-center mt-6 sm:mt-8">
            <p
              class="text-base sm:text-lg font-semibold italic text-white/90 arabic-description backdrop-blur-sm bg-black/20 rounded-2xl px-6 py-4 border border-white/10"
              :class="{ 'arabic-font text-right': $i18n.locale === 'ar' }"
            >
              {{ $t("contact.presidentClosing") }}
            </p>
          </div>
        </div>
      </div>
    </div>
  </section>

  <!-- Broadcasting Platforms Section -->
  <BroadcastingPlatforms @play-stream="handlePlayStream" />

  <!-- Zeno.FM Embedded Player (Shaka Configuration) -->
  <section class="py-8 sm:py-12 bg-base-100">
    <div class="container mx-auto px-4">
      <div class="max-w-4xl mx-auto">
        <h2 class="text-xl sm:text-2xl font-bold mb-4 text-center">
          Rayan FM 90.2 - Live Radio
        </h2>
        <div
          class="rounded-xl overflow-hidden shadow-lg border border-base-300 bg-gradient-to-br from-purple-50 to-indigo-50 p-4 sm:p-6"
          style="background: linear-gradient(135deg, #f8fafc 0%, #e0e7ff 100%)"
        >
          <!-- Player Container with Shaka branding colors -->
          <div
            class="w-full max-w-[500px] h-[250px] sm:h-[300px] mx-auto rounded-lg overflow-hidden shadow-xl zeno-player-wrapper"
            style="
              background: linear-gradient(135deg, #7256ff 0%, #6366f1 100%);
            "
          >
            <zeno-player player-id="shaka-cdphkd" />
          </div>

          <!-- Player Info -->
          <div class="mt-4 text-center">
            <div class="flex items-center justify-center gap-2 mb-2">
              <div
                class="w-3 h-3 rounded-full animate-pulse"
                style="background-color: #7256ff"
              />
              <span class="text-sm font-semibold" style="color: #7256ff">
                LIVE: Rayan FM 90.2
              </span>
            </div>
            <p class="text-xs text-gray-600 mb-3">
              Powered by Advanced Audio Technology
            </p>
            <a
              href="https://zeno.fm/"
              target="_blank"
              rel="noopener noreferrer"
              class="inline-flex items-center text-xs text-gray-500 hover:text-purple-600 transition-colors"
            >
              <span>A Zeno.FM Station</span>
              <svg
                class="w-3 h-3 ml-1"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  stroke-width="2"
                  d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14"
                />
              </svg>
            </a>
          </div>
        </div>
      </div>
    </div>
  </section>
  <!-- Contact Information Section -->
  <section class="py-16 sm:py-20 bg-base-200">
    <div class="container mx-auto px-4">
      <div class="text-center mb-12 sm:mb-16">
        <h2 class="text-3xl sm:text-4xl font-bold mb-6">Reach Out to Us</h2>
      </div>

      <div
        class="grid grid-cols-1 md:grid-cols-3 gap-8 sm:gap-12 max-w-6xl mx-auto"
      >
        <!-- Phone -->
        <div class="text-center group">
          <a
            href="tel:+971507811815"
            class="inline-block hover:scale-110 transition-transform duration-300"
          >
            <div
              class="w-24 h-24 sm:w-32 sm:h-32 mx-auto mb-6 bg-primary/10 rounded-full flex items-center justify-center group-hover:bg-primary/20 transition-colors duration-300"
            >
              <svg
                class="w-12 h-12 sm:w-16 sm:h-16 text-primary group-hover:text-primary-focus transition-colors duration-300"
                fill="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  d="M6.62 10.79c1.44 2.83 3.76 5.14 6.59 6.59l2.2-2.2c.27-.27.67-.36 1.02-.24 1.12.37 2.33.57 3.57.57.55 0 1 .45 1 1V20c0 .55-.45 1-1 1-9.39 0-17-7.61-17-17 0-.55.45-1 1-1h3.5c.55 0 1 .45 1 1 0 1.25.2 2.45.57 3.57.11.35.03.74-.25 1.02l-2.2 2.2z"
                />
              </svg>
            </div>
          </a>
        </div>

        <!-- WhatsApp -->
        <div class="text-center group">
          <a
            href="https://wa.me/971507811815"
            target="_blank"
            rel="noopener noreferrer"
            class="inline-block hover:scale-110 transition-transform duration-300"
          >
            <div
              class="w-24 h-24 sm:w-32 sm:h-32 mx-auto mb-6 bg-green-100 rounded-full flex items-center justify-center group-hover:bg-green-200 transition-colors duration-300"
            >
              <svg
                class="w-12 h-12 sm:w-16 sm:h-16 text-green-600 group-hover:text-green-700 transition-colors duration-300"
                fill="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893A11.821 11.821 0 0020.891 3.488"
                />
              </svg>
            </div>
          </a>
        </div>

        <!-- Email -->
        <div class="text-center group">
          <a
            href="mailto:info@rayanfm.net"
            class="inline-block hover:scale-110 transition-transform duration-300"
          >
            <div
              class="w-24 h-24 sm:w-32 sm:h-32 mx-auto mb-6 bg-secondary/10 rounded-full flex items-center justify-center group-hover:bg-secondary/20 transition-colors duration-300"
            >
              <svg
                class="w-12 h-12 sm:w-16 sm:h-16 text-secondary group-hover:text-secondary-focus transition-colors duration-300"
                fill="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  d="M20 4H4c-1.1 0-1.99.9-1.99 2L2 18c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2zm0 4l-8 5-8-5V6l8 5 8-5v2z"
                />
              </svg>
            </div>
          </a>
        </div>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import BroadcastingPlatforms from "../components/contact/BroadcastingPlatforms.vue";
import { useRandomBackground } from "../composables/useRandomBackground";
import { usePlayerStore } from "../store/usePlayerStore";
import { useSeo } from "../composables/useSeo";
import { useI18n } from "vue-i18n";

const { t } = useI18n();

// Random background
const { currentBackground } = useRandomBackground();

// Player store
const playerStore = usePlayerStore();

// Handle stream play action from BroadcastingPlatforms component
const handlePlayStream = async () => {
  try {
    await playerStore.playLiveStream();
  } catch {
    // Handle error silently or show user-friendly message
    // Could implement toast notification or error state here
  }
};

useSeo({
  title: t("contact.presidentTitle"),
  description: t("contact.presidentMessage"),
});
</script>

<style scoped>
/* Hero Section Enhancements */
.hero {
  min-height: 60vh;
  display: flex;
  align-items: center;
  background-attachment: fixed;
  background-size: cover;
  background-position: center;
}

.hero-content {
  padding: 1.5rem 1rem;
  animation: fadeInUp 1s ease-out;
}

@keyframes fadeInUp {
  from {
    opacity: 0;
    transform: translateY(30px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

/* Typography Enhancements */
.arabic-title.arabic-font {
  font-family: "Amiri", "Cairo", "Tajawal", serif;
  font-weight: 900;
  line-height: 1.2;
  letter-spacing: 0.02em;
  text-shadow: 2px 2px 4px rgba(0, 0, 0, 0.3);
}

.arabic-subtitle.arabic-font {
  font-family: "Cairo", "Tajawal", sans-serif;
  font-weight: 700;
  line-height: 1.4;
  text-shadow: 1px 1px 2px rgba(0, 0, 0, 0.2);
}

.arabic-description.arabic-font {
  font-family: "Cairo", "Tajawal", sans-serif;
  font-weight: 500;
  line-height: 1.8;
  letter-spacing: 0.01em;
}

/* Enhanced responsive design */
@media (max-width: 768px) {
  .hero {
    min-height: 50vh;
    background-attachment: scroll;
  }

  .arabic-title {
    font-size: 2.5rem !important;
    line-height: 1.2 !important;
    margin-bottom: 1rem !important;
  }

  .arabic-subtitle {
    font-size: 1.25rem !important;
    margin-bottom: 0.75rem !important;
  }

  .arabic-description {
    font-size: 1rem !important;
    padding: 0.75rem !important;
    margin-bottom: 1.5rem !important;
  }
}

@media (max-width: 640px) {
  .hero-content {
    padding: 1rem;
  }

  .arabic-title {
    font-size: 2rem !important;
  }

  .arabic-subtitle {
    font-size: 1.125rem !important;
  }
}

/* Gradient Text Enhancements */
.bg-gradient-to-r {
  background-size: 200% 200%;
  animation: gradientShift 4s ease infinite;
}

@keyframes gradientShift {
  0%,
  100% {
    background-position: 0% 50%;
  }
  50% {
    background-position: 100% 50%;
  }
}

/* Better Arabic text rendering */
.arabic-font {
  text-rendering: optimizeLegibility;
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;
}

/* Enhanced blur effects */
.backdrop-blur-sm {
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
}

/* Enhanced color palette support */
.bg-white\/90 {
  background-color: rgba(255, 255, 255, 0.9);
}

.text-white\/90 {
  color: rgba(255, 255, 255, 0.9);
}

.border-white\/10 {
  border-color: rgba(255, 255, 255, 0.1);
}

/* Advanced Player Integration Styles */
.shaka-player-container {
  background: linear-gradient(135deg, #7256ff 0%, #6366f1 100%);
}

/* Zeno Player Custom Styling */
.zeno-player-wrapper zeno-player {
  --primary-color: #7256ff;
  --secondary-color: #6366f1;
  --accent-color: #8b5cf6;
  border-radius: 8px;
  width: 100%;
  height: 100%;
  display: block;
}

/* Live indicator animation */
@keyframes shakaLive {
  0%,
  100% {
    opacity: 1;
    transform: scale(1);
  }
  50% {
    opacity: 0.6;
    transform: scale(1.1);
  }
}

.animate-shaka-live {
  animation: shakaLive 2s ease-in-out infinite;
}

/* Enhanced player container */
.player-wrapper {
  background: linear-gradient(135deg, #f8fafc 0%, #e0e7ff 100%);
  position: relative;
}

.player-wrapper::before {
  content: "";
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background: linear-gradient(
    45deg,
    rgba(114, 86, 255, 0.05) 0%,
    rgba(99, 102, 241, 0.05) 100%
  );
  pointer-events: none;
}
</style>
