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

    <ChairmanMessage />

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
        <ul
          class="mechanisms-grid"
          role="list"
        >
          <li
            v-for="mechanism in mechanisms"
            :key="mechanism.key"
            class="mechanism-card"
          >
            <span
              class="mb-5 inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-rayan-blue/10 to-rayan-orange/10 text-rayan-blue ring-1 ring-inset ring-rayan-blue/10"
              aria-hidden="true"
            >
              <svg
                class="h-7 w-7"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="1.7"
                stroke-linecap="round"
                stroke-linejoin="round"
                focusable="false"
              >
                <path
                  v-for="path in mechanism.paths"
                  :key="path"
                  :d="path"
                />
              </svg>
            </span>
            <p>{{ t(`about.mechanisms.${mechanism.key}`) }}</p>
          </li>
        </ul>
      </div>
    </section>

    <section
      id="goals"
      class="about-section goals-section"
      aria-labelledby="goals-title"
    >
      <div class="about-container container mx-auto">
        <div class="goals-heading">
          <div class="section-heading">
            <span
              class="section-mark"
              aria-hidden="true"
            />
            <h2 id="goals-title">
              {{ t('about.goals.title') }}
            </h2>
          </div>
          <div class="w-28 shrink-0 sm:w-48">
            <GoalsIllustration />
          </div>
        </div>
        <ul
          class="goals-grid"
          role="list"
        >
          <li
            v-for="goal in goals"
            :key="goal.key"
            class="goal-card"
          >
            <span
              class="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-rayan-blue/10 to-rayan-orange/10 text-rayan-blue ring-1 ring-inset ring-rayan-blue/10 sm:h-14 sm:w-14"
              aria-hidden="true"
            >
              <svg
                class="h-6 w-6 sm:h-7 sm:w-7"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="1.7"
                stroke-linecap="round"
                stroke-linejoin="round"
                focusable="false"
              >
                <path
                  v-for="path in goal.paths"
                  :key="path"
                  :d="path"
                />
              </svg>
            </span>
            <p>{{ t(`about.goals.${goal.key}`) }}</p>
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
import ChairmanMessage from "../components/about/ChairmanMessage.vue";
import GoalsIllustration from "../components/about/GoalsIllustration.vue";
import StaffTeam from "../components/about/StaffTeam.vue";
import { useSeo } from "../composables/useSeo";
import { useI18n } from "vue-i18n";
import { useRandomBackground } from "../composables/useRandomBackground";

const { t, locale } = useI18n();

const mechanisms = [
  {
    key: "item1", // Professional excellence: trophy.
    paths: [
      "M8 3h8v8a4 4 0 0 1-8 0V3Z",
      "M8 5H4v2a4 4 0 0 0 4 4m8-6h4v2a4 4 0 0 1-4 4",
      "M12 15v6m-4 0h8",
    ],
  },
  {
    key: "item2", // Love and belonging: home with a heart.
    paths: [
      "m3 10 9-7 9 7M5 9v11a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9",
      "m12 17.5-3.2-3.1a2 2 0 0 1 2.8-2.8l.4.4.4-.4a2 2 0 0 1 2.8 2.8L12 17.5Z",
    ],
  },
  {
    key: "item3", // Enlightenment and reasoning: light bulb.
    paths: [
      "M9 18h6m-5 3h4",
      "M8.5 14.5a6 6 0 1 1 7 0c-.9.65-1.5 1.7-1.5 3.5h-4c0-1.8-.6-2.85-1.5-3.5Z",
    ],
  },
  {
    key: "item4", // Modern broadcasting: antenna and radio waves.
    paths: [
      "M13.5 9a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0Z",
      "m8 21 4-10.5L16 21m-6.5-4h5",
      "M8.5 5.5a5 5 0 0 0 0 7m7-7a5 5 0 0 1 0 7",
      "M5.6 2.6a9 9 0 0 0 0 12.8M18.4 2.6a9 9 0 0 1 0 12.8",
    ],
  },
  {
    key: "item5", // Respectful dialogue: overlapping speech bubbles.
    paths: [
      "M14 3H5a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h1v4l4-4h4a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2Z",
      "M19 8a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-1v3l-4-3h-3a2 2 0 0 1-2-2",
      "M7 7h5m-5 3h3",
    ],
  },
];

