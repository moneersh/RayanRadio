<template>
  <!-- Hero Section -->
  <section
    class="hero py-12 sm:py-16 md:py-20 lg:py-24 xl:py-28 bg-cover bg-center bg-no-repeat relative"
    :style="{ backgroundImage: `url('${currentBackground}')` }"
  >
    <!-- Background overlay with gradient -->
    <div
      class="absolute inset-0 bg-gradient-to-b from-black/60 via-black/40 to-black/70"
    />
    <div class="hero-content text-center text-white relative z-10">
      <div class="max-w-4xl mx-auto px-4">
        <h1
          class="mb-6 sm:mb-8 text-4xl sm:text-6xl font-black leading-tight sm:leading-loose bg-gradient-to-r from-rayan-orange via-white to-rayan-purple bg-clip-text text-transparent arabic-title"
          :class="{ 'arabic-font': locale === 'ar' }"
        >
          {{ locale === "ar" ? "البرامج" : "Programs" }}
        </h1>
        <p
          class="mb-4 sm:mb-5 text-xl sm:text-2xl font-semibold text-transparent bg-gradient-to-r from-yellow-300 via-yellow-100 to-rayan-light bg-clip-text arabic-subtitle"
          :class="{ 'arabic-font': locale === 'ar' }"
        >
          {{
            locale === "ar"
              ? "مجموعة متنوعة من البرامج الثقافية والاجتماعية"
              : "A diverse collection of cultural and social programs"
          }}
        </p>
        <p
          class="mb-6 sm:mb-8 text-base sm:text-lg leading-relaxed text-white/90 arabic-description backdrop-blur-sm bg-black/20 rounded-2xl px-6 py-4 border border-white/10"
          :class="{ 'arabic-font text-right': locale === 'ar' }"
        >
          {{
            locale === "ar"
              ? "استكشف عالم الإذاعة معنا واستمتع بأفضل المحتوى"
              : "Explore the world of radio with us and enjoy the best content"
          }}
        </p>
      </div>
    </div>
  </section>

  <!-- Categories Section -->
  <CategoryGrid />

  <!-- Programs Section -->
  <section
    class="py-12 sm:py-16 md:py-20 lg:py-24 xl:py-28 bg-gradient-to-br from-base-100 via-primary/3 to-secondary/5 relative overflow-hidden"
  >
    <div class="container mx-auto px-4 sm:px-6 lg:px-8 relative z-10">
      <!-- Programs Title -->
      <div class="text-center mb-12 sm:mb-16 lg:mb-20">
        <h2
          class="text-4xl sm:text-5xl lg:text-6xl font-black mb-4 sm:mb-6 bg-gradient-to-r from-rayan-orange to-rayan-purple bg-clip-text text-transparent arabic-section-title"
          :class="{ 'arabic-font': locale === 'ar' }"
        >
          {{ $t("programs.title") }}
        </h2>
        <div
          class="h-1 w-24 bg-gradient-to-r from-rayan-orange to-rayan-purple rounded-full mx-auto mt-4"
        />
      </div>

      <!-- Programs Grid -->
      <div class="max-w-7xl mx-auto">
        <div
          class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6 sm:gap-8 lg:gap-10"
        >
          <ProgramCard
            v-for="program in featuredPrograms"
            :key="program.id"
            :program="program"
          />
        </div>
      </div>
    </div>
  </section>

  <!-- Enhanced Call to Action -->
  <section
    class="py-12 sm:py-16 md:py-20 lg:py-24 xl:py-28 bg-gradient-to-br from-rayan-light via-white to-rayan-orange/10 relative overflow-hidden"
  >
    <!-- Background decorative elements -->
    <div class="absolute inset-0 opacity-10">
      <div
        class="absolute top-10 left-10 w-32 h-32 bg-rayan-orange rounded-full blur-xl"
      />
      <div
        class="absolute bottom-10 right-10 w-24 h-24 bg-rayan-purple rounded-full blur-xl"
      />
      <div
        class="absolute top-1/2 left-1/2 transform -translate-x-1/2 -translate-y-1/2 w-40 h-40 bg-rayan-orange rounded-full blur-2xl"
      />
    </div>

    <div class="container mx-auto px-4 text-center relative z-10">
      <div class="mb-12">
        <h2
          class="text-4xl md:text-5xl font-black text-rayan-purple mb-6 bg-gradient-to-r from-rayan-purple to-rayan-orange bg-clip-text text-transparent"
        >
          {{ locale === "ar" ? "استمع الآن" : "Listen Now" }}
        </h2>
        <p class="text-xl text-rayan-dark/80 max-w-2xl mx-auto">
          {{
            locale === "ar"
              ? "انضم إلينا واستمع إلى أفضل البرامج مباشرة من إذاعة الريان"
              : "Join us and listen to the best programs live from Rayan Radio"
          }}
        </p>
      </div>

      <div
        class="flex flex-col sm:flex-row gap-6 justify-center items-center mb-16"
      >
        <!-- Enhanced Live Stream Button -->
        <button
          class="group relative bg-gradient-to-r from-primary via-primary-focus to-secondary text-white px-6 sm:px-12 py-4 sm:py-6 rounded-2xl font-bold text-base sm:text-lg transition-all duration-500 hover:scale-110 hover:shadow-2xl transform hover:-translate-y-2 overflow-hidden w-full sm:w-auto text-center mx-auto"
          style="max-width: 952px"
          @click="playLive"
        >
          <!-- Animated background -->
          <div
            class="absolute inset-0 bg-gradient-to-r from-red-500 via-pink-500 to-purple-500 opacity-0 group-hover:opacity-100 transition-opacity duration-500"
          />

          <!-- Live indicator -->
          <div class="absolute top-2 right-2 flex items-center">
            <span class="text-xs font-medium">{{
              locale === "ar" ? "مباشر" : "LIVE"
            }}</span>
          </div>

          <!-- Button content -->
          <div
            class="relative flex flex-col items-center justify-center gap-1 mx-auto"
          >
            <div class="flex items-center justify-center gap-2">
              <span class="text-2xl sm:text-3xl group-hover:animate-bounce">
                🎧
              </span>
              <span class="text-base sm:text-xl font-bold whitespace-nowrap">
                {{ t("player.liveStream") }}
              </span>
            </div>
            <div class="text-xs sm:text-sm opacity-90">
              {{ t("hero.clickToListen") }}
            </div>
          </div>

          <!-- Ripple effect -->
          <div
            class="absolute inset-0 rounded-2xl opacity-30 group-hover:animate-ping bg-white"
          />
        </button>

        <!-- Download App Button -->
        <button
          class="group bg-white hover:bg-gray-50 text-gray-800 px-6 sm:px-10 py-4 sm:py-6 rounded-2xl font-semibold text-base sm:text-lg transition-all duration-300 hover:scale-105 hover:shadow-xl border-2 border-gray-200 hover:border-primary/30 flex items-center justify-center min-w-0 w-full sm:w-auto max-w-full"
        >
          <div
            class="flex items-center justify-center gap-2 sm:gap-3 whitespace-nowrap"
          >
            <div
              class="text-xl sm:text-2xl group-hover:animate-bounce flex-shrink-0"
            >
              📱
            </div>
            <div class="flex flex-col items-start">
              <div class="font-bold leading-tight">
                {{ locale === "ar" ? "تحميل التطبيق" : "Download App" }}
              </div>
              <div class="text-xs sm:text-sm text-gray-600 leading-tight">
                {{ locale === "ar" ? "قريباً" : "Coming Soon" }}
              </div>
            </div>
          </div>
        </button>
      </div>

      <!-- Live Status Indicator -->
      <div
        class="flex justify-center items-center space-x-6"
        :class="{ 'space-x-reverse': locale === 'ar' }"
      >
        <div
          class="flex items-center bg-green-100 text-green-800 px-6 py-3 rounded-full"
        >
          <span class="font-semibold">{{
            locale === "ar" ? "الإذاعة متصلة" : "Radio Online"
          }}</span>
        </div>
        <div class="text-gray-600">
          <span class="font-medium">{{
            locale === "ar" ? "المستمعون الآن:" : "Listeners Now:"
          }}</span>
          <span class="font-bold text-primary ml-2">1,247+</span>
        </div>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted } from "vue";
