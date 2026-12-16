<template>
  <section
    class="not-found-page"
    :dir="locale === 'ar' ? 'rtl' : 'ltr'"
    aria-labelledby="not-found-title"
  >
    <div class="not-found-layout">
      <div
        class="error-visual"
        aria-hidden="true"
        dir="ltr"
      >
        <span class="error-frequency">RAYAN FM · 90.2</span>
        <div class="error-code">
          <span>4</span><span class="error-zero">0</span><span>4</span>
        </div>
        <svg
          class="error-wave"
          viewBox="0 0 280 48"
          fill="none"
          stroke="currentColor"
          stroke-width="3"
          stroke-linecap="round"
        >
          <path d="M4 24h34m8-5v10m10-15v20m10-10v0m10-21v42m10-33v24m10-18v12m10-25v38m10-29v20m10-13v6m10-23v40m10-30v20m10-14v8m10-23v38m10-29v20m10-14v8m10-17v26m10-18v10m10-5h44" />
        </svg>
      </div>
      <div class="error-content">
        <span
          class="error-label"
          dir="ltr"
        >404</span>
        <h1 id="not-found-title">
          {{ t('404.title') }}
        </h1>
        <p class="error-description">
          {{ t('404.description') }}
        </p>
        <div class="error-actions">
          <router-link
            :to="localizedPath('/', locale)"
            class="home-button"
          >
            <svg
              width="19"
              height="19"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.7"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            ><path d="m3 10 9-7 9 7M5 9v12h5v-7h4v7h5V9" /></svg>
            {{ t('404.goHome') }}
          </router-link>
          <button
            type="button"
            class="back-button"
            @click="goBack"
          >
            {{ t('404.goBack') }}
          </button>
        </div>
        <nav
          class="helpful-links"
          :aria-label="t('footer.quickLinks')"
        >
          <router-link :to="localizedPath('/programs', locale)">
            {{ t('nav.programs') }}
          </router-link>
          <router-link :to="localizedPath('/about', locale)">
            {{ t('nav.about') }}
          </router-link>
          <router-link :to="localizedPath('/contact', locale)">
            {{ t('nav.contact') }}
          </router-link>
        </nav>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { localizedPath } from "../../seo/site";
import { useRouter } from "vue-router";
import { useI18n } from "vue-i18n";
import { useSeo } from "../../composables/useSeo";

const router = useRouter();
const { t, locale } = useI18n();
useSeo();

const goBack = () => {
  if (window.history.length > 1) router.go(-1);
  else router.push(localizedPath("/", locale.value));
};
</script>

<style scoped>
.not-found-page {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: calc(100svh - 176px);
  padding: 64px 24px;
  background: #F5F7FC;
  color: #25397C;
}
.not-found-layout { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.15fr); align-items: center; gap: clamp(32px, 6vw, 80px); width: 100%; max-width: 1060px; }
.error-visual { padding: 40px 28px; border: 1px solid #DEE5F3; border-radius: 24px; background: #fff; text-align: center; }
.error-frequency { display: inline-flex; color: #4a5d82; font: 600 11px/1.5 "Inter", "Segoe UI", sans-serif; letter-spacing: 0.16em; }
.error-code { display: flex; align-items: center; justify-content: center; gap: 3px; margin: 12px 0 0; font: 800 clamp(88px, 11vw, 148px)/1.3 "Inter", "Segoe UI", sans-serif; letter-spacing: -0.06em; }
.error-zero { color: #F57E20; }
.error-wave { width: 100%; max-width: 280px; height: 48px; margin-top: 4px; color: #1A4D9F; }
.error-label { display: inline-flex; align-items: center; justify-content: center; padding: 5px 10px; margin-bottom: 16px; border-radius: 7px; background: #fff0e4; color: #a8480d; font: 700 12px/1.5 "Inter", sans-serif; letter-spacing: 0.08em; }
.error-content h1 { margin: 0 0 16px; font-size: clamp(28px, 3.5vw, 42px); font-weight: 800; line-height: 1.5; }
.error-description { margin: 0; max-width: 46ch; font-size: 16px; line-height: 1.9; color: #4a5d82; }
.error-actions { display: flex; flex-wrap: wrap; gap: 12px; margin-top: 28px; }
.home-button, .back-button { display: inline-flex; align-items: center; justify-content: center; gap: 10px; min-height: 48px; padding: 12px 20px; border: 1px solid transparent; border-radius: 12px; font-size: 14px; font-weight: 700; text-decoration: none; cursor: pointer; transition: background 180ms ease, border-color 180ms ease; }
.home-button { background: #25397C; color: #fff; }
.home-button:hover { background: #1A4D9F; }
.back-button { background: #fff; border-color: #c5cfe1; color: #25397C; }
.back-button:hover { background: #edf1fa; border-color: #25397C; }
.helpful-links { display: flex; flex-wrap: wrap; column-gap: 24px; margin-top: 24px; padding-top: 16px; border-top: 1px solid #DEE5F3; }
.helpful-links a { display: inline-flex; align-items: center; min-height: 44px; color: #4a5d82; font-size: 13px; font-weight: 600; text-decoration: none; }
.helpful-links a:hover { color: #25397C; text-decoration: underline; text-underline-offset: 5px; }
.not-found-page :is(a, button):focus-visible { outline: 2px solid #F57E20; outline-offset: 4px; border-radius: 10px; }
@media (max-width: 767px) {
  .not-found-page { padding: 40px 20px; }
  .not-found-layout { grid-template-columns: minmax(0, 1fr); gap: 28px; max-width: 520px; }
  .error-visual { padding: 20px; border-radius: 18px; }
  .error-code { font-size: 94px; margin: 4px 0 0; }
  .error-wave { height: 36px; }
  .error-description { font-size: 15px; }
}
@media (prefers-reduced-motion: reduce) { .not-found-page * { transition: none !important; } }
</style>
