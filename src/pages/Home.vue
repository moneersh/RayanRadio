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
        <div
          class="flex flex-col sm:flex-row gap-4 sm:gap-6 justify-center items-center mb-6 sm:mb-8"
        >
          <!-- Enhanced Live Stream Button -->
          <button
            class="group relative bg-gradient-to-r from-rayan-orange via-rayan-orange to-rayan-purple text-white px-8 sm:px-12 py-4 sm:py-6 rounded-2xl font-bold text-base sm:text-lg transition-all duration-500 hover:scale-110 hover:shadow-2xl transform hover:-translate-y-2 overflow-hidden"
            @click="playLive"
          >
            <!-- Animated background -->
            <div
              class="absolute inset-0 bg-gradient-to-r from-rayan-purple via-rayan-orange to-rayan-purple opacity-0 group-hover:opacity-100 transition-opacity duration-500"
            />

            <!-- Live indicator -->
            <div class="absolute top-2 right-2 flex items-center">
              <div
                class="w-2 h-2 sm:w-3 sm:h-3 bg-rayan-orange rounded-full animate-pulse mr-2"
              />
              <span class="text-xs font-medium">{{
                $t("hero.title") === "إذاعة الريان" ? "مباشر" : "LIVE"
              }}</span>
            </div>

            <!-- Button content -->
            <div class="relative flex items-center justify-center">
              <div
                class="text-2xl sm:text-3xl mr-2 sm:mr-3 group-hover:animate-bounce"
              >
                🎧
              </div>
              <div>
                <div class="text-lg sm:text-xl font-bold">
                  {{ $t("hero.listenLive") }}
                </div>
                <div class="text-xs sm:text-sm opacity-90">
                  {{
                    $t("hero.title") === "إذاعة الريان"
                      ? "اضغط للاستماع"
                      : "Click to Listen"
                  }}
                </div>
              </div>
            </div>

            <!-- Ripple effect -->
            <div
              class="absolute inset-0 rounded-2xl opacity-30 group-hover:animate-ping bg-white"
            />
          </button>

          <!-- Explore Programs Button -->
          <router-link
            to="/programs"
            class="group bg-white/20 hover:bg-white/30 text-white px-8 sm:px-10 py-4 sm:py-6 rounded-2xl font-semibold text-base sm:text-lg transition-all duration-300 hover:scale-105 hover:shadow-xl border-2 border-white/30 hover:border-white/50 backdrop-blur-sm"
          >
            <div class="flex items-center justify-center">
              <div
                class="text-xl sm:text-2xl mr-2 sm:mr-3 group-hover:animate-bounce"
              >
                📻
              </div>
              <div>
                <div class="font-bold">
                  {{ $t("hero.explorePrograms") }}
                </div>
                <div class="text-xs sm:text-sm opacity-90">
                  {{
                    $t("hero.title") === "إذاعة الريان"
                      ? "استكشف المزيد"
                      : "Discover More"
                  }}
                </div>
              </div>
            </div>
          </router-link>
        </div>
      </div>
    </div>
  </section>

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
        <div class="grid md:grid-cols-1 gap-8 mb-12 items-center justify-center">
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

        <!-- Enhanced Call-to-Action -->
        <div class="text-center flex justify-center items-center">
          <div
            class="inline-flex items-center bg-white/80 backdrop-blur-sm rounded-2xl p-2 shadow-xl"
          >
            <router-link
              to="/about"
              class="group inline-flex items-center bg-gradient-to-r from-rayan-orange via-primary to-rayan-purple text-white px-10 py-5 rounded-xl font-bold text-lg transition-all duration-500 hover:scale-105 hover:shadow-2xl transform hover:-translate-y-1"
            >
              <div class="text-2xl mr-4 group-hover:animate-bounce">
                📖
              </div>
              <div>
                <div>{{ $t("hero.learnMore") }}</div>
                <div class="text-sm opacity-90">
                  {{
                    $t("hero.title") === "إذاعة الريان"
                      ? "اكتشف المزيد عنا"
                      : "Discover More About Us"
                  }}
                </div>
              </div>
              <svg
                class="w-6 h-6 ml-4 group-hover:translate-x-2 transition-transform duration-300"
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

  <!-- Enhanced Programs List Section -->
  <section
    class="py-12 lg:py-16 bg-gradient-to-br from-gray-50 via-base-200 to-primary/5 relative overflow-hidden"
  >
    <!-- Background decorative elements -->
    <div class="absolute inset-0 opacity-5">
      <div
        class="absolute top-20 left-20 w-32 h-32 bg-secondary rounded-full blur-xl"
      />
      <div
        class="absolute bottom-20 right-20 w-24 h-24 bg-accent rounded-full blur-xl"
      />
    </div>

    <div class="container mx-auto px-4 relative z-10">
      <div class="text-center mb-8 lg:mb-12 flex flex-col items-center justify-center">
        <h2
          class="text-3xl lg:text-4xl font-black mb-4 bg-gradient-to-r from-primary to-secondary bg-clip-text text-transparent arabic-programs-title"
          :class="{ 'arabic-font': $i18n.locale === 'ar' }"
        >
          {{ $t("programs.title") }}
        </h2>
        <p
          class="text-lg lg:text-xl text-gray-600 max-w-2xl mx-auto arabic-programs-subtitle"
          :class="{ 'arabic-font': $i18n.locale === 'ar' }"
        >
          {{ $t("programs.subtitle") }}
        </p>
      </div>

      <div class="max-w-6xl mx-auto flex flex-col items-center">
        <div
          class="bg-white/90 backdrop-blur-sm rounded-2xl shadow-xl border border-white/30 p-4 sm:p-6 lg:p-8 w-full"
        >
          <div class="grid gap-3 sm:gap-4 lg:gap-3 items-center">
            <div
              v-for="(program, index) in allPrograms"
              :key="program.id"
              class="group flex flex-col sm:flex-row sm:items-center sm:justify-between p-3 sm:p-4 lg:p-5 rounded-xl border border-gray-100 hover:border-primary/30 hover:bg-gradient-to-r hover:from-primary/5 hover:to-secondary/5 transition-all duration-300 hover:shadow-md transform hover:-translate-y-1 program-card gap-3 sm:gap-4"
            >
              <!-- Program Number Badge and Content -->
              <div class="flex items-center flex-1 min-w-0 gap-3 sm:gap-4">
                <div
                  class="w-8 h-8 sm:w-10 sm:h-10 lg:w-12 lg:h-12 bg-gradient-to-br from-primary to-secondary rounded-xl flex items-center justify-center text-white font-bold text-xs sm:text-sm lg:text-base group-hover:scale-110 transition-transform duration-300 flex-shrink-0"
                >
                  {{ index + 1 }}
                </div>

                <div class="flex-1 min-w-0 overflow-hidden">
                  <h3
                    class="text-base sm:text-lg lg:text-xl font-bold text-gray-800 mb-1 sm:mb-2 group-hover:text-primary transition-colors duration-300 line-clamp-1 arabic-program-title"
                    :class="{
                      'arabic-font text-left': $i18n.locale === 'ar',
                      'text-right': $i18n.locale === 'en',
                    }"
                  >
                    {{
                      $t("hero.title") === "إذاعة الريان"
                        ? program.title
                        : program.titleEn || program.title
                    }}
                  </h3>
                  <div
                    class="flex flex-col gap-1 sm:gap-2 lg:flex-row lg:items-center lg:gap-4"
                  >
                    <p
                      class="text-xs sm:text-sm text-gray-600 flex items-center gap-1 sm:gap-2 arabic-text min-w-0"
                      :class="{
                        'arabic-font text-left': $i18n.locale === 'ar',
                        'text-right': $i18n.locale === 'en',
                      }"
                    >
                      <svg
                        class="w-3 h-3 sm:w-4 sm:h-4 text-secondary flex-shrink-0"
                        fill="currentColor"
                        viewBox="0 0 20 20"
                      >
                        <path
                          fill-rule="evenodd"
                          d="M10 9a3 3 0 100-6 3 3 0 000 6zm-7 9a7 7 0 1114 0H3z"
                          clip-rule="evenodd"
                        />
                      </svg>
                      <span class="truncate">
                        {{ $t("programs.host") }}:
                        {{
                          $t("hero.title") === "إذاعة الريان"
                            ? program.host
                            : program.hostEn || program.host
                        }}
                      </span>
                    </p>
                    <p
                      class="text-xs sm:text-sm text-gray-500 flex items-center gap-1 sm:gap-2 arabic-text min-w-0"
                      :class="{
                        'arabic-font text-left': $i18n.locale === 'ar',
                        'text-right': $i18n.locale === 'en',
                      }"
                    >
                      <svg
                        class="w-3 h-3 sm:w-4 sm:h-4 text-accent flex-shrink-0"
                        fill="currentColor"
                        viewBox="0 0 20 20"
                      >
                        <path
                          fill-rule="evenodd"
                          d="M10 18a8 8 0 100-16 8 8 0 000 16zm1-12a1 1 0 10-2 0v4a1 1 0 00.293.707l2.828 2.829a1 1 0 101.415-1.415L11 9.586V6z"
                          clip-rule="evenodd"
                        />
                      </svg>
                      <span class="truncate">
                        {{
                          $t("hero.title") === "إذاعة الريان"
                            ? program.schedule
                            : program.scheduleEn || program.schedule
                        }}
                      </span>
                    </p>
                  </div>
                </div>
              </div>

              <!-- Status Indicator -->
              <div
                class="flex items-center justify-center sm:justify-start bg-green-100 text-green-800 px-2 sm:px-3 py-1 sm:py-1.5 rounded-lg group-hover:bg-green-200 transition-colors duration-300 flex-shrink-0 self-start sm:self-center"
              >
                <span
                  class="text-xs sm:text-sm font-semibold arabic-text whitespace-nowrap"
                  :class="{
                    'arabic-font text-left': $i18n.locale === 'ar',
                    'text-right': $i18n.locale === 'en',
                  }"
                >
                  {{ $t("hero.title") === "إذاعة الريان" ? "نشط" : "Active" }}
                </span>
              </div>
            </div>
          </div>
        </div>

        <!-- Enhanced Display All Programs Button -->
        <div class="text-center mt-8 lg:mt-12 flex justify-center items-center">
          <router-link
            to="/programs"
            class="group inline-flex items-center bg-gradient-to-r from-primary via-primary-focus to-secondary text-white px-8 lg:px-10 py-4 lg:py-5 rounded-xl font-bold text-lg lg:text-xl transition-all duration-500 hover:scale-105 hover:shadow-xl transform hover:-translate-y-2 arabic-cta-button"
          >
            <div
              class="text-xl lg:text-2xl group-hover:animate-bounce flex-shrink-0"
              :class="{
                'ml-3': $i18n.locale === 'ar',
                'mr-3': $i18n.locale !== 'ar',
              }"
            >
              📻
            </div>
            <div
              class="arabic-text"
              :class="{ 'arabic-font text-right': $i18n.locale === 'ar' }"
            >
              <div class="font-bold">
                {{
                  $t("hero.title") === "إذاعة الريان"
                    ? "عرض جميع البرامج"
                    : "Display All Programs"
                }}
              </div>
              <div class="text-sm lg:text-base opacity-90">
                {{
                  $t("hero.title") === "إذاعة الريان"
                    ? "مع الصور والتفاصيل"
                    : "With Images & Details"
                }}
              </div>
            </div>
            <svg
              class="w-5 h-5 lg:w-6 lg:h-6 group-hover:translate-x-2 transition-transform duration-300 flex-shrink-0"
              :class="{
                'mr-3': $i18n.locale === 'ar',
                'ml-3': $i18n.locale !== 'ar',
              }"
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
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted } from "vue";
import { useProgramsStore } from "../store/useProgramsStore";
import { usePlayerStore } from "../store/usePlayerStore";
import { useSeo } from "../composables/useSeo";
import { useRandomBackground } from "../composables/useRandomBackground";

const programsStore = useProgramsStore();
const playerStore = usePlayerStore();

// Random background
const { currentBackground } = useRandomBackground();

// SEO
useSeo({
  title: "الرئيسية",
  description: "إذاعة الريّان - صوت الحق والإسلام",
});

const allPrograms = computed(() =>
  programsStore.programs.filter((p) => p.isActive)
);

const playLive = async () => {
  try {
    // Check if already loading to prevent concurrent requests
    if (playerStore.isLoading) {
      return;
    }

    // Start live stream and show player
    await playerStore.playLiveStream();
    // Note: Player will show automatically via the watcher in App.vue
  } catch (error) {
    console.error("Failed to start live stream:", error);
    // You could add user notification here if needed
  }
};
onMounted(() => {
  programsStore.fetchPrograms();
});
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