import { useI18n } from "vue-i18n";
import ProgramCard from "../components/cards/ProgramCard.vue";
import CategoryGrid from "../components/category/CategoryGrid.vue";
import { useProgramsStore } from "../store/useProgramsStore";
import { usePlayerStore } from "../store/usePlayerStore";
import { useSeo } from "../composables/useSeo";
import { useRandomBackground } from "../composables/useRandomBackground";

const { locale, t } = useI18n();

const programsStore = useProgramsStore();
const playerStore = usePlayerStore();

// Random background
const { currentBackground } = useRandomBackground();

const featuredPrograms = computed(() => programsStore.featuredPrograms);

const playLive = async () => {
  try {
    // Start live stream and show player
    await playerStore.playLiveStream();
    // Note: Player will show automatically via the watcher in App.vue
  } catch {
    // Silently handle error - player will handle user feedback
  }
};

// SEO with comprehensive metadata
useSeo({
  title: t("pages.programs.metaTitle"),
  description: t("pages.programs.metaDescription"),
  keywords: t("pages.programs.keywords").split(", "),
  ogTitle: t("pages.programs.ogTitle"),
  ogDescription: t("pages.programs.ogDescription"),
  type: "website",
  breadcrumbs: [
    { name: t("nav.home"), url: "/" },
    { name: t("nav.programs"), url: "/programs" },
  ],
});

