<template>
  <section
    id="categories"
    class="py-16 sm:py-20 lg:py-28 bg-gradient-to-br from-base-100 via-primary/3 to-secondary/5 relative overflow-hidden"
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

    <div class="container mx-auto px-4 sm:px-6 lg:px-8 relative z-10">
      <!-- Categories Title -->
      <div class="text-center mb-12 sm:mb-16 lg:mb-20">
        <h2
          class="text-4xl sm:text-5xl lg:text-6xl font-black mb-4 sm:mb-6 bg-gradient-to-r from-rayan-orange to-rayan-purple bg-clip-text text-transparent arabic-section-title"
          :class="{ 'arabic-font': locale === 'ar' }"
        >
          {{ locale === "ar" ? "الفئات" : "Categories" }}
        </h2>
        <div
          class="h-1 w-24 bg-gradient-to-r from-rayan-orange to-rayan-purple rounded-full mx-auto mt-4 mb-6"
        />
        <p
          class="text-lg sm:text-xl text-gray-600 max-w-2xl mx-auto"
          :class="{ 'arabic-font': locale === 'ar' }"
        >
          {{
            locale === "ar"
              ? "اكتشف جميع فئات برامجنا الرائعة"
              : "Explore all our amazing program categories"
          }}
        </p>
      </div>

      <!-- Categories Grid -->
      <div class="max-w-7xl mx-auto">
        <div
          class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6 sm:gap-8 lg:gap-10"
        >
          <div
            v-for="category in categoryImages"
            :key="category.name"
            class="group relative overflow-hidden rounded-3xl shadow-2xl hover:shadow-3xl transition-all duration-500 hover:-translate-y-2 cursor-pointer"
          >
            <!-- Image Container -->
            <div
              class="relative w-full h-80 sm:h-96 lg:h-full bg-gray-300 overflow-hidden"
            >
              <img
                :src="category.path"
                :alt="category.label"
                class="w-full h-full object-cover group-hover:scale-110 transition-transform duration-500 ease-out"
              />
              <!-- Overlay -->
              <div
                class="absolute inset-0 bg-gradient-to-t from-black/80 via-black/30 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-500 flex flex-col items-center justify-end pb-8 px-6"
              >
                <h3
                  class="text-white font-black text-2xl sm:text-3xl drop-shadow-lg text-center"
                  :class="{ 'arabic-font': locale === 'ar' }"
                >
                  {{ category.label }}
                </h3>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";

const { locale } = useI18n();

// Category images mapping
const categories = [
  {
    name: "Culture.webp",
    label: locale.value === "ar" ? "الثقافة" : "Culture",
  },
  {
    name: "Education and universities.webp",
    label:
      locale.value === "ar" ? "التعليم والجامعات" : "Education & Universities",
  },
  {
    name: "LocalNews.webp",
    label: locale.value === "ar" ? "الأخبار المحلية" : "Local News",
  },
  {
    name: "Sports.webp",
    label: locale.value === "ar" ? "الرياضة" : "Sports",
  },
  {
    name: "Trindat.webp",
    label: locale.value === "ar" ? "ترندات" : "Trends",
  },
  {
    name: "worldNews.webp",
    label: locale.value === "ar" ? "أخبار العالم" : "World News",
  },
];

const categoryImages = computed(() =>
  categories.map((category) => ({
    ...category,
    path: `/images/Category/${category.name}`,
  }))
);
</script>

<style scoped>
.arabic-font {
  font-family: "Amiri", "Cairo", "Tajawal", "Noto Sans Arabic", serif;
  text-rendering: optimizeLegibility;
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;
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

.group {
  cursor: pointer;
}

@media (max-width: 768px) {
  .arabic-section-title.arabic-font {
    font-size: 1.5rem;
    line-height: 1.2;
  }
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
