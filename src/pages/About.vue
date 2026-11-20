<template>
  <div
    class="about-page"
    :dir="locale === 'ar' ? 'rtl' : 'ltr'"
  >
    <section
      class="about-hero"
      :style="{ backgroundImage: `url('${currentBackground}')` }"
    >
      <div
        class="hero-shade"
        aria-hidden="true"
      />
      <div class="about-container container mx-auto">
        <span
          class="hero-eyebrow"
          dir="ltr"
        >RAYAN FM · 90.2</span>
        <h1>{{ t('about.heroTitle') }}</h1>
        <p>{{ t('about.heroDescription1') }}</p>
        <nav
          class="section-nav"
          :aria-label="locale === 'ar' ? 'أقسام الصفحة' : 'Page sections'"
        >
          <a href="#mechanisms">{{ t('about.mechanisms.title') }}</a>
          <a href="#goals">{{ t('about.goals.title') }}</a>
          <a href="#editorial">{{ t('about.editorialStandards.title') }}</a>
          <a href="#team">{{ t('about.meetOurTeam') }}</a>
        </nav>
      </div>
    </section>

    <section class="about-intro">
      <div class="about-container container mx-auto intro-layout">
        <div class="founding-year">
          <span
            class="year-number"
            dir="ltr"
          >2009</span>
          <span>{{ t('about.story.milestone') }}</span>
        </div>
        <p>{{ t('about.heroDescription2') }}</p>
      </div>
    </section>

    <div
      id="statistics"
      class="about-statistics"
    >
      <StatisticsSection />
    </div>

    <section
      id="mechanisms"
      class="about-section mechanisms-section"
      aria-labelledby="mechanisms-title"
    >
      <div class="about-container container mx-auto">
        <div class="section-heading">
          <span
            class="section-mark"
            aria-hidden="true"
          />
          <h2 id="mechanisms-title">
            {{ t('about.mechanisms.title') }}
          </h2>
          <p>{{ t('about.mechanisms.description') }}</p>
        </div>
        <ol class="mechanisms-grid">
          <li
            v-for="index in 5"
            :key="index"
            class="mechanism-card"
          >
            <span
              class="item-number"
              aria-hidden="true"
            >{{ String(index).padStart(2, '0') }}</span>
            <p>{{ t(`about.mechanisms.item${index}`) }}</p>
          </li>
        </ol>
      </div>
    </section>

    <section
      id="goals"
      class="about-section goals-section"
      aria-labelledby="goals-title"
    >
      <div class="about-container container mx-auto">
        <div class="section-heading">
          <span
            class="section-mark"
            aria-hidden="true"
          />
          <h2 id="goals-title">
            {{ t('about.goals.title') }}
          </h2>
        </div>
        <ul class="goals-grid">
          <li
            v-for="index in 6"
            :key="index"
            class="goal-card"
          >
            <span
              class="goal-check"
              aria-hidden="true"
            >
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="1.8"
                stroke-linecap="round"
                stroke-linejoin="round"
              ><path d="m5 12 4 4L19 6" /></svg>
            </span>
            <p>{{ t(`about.goals.item${index}`) }}</p>
          </li>
        </ul>
      </div>
    </section>

    <section
      id="editorial"
      class="about-section editorial-section"
      aria-labelledby="editorial-title"
    >
      <div class="about-container container mx-auto editorial-layout">
        <div class="section-heading">
          <span
            class="section-mark"
            aria-hidden="true"
          />
          <h2 id="editorial-title">
            {{ t('about.editorialStandards.title') }}
          </h2>
          <p>{{ t('about.editorialStandards.description') }}</p>
        </div>
        <ul class="standards-grid">
          <li
            v-for="standard in standards"
            :key="standard"
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.7"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            ><path d="m12 3 8 4v5c0 5-8 9-8 9s-8-4-8-9V7z" /><path d="m8 12 3 3 5-6" /></svg>
            <span>{{ t(`about.editorialStandards.${standard}`) }}</span>
          </li>
        </ul>
      </div>
    </section>

    <div
      id="team"
      class="about-team"
    >
      <StaffTeam />
    </div>
  </div>
</template>

