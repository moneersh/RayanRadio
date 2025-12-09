<template>
  <!-- Hero Section -->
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
          {{ $t("hero.title") }}
        </h1>
        <p
          class="mb-4 sm:mb-5 text-xl sm:text-2xl font-semibold text-transparent bg-gradient-to-r from-yellow-300 via-yellow-100 to-rayan-light bg-clip-text arabic-subtitle"
          :class="{ 'arabic-font': $i18n.locale === 'ar' }"
        >
          {{ $t("hero.subtitle") }}
        </p>
        <p
          class="mb-6 sm:mb-8 text-base sm:text-lg leading-relaxed text-white/90 arabic-description backdrop-blur-sm bg-black/20 rounded-2xl px-6 py-4 border border-white/10"
          :class="{ 'arabic-font text-right': $i18n.locale === 'ar' }"
        >
          {{ $t("hero.description") }}
        </p>
      </div>
    </div>
  </section>

  <!-- Broadcasting Platforms Section -->
  <BroadcastingPlatforms @play-stream="handlePlayStream" />

  <!-- Enhanced About Section -->
  <section
    class="py-20 bg-gradient-to-br from-base-100 via-primary/3 to-secondary/5 relative overflow-hidden"
  >
    <!-- Background decorative elements -->
    <div class="absolute inset-0 opacity-10">
      <div
        class="absolute top-10 left-10 w-40 h-40 bg-gradient-to-br from-rayan-orange to-rayan-purple rounded-full blur-3xl animate-pulse"
      />
      <div
        class="absolute bottom-10 right-10 w-32 h-32 bg-gradient-to-br from-secondary to-accent rounded-full blur-2xl animate-pulse"
        style="animation-delay: 1s"
      />
      <div
        class="absolute top-1/2 left-1/4 w-24 h-24 bg-gradient-to-br from-primary to-rayan-orange rounded-full blur-xl animate-pulse"
        style="animation-delay: 2s"
      />
    </div>

    <div class="container mx-auto px-4 relative z-10">
      <div class="max-w-6xl mx-auto">
        <!-- Enhanced Content Cards -->
        <div
          class="grid md:grid-cols-1 gap-8 mb-12 items-center justify-center"
        >
          <!-- About Card -->
          <div
            class="group bg-white/95 backdrop-blur-sm rounded-3xl shadow-2xl border border-white/30 p-8 lg:p-12 hover:shadow-3xl transition-all duration-500 hover:-translate-y-3 hover:bg-white/98 relative overflow-hidden"
          >
            <!-- Decorative gradient overlay -->
            <div
              class="absolute inset-0 bg-gradient-to-br from-rayan-orange/5 to-rayan-purple/5 opacity-0 group-hover:opacity-100 transition-opacity duration-500"
            />

            <div class="flex items-start gap-6 lg:gap-8 relative z-10">
              <div
                class="w-16 h-16 lg:w-20 lg:h-20 bg-gradient-to-br from-rayan-orange to-rayan-purple rounded-3xl flex items-center justify-center text-white text-3xl lg:text-4xl shadow-lg group-hover:scale-110 group-hover:rotate-3 transition-all duration-300 flex-shrink-0"
              >
                🎙️
              </div>
              <div class="flex-1 min-w-0">
                <h4
                  class="text-2xl lg:text-3xl font-black text-gray-800 mb-6 group-hover:text-rayan-orange transition-colors duration-300 arabic-heading"
                  :class="{ 'arabic-font text-right': $i18n.locale === 'ar' }"
                >
                  {{
                    $t("hero.title") === "إذاعة الريان"
                      ? "عن الإذاعة"
                      : "About the Radio"
                  }}
                </h4>
                <div class="prose prose-lg max-w-none">
                  <p
                    class="text-lg lg:text-xl leading-relaxed text-gray-700 group-hover:text-gray-900 transition-colors duration-300 arabic-text"
                    :class="{
                      'arabic-font text-right leading-loose':
                        $i18n.locale === 'ar',
                    }"
                  >
                    {{ $t("hero.aboutText") }}
                  </p>
                </div>
              </div>
            </div>
          </div>

          <!-- Mission Card -->
          <div
            class="group bg-gradient-to-br from-white/95 to-primary/8 backdrop-blur-sm rounded-3xl shadow-2xl border border-white/30 p-8 lg:p-12 hover:shadow-3xl transition-all duration-500 hover:-translate-y-3 hover:from-white/98 hover:to-primary/12 relative overflow-hidden"
          >
            <!-- Decorative gradient overlay -->
            <div
              class="absolute inset-0 bg-gradient-to-br from-secondary/5 to-accent/5 opacity-0 group-hover:opacity-100 transition-opacity duration-500"
            />

            <div class="flex items-start gap-6 lg:gap-8 relative z-10">
              <div
                class="w-16 h-16 lg:w-20 lg:h-20 bg-gradient-to-br from-secondary to-accent rounded-3xl flex items-center justify-center text-white text-3xl lg:text-4xl shadow-lg group-hover:scale-110 group-hover:rotate-3 transition-all duration-300 flex-shrink-0"
              >
                🎯
              </div>
              <div class="flex-1 min-w-0">
                <h4
                  class="text-2xl lg:text-3xl font-black text-gray-800 mb-6 group-hover:text-secondary transition-colors duration-300 arabic-heading"
                  :class="{ 'arabic-font text-right': $i18n.locale === 'ar' }"
                >
                  {{
                    $t("hero.title") === "إذاعة الريان"
                      ? "رسالتنا"
                      : "Our Mission"
                  }}
                </h4>
                <div class="prose prose-lg max-w-none">
                  <p
                    class="text-lg lg:text-xl leading-relaxed text-gray-700 group-hover:text-gray-900 transition-colors duration-300 arabic-text"
                    :class="{
                      'arabic-font text-right leading-loose':
                        $i18n.locale === 'ar',
                    }"
                  >
                    {{ $t("hero.missionText") }}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- Enhanced Call-to-Action with Two Buttons -->
        <div class="text-center flex justify-center items-center">
          <div
            class="inline-flex items-center gap-4 bg-white/80 backdrop-blur-sm rounded-2xl p-4 shadow-xl"
          >
            <!-- Learn More Button -->
            <router-link
              to="/about"
              class="group inline-flex items-center bg-gradient-to-r from-rayan-orange via-primary to-rayan-purple text-white px-8 py-4 rounded-xl font-bold text-base transition-all duration-500 hover:scale-105 hover:shadow-2xl transform hover:-translate-y-1"
            >
              <div class="text-xl mr-3 group-hover:animate-bounce">📖</div>
              <div>
                <div>{{ $t("hero.learnMore") }}</div>
                <div class="text-xs opacity-90">
                  {{
                    $t("hero.title") === "إذاعة الريان"
                      ? "اكتشف المزيد عنا"
                      : "Discover More About Us"
                  }}
                </div>
              </div>
              <svg
                class="w-5 h-5 ml-3 group-hover:translate-x-2 transition-transform duration-300"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  stroke-width="2"
                  d="M17 8l4 4m0 0l-4 4m4-4H3"
                />
              </svg>
            </router-link>

            <!-- Programs Button -->
            <router-link
              to="/programs"
              class="group inline-flex items-center bg-gradient-to-r from-primary via-primary-focus to-secondary text-white px-8 py-4 rounded-xl font-bold text-base transition-all duration-500 hover:scale-105 hover:shadow-2xl transform hover:-translate-y-1"
            >
              <div class="text-xl mr-3 group-hover:animate-bounce">📻</div>
              <div>
                <div class="font-bold">
                  {{
                    $t("hero.title") === "إذاعة الريان"
                      ? "عرض جميع البرامج"
                      : "Display All Programs"
                  }}
                </div>
                <div class="text-xs opacity-90">
                  {{
                    $t("hero.title") === "إذاعة الريان"
                      ? "مع الصور والتفاصيل"
                      : "With Images & Details"
                  }}
                </div>
              </div>
              <svg
                class="w-5 h-5 ml-3 group-hover:translate-x-2 transition-transform duration-300"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  stroke-width="2"
                  d="M17 8l4 4m0 0l-4 4m4-4H3"
                />
              </svg>
            </router-link>
          </div>
        </div>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { usePlayerStore } from "../store/usePlayerStore";
