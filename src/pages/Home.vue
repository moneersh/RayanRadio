<template>
  <div
    class="home-page"
    :dir="locale === 'ar' ? 'rtl' : 'ltr'"
  >
    <section
      class="home-hero"
      :style="{ backgroundImage: `url('${currentBackground}')` }"
    >
      <div
        class="hero-shade"
        aria-hidden="true"
      />
      <div class="home-container container mx-auto hero-layout">
        <div class="hero-copy">
          <span class="hero-eyebrow"><span aria-hidden="true" />{{ t('hero.welcome') }}</span>
          <h1>{{ t('hero.title') }}</h1>
          <p class="hero-subtitle">
            {{ t('hero.subtitle') }}
          </p>
          <p class="hero-description">
            {{ t('hero.description') }}
          </p>
          <div class="hero-actions">
            <button
              type="button"
              class="home-button button-orange"
              :aria-pressed="radioActive"
              @click="handlePlayStream"
            >
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="currentColor"
                aria-hidden="true"
              ><path :d="radioIcon" /></svg>
              {{ radioActionLabel }}
            </button>
            <router-link
              :to="localizedPath('/programs', locale)"
              class="home-button button-glass"
            >
              {{ t('hero.explorePrograms') }}
            </router-link>
            <SmartShare
              id="home"
              class="home-share"
              type="page"
              :title="t('share.homeTitle')"
              :description="t('share.homeDescription')"
              :image="SITE_PREVIEW_IMAGE"
              :url="`${SITE_URL}${localizedPath('/', locale)}`"
            />
          </div>
        </div>
        <div
          class="hero-dial"
          aria-hidden="true"
          dir="ltr"
        >
          <span class="dial-label">RAYAN FM</span>
          <span class="dial-frequency">90.2<span>FM</span></span>
          <svg
            class="dial-wave"
            viewBox="0 0 320 80"
            fill="none"
            stroke="currentColor"
            stroke-width="4"
            stroke-linecap="round"
          >
            <path d="M4 36v8m12-14v20m12-25v30m12-19v8m12-30v52m12-39v26m12-47v68m12-46v24m12-18v12m12-29v46m12-36v26m12-51v76m12-49v22m12-35v48m12-34v20m12-14v8m12-25v42m12-54v66m12-45v24m12-32v40m12-29v18m12-12v6m12-24v42m12-29v18m12-23v28m12-18v8" />
          </svg>
          <div class="dial-scale">
            <span>88</span><span>90</span><span class="dial-marker">90.2</span><span>94</span><span>98</span><span>108</span>
          </div>
        </div>
      </div>
    </section>

    <NewsFeature />

    <section
      class="home-listen"
      aria-labelledby="home-listen-title"
    >
      <div class="home-container container mx-auto">
        <div class="section-heading">
          <span
            class="section-mark"
            aria-hidden="true"
          />
          <h2 id="home-listen-title">
            {{ t('hero.listenLive') }}
          </h2>
        </div>
        <div class="home-platforms">
          <BroadcastingPlatforms @play-stream="handlePlayStream" />
        </div>
      </div>
    </section>

    <section
      class="home-story"
      aria-labelledby="home-story-title"
    >
      <div class="home-container container mx-auto">
        <div class="story-heading">
          <div class="section-heading">
            <span
              class="section-mark"
              aria-hidden="true"
            />
            <h2 id="home-story-title">
              {{ t('footer.about') }}
            </h2>
          </div>
          <router-link
            :to="localizedPath('/about', locale)"
            class="story-link"
          >
            {{ t('hero.learnMore') }}
            <svg
              class="direction-arrow"
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.7"
              aria-hidden="true"
            ><path d="M4 12h16m-6-6 6 6-6 6" /></svg>
          </router-link>
        </div>
        <div class="story-grid">
          <article class="story-card">
            <div
              class="story-icon"
              aria-hidden="true"
            >
              <svg
                width="25"
                height="25"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="1.6"
                stroke-linecap="round"
              ><rect
                x="8"
                y="2"
                width="8"
                height="13"
                rx="4"
              /><path d="M5 10v1a7 7 0 0 0 14 0v-1m-7 8v4m-4 0h8" /></svg>
            </div>
            <h3>{{ locale === 'ar' ? 'عن الإذاعة' : 'About the Radio' }}</h3>
            <p>{{ t('hero.aboutText') }}</p>
          </article>
          <article class="story-card mission-card">
            <div
              class="story-icon"
              aria-hidden="true"
            >
              <svg
                width="25"
                height="25"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="1.6"
                stroke-linecap="round"
              ><circle
                cx="12"
                cy="12"
                r="9"
              /><circle
                cx="12"
                cy="12"
                r="5"
              /><circle
                cx="12"
                cy="12"
                r="1"
              /></svg>
            </div>
            <h3>{{ locale === 'ar' ? 'رسالتنا' : 'Our Mission' }}</h3>
            <p>{{ t('hero.missionText') }}</p>
          </article>
        </div>
        <div class="story-actions">
          <router-link
            :to="localizedPath('/programs', locale)"
            class="home-button button-blue"
          >
            {{ t('programs.viewAll') }}
            <svg
              class="direction-arrow"
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.7"
              aria-hidden="true"
            ><path d="M4 12h16m-6-6 6 6-6 6" /></svg>
          </router-link>
        </div>
      </div>
    </section>
    <StationPrograms />
    <ListenerVoices />
  </div>
