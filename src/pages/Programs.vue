<template>
  <div class="programs-page" :dir="locale === 'ar' ? 'rtl' : 'ltr'">
    <section class="programs-hero" :style="{ backgroundImage: `url('${currentBackground}')` }">
      <div class="hero-shade" aria-hidden="true" />
      <div class="programs-container container mx-auto">
        <span class="hero-eyebrow" dir="ltr">RAYAN FM · 90.2</span>
        <h1>{{ t('programs.title') }}</h1>
        <p>{{ t('programs.subtitle') }}</p>
        <div class="hero-actions">
          <a href="#programs" class="programs-button button-orange">{{ t('programs.viewAll') }}</a>
          <button type="button" class="programs-button button-glass" @click="playLive">
            <svg width="19" height="19" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z" /></svg>
            {{ t('hero.listenLive') }}
          </button>
        </div>
      </div>
    </section>

    <CategoryGrid />

    <section id="programs" class="programs-section" aria-labelledby="programs-title">
      <div class="programs-container container mx-auto">
        <div class="section-heading">
          <span class="section-mark" aria-hidden="true" />
          <h2 id="programs-title">{{ t('programs.title') }}</h2>
        </div>
        <div v-if="programsStore.loading" class="programs-message" role="status">{{ t('common.loading') }}</div>
        <div v-else-if="programsStore.error" class="programs-message" role="alert">
          <p>{{ t('common.error') }}</p>
          <button type="button" class="programs-button button-blue" @click="programsStore.fetchPrograms()">{{ locale === 'ar' ? 'إعادة المحاولة' : 'Try Again' }}</button>
        </div>
        <div v-else-if="!featuredPrograms.length" class="programs-message">{{ t('programs.comingSoon') }}</div>
        <div v-else class="programs-grid">
          <ProgramCard v-for="program in featuredPrograms" :key="program.id" :program="program" />
        </div>
      </div>
    </section>

    <section class="programs-cta">
      <div class="programs-container container mx-auto">
        <div class="listen-panel">
          <div>
            <span class="cta-frequency" dir="ltr">FM 90.2</span>
            <h2>{{ t('hero.listenLive') }}</h2>
            <p>{{ locale === 'ar' ? 'انضم إلينا واستمع إلى أفضل البرامج مباشرة من إذاعة الريان' : 'Join us and listen to the best programs live from Rayan Radio' }}</p>
          </div>
          <div class="listen-actions">
            <button type="button" class="programs-button button-orange" @click="playLive">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z" /></svg>
              {{ t('player.liveStream') }}
            </button>
            <span class="app-coming-soon">{{ locale === 'ar' ? 'تطبيق الريان — قريباً' : 'Rayan App — Coming Soon' }}</span>
          </div>
        </div>
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted } from "vue";
import { useI18n } from "vue-i18n";
import ProgramCard from "../components/cards/ProgramCard.vue";
import CategoryGrid from "../components/category/CategoryGrid.vue";
import { useProgramsStore } from "../store/useProgramsStore";
import { usePlayerStore } from "../store/usePlayerStore";
import { useSeo } from "../composables/useSeo";
import { useRandomBackground } from "../composables/useRandomBackground";

const { locale, t } = useI18n();

const programsStore = useProgramsStore();
const playerStore = usePlayerStore();

// Random background
const { currentBackground } = useRandomBackground();

const featuredPrograms = computed(() => programsStore.featuredPrograms);

const playLive = async () => {
  try {
    // Start live stream and show player
    await playerStore.playLiveStream();
    // Note: Player will show automatically via the watcher in App.vue
  } catch {
    // Silently handle error - player will handle user feedback
  }
};

// SEO with comprehensive metadata
useSeo({
  title: t("pages.programs.metaTitle"),
  description: t("pages.programs.metaDescription"),
  keywords: t("pages.programs.keywords").split(", "),
  ogTitle: t("pages.programs.ogTitle"),
  ogDescription: t("pages.programs.ogDescription"),
  type: "website",
  breadcrumbs: [
    { name: t("nav.home"), url: "/" },
    { name: t("nav.programs"), url: "/programs" },
  ],
});

onMounted(() => {
  programsStore.fetchPrograms();
});
</script>

