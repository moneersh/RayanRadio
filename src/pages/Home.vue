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
        <div class="grid md:grid-cols-1 gap-8 mb-12">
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
        <div class="text-center">
          <div
            class="inline-flex items-center bg-white/80 backdrop-blur-sm rounded-2xl p-2 shadow-xl"
          >
            <router-link
              to="/about"
              class="group inline-flex items-center bg-gradient-to-r from-rayan-orange via-primary to-rayan-purple text-white px-10 py-5 rounded-xl font-bold text-lg transition-all duration-500 hover:scale-105 hover:shadow-2xl transform hover:-translate-y-1"
            >
              <div class="text-2xl mr-4 group-hover:animate-bounce">📖</div>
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
    class="py-20 bg-gradient-to-br from-gray-50 via-base-200 to-primary/5 relative overflow-hidden"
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
      <div class="text-center mb-16">
        <h2
          class="text-4xl font-bold mb-6 bg-gradient-to-r from-primary to-secondary bg-clip-text text-transparent"
        >
          {{ $t("programs.title") }}
        </h2>
        <p class="text-xl text-gray-600 max-w-2xl mx-auto">
          {{ $t("programs.subtitle") }}
        </p>
      </div>

      <div class="max-w-5xl mx-auto">
        <div
          class="bg-white/80 backdrop-blur-sm rounded-3xl shadow-2xl border border-white/20 p-8 md:p-12"
        >
          <div class="space-y-6">
            <div
              v-for="(program, index) in allPrograms"
              :key="program.id"
              class="group flex items-center justify-between p-6 rounded-2xl border-2 border-transparent hover:border-primary/20 hover:bg-gradient-to-r hover:from-primary/5 hover:to-secondary/5 transition-all duration-300 hover:shadow-lg transform hover:-translate-y-1"
            >
              <!-- Program Number Badge -->
              <div class="flex items-center flex-1">
                <div
                  class="w-12 h-12 bg-gradient-to-br from-primary to-secondary rounded-full flex items-center justify-center text-white font-bold mr-6 group-hover:scale-110 transition-transform duration-300"
                >
                  {{ index + 1 }}
                </div>

                <div class="flex-1">
                  <h3
                    class="text-xl font-bold text-gray-800 mb-2 group-hover:text-primary transition-colors duration-300"
                  >
                    {{
                      $t("hero.title") === "إذاعة الريان"
                        ? program.title
                        : program.titleEn || program.title
                    }}
                  </h3>
                  <p class="text-sm text-gray-600 mb-2 flex items-center">
                    <svg
                      class="w-4 h-4 mr-2 text-secondary"
                      fill="currentColor"
                      viewBox="0 0 20 20"
                    >
                      <path
                        fill-rule="evenodd"
                        d="M10 9a3 3 0 100-6 3 3 0 000 6zm-7 9a7 7 0 1114 0H3z"
                        clip-rule="evenodd"
                      />
                    </svg>
                    {{ $t("programs.host") }}:
                    {{
                      $t("hero.title") === "إذاعة الريان"
                        ? program.host
                        : program.hostEn || program.host
                    }}
                  </p>
                  <p class="text-sm text-gray-500 flex items-center">
                    <svg
                      class="w-4 h-4 mr-2 text-accent"
                      fill="currentColor"
                      viewBox="0 0 20 20"
                    >
                      <path
                        fill-rule="evenodd"
                        d="M10 18a8 8 0 100-16 8 8 0 000 16zm1-12a1 1 0 10-2 0v4a1 1 0 00.293.707l2.828 2.829a1 1 0 101.415-1.415L11 9.586V6z"
                        clip-rule="evenodd"
                      />
                    </svg>
                    {{
                      $t("hero.title") === "إذاعة الريان"
                        ? program.schedule
                        : program.scheduleEn || program.schedule
                    }}
                  </p>
                </div>
              </div>

              <!-- Status Indicator -->
              <div
                class="flex items-center bg-green-100 text-green-800 px-4 py-2 rounded-full group-hover:bg-green-200 transition-colors duration-300"
              >
                <span class="text-sm font-semibold">
                  {{ $t("hero.title") === "إذاعة الريان" ? "نشط" : "Active" }}
                </span>
              </div>
            </div>
          </div>
        </div>

        <!-- Enhanced Display All Programs Button -->
        <div class="text-center mt-16">
          <router-link
            to="/programs"
            class="group inline-flex items-center bg-gradient-to-r from-primary via-primary-focus to-secondary text-white px-12 py-6 rounded-2xl font-bold text-xl transition-all duration-500 hover:scale-105 hover:shadow-2xl transform hover:-translate-y-2"
          >
            <div class="text-2xl mr-4 group-hover:animate-bounce">📻</div>
            <div>
              <div>
                {{
                  $t("hero.title") === "إذاعة الريان"
                    ? "عرض جميع البرامج"
                    : "Display All Programs"
                }}
              </div>
              <div class="text-sm opacity-90">
                {{
                  $t("hero.title") === "إذاعة الريان"
                    ? "مع الصور والتفاصيل"
                    : "With Images & Details"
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
/* Enhanced Arabic Typography for About Sections */
.arabic-font {
  font-family: "Amiri", "Cairo", "Tajawal", "Noto Sans Arabic", serif;
  text-rendering: optimizeLegibility;
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;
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

/* Enhanced responsive design for Arabic text */
@media (max-width: 768px) {
  .arabic-text.arabic-font {
    font-size: 1rem;
    line-height: 1.8;
  }

  .arabic-heading.arabic-font {
    font-size: 1.5rem;
    line-height: 1.2;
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
</style>
