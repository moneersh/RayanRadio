<template>
  <section
    class="min-h-screen bg-gradient-to-br from-base-100 via-primary/3 to-secondary/5 relative overflow-hidden py-8"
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
    </div>

    <div class="container mx-auto px-4 relative z-10">
      <!-- Navigation Back Button -->
      <div class="mb-8">
        <button
          class="group inline-flex items-center gap-2 bg-white/80 hover:bg-white text-rayan-purple px-6 py-3 rounded-2xl font-semibold transition-all duration-300 shadow-lg hover:shadow-xl"
          @click="goBack"
        >
          <svg
            class="w-5 h-5 group-hover:-translate-x-1 transition-transform duration-300"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path
              stroke-linecap="round"
              stroke-linejoin="round"
              stroke-width="2"
              d="M15 19l-7-7 7-7"
            />
          </svg>
          <span>{{
            locale === "ar" ? "العودة إلى البرامج" : "Back to Programs"
          }}</span>
        </button>
      </div>

      <!-- Main Content -->
      <div class="max-w-6xl mx-auto">
        <div class="grid grid-cols-1 lg:grid-cols-3 gap-8">
          <!-- Program Image and Info -->
          <div class="lg:col-span-1">
            <div class="rounded-3xl overflow-hidden shadow-2xl sticky top-8">
              <img
                :src="getImagePath(program.image)"
                :alt="localizedTitle"
                class="w-full h-96 object-cover"
              />
              <div
                class="bg-gradient-to-br from-rayan-purple to-rayan-orange p-8 text-white"
              >
                <h3 class="text-lg font-bold mb-4">
                  {{ locale === "ar" ? "معلومات البرنامج" : "Program Info" }}
                </h3>
                <div class="space-y-4">
                  <div>
                    <p class="text-sm opacity-80 mb-1">
                      {{ locale === "ar" ? "الفئة" : "Category" }}
                    </p>
                    <p class="font-semibold">
                      {{ program.category }}
                    </p>
                  </div>
                  <div>
                    <p class="text-sm opacity-80 mb-1">
                      {{ locale === "ar" ? "المدة" : "Duration" }}
                    </p>
                    <p class="font-semibold">
                      {{ program.duration }}
                    </p>
                  </div>
                  <div>
                    <p class="text-sm opacity-80 mb-1">
                      {{ locale === "ar" ? "التكرار" : "Frequency" }}
                    </p>
                    <p class="font-semibold">
                      {{ program.frequency }}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <!-- Program Details -->
          <div class="lg:col-span-2">
            <!-- Title -->
            <h1
              class="text-4xl lg:text-5xl font-black mb-6 text-rayan-purple"
              :class="{ 'arabic-font': locale === 'ar' }"
            >
              {{ localizedTitle }}
            </h1>

            <!-- Host and Schedule -->
            <div class="grid grid-cols-1 md:grid-cols-2 gap-6 mb-8">
              <div
                class="bg-white/80 backdrop-blur-sm rounded-2xl p-6 border border-rayan-orange/20 shadow-lg"
              >
                <div class="flex items-start gap-4">
                  <div class="text-4xl">🎙️</div>
                  <div>
                    <p
                      class="text-sm font-semibold text-rayan-orange uppercase tracking-wide mb-2"
                      :class="{ 'arabic-font': locale === 'ar' }"
                    >
                      {{ $t("programs.host") }}
                    </p>
                    <p
                      class="text-xl font-bold text-rayan-purple"
                      :class="{ 'arabic-font': locale === 'ar' }"
                    >
                      {{ localizedHost }}
                    </p>
                  </div>
                </div>
              </div>
              <div
                class="bg-white/80 backdrop-blur-sm rounded-2xl p-6 border border-rayan-purple/20 shadow-lg"
              >
                <div class="flex items-start gap-4">
                  <div class="text-4xl">📅</div>
                  <div>
                    <p
                      class="text-sm font-semibold text-rayan-purple uppercase tracking-wide mb-2"
                      :class="{ 'arabic-font': locale === 'ar' }"
                    >
                      {{ $t("programs.schedule") }}
                    </p>
                    <p
                      class="text-lg font-bold text-rayan-dark"
                      :class="{ 'arabic-font': locale === 'ar' }"
                    >
                      {{ localizedSchedule }}
                    </p>
                  </div>
                </div>
              </div>
            </div>

            <!-- Description -->
            <div
              class="bg-white/90 backdrop-blur-sm rounded-2xl p-8 border border-gray-200/50 shadow-lg mb-8"
            >
              <h2
                class="text-2xl font-black text-rayan-purple mb-6"
                :class="{ 'arabic-font': locale === 'ar' }"
              >
                {{ locale === "ar" ? "وصف البرنامج" : "Program Description" }}
              </h2>
              <p
                class="text-lg leading-relaxed text-rayan-dark/90"
                :class="{ 'arabic-font text-justify': locale === 'ar' }"
              >
                {{ localizedDescription }}
              </p>
            </div>

            <!-- Tags -->
            <div v-if="program.tags && program.tags.length > 0" class="mb-8">
              <h3
                class="text-xl font-bold text-rayan-purple mb-4"
                :class="{ 'arabic-font': locale === 'ar' }"
              >
                {{ locale === "ar" ? "الوسوم" : "Tags" }}
              </h3>
              <div class="flex flex-wrap gap-3">
                <span
                  v-for="(tag, index) in program.tags"
                  :key="index"
                  class="bg-gradient-to-r from-rayan-orange to-rayan-purple text-white px-6 py-2 rounded-full font-semibold text-sm shadow-lg hover:shadow-xl transition-all duration-300 transform hover:-translate-y-1"
                >
                  {{ tag }}
                </span>
              </div>
            </div>

            <!-- Listen Button -->
            <button
              class="w-full bg-gradient-to-r from-rayan-orange via-rayan-purple to-rayan-orange text-white px-8 py-6 rounded-2xl font-black text-lg transition-all duration-500 shadow-2xl hover:shadow-3xl hover:scale-105 transform group"
            >
              <div class="flex items-center justify-center gap-3">
                <span class="text-3xl group-hover:animate-bounce">🎧</span>
                <span>{{ locale === "ar" ? "استمع الآن" : "Listen Now" }}</span>
              </div>
            </button>
          </div>
        </div>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { useRouter } from "vue-router";
import type { Program } from "../../types/content";
import { getImagePath } from "../../utils/assets";

interface Props {
  program: Program;
}

const props = defineProps<Props>();
const { locale } = useI18n();
const router = useRouter();

// Computed properties for localized content
const localizedTitle = computed(() => {
  return locale.value === "en"
    ? props.program.titleEn || props.program.title
    : props.program.title;
});

const localizedDescription = computed(() => {
  return locale.value === "en"
    ? props.program.descriptionEn || props.program.description
    : props.program.description;
});

const localizedHost = computed(() => {
  return locale.value === "en"
    ? props.program.hostEn || props.program.host
    : props.program.host;
});

const localizedSchedule = computed(() => {
  return locale.value === "en"
    ? props.program.scheduleEn || props.program.schedule
    : props.program.schedule;
});

// Navigation
const goBack = () => {
  router.push("/programs");
};
</script>

<style scoped>
.arabic-font {
  font-family: "Amiri", "Cairo", "Tajawal", "Noto Sans Arabic", serif;
  text-rendering: optimizeLegibility;
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;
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

section {
  animation: sectionFadeIn 0.8s ease-out;
}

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
</style>