<style scoped>
.programs-page { color: #25397C; background: #F5F7FC; }
.programs-container { padding-inline: 24px; }
.programs-page [id] { scroll-margin-top: 120px; }
.programs-hero { position: relative; isolation: isolate; padding-block: 64px; background-size: cover; background-position: center; background-color: #25397C; color: #fff; }
.hero-shade { position: absolute; inset: 0; z-index: -1; background: linear-gradient(110deg, rgb(15 29 71 / 95%), rgb(37 57 124 / 87%), rgb(26 77 159 / 72%)); }
.hero-eyebrow { display: inline-flex; font: 600 12px/1.5 "Inter", sans-serif; letter-spacing: 0.16em; color: #ffb47b; margin-bottom: 16px; }
.programs-hero h1 { font-size: clamp(36px, 4.5vw, 56px); font-weight: 800; line-height: 1.4; margin: 0 0 14px; }
.programs-hero p { font-size: 18px; line-height: 1.9; color: #e0e8f7; margin: 0; max-width: 68ch; }
.hero-actions { display: flex; flex-wrap: wrap; gap: 12px; margin-top: 26px; }
.programs-button { display: inline-flex; align-items: center; justify-content: center; gap: 10px; min-height: 48px; padding: 12px 22px; border: 1px solid transparent; border-radius: 12px; font-size: 14px; font-weight: 700; text-decoration: none; cursor: pointer; transition: background 180ms ease, border-color 180ms ease; }
.button-orange { background: #F57E20; color: #172656; }
.button-orange:hover { background: #ffa356; }
.button-glass { background: rgb(255 255 255 / 5%); border-color: rgb(255 255 255 / 30%); color: #fff; }
.button-glass:hover { background: rgb(255 255 255 / 12%); border-color: #fff; }
.button-blue { background: #25397C; color: #fff; }
.button-blue:hover { background: #1A4D9F; }
.programs-section { padding-block: 64px; }
.section-heading { display: flex; align-items: center; gap: 12px; margin-bottom: 28px; }
.section-mark { width: 4px; height: 28px; border-radius: 3px; background: #F57E20; }
.section-heading h2 { font-size: clamp(24px, 3vw, 32px); font-weight: 800; line-height: 1.5; margin: 0; }
.programs-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 24px; }
.programs-message { display: grid; justify-items: center; gap: 16px; border: 1px solid #DEE5F3; border-radius: 18px; padding: 48px 24px; background: #fff; color: #4a5d82; text-align: center; }
.programs-cta { padding-bottom: 64px; }
.listen-panel { display: flex; align-items: center; justify-content: space-between; gap: 36px; padding: 40px; border-radius: 24px; background: linear-gradient(115deg, #25397C, #1A4D9F); color: #fff; }
.cta-frequency { display: inline-flex; font: 600 11px/1.5 "Inter", sans-serif; letter-spacing: 0.14em; color: #ffb47b; margin-bottom: 10px; }
.listen-panel h2 { font-size: 28px; font-weight: 800; line-height: 1.5; margin: 0 0 8px; }
.listen-panel p { max-width: 62ch; font-size: 15px; line-height: 1.9; color: #dce5f7; margin: 0; }
.listen-actions { display: flex; flex-direction: column; align-items: center; gap: 12px; flex-shrink: 0; }
.app-coming-soon { font-size: 12px; color: #dce5f7; }
.programs-page :is(a, button):focus-visible { outline: 2px solid #F57E20; outline-offset: 4px; border-radius: 12px; }
@media (max-width: 1023px) { .programs-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 767px) {
  .programs-container { padding-inline: 20px; }
  .programs-hero { padding-block: 44px; }
  .programs-hero p { font-size: 16px; }
  .programs-section { padding-block: 40px; }
  .programs-cta { padding-bottom: 40px; }
  .listen-panel { flex-direction: column; align-items: flex-start; gap: 24px; padding: 28px; border-radius: 18px; }
  .listen-actions { align-items: flex-start; }
}
@media (max-width: 560px) { .programs-grid { grid-template-columns: minmax(0, 1fr); gap: 20px; } }
@media (prefers-reduced-motion: reduce) { .programs-page * { transition: none !important; } }
</style>