import { useSeo } from "../composables/useSeo";
import { useRandomBackground } from "../composables/useRandomBackground";
import BroadcastingPlatforms from "../components/contact/BroadcastingPlatforms.vue";

const playerStore = usePlayerStore();

// Random background
const { currentBackground } = useRandomBackground();

// SEO
useSeo({
  title: "الرئيسية",
  description: "إذاعة الريّان - صوت الحق والإسلام",
});

// Handle stream play action from BroadcastingPlatforms component
const handlePlayStream = async () => {
  try {
    await playerStore.playLiveStream();
  } catch {
    // Handle error silently or show user-friendly message
    // Could implement toast notification or error state here
  }
};
</script>

<style scoped>
/* Hero Section Enhancements */
.hero {
  min-height: 60vh;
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

/* Enhanced Arabic Typography for About Sections */
.arabic-font {
  font-family: "Amiri", "Cairo", "Tajawal", "Noto Sans Arabic", serif;
  text-rendering: optimizeLegibility;
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;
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

.arabic-heading {
  position: relative;
}

.arabic-heading.arabic-font {
  font-weight: 900;
  letter-spacing: 0.02em;
  line-height: 1.3;
  text-shadow: 0 2px 4px rgba(0, 0, 0, 0.1);
}

.arabic-text.arabic-font {
  font-size: 1.125rem;
  line-height: 2;
  letter-spacing: 0.01em;
  font-weight: 500;
  text-align: right;
  direction: rtl;
}

/* Enhanced spacing and visual effects */
.group:hover .arabic-heading {
  transform: translateX(-2px);
  transition: transform 0.3s ease;
}

.arabic-text {
  text-justify: inter-word;
  hyphens: auto;
}

/* Better contrast and readability */
.prose {
  max-width: none;
}

.prose p {
  margin-bottom: 0;
}

/* Enhanced card hover effects */
.group:hover {
  box-shadow: 0 25px 50px -12px rgba(0, 0, 0, 0.15);
}

/* Icon spacing and animation improvements */
.flex-shrink-0 {
  margin-left: 0;
  margin-right: auto;
}

[dir="rtl"] .flex-shrink-0 {
  margin-left: auto;
  margin-right: 0;
}

/* Better gap spacing for Arabic layouts */
.gap-6 {
  gap: 2rem;
}

.gap-8 {
  gap: 2.5rem;
}

@media (min-width: 1024px) {
  .lg\:gap-8 {
    gap: 3rem;
  }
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

  .arabic-text.arabic-font {
    font-size: 1rem;
    line-height: 1.8;
  }

  .arabic-heading.arabic-font {
    font-size: 1.5rem;
    line-height: 1.2;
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

  /* Ensure buttons have centered text on mobile */
  button {
    text-align: center;
  }

  .arabic-cta-button {
    text-align: center;
    width: 100%;
  }
}

/* Background Elements Animation */
@keyframes float {
  0%,
  100% {
    transform: translateY(0px) rotate(0deg);
  }
  33% {
    transform: translateY(-10px) rotate(1deg);
  }
  66% {
    transform: translateY(-5px) rotate(-1deg);
  }
}

.animate-pulse {
  animation: float 6s ease-in-out infinite;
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

/* Text selection styling for Arabic */
.arabic-font::selection {
  background: rgba(255, 165, 0, 0.25);
  color: inherit;
}

.arabic-font::-moz-selection {
  background: rgba(255, 165, 0, 0.25);
  color: inherit;
}

/* Enhanced Programs Section Styling */
.arabic-programs-title.arabic-font {
  font-weight: 900;
  letter-spacing: 0.02em;
  text-shadow: 0 2px 4px rgba(0, 0, 0, 0.1);
}

.arabic-programs-subtitle.arabic-font {
  font-weight: 600;
  line-height: 1.6;
  text-align: center;
}

.program-card {
  border-radius: 12px;
  transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1);
}

.program-card:hover {
  box-shadow: 0 4px 15px rgba(0, 0, 0, 0.08);
}

.arabic-program-title.arabic-font {
  font-weight: 800;
  line-height: 1.3;
  letter-spacing: 0.01em;
}

/* Compact Programs Grid */
.grid {
  grid-template-columns: 1fr;
}

/* Enhanced responsive spacing */
@media (min-width: 768px) {
  .program-card {
    padding: 1.25rem;
  }
}

/* Enhanced Shadow System */
.shadow-lg {
  box-shadow: 0 10px 25px rgba(0, 0, 0, 0.1);
}

.shadow-xl {
  box-shadow: 0 20px 40px rgba(0, 0, 0, 0.1);
}

.shadow-2xl {
  box-shadow: 0 25px 50px rgba(0, 0, 0, 0.15);
}

.hover\:shadow-2xl:hover {
  box-shadow: 0 25px 50px rgba(0, 0, 0, 0.2);
}

/* Card Enhancements */
.group:hover {
  transform: translateY(-8px);
}

.card-body {
  transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1);
}

/* Better truncation for Arabic text */
.truncate {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* Status badge improvements */
.bg-green-100 {
  background-color: rgba(34, 197, 94, 0.1);
  border: 1px solid rgba(34, 197, 94, 0.2);
}

.text-green-800 {
  color: rgb(22, 101, 52);
}

/* CTA Button styling */
.arabic-cta-button {
  box-shadow: 0 4px 15px rgba(0, 0, 0, 0.15);
  border-radius: 12px;
}

.arabic-cta-button:hover {
  box-shadow: 0 8px 25px rgba(0, 0, 0, 0.2);
}

/* RTL adjustments for icons and spacing */
[dir="rtl"] .flex-shrink-0 {
  margin-left: auto;
  margin-right: 0;
}

[dir="rtl"] .ml-4 {
  margin-left: 0;
  margin-right: 1rem;
}

[dir="rtl"] .mr-3 {
  margin-right: 0;
  margin-left: 0.75rem;
}

[dir="rtl"] .ml-3 {
  margin-left: 0;
  margin-right: 0.75rem;
}

/* Enhanced gap system for programs */
.gap-4 {
  gap: 1rem;
}

/* Text clamp utility for better text overflow handling */
.line-clamp-1 {
  display: -webkit-box;
  -webkit-line-clamp: 1;
  line-clamp: 1;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

/* Ensure text containers don't overflow */
.program-card {
  word-break: break-word;
  overflow-wrap: break-word;
}

.program-card .truncate {
  text-overflow: ellipsis;
  white-space: nowrap;
  overflow: hidden;
}

/* Mobile-specific adjustments */
@media (max-width: 640px) {
  .program-card {
    min-height: auto;
    padding: 0.75rem !important;
  }

  .program-card .flex-1 {
    min-width: 0;
    flex: 1;
  }

  .program-card .arabic-program-title {
    font-size: 1rem;
    line-height: 1.25;
  }

  .program-card .text-xs {
    font-size: 0.75rem;
  }
}

/* Text direction utilities for opposite direction */
.text-left {
  text-align: left;
  direction: ltr;
}

.text-right {
  text-align: right;
  direction: rtl;
}

/* Flex direction adjustments for RTL */
.text-right .flex {
  flex-direction: row-reverse;
}

.text-left .flex {
  flex-direction: row;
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

/* Section transitions */
section {
  animation: sectionFadeIn 0.8s ease-out;
}

@keyframes sectionFadeIn {
  from {
    opacity: 0;
    transform: translateY(20px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

/* Performance optimizations */
.transform {
  transform: translateZ(0);
}

/* Enhanced accessibility */
@media (prefers-reduced-motion: reduce) {
  * {
    animation-duration: 0.01ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.01ms !important;
  }
}

/* Focus states for better accessibility */
.group:focus-within {
  outline: 2px solid rgba(59, 130, 246, 0.5);
  outline-offset: 2px;
}

@media (min-width: 1024px) {
  .lg\:gap-3 {
    gap: 0.75rem;
  }
}
</style>
