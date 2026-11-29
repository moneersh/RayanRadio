<template>
  <section
    id="categories"
    class="categories-section"
    :dir="locale === 'ar' ? 'rtl' : 'ltr'"
    aria-labelledby="categories-title"
  >
    <div class="categories-container container mx-auto">
      <div class="categories-heading">
        <span
          class="section-mark"
          aria-hidden="true"
        />
        <h2 id="categories-title">
          {{ locale === 'ar' ? 'الفئات' : 'Categories' }}
        </h2>
      </div>
      <p class="categories-description">
        {{ locale === 'ar' ? 'اكتشف جميع فئات برامجنا الرائعة' : 'Explore all our amazing program categories' }}
      </p>
      <div class="categories-grid">
        <article
          v-for="category in categoryImages"
          :key="category.name"
          class="category-card"
        >
          <div class="category-image">
            <img
              :src="category.path"
              :alt="category.label"
              width="1280"
              height="1280"
              loading="lazy"
              decoding="async"
            >
          </div>
          <h3>{{ category.label }}</h3>
        </article>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { getAssetPath } from "../../utils/assets";

const { locale } = useI18n();
const categories = [
  { name: "Culture.webp", ar: "الثقافة", en: "Culture" },
  { name: "Education and universities.webp", ar: "التعليم والجامعات", en: "Education & Universities" },
  { name: "LocalNews.webp", ar: "الأخبار المحلية", en: "Local News" },
  { name: "Sports.webp", ar: "الرياضة", en: "Sports" },
  { name: "Trindat.webp", ar: "ترندات", en: "Trends" },
  { name: "worldNews.webp", ar: "أخبار العالم", en: "World News" },
];
const categoryImages = computed(() => categories.map(category => ({
  name: category.name,
  label: locale.value === "ar" ? category.ar : category.en,
  path: getAssetPath(`images/Category/${encodeURIComponent(category.name)}`),
})));
</script>

<style scoped>
.categories-section { padding-block: 64px; background: #fff; color: #25397C; scroll-margin-top: 120px; }
.categories-container { padding-inline: 24px; }
.categories-heading { display: flex; align-items: center; gap: 12px; margin-bottom: 10px; }
.categories-heading h2 { font-size: clamp(24px, 3vw, 32px); font-weight: 800; line-height: 1.5; margin: 0; }
.section-mark { width: 4px; height: 28px; border-radius: 3px; background: #F57E20; }
.categories-description { color: #4a5d82; font-size: 15px; line-height: 1.9; margin: 0 0 28px; }
.categories-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 20px; }
.category-card { border: 1px solid #DEE5F3; border-radius: 16px; background: #fff; overflow: hidden; }
.category-image { aspect-ratio: 16 / 9; background: #edf1fa; }
.category-image img { width: 100%; height: 100%; object-fit: cover; }
.category-card h3 { padding: 16px 20px; margin: 0; font-size: 16px; font-weight: 700; line-height: 1.6; }
@media (max-width: 767px) {
  .categories-section { padding-block: 40px; }
  .categories-container { padding-inline: 20px; }
  .categories-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; }
  .category-card h3 { padding: 12px; font-size: 14px; }
}
@media (max-width: 380px) { .categories-grid { grid-template-columns: minmax(0, 1fr); } }
</style>