const goals = [
  {
    key: "item1", // Preserving Basalt Mountain heritage: mountains and sun.
    paths: [
      "m2 20 7-13 7 13H2Zm12-9 3-5 5 14h-6",
      "m6.3 12 2.7 2 2.7-2",
      "M6 4.5a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0Z",
    ],
  },
  {
    key: "item2", // Solving community service issues: wrench.
    paths: [
      "M14.5 6.5 18 10l3-3a6 6 0 0 1-7.6 7.6l-6 6a2.1 2.1 0 0 1-3-3l6-6A6 6 0 0 1 18 4l-3.5 2.5Z",
    ],
  },
  {
    key: "item3", // Dialogue and tolerance: speech bubble with a heart.
    paths: [
      "M19 3H5a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h2v4l5-4h7a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2Z",
      "m12 14-3.2-3.1a2 2 0 0 1 2.8-2.8l.4.4.4-.4a2 2 0 0 1 2.8 2.8L12 14Z",
    ],
  },
  {
    key: "item4", // Listening to concerns and aspirations: headphones.
    paths: [
      "M3 14v-2a9 9 0 0 1 18 0v2",
      "M5 12H3v8h2a2 2 0 0 0 2-2v-4a2 2 0 0 0-2-2Zm14 0h2v8h-2a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2Z",
    ],
  },
  {
    key: "item5", // Positive social and cultural change: growing plant.
    paths: [
      "M12 21v-9M5 21h14",
      "M12 15H9a6 6 0 0 1-6-6V7h3a6 6 0 0 1 6 6v2Z",
      "M12 12h3a6 6 0 0 0 6-6V3h-3a6 6 0 0 0-6 6v3Z",
    ],
  },
  {
    key: "item6", // Objective local reporting: document and magnifier.
    paths: [
      "M10 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11a2 2 0 0 1 2 2v4M7 7h7m-7 4h3m-3 4h1",
      "M20 16a4 4 0 1 1-8 0 4 4 0 0 1 8 0Zm-1 3 3 3",
    ],
  },
];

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
.about-section { padding-block: 64px; }
.section-heading { max-width: 76ch; margin-bottom: 28px; }
.section-mark { display: block; width: 32px; height: 4px; border-radius: 3px; background: #F57E20; margin-bottom: 14px; }
.section-heading h2 { font-size: clamp(24px, 3vw, 32px); font-weight: 800; line-height: 1.5; margin: 0; }
.section-heading p { margin: 12px 0 0; color: #4a5d82; font-size: 16px; line-height: 1.9; }
.mechanisms-grid, .goals-grid, .standards-grid { list-style: none; margin: 0; padding: 0; }
.mechanisms-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 20px; }
.mechanism-card { padding: 28px; border: 1px solid #DEE5F3; border-radius: 18px; background: #fff; }
.mechanism-card p, .goal-card p { margin: 0; font-size: 15px; line-height: 1.9; color: #4a5d82; }
.goals-section { background: #fff; }
.goals-heading { display: flex; align-items: center; justify-content: space-between; gap: 20px; margin-bottom: 28px; }
.goals-heading .section-heading { margin-bottom: 0; }
.goals-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 20px; }
.goal-card { display: flex; align-items: flex-start; gap: 16px; padding: 24px; border: 1px solid #DEE5F3; border-radius: 16px; background: #F5F7FC; }
.editorial-section { background: #25397C; color: #fff; }
.editorial-layout { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.4fr); gap: 56px; align-items: center; }
.editorial-layout .section-heading { margin-bottom: 0; }
.editorial-layout .section-heading p { color: #dce5f7; }
.standards-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.standards-grid li { display: flex; align-items: center; gap: 12px; padding: 16px; border: 1px solid rgb(255 255 255 / 16%); border-radius: 12px; background: rgb(255 255 255 / 5%); font-size: 14px; font-weight: 600; }
.standards-grid svg { flex-shrink: 0; color: #ffb47b; }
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
  .about-section { padding-block: 40px; }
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