onMounted(() => {
  programsStore.fetchPrograms();
  // Scroll to top when page loads/refreshes
  window.scrollTo(0, 0);
});
</script>

<style scoped>
/* ========================================
   HERO SECTION
   ======================================== */
.hero {
  min-height: 70vh;
  background-attachment: fixed;
  background-size: cover;
  background-position: center;
  position: relative;
}

.hero-content {
  padding: 3rem 1.5rem;
  animation: fadeInUp 1s ease-out;
  min-height: 60vh;
  display: flex;
  align-items: center;
  justify-content: center;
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

/* ========================================
   TYPOGRAPHY SYSTEM
   ======================================== */
.arabic-font {
  font-family: "Amiri", "Cairo", "Tajawal", "Noto Sans Arabic", serif;
  text-rendering: optimizeLegibility;
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;
}

/* Hero Typography - Responsive Scaling */
.arabic-title {
  font-weight: 900;
  line-height: 1.1;
  letter-spacing: -0.02em;
  text-shadow:
    2px 2px 8px rgba(0, 0, 0, 0.4),
    0 0 20px rgba(255, 165, 0, 0.3);
  transition: all 0.3s ease;
}

.arabic-title.arabic-font {
  font-family: "Amiri", "Cairo", "Tajawal", serif;
  letter-spacing: 0.01em;
  line-height: 1.2;
}

.arabic-subtitle {
  font-weight: 700;
  line-height: 1.5;
  text-shadow:
    1px 1px 4px rgba(0, 0, 0, 0.3),
    0 0 15px rgba(255, 255, 255, 0.2);
  margin-top: 1rem;
}

.arabic-subtitle.arabic-font {
  font-family: "Cairo", "Tajawal", sans-serif;
  line-height: 1.6;
}

.arabic-description {
  font-weight: 500;
  line-height: 1.8;
  letter-spacing: 0.01em;
  max-width: 100%;
}

.arabic-description.arabic-font {
  font-family: "Cairo", "Tajawal", sans-serif;
  line-height: 2;
}

.arabic-section-title {
  position: relative;
}

.arabic-section-title.arabic-font {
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
.group:hover .arabic-section-title {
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

/* ========================================
   RESPONSIVE BREAKPOINTS
   ======================================== */

/* Extra Large Screens (1536px+) */
@media (min-width: 1536px) {
  .hero {
    min-height: 75vh;
  }

  .hero-content {
    padding: 4rem 2rem;
  }
}

/* Large Screens (1024px - 1535px) */
@media (min-width: 1024px) and (max-width: 1535px) {
  .hero {
    min-height: 70vh;
  }

  .hero-content {
    padding: 3rem 1.5rem;
  }
}

/* Tablet Landscape (768px - 1023px) */
@media (min-width: 768px) and (max-width: 1023px) {
  .hero {
    min-height: 60vh;
    background-attachment: scroll;
  }

  .hero-content {
    padding: 2.5rem 1.5rem;
    min-height: 55vh;
  }

  .arabic-title {
    font-size: 3rem !important;
    line-height: 1.15 !important;
    margin-bottom: 1.25rem !important;
  }

  .arabic-subtitle {
    font-size: 1.5rem !important;
    margin-bottom: 1rem !important;
  }

  .arabic-description {
    font-size: 1.125rem !important;
    padding: 1rem 1.25rem !important;
    margin-bottom: 1.5rem !important;
  }
}

/* Tablet Portrait (640px - 767px) */
@media (min-width: 640px) and (max-width: 767px) {
  .hero {
    min-height: 55vh;
    background-attachment: scroll;
  }

  .hero-content {
    padding: 2rem 1.25rem;
    min-height: 50vh;
  }

  .arabic-title {
    font-size: 2.5rem !important;
    line-height: 1.2 !important;
    margin-bottom: 1rem !important;
  }

  .arabic-subtitle {
    font-size: 1.35rem !important;
    margin-bottom: 0.875rem !important;
  }

  .arabic-description {
    font-size: 1rem !important;
    padding: 0.875rem 1rem !important;
    margin-bottom: 1.25rem !important;
  }

  .arabic-section-title {
    font-size: 2rem !important;
  }
}

/* Mobile Large (480px - 639px) */
@media (min-width: 480px) and (max-width: 639px) {
  .hero {
    min-height: 50vh;
    background-attachment: scroll;
  }

  .hero-content {
    padding: 1.75rem 1rem;
    min-height: 45vh;
  }

  .arabic-title {
    font-size: 2.25rem !important;
    line-height: 1.2 !important;
    margin-bottom: 0.875rem !important;
  }

  .arabic-subtitle {
    font-size: 1.25rem !important;
    margin-bottom: 0.75rem !important;
  }

  .arabic-description {
    font-size: 0.95rem !important;
    padding: 0.75rem !important;
    margin-bottom: 1rem !important;
  }

  .arabic-section-title {
    font-size: 1.75rem !important;
  }
}

/* Mobile Small (320px - 479px) */
@media (max-width: 479px) {
  .hero {
    min-height: 45vh;
    background-attachment: scroll;
  }

  .hero-content {
    padding: 1.5rem 0.75rem;
    min-height: 40vh;
  }

  .arabic-title {
    font-size: 1.875rem !important;
    line-height: 1.25 !important;
    margin-bottom: 0.75rem !important;
  }

  .arabic-subtitle {
    font-size: 1.125rem !important;
    margin-bottom: 0.625rem !important;
    line-height: 1.4 !important;
  }

  .arabic-description {
    font-size: 0.875rem !important;
    padding: 0.625rem 0.75rem !important;
    margin-bottom: 0.875rem !important;
    line-height: 1.6 !important;
  }

  .arabic-section-title {
    font-size: 1.5rem !important;
    line-height: 1.3 !important;
  }

  .arabic-text.arabic-font {
    font-size: 0.9rem;
    line-height: 1.7;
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

/* ========================================
   SHADOW & ELEVATION SYSTEM
   ======================================== */
.shadow-lg {
  box-shadow:
    0 10px 25px rgba(0, 0, 0, 0.1),
    0 4px 6px rgba(0, 0, 0, 0.05);
}

.shadow-xl {
  box-shadow:
    0 20px 40px rgba(0, 0, 0, 0.1),
    0 8px 12px rgba(0, 0, 0, 0.05);
}

.shadow-2xl {
  box-shadow:
    0 25px 50px rgba(0, 0, 0, 0.15),
    0 10px 20px rgba(0, 0, 0, 0.08);
}

.hover\:shadow-2xl:hover {
  box-shadow:
    0 30px 60px rgba(0, 0, 0, 0.2),
    0 15px 25px rgba(0, 0, 0, 0.1);
}

/* ========================================
   CARD & INTERACTION SYSTEM
   ======================================== */
.group:hover {
  transform: translateY(-8px);
  transition: transform 0.4s cubic-bezier(0.4, 0, 0.2, 1);
}

.card-body {
  transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1);
}

/* Smooth hover transitions for all interactive elements */
button,
a,
.group {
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

/* ========================================
   PROGRAM CARDS - RESPONSIVE GRID
   ======================================== */

/* Desktop & Large Screens */
@media (min-width: 1024px) {
  .program-card {
    min-height: 20rem;
    padding: 1.5rem;
  }
}

/* Tablet */
@media (min-width: 640px) and (max-width: 1023px) {
  .program-card {
    min-height: 18rem;
    padding: 1.25rem;
  }

  .program-card .arabic-program-title {
    font-size: 1.125rem;
    line-height: 1.3;
  }
}

/* Mobile */
@media (max-width: 639px) {
  .program-card {
    min-height: auto;
    padding: 0.875rem !important;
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

/* ========================================
   ACCESSIBILITY & PERFORMANCE
   ======================================== */
@media (prefers-reduced-motion: reduce) {
  *,
  *::before,
  *::after {
    animation-duration: 0.01ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.01ms !important;
    scroll-behavior: auto !important;
  }
}

/* Focus states for keyboard navigation */
.group:focus-within,
button:focus-visible,
a:focus-visible {
  outline: 3px solid rgba(255, 165, 0, 0.6);
  outline-offset: 3px;
  border-radius: 0.5rem;
}

/* High contrast mode support */
@media (prefers-contrast: high) {
  .arabic-title,
  .arabic-subtitle {
    text-shadow: none;
  }

  button,
  a {
    border: 2px solid currentColor;
  }
}

/* ========================================
   CONTAINER & SPACING SYSTEM
   ======================================== */
.container {
  width: 100%;
  margin-left: auto;
  margin-right: auto;
  padding-left: 1rem;
  padding-right: 1rem;
}

@media (min-width: 640px) {
  .container {
    max-width: 640px;
    padding-left: 1.5rem;
    padding-right: 1.5rem;
  }
}

@media (min-width: 768px) {
  .container {
    max-width: 768px;
  }
}

@media (min-width: 1024px) {
  .container {
    max-width: 1024px;
    padding-left: 2rem;
    padding-right: 2rem;
  }

  .lg\:gap-3 {
    gap: 0.75rem;
  }
}

@media (min-width: 1280px) {
  .container {
    max-width: 1280px;
  }
}

@media (min-width: 1536px) {
  .container {
    max-width: 1536px;
  }
}

/* ========================================
   CALL TO ACTION SECTION - RESPONSIVE
   ======================================== */
@media (max-width: 639px) {
  /* CTA buttons stack on mobile */
  .flex.flex-col.sm\:flex-row {
    gap: 1rem;
  }

  /* Adjust button sizes for mobile - removed max-width to prevent wrapping */
  button {
    width: 100%;
    text-align: center;
  }

  /* Status indicator adjustments */
  .flex.justify-center.items-center.space-x-6 {
    flex-direction: column;
    gap: 1rem;
  }
}

@media (min-width: 640px) and (max-width: 1023px) {
  /* CTA buttons side by side on tablets */
  button {
    padding: 1.25rem 2.5rem !important;
  }
}

/* Ensure all buttons have centered text */
@media (max-width: 768px) {
  button {
    text-align: center;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .arabic-cta-button {
    text-align: center;
  }
}

/* Additional centering for screens 757px and below */
@media (max-width: 757px) {
  button {
    text-align: center !important;
    display: flex !important;
    align-items: center !important;
    justify-content: center !important;
  }

  button > div {
    margin-left: auto !important;
    margin-right: auto !important;
  }
}
</style>