</template>

<script setup lang="ts">
import { localizedPath, SITE_PREVIEW_IMAGE, SITE_URL } from "../seo/site";
import { useRadioToggle } from "../composables/useRadioToggle";
import { useSeo } from "../composables/useSeo";
import { useRandomBackground } from "../composables/useRandomBackground";
import BroadcastingPlatforms from "../components/contact/BroadcastingPlatforms.vue";
import StationPrograms from "../components/programs/StationPrograms.vue";
import ListenerVoices from "../components/home/ListenerVoices.vue";
import NewsFeature from "../components/home/NewsFeature.vue";
import SmartShare from "../components/sharing/SmartShare.vue";
import { useI18n } from "vue-i18n";

const { t, locale } = useI18n();
const { radioActive, radioActionLabel, radioIcon, toggleRadioPlayback } = useRadioToggle(() => t('hero.listenLive'));

// Random background
const { currentBackground } = useRandomBackground();

// SEO with comprehensive metadata
useSeo();

// Handle stream play action from BroadcastingPlatforms component
const handlePlayStream = async () => {
  try {
    await toggleRadioPlayback();
  } catch {
    // Handle error silently or show user-friendly message
    // Could implement toast notification or error state here
  }
};
</script>

<style scoped>
.home-page { color: #25397C; background: #F5F7FC; }
.home-container { padding-inline: 24px; }
.home-hero {
  position: relative;
  background-size: cover;
  background-position: center;
  background-color: #25397C;
  color: #fff;
  isolation: isolate;
}
.hero-shade {
  position: absolute;
  inset: 0;
  z-index: -1;
  background: linear-gradient(100deg, rgb(15 29 71 / 95%), rgb(37 57 124 / 80%) 58%, rgb(26 77 159 / 62%));
}
[dir="rtl"] .hero-shade { background: linear-gradient(260deg, rgb(15 29 71 / 95%), rgb(37 57 124 / 80%) 58%, rgb(26 77 159 / 62%)); }
.hero-layout {
  display: grid;
  grid-template-columns: minmax(0, 1.5fr) minmax(0, 1fr);
  align-items: center;
  gap: clamp(32px, 6vw, 96px);
  padding-block: clamp(64px, 7vw, 112px);
  min-height: 540px;
}
.hero-copy { max-width: 680px; }
.hero-eyebrow { display: inline-flex; align-items: center; gap: 10px; color: #eef2fc; font-size: 13px; font-weight: 600; margin-bottom: 20px; }
.hero-eyebrow > span { width: 24px; height: 3px; border-radius: 2px; background: #F57E20; }
.hero-copy h1 { margin: 0; font-size: clamp(40px, 5vw, 68px); font-weight: 800; line-height: 1.35; letter-spacing: -0.03em; }
[dir="rtl"] .hero-copy h1 { letter-spacing: 0; }
.hero-subtitle { color: #ffb47b; font-size: clamp(19px, 2.2vw, 27px); font-weight: 600; line-height: 1.6; margin: 12px 0 16px; }
.hero-description { max-width: 54ch; color: #e0e8f7; font-size: 16px; line-height: 1.9; margin: 0; }
.hero-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; margin-top: 30px; }
.hero-actions :deep(.smart-share-trigger) { color: #fff; border-color: rgb(255 255 255 / 35%); background: rgb(255 255 255 / 5%); }
.hero-actions :deep(.smart-share-trigger:hover) { color: #fff; border-color: #fff; background: rgb(255 255 255 / 12%); }
.home-button { display: inline-flex; align-items: center; justify-content: center; gap: 10px; min-height: 48px; padding: 12px 22px; border: 1px solid transparent; border-radius: 12px; font-size: 14px; font-weight: 700; text-decoration: none; cursor: pointer; transition: background 180ms ease, border-color 180ms ease, box-shadow 180ms ease; }
.button-orange { color: #172656; background: #F57E20; box-shadow: 0 4px 16px rgb(0 0 0 / 10%); }
.button-orange:hover { background: #ffa356; }
.button-glass { color: #fff; border-color: rgb(255 255 255 / 35%); background: rgb(255 255 255 / 5%); }
.button-glass:hover { background: rgb(255 255 255 / 12%); border-color: #fff; }
.hero-dial { padding: 32px; border: 1px solid rgb(255 255 255 / 22%); border-radius: 24px; background: linear-gradient(145deg, rgb(255 255 255 / 11%), rgb(255 255 255 / 3%)); box-shadow: 0 16px 40px rgb(0 0 0 / 10%); backdrop-filter: blur(12px); font-family: "Inter", "Segoe UI", sans-serif; }
.dial-label { display: block; font-size: 11px; font-weight: 600; letter-spacing: 0.22em; color: #dce5f7; }
.dial-frequency { display: flex; align-items: baseline; gap: 10px; font-size: clamp(52px, 6vw, 84px); font-weight: 700; line-height: 1.4; letter-spacing: -0.06em; }
.dial-frequency > span { font-size: 18px; letter-spacing: 0; color: #ffb47b; }
.dial-wave { width: 100%; height: 72px; margin-block: 8px 24px; color: #F57E20; opacity: 0.9; }
.dial-scale { display: flex; justify-content: space-between; gap: 8px; border-top: 1px solid rgb(255 255 255 / 25%); padding-top: 12px; font-size: 10px; color: #dce5f7; }
.dial-marker { color: #ffb47b; font-weight: 700; }
.home-listen { padding-block: 64px; background: #fff; }
.section-heading { display: flex; align-items: center; gap: 12px; margin-bottom: 28px; }
.section-heading h2 { font-size: clamp(24px, 3vw, 32px); font-weight: 800; line-height: 1.5; margin: 0; }
.section-mark { width: 4px; height: 28px; background: #F57E20; border-radius: 3px; flex-shrink: 0; }
.home-platforms :deep(section) { padding: 0; background: transparent; }
.home-platforms :deep(section > .container) { padding: 0; max-width: none; }
.home-platforms :deep(.grid) { max-width: none; gap: 20px; }
.home-platforms :deep(.card) { background: #F5F7FC; border: 1px solid #DEE5F3; border-radius: 18px; box-shadow: none; transition: border-color 180ms ease, box-shadow 180ms ease; }
.home-platforms :deep(.card:hover) { transform: none; border-color: #bac9e5; box-shadow: 0 8px 24px rgb(37 57 124 / 8%); }
.home-platforms :deep(.card-body) { padding: 28px 24px; }
.home-platforms :deep(.card-body > p) { color: #4a5d82; line-height: 1.85; }
.home-platforms :deep(.card-body > h3) { font-size: 18px; }
.home-platforms :deep(.btn) { min-height: 44px; height: auto; border-radius: 10px; border-color: #25397C; color: #25397C; background: transparent; }
.home-platforms :deep(.btn:hover) { background: #25397C; color: #fff; }
.home-story { padding-block: 64px 72px; }
.story-heading { display: flex; align-items: center; justify-content: space-between; gap: 20px; margin-bottom: 28px; }
.story-heading .section-heading { margin-bottom: 0; }
.story-link { display: inline-flex; align-items: center; gap: 10px; min-height: 44px; font-size: 14px; font-weight: 600; color: #25397C; text-decoration: none; }
.story-link:hover { text-decoration: underline; text-underline-offset: 5px; }
.story-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 24px; }
.story-card { position: relative; border: 1px solid #DEE5F3; border-radius: 20px; padding: 32px; background: #fff; }
.story-icon { display: inline-flex; align-items: center; justify-content: center; width: 48px; height: 48px; border-radius: 13px; color: #25397C; background: #edf1fa; margin-bottom: 20px; }
.mission-card .story-icon { background: #fff0e4; color: #a8480c; }
.story-card h3 { font-size: 22px; font-weight: 700; line-height: 1.5; margin: 0 0 14px; }
.story-card p { color: #4a5d82; font-size: 15px; line-height: 1.95; margin: 0; }
.story-actions { display: flex; justify-content: center; margin-top: 28px; }
.button-blue { color: #fff; background: #25397C; }
.button-blue:hover { background: #1A4D9F; }
[dir="rtl"] .direction-arrow { transform: rotate(180deg); }
.home-page :is(a, button):focus-visible { outline: 2px solid #F57E20; outline-offset: 4px; border-radius: 10px; }
@media (max-width: 1023px) {
  .hero-layout { gap: 32px; min-height: 480px; }
  .hero-dial { padding: 24px; }
  .dial-frequency { font-size: 60px; }
}
@media (max-width: 767px) {
  .home-container { padding-inline: 20px; }
  .hero-layout { grid-template-columns: minmax(0, 1fr); padding-block: 48px 56px; min-height: auto; }
  .hero-dial { display: none; }
  .hero-copy h1 { font-size: clamp(38px, 8vw, 54px); }
  .hero-description { font-size: 15px; }
  .home-listen, .home-story { padding-block: 40px; }
  .story-grid { grid-template-columns: minmax(0, 1fr); gap: 16px; }
  .story-card { padding: 24px; }
  .story-heading { align-items: flex-start; flex-wrap: wrap; gap: 8px; margin-bottom: 20px; }
  .section-heading { margin-bottom: 20px; }
}
@media (max-width: 380px) {
  .hero-actions { flex-direction: column; }
  .hero-actions .home-button { width: 100%; }
}
@media (prefers-reduced-motion: reduce) {
  .home-page *, .home-platforms :deep(*) { transition: none !important; }
}
</style>
