<template>
  <div
    class="group relative overflow-hidden rounded-3xl shadow-2xl hover:shadow-3xl transition-all duration-500 hover:-translate-y-2 cursor-pointer"
    @click="openDetails"
  >
    <!-- Image Container -->
    <div
      class="relative w-full h-80 sm:h-96 lg:h-80 bg-gray-300 overflow-hidden"
    >
      <img
        :src="getImagePath(program.image)"
        :alt="localizedTitle"
        class="w-full h-full object-cover group-hover:scale-110 transition-transform duration-500 ease-out"
        loading="lazy"
        @error="handleImageError"
      />
      <!-- Overlay -->
      <div
        class="absolute inset-0 bg-gradient-to-t from-black/80 via-black/30 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-500 flex flex-col items-center justify-end pb-8 px-6"
      >
        <h3
          class="text-white font-black text-2xl sm:text-3xl drop-shadow-lg mb-4 text-center"
          :class="{ 'arabic-font': $i18n.locale === 'ar' }"
        >
          {{ localizedTitle }}
        </h3>
        <div class="flex flex-wrap gap-2 justify-center w-full">
          <span
            class="inline-flex items-center gap-1 bg-white/20 backdrop-blur-sm text-white px-4 py-2 rounded-full text-sm font-semibold text-center"
          >
            🎙️ {{ localizedHost }}
          </span>
          <span
            class="inline-flex items-center gap-1 bg-white/20 backdrop-blur-sm text-white px-4 py-2 rounded-full text-sm font-semibold text-center"
          >
            📅 {{ localizedSchedule }}
          </span>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { Program } from "../../types/content";
import { useI18n } from "vue-i18n";
import { computed, ref } from "vue";
import { useRouter } from "vue-router";
import { getImagePath } from "../../utils/assets";

interface Props {
  program: Program;
}

const props = defineProps<Props>();
const { locale } = useI18n();
const router = useRouter();

// Reactive state for image error handling
const hasImageError = ref(false);

// Computed properties for localized content
const localizedTitle = computed(() => {
  return locale.value === "en"
    ? props.program.titleEn || props.program.title
    : props.program.title;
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

// Handle image loading errors
const handleImageError = (event: Event) => {
  const img = event.target as HTMLImageElement;
  if (img && img.style) {
    img.style.display = "none";
  }
  hasImageError.value = true;
};

// Navigate to program details
const openDetails = () => {
  router.push({
    name: "program-details",
    params: { id: props.program.id },
  });
};
</script>
