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
          :class="{ 'arabic-font': locale === 'ar' }"
        >
          {{ locale === "ar" ? "البرامج والفريق" : "Programs & Crew" }}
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
  <section
    id="categories"
    class="py-12 lg:py-16 bg-gradient-to-br from-base-100 via-primary/3 to-secondary/5 relative overflow-hidden"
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
      <!-- Categories Title -->
      <div class="text-center mb-8 lg:mb-12">
        <h2
          class="text-3xl lg:text-4xl font-black mb-4 bg-gradient-to-r from-rayan-orange to-rayan-purple bg-clip-text text-transparent arabic-section-title"
          :class="{ 'arabic-font': locale === 'ar' }"
        >
          {{ locale === "ar" ? "الفئات" : "Categories" }}
        </h2>
      </div>
      <!-- Categories Grid -->
      <div class="max-w-7xl mx-auto mb-12">
        <div
          class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 lg:gap-8"
        >
          <div v-for="category in categories" :key="category.key" class="mt-8">
            <img
              :src="category.image"
              alt="Category Image"
              class="w-48 h-48 object-cover rounded-lg mx-auto"
            />
          </div>
        </div>
      </div>
      <!-- Separation -->
      <div
        class="w-full h-8 my-8 bg-gradient-to-r from-rayan-orange via-white to-rayan-purple rounded-full opacity-40"
      />
      <!-- Programs Title -->
      <div class="text-center mb-8 lg:mb-12">
        <h2
          class="text-3xl lg:text-4xl font-black mb-4 bg-gradient-to-r from-rayan-orange to-rayan-purple bg-clip-text text-transparent arabic-section-title"
          :class="{ 'arabic-font': locale === 'ar' }"
        >
          {{ $t("programs.title") }}
        </h2>
      </div>

      <!-- Programs Grid -->
      <div class="max-w-7xl mx-auto">
        <div
          class="bg-white/95 backdrop-blur-sm rounded-3xl shadow-2xl border border-white/30 p-6 lg:p-8"
        >
          <div
            class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 lg:gap-8"
          >
            <div
              v-for="program in featuredPrograms"
              :key="program.id"
              class="mb-4"
            >
              <ProgramCard
                :program="program"
                class="transform hover:scale-105 transition-transform duration-300 hover:shadow-xl"
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  </section>

  <!-- Enhanced Call to Action -->
  <section
    class="py-20 bg-gradient-to-br from-rayan-light via-white to-rayan-orange/10 relative overflow-hidden"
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
          class="group relative bg-gradient-to-r from-primary via-primary-focus to-secondary text-white px-12 py-6 rounded-2xl font-bold text-lg transition-all duration-500 hover:scale-110 hover:shadow-2xl transform hover:-translate-y-2 overflow-hidden"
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
          <div class="relative flex items-center justify-center">
            <div class="text-3xl mr-3 group-hover:animate-bounce">🎧</div>
            <div>
              <div class="text-xl font-bold">
                {{ t("player.liveStream") }}
              </div>
              <div class="text-sm opacity-90">
                {{ t("hero.clickToListen") }}
              </div>
            </div>
          </div>

          <!-- Ripple effect -->
          <div
            class="absolute inset-0 rounded-2xl opacity-30 group-hover:animate-ping bg-white"
          />
        </button>

        <!-- Download App Button -->
        <button
          class="group bg-white hover:bg-gray-50 text-gray-800 px-10 py-6 rounded-2xl font-semibold text-lg transition-all duration-300 hover:scale-105 hover:shadow-xl border-2 border-gray-200 hover:border-primary/30"
        >
          <div class="flex items-center justify-center">
            <div class="text-2xl mr-3 group-hover:animate-bounce">📱</div>
            <div>
              <div class="font-bold">
                {{ locale === "ar" ? "تحميل التطبيق" : "Download App" }}
              </div>
              <div class="text-sm text-gray-600">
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

  <!-- Staff Team Section -->
  <div id="team">
    <StaffTeam />
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted } from "vue";
import { useI18n } from "vue-i18n";
import ProgramCard from "../components/cards/ProgramCard.vue";
import StaffTeam from "../components/about/StaffTeam.vue";
import { useProgramsStore } from "../store/useProgramsStore";
import { usePlayerStore } from "../store/usePlayerStore";
import { useSeo } from "../composables/useSeo";
import { useRandomBackground } from "../composables/useRandomBackground";
import { getCategoryImagePath } from "../utils/assets";

const { locale, t } = useI18n();

const programsStore = useProgramsStore();
const playerStore = usePlayerStore();

// Random background
const { currentBackground } = useRandomBackground();

const featuredPrograms = computed(() => programsStore.featuredPrograms);

const categories = computed(() => {
  const categoryMap = new Map();
  programsStore.programs.forEach((program) => {
    if (program.category && !categoryMap.has(program.category)) {
      categoryMap.set(program.category, {
        key: program.category,
        label: t(`programs.${program.category}`, program.category),
        image: getCategoryImagePath(program.category) || "",
      });
    }
  });
  return Array.from(categoryMap.values());
});

const playLive = async () => {
  try {
    // Start live stream and show player
    await playerStore.playLiveStream();
    // Note: Player will show automatically via the watcher in App.vue
  } catch {
    // Silently handle error - player will handle user feedback
  }
};

// SEO
useSeo({
  title: t("programs.title"),
  description: t("programs.subtitle"),
});

onMounted(() => {
  programsStore.fetchPrograms();
});
</script>

<style scoped>
/* Fade In Up Animation */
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

/* Apply fade in animation to hero content */
.hero-content {
  animation: fadeInUp 1s ease-out;
}

/* Apply fade in animation to program cards */
.program-card {
  animation: fadeInUp 0.8s ease-out;
  animation-fill-mode: both;
}

/* Stagger animation for multiple cards */
.program-card:nth-child(1) {
  animation-delay: 0.1s;
}
.program-card:nth-child(2) {
  animation-delay: 0.2s;
}
.program-card:nth-child(3) {
  animation-delay: 0.3s;
}
.program-card:nth-child(4) {
  animation-delay: 0.4s;
}
.program-card:nth-child(5) {
  animation-delay: 0.5s;
}
.program-card:nth-child(6) {
  animation-delay: 0.6s;
}

/* Apply fade in animation to sections */
section {
  animation: fadeInUp 0.8s ease-out;
}

/* Enhanced Arabic Typography */
.arabic-font {
  font-family: "Amiri", "Cairo", "Tajawal", "Noto Sans Arabic", serif;
  text-rendering: optimizeLegibility;
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;
}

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

/* Hero Section Enhancements */
.hero {
  min-height: 60vh;
  align-items: center;
  background-attachment: fixed;
  background-size: cover;
  background-position: center;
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
  .arabic-title {
    font-size: 2rem !important;
  }

  .arabic-subtitle {
    font-size: 1.125rem !important;
  }
}
</style>
