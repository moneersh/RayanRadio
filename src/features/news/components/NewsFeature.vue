<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { useLink } from 'vue-router';

const { locale } = useI18n({ useScope: 'global' });
const isArabic = computed(() => locale.value === 'ar');
const archiveHref = computed(() => isArabic.value ? '/news/' : '/news/?lang=en');
const { href: newsHref, navigate: openNews } = useLink({ to: archiveHref });
const copy = computed(() => isArabic.value ? {
  eyebrow: 'أخبار الريّان',
  title: 'من قلب الإذاعة، إلى قلب المجتمع',
  description: 'أخبار الإذاعة وإعلاناتها، وجديد برامجنا ومبادراتنا المجتمعية. حكايات وتفاصيل تقرّبنا منكم، في مكان واحد.',
  topics: ['أخبار الإذاعة', 'برامج ولقاءات', 'من مجتمعنا'],
  action: 'تصفّح جميع الأخبار',
  imageLabel: 'تصفّح أخبار إذاعة الريّان',
  imageCaption: 'صوت قريب من الناس',
} : {
  eyebrow: 'Rayan FM News',
  title: 'From our studio to your community',
  description: 'Station announcements, programme updates and community stories. Stay close to the people and conversations behind Rayan FM.',
  topics: ['Station news', 'Programmes & interviews', 'Our community'],
  action: 'Explore all news',
  imageLabel: 'Explore Rayan FM news',
  imageCaption: 'A voice close to the community',
});
</script>

<template>
  <section
    class="home-news-feature"
    :dir="isArabic ? 'rtl' : 'ltr'"
    aria-labelledby="home-news-title"
  >
    <div class="home-news-container container mx-auto">
      <div class="home-news-card">
        <a
          :href="newsHref"
          class="home-news-image-link"
          :aria-label="copy.imageLabel"
          @click="openNews"
        >
          <img
            class="home-news-image"
            src="/assets/images/Sunset-Studio-Scene.webp"
            alt=""
            width="1670"
            height="941"
            loading="lazy"
            decoding="async"
          >
          <span
            class="home-news-station"
            dir="ltr"
            aria-hidden="true"
          ><span />RAYAN FM · 90.2</span>
          <span
            class="home-news-image-caption"
            aria-hidden="true"
          >{{ copy.imageCaption }}</span>
        </a>
        <div class="home-news-copy">
          <p class="home-news-eyebrow">
            {{ copy.eyebrow }}
          </p>
          <h2 id="home-news-title">
            {{ copy.title }}
          </h2>
          <p class="home-news-description">
            {{ copy.description }}
          </p>
          <ul class="home-news-topics">
            <li
              v-for="topic in copy.topics"
              :key="topic"
            >
              {{ topic }}
            </li>
          </ul>
          <a
            :href="newsHref"
            class="home-news-cta"
            @click="openNews"
          >
            {{ copy.action }}
            <svg
              class="home-news-arrow"
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.8"
              aria-hidden="true"
            ><path d="M4 12h16m-6-6 6 6-6 6" /></svg>
          </a>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.home-news-feature { padding-block: 64px; color: #25397c; background: #f5f7fc; }
.home-news-container { padding-inline: 24px; }
.home-news-card { display: grid; grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr); overflow: hidden; border: 1px solid #dce4f2; border-radius: 24px; background: #fff; box-shadow: 0 14px 40px rgb(37 57 124 / 6%); }
.home-news-image-link { position: relative; display: block; min-width: 0; min-height: 360px; overflow: hidden; isolation: isolate; background: #172656; text-decoration: none; }
.home-news-image-link::after { position: absolute; z-index: -1; inset: 50% 0 0; content: ""; background: linear-gradient(transparent, rgb(10 20 48 / 85%)); }
.home-news-image { position: absolute; z-index: -2; inset: 0; width: 100%; height: 100%; object-fit: cover; object-position: center; }
.home-news-station { position: absolute; inset-block-start: 22px; inset-inline-start: 22px; display: inline-flex; align-items: center; gap: 8px; padding: 8px 12px; border: 1px solid rgb(255 255 255 / 28%); border-radius: 8px; color: #fff; background: rgb(18 32 70 / 80%); font: 700 11px/1.5 "Inter", "Segoe UI", Arial, sans-serif; letter-spacing: .1em; }
.home-news-station > span { width: 6px; height: 6px; flex-shrink: 0; border-radius: 50%; background: #f57e20; }
.home-news-image-caption { position: absolute; inset-inline: 26px; inset-block-end: 22px; color: #fff; font-size: 15px; font-weight: 650; line-height: 1.7; }
.home-news-copy { display: flex; align-items: flex-start; flex-direction: column; padding: clamp(28px, 4vw, 48px); }
.home-news-eyebrow { display: inline-flex; align-items: center; gap: 10px; margin: 0 0 14px; color: #a8480c; font-size: 13px; font-weight: 700; }
.home-news-eyebrow::before { width: 24px; height: 3px; flex-shrink: 0; border-radius: 3px; background: #f57e20; content: ""; }
.home-news-copy h2 { margin: 0; font-size: clamp(26px, 3vw, 36px); font-weight: 800; line-height: 1.5; letter-spacing: -.025em; }
[dir="rtl"] .home-news-copy h2 { letter-spacing: 0; }
.home-news-description { margin: 16px 0 0; color: #526485; font-size: 15px; line-height: 1.95; }
.home-news-topics { display: flex; flex-wrap: wrap; gap: 8px; list-style: none; margin: 22px 0 24px; padding: 0; }
.home-news-topics li { padding: 5px 10px; border-radius: 6px; background: #f0f4fb; color: #516384; font-size: 11px; font-weight: 600; line-height: 1.7; }
.home-news-cta { display: inline-flex; align-items: center; justify-content: center; gap: 12px; min-height: 48px; margin-block-start: auto; padding: 12px 20px; border: 1px solid #25397c; border-radius: 10px; color: #fff; background: #25397c; font-size: 14px; font-weight: 700; line-height: 1.6; text-decoration: none; transition: background 160ms ease; }
.home-news-cta:hover { border-color: #1a4d9f; background: #1a4d9f; }
.home-news-feature a:focus-visible { outline: 3px solid #f57e20; outline-offset: 4px; }
.home-news-image-link:focus-visible { outline-offset: -5px; }
[dir="rtl"] .home-news-arrow { transform: rotate(180deg); }
@media (max-width: 900px) {
  .home-news-card { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); }
  .home-news-copy { padding: 28px; }
  .home-news-copy h2 { font-size: 27px; }
}
@media (max-width: 767px) {
  .home-news-feature { padding-block: 40px; }
  .home-news-container { padding-inline: 20px; }
  .home-news-card { grid-template-columns: minmax(0, 1fr); border-radius: 18px; }
  .home-news-image-link { min-height: 0; aspect-ratio: 16 / 9; }
  .home-news-copy { padding: 26px 24px 30px; }
  .home-news-image-caption { inset-inline: 20px; inset-block-end: 16px; font-size: 13px; }
  .home-news-station { inset-block-start: 16px; inset-inline-start: 16px; font-size: 10px; }
}
@media (max-width: 380px) {
  .home-news-copy { padding-inline: 20px; }
  .home-news-copy h2 { font-size: 25px; }
  .home-news-cta { width: 100%; }
}
@media (prefers-reduced-motion: reduce) {
  .home-news-cta { transition: none; }
}
</style>
