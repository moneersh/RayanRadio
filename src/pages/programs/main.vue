<template>
  <div
    class="programs-page"
    :dir="locale === 'ar' ? 'rtl' : 'ltr'"
  >
    <section
      id="programs-hero"
      class="programs-hero"
      :style="{ backgroundImage: `url('${currentBackground || '/images/background/backgroundMic.webp'}')` }"
      aria-labelledby="programs-hero-title"
    >
      <div
        class="hero-shade"
        aria-hidden="true"
      />
      <div class="programs-container container mx-auto">
        <span
          class="hero-eyebrow"
          dir="ltr"
        >RAYAN FM · 90.2</span>
        <h1 id="programs-hero-title">
          {{ t('programs.title') }}
        </h1>
        <p>{{ t('programs.subtitle') }}</p>
      </div>
    </section>

    <StationPrograms
      page-header
      has-page-hero
    />

    <PageNavigation destination="about" />
  </div>
</template>

<script setup lang="ts">
import PageNavigation from "../../components/common/PageNavigation.vue";
import { useI18n } from 'vue-i18n';
import StationPrograms from '../../features/programs/components/StationPrograms.vue';
import { useSeo } from '../../composables/useSeo';
import { useRandomBackground } from '../../composables/useRandomBackground';

const { locale, t } = useI18n({ useScope: 'global' });
const { currentBackground } = useRandomBackground();
useSeo();
</script>

<style scoped>
.programs-page { color: #25397C; background: #F5F7FC; }
.programs-container { max-width: 1280px; padding-inline: 24px; }
.programs-page [id] { scroll-margin-top: 120px; }
.programs-hero { position: relative; isolation: isolate; background-color: #25397C; background-size: cover; background-position: center; color: #fff; padding-block: 64px 56px; }
.hero-shade { position: absolute; inset: 0; z-index: -1; background: linear-gradient(110deg, rgb(15 29 71 / 95%), rgb(37 57 124 / 88%), rgb(26 77 159 / 75%)); }
.hero-eyebrow { display: inline-flex; color: #ffb47b; font: 600 12px/1.5 "Inter", "Segoe UI", sans-serif; letter-spacing: .16em; margin-bottom: 16px; }
.programs-hero h1 { margin: 0 0 20px; font-size: clamp(34px, 4.5vw, 56px); font-weight: 800; line-height: 1.4; }
.programs-hero p { max-width: 82ch; margin: 0; font-size: 17px; line-height: 1.95; color: #e0e8f7; }
.programs-page :is(a, button):focus-visible { outline: 2px solid #F57E20; outline-offset: 4px; border-radius: 12px; }
@media (max-width: 767px) {
  .programs-container { padding-inline: 20px; }
  .programs-hero { padding-block: 44px 40px; }
  .programs-hero p { font-size: 15px; }
}
</style>