<script setup lang="ts">
import StatisticsSection from "../components/about/StatisticsSection.vue";
import StaffTeam from "../components/about/StaffTeam.vue";
import { useSeo } from "../composables/useSeo";
import { useI18n } from "vue-i18n";
import { useRandomBackground } from "../composables/useRandomBackground";

const { t, locale } = useI18n();

const standards = ["accuracy", "neutrality", "credibility", "objectivity", "privacy", "transparency", "integrity", "responsibility"];

// Random background
const { currentBackground } = useRandomBackground();

// SEO with comprehensive metadata
useSeo();
</script>

<style scoped>
.about-page { color: #25397C; background: #F5F7FC; }
.about-container { padding-inline: 24px; }
.about-page [id] { scroll-margin-top: 120px; }
.about-hero { position: relative; isolation: isolate; background-color: #25397C; background-size: cover; background-position: center; color: #fff; padding-block: 64px 56px; }
.hero-shade { position: absolute; inset: 0; z-index: -1; background: linear-gradient(110deg, rgb(15 29 71 / 95%), rgb(37 57 124 / 88%), rgb(26 77 159 / 75%)); }
.hero-eyebrow { display: inline-flex; color: #ffb47b; font: 600 12px/1.5 "Inter", "Segoe UI", sans-serif; letter-spacing: 0.16em; margin-bottom: 16px; }
.about-hero h1 { margin: 0 0 20px; font-size: clamp(34px, 4.5vw, 56px); font-weight: 800; line-height: 1.4; }
.about-hero p { max-width: 82ch; margin: 0; font-size: 17px; line-height: 1.95; color: #e0e8f7; }
.section-nav { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 28px; }
.section-nav a { display: inline-flex; align-items: center; justify-content: center; min-height: 44px; padding: 8px 16px; border: 1px solid rgb(255 255 255 / 25%); border-radius: 10px; color: #fff; font-size: 13px; text-decoration: none; background: rgb(255 255 255 / 5%); transition: background 180ms ease, border-color 180ms ease; }
.section-nav a:hover { background: rgb(255 255 255 / 12%); border-color: #F57E20; }
.about-intro { padding-block: 40px; background: #fff; border-bottom: 1px solid #DEE5F3; }
.intro-layout { display: grid; grid-template-columns: minmax(0, 0.65fr) minmax(0, 2fr); gap: 40px; align-items: center; }
.founding-year { display: flex; flex-direction: column; padding-inline-end: 32px; border-inline-end: 1px solid #DEE5F3; gap: 4px; font-size: 13px; color: #4a5d82; }
.year-number { font: 750 56px/1.2 "Inter", "Segoe UI", sans-serif; color: #25397C; letter-spacing: -0.04em; }
.intro-layout p { font-size: 16px; line-height: 1.95; color: #4a5d82; margin: 0; }
.about-section { padding-block: 64px; }
.section-heading { max-width: 76ch; margin-bottom: 28px; }
.section-mark { display: block; width: 32px; height: 4px; border-radius: 3px; background: #F57E20; margin-bottom: 14px; }
.section-heading h2 { font-size: clamp(24px, 3vw, 32px); font-weight: 800; line-height: 1.5; margin: 0; }
.section-heading p { margin: 12px 0 0; color: #4a5d82; font-size: 16px; line-height: 1.9; }
.mechanisms-grid, .goals-grid, .standards-grid { list-style: none; margin: 0; padding: 0; }
.mechanisms-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 20px; }
.mechanism-card { padding: 28px; border: 1px solid #DEE5F3; border-radius: 18px; background: #fff; }
.item-number { display: inline-flex; align-items: center; justify-content: center; width: 42px; height: 42px; border-radius: 12px; background: #edf1fa; color: #25397C; font: 700 14px/1 "Inter", sans-serif; margin-bottom: 18px; }
.mechanism-card p, .goal-card p { margin: 0; font-size: 15px; line-height: 1.9; color: #4a5d82; }
.goals-section { background: #fff; }
.goals-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 20px; }
.goal-card { display: flex; align-items: flex-start; gap: 16px; padding: 24px; border: 1px solid #DEE5F3; border-radius: 16px; background: #F5F7FC; }
.goal-check { display: flex; align-items: center; justify-content: center; flex-shrink: 0; width: 36px; height: 36px; border-radius: 50%; background: #fff0e4; color: #a8480d; }
.editorial-section { background: #25397C; color: #fff; }
.editorial-layout { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.4fr); gap: 56px; align-items: center; }
.editorial-layout .section-heading { margin-bottom: 0; }
.editorial-layout .section-heading p { color: #dce5f7; }
.standards-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.standards-grid li { display: flex; align-items: center; gap: 12px; padding: 16px; border: 1px solid rgb(255 255 255 / 16%); border-radius: 12px; background: rgb(255 255 255 / 5%); font-size: 14px; font-weight: 600; }
.standards-grid svg { flex-shrink: 0; color: #ffb47b; }
/* Keep the existing statistics and staff data while unifying their presentation. */
.about-statistics :deep(section) { padding-block: 48px; background: #fff; }
.about-statistics :deep(section > .absolute) { display: none; }
.about-statistics :deep(h2) { background: none; color: #25397C; font-size: clamp(24px, 3vw, 32px); line-height: 1.5; margin-bottom: 12px; }
.about-statistics :deep(.mb-16) { margin-bottom: 28px; }
.about-statistics :deep(.text-xl) { font-size: 15px; line-height: 1.8; }
.about-statistics :deep(.stat) { padding: 28px; background: #F5F7FC; border: 1px solid #DEE5F3; border-radius: 18px; box-shadow: none; transform: none; }
.about-statistics :deep(.stat:hover) { box-shadow: none; transform: none; }
.about-statistics :deep(.stat > .flex) { display: none; }
.about-statistics :deep(.stat-value span) { background: none; color: #25397C; font-size: 40px; }
.about-statistics :deep(.stat-value span + span) { color: #a8480d; font-size: 24px; }
.about-statistics :deep(.mt-16) { margin-top: 24px; }
.about-statistics :deep(.grid > .text-center) { border-color: #DEE5F3; background: #F5F7FC; }
.about-team :deep(> div) { background: #F5F7FC; padding-block: 64px; }
.about-team :deep(h2) { font-size: clamp(24px, 3vw, 32px); line-height: 1.5; color: #25397C; margin-bottom: 16px; }
.about-team :deep(.text-center > p) { color: #4a5d82; font-size: 15px; line-height: 1.95; }
.about-team :deep(.card) { background: #fff; border: 1px solid #DEE5F3; border-radius: 18px; box-shadow: none; transform: none; }
.about-team :deep(.card:hover) { box-shadow: 0 8px 24px rgb(37 57 124 / 8%); transform: none; }
.about-team :deep(figure) { height: auto; aspect-ratio: 4 / 3; }
.about-team :deep(figure img) { transform: none; }
.about-team :deep(.card-body) { padding: 24px; }
.about-page :deep(a:focus-visible) { outline: 2px solid #F57E20; outline-offset: 4px; border-radius: 10px; }
@media (max-width: 1023px) {
  .mechanisms-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .editorial-layout { grid-template-columns: minmax(0, 1fr); gap: 28px; }
}
@media (max-width: 767px) {
  .about-container { padding-inline: 20px; }
  .about-hero { padding-block: 44px 40px; }
  .about-hero p { font-size: 15px; }
  .about-intro, .about-section { padding-block: 40px; }
  .intro-layout { grid-template-columns: minmax(0, 1fr); gap: 20px; }
  .founding-year { padding-inline-end: 0; border-inline-end: none; padding-bottom: 20px; border-bottom: 1px solid #DEE5F3; }
  .year-number { font-size: 44px; }
  .intro-layout p { font-size: 15px; }
  .goals-grid { grid-template-columns: minmax(0, 1fr); gap: 14px; }
  .about-team :deep(> div) { padding-block: 40px; }
}
@media (max-width: 480px) {
  .mechanisms-grid { grid-template-columns: minmax(0, 1fr); gap: 14px; }
  .mechanism-card, .goal-card { padding: 22px; }
  .standards-grid { gap: 10px; }
  .standards-grid li { padding: 12px; gap: 8px; font-size: 13px; }
  .section-nav { gap: 8px; }
  .section-nav a { font-size: 12px; padding-inline: 12px; }
}
@media (prefers-reduced-motion: reduce) {
  .about-page *, .about-page :deep(*) { animation: none !important; transition: none !important; }
}
</style>
