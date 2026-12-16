<template>
  <footer
    class="site-footer"
    :dir="locale === 'ar' ? 'rtl' : 'ltr'"
  >
    <div class="footer-inner container mx-auto">
      <div class="footer-grid">
        <section
          class="footer-about"
          aria-labelledby="footer-about-title"
        >
          <router-link
            :to="localizedPath('/', locale)"
            class="footer-brand"
            :aria-label="locale === 'ar' ? 'راديو الريان' : 'Rayan FM'"
          >
            <span class="footer-logo">
              <img
                v-if="!logoError"
                :src="logoUrl"
                alt="Rayan FM"
                width="46"
                height="64"
                @error="logoError = true"
              >
              <span
                v-else
                class="logo-fallback"
              >R</span>
            </span>
            <span class="brand-copy">
              <span class="brand-name">{{ locale === 'ar' ? 'راديو الريان' : 'Rayan FM' }}</span>
              <span
                class="brand-frequency"
                dir="ltr"
              ><span aria-hidden="true" />FM 90.2</span>
            </span>
          </router-link>
          <h2
            id="footer-about-title"
            class="about-title"
          >
            {{ t('footer.about') }}
          </h2>
          <p class="footer-description">
            {{ t('footer.description') }}
          </p>
        </section>

        <nav
          class="footer-navigation"
          aria-labelledby="footer-links-title"
        >
          <h2
            id="footer-links-title"
            class="footer-title"
          >
            {{ t('footer.quickLinks') }}
          </h2>
          <ul class="footer-links">
            <li>
              <router-link
                key="/news"
                :to="locale === 'ar' ? '/news/' : '/news/?lang=en'"
              >
                {{ t('nav.news') }}
              </router-link>
            </li>
            <li
              v-for="link in quickLinks"
              :key="link.path"
            >
              <router-link :to="localizedPath(link.path, locale)">
                <span>{{ t(link.key) }}</span>
                <svg
                  class="link-arrow"
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.6"
                  aria-hidden="true"
                ><path d="m9 5 7 7-7 7" /></svg>
              </router-link>
            </li>
          </ul>
        </nav>

        <section
          class="footer-social"
          aria-labelledby="footer-social-title"
        >
          <h2
            id="footer-social-title"
            class="footer-title"
          >
            {{ t('footer.followUs') }}
          </h2>
          <div class="social-links">
            <template
              v-for="social in socialItems"
              :key="social.key"
            >
              <a
                v-if="siteStore.settings.socialMedia[social.key]"
                :href="siteStore.settings.socialMedia[social.key]"
                class="social-link"
                target="_blank"
                rel="noopener noreferrer"
                :aria-label="social.name"
                :title="social.name"
              >
                <svg
                  v-if="social.key === 'instagram'"
                  width="19"
                  height="19"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.8"
                  aria-hidden="true"
                >
                  <rect
                    x="3"
                    y="3"
                    width="18"
                    height="18"
                    rx="5"
                  />
                  <circle
                    cx="12"
                    cy="12"
                    r="4"
                  />
                  <circle
                    cx="17.5"
                    cy="6.5"
                    r="1"
                    fill="currentColor"
                    stroke="none"
                  />
                </svg>
                <svg
                  v-else
                  width="19"
                  height="19"
                  viewBox="0 0 24 24"
                  fill="currentColor"
                  aria-hidden="true"
                ><path :d="social.path" /></svg>
              </a>
            </template>
          </div>
          <div
            class="frequency-card"
            dir="ltr"
            aria-label="FM 90.2"
          >
            <svg
              width="28"
              height="28"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.5"
              stroke-linecap="round"
              aria-hidden="true"
            >
              <path d="M4 10v4m4-8v12m4-15v18m4-15v12m4-8v4" />
            </svg>
            <span class="frequency-number">90.2 <span>FM</span></span>
          </div>
        </section>
      </div>

      <section
        class="footer-referral"
        aria-labelledby="footer-referral-title"
      >
        <div class="referral-heading">
          <div class="referral-copy">
            <span class="referral-label">{{ t('referrals.label') }}</span>
            <h2 id="footer-referral-title">
              {{ t('referrals.title') }}
            </h2>
            <p>{{ t('referrals.description') }}</p>
            <p class="referral-disclosure">
              {{ t('referrals.disclosure') }}
            </p>
          </div>
          <a
            :href="referralUrl"
            class="referral-cta"
            target="_blank"
            rel="sponsored noopener noreferrer"
          >{{ t('referrals.visit') }}</a>
        </div>
        <div class="referral-advert">
          <a
            :href="referralUrl"
            class="referral-banner"
            target="_blank"
            rel="sponsored noopener noreferrer"
          >
            <img
              v-if="advertPaused"
              class="referral-static-logo"
              :src="shoutstreamLogoUrl"
              :alt="t('referrals.bannerAlt')"
              width="250"
              height="80"
              loading="lazy"
              decoding="async"
            >
            <picture v-else>
              <source
                media="(prefers-reduced-motion: reduce)"
                :srcset="shoutstreamLogoUrl"
              >
              <img
                :src="shoutstreamBannerUrl"
                :alt="t('referrals.bannerAlt')"
                width="728"
                height="90"
                loading="lazy"
                decoding="async"
              >
            </picture>
          </a>
          <button
            type="button"
            class="referral-animation-toggle"
            @click="advertPaused = !advertPaused"
          >
            {{ t(advertPaused ? 'referrals.playAdvert' : 'referrals.pauseAdvert') }}
          </button>
        </div>
      </section>

      <div class="footer-bottom">
        <p>{{ locale === 'en' ? `© ${currentYear} Rayan FM — All Rights Reserved` : `© ${currentYear} إذاعة الريان — جميع الحقوق محفوظة` }}</p>
        <nav
          class="footer-legal-links"
          :aria-label="locale === 'ar' ? 'روابط تذييل الصفحة' : 'Footer links'"
        >
          <router-link :to="localizedPath('/privacy-policy', locale)">
            {{ t('privacy.title') }}
          </router-link>
          <router-link :to="localizedPath('/terms-of-service', locale)">
            {{ t('terms.title') }}
          </router-link>
          <router-link :to="localizedPath('/careers', locale)">
            {{ t('nav.careers') }}
          </router-link>
        </nav>
      </div>
    </div>
  </footer>
</template>

<script setup lang="ts">
import { localizedPath } from "../../seo/site";
import { ref } from "vue";
import { useI18n } from "vue-i18n";
import { useSiteStore } from "../../stores/useSiteStore";
import logoUrl from "../../assets/logos/logo.png";
import { getAssetPath } from "../../utils/assets";
import { SHOUTSTREAM_LINKS } from "../../features/radio/config/shoutstream";

const { t, locale } = useI18n();
const siteStore = useSiteStore();
const logoError = ref(false);
const advertPaused = ref(false);
const referralUrl = SHOUTSTREAM_LINKS.referral;
const shoutstreamBannerUrl = getAssetPath("assets/affiliates/shoutstream-banner-728x90.gif");
const shoutstreamLogoUrl = getAssetPath("assets/affiliates/shoutstream-logo.svg");
const currentYear = new Date().getFullYear();
const quickLinks = [
  { path: "/", key: "nav.home" },
  { path: "/live", key: "nav.live" },
  { path: "/about", key: "nav.about" },
  { path: "/programs#station-programs", key: "nav.programs" },
  { path: "/contact", key: "nav.contact" },
];
const socialItems = [
  {
    "key": "facebook",
    "name": "Facebook",
    "path": "M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z"
  },
  {
    "key": "instagram",
    "name": "Instagram",
    "path": "M12.017 0C5.396 0 .029 5.367.029 11.987c0 6.621 5.367 11.988 11.988 11.988s11.987-5.367 11.987-11.988C24.004 5.367 18.637.001 12.017.001zM8.449 16.988c-2.508 0-4.537-2.03-4.537-4.538s2.029-4.537 4.537-4.537 4.538 2.029 4.538 4.537-2.03 4.538-4.538 4.538zm7.424 0c-2.508 0-4.537-2.03-4.537-4.538s2.029-4.537 4.537-4.537 4.538 2.029 4.538 4.537-2.03 4.538-4.538 4.538z"
  },
  {
    "key": "youtube",
    "name": "YouTube",
    "path": "M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z"
  },
  {
    "key": "google",
    "name": "Google Profile",
    "path": "M12 10.2v3.92h6.44c-.26 1.67-1.95 4.9-6.44 4.9-3.88 0-7.05-3.21-7.05-7.17S8.12 4.68 12 4.68c2.21 0 3.69.94 4.54 1.75l3.09-2.98C17.66 1.6 15.1.5 12 .5 5.65.5.5 5.65.5 12S5.65 23.5 12 23.5c6.63 0 11.03-4.66 11.03-11.22 0-.75-.08-1.32-.18-1.88H12z"
  },
  {
    "key": "x",
    "name": "X",
    "path": "M18.901 1.153h3.68l-8.04 9.19L24 22.846h-7.406l-5.8-7.584-6.64 7.584H.47l8.6-9.835L0 1.154h7.594l5.243 6.932zM17.61 20.644h2.039L6.486 3.24H4.298z"
  },
  {
    "key": "tiktok",
    "name": "TikTok",
    "path": "M12.525.02c1.31-.02 2.61-.01 3.91-.02.08 1.53.63 3.09 1.75 4.17 1.12 1.11 2.7 1.62 4.24 1.79v4.03c-1.44-.05-2.89-.35-4.2-.97-.57-.26-1.1-.59-1.62-.93-.01 2.92.01 5.84-.02 8.75-.08 1.4-.54 2.79-1.35 3.94-1.31 1.92-3.58 3.17-5.91 3.21-1.43.08-2.86-.31-4.08-1.03-2.02-1.19-3.44-3.37-3.65-5.71-.02-.5-.03-1-.01-1.49.18-1.9 1.12-3.72 2.58-4.96 1.66-1.44 3.98-2.13 6.15-1.72.02 1.48-.04 2.96-.04 4.44-.99-.32-2.15-.23-3.02.37-.63.41-1.11 1.04-1.36 1.75-.21.51-.15 1.07-.14 1.61.24 1.64 1.82 3.02 3.5 2.87 1.11-.01 2.17-.65 2.75-1.59.19-.33.4-.67.41-1.06.1-1.79.06-3.57.07-5.36.01-4.03-.01-8.05.02-12.08z"
  },
  {
    "key": "whatsappChannel",
    "name": "WhatsApp Channel",
    "path": "M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893A11.821 11.821 0 0020.891 3.488"
  }
] as const;
</script>

<style scoped>
.site-footer {
  position: relative;
  color: #fff;
  background: linear-gradient(120deg, #25397C 25%, #1A4D9F 100%);
  padding-bottom: 40px;
}
.site-footer::before {
  content: "";
  position: absolute;
  inset: 0 0 auto;
  height: 3px;
  background: linear-gradient(90deg, #F57E20, #F06225);
}
.footer-inner { padding: 52px 24px 0; }
.footer-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.7fr) minmax(0, 0.85fr) minmax(0, 1fr);
  gap: 64px;
  padding-bottom: 40px;
}
.footer-brand { display: inline-flex; align-items: center; gap: 14px; margin-bottom: 24px; text-decoration: none; }
.footer-logo {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 58px;
  height: 72px;
  padding: 5px;
  border-radius: 12px;
  background: #fff;
  flex-shrink: 0;
}
.footer-logo img { width: 100%; height: 100%; object-fit: contain; }
.logo-fallback { color: #25397C; font-size: 28px; font-weight: 800; }
.brand-copy { display: flex; flex-direction: column; gap: 5px; }
.brand-name { color: #fff; font-size: 23px; font-weight: 800; line-height: 1.4; }
.brand-frequency { display: inline-flex; align-items: center; align-self: flex-start; gap: 7px; font-family: "Inter", "Segoe UI", sans-serif; font-size: 11px; font-weight: 600; letter-spacing: 0.12em; color: #e0e8f8; }
.brand-frequency span { width: 6px; height: 6px; border-radius: 50%; background: #F57E20; }
.about-title { font-size: 15px; font-weight: 700; margin-bottom: 10px; color: #fff; }
.footer-description { max-width: 44ch; font-size: 14px; line-height: 1.95; color: #dce5f7; margin: 0; }
.footer-title { display: flex; align-items: center; gap: 10px; font-size: 16px; font-weight: 700; margin: 8px 0 24px; color: #fff; }
.footer-title::before { content: ""; height: 16px; width: 3px; border-radius: 3px; background: #F57E20; }
.footer-links { list-style: none; padding: 0; margin: 0; display: grid; gap: 3px; }
.footer-links a {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  min-height: 44px;
  border-radius: 8px;
  padding: 8px 10px;
  margin-inline: -10px;
  font-size: 14px;
  text-decoration: none;
  color: #dce5f7;
  transition: background 180ms ease, color 180ms ease;
}
.footer-links a:hover { color: #fff; background: rgb(255 255 255 / 8%); }
.link-arrow { color: #F57E20; opacity: 0.8; flex-shrink: 0; }
[dir="rtl"] .link-arrow { transform: rotate(180deg); }
.social-links { display: flex; flex-wrap: wrap; gap: 10px; }
.social-link {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  border: 1px solid rgb(255 255 255 / 20%);
  border-radius: 12px;
  color: #fff;
  background: rgb(255 255 255 / 5%);
  transition: color 180ms ease, background 180ms ease, border-color 180ms ease;
}
.social-link:hover { color: #F57E20; border-color: #F57E20; background: rgb(255 255 255 / 10%); }
.frequency-card {
  display: inline-flex;
  align-items: center;
  gap: 12px;
  margin-top: 24px;
  padding: 14px 18px;
  border: 1px solid rgb(255 255 255 / 12%);
  border-radius: 14px;
  background: rgb(0 0 0 / 6%);
  color: #F57E20;
}
.frequency-number { color: #fff; font: 700 26px/1.2 "Inter", "Segoe UI", sans-serif; letter-spacing: -0.03em; }
.frequency-number span { font-size: 12px; letter-spacing: 0.08em; color: #dce5f7; margin-inline-start: 3px; }
.footer-referral { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 320px); align-items: center; gap: 24px; margin-bottom: 20px; padding: 14px 18px; border: 1px solid rgb(255 255 255 / 20%); border-radius: 12px; background: rgb(255 255 255 / 6%); }
.referral-heading { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px 16px; }
.referral-copy { min-width: 0; max-width: 70ch; }
.referral-label { display: inline-block; margin-bottom: 2px; color: #ffb47b; font-size: 11px; font-weight: 600; }
.referral-copy h2 { margin: 0 0 4px; color: #fff; font-size: 16px; font-weight: 700; line-height: 1.5; }
.referral-copy p { margin: 0; color: #e0e8f7; font-size: 13px; line-height: 1.6; }
.referral-copy .referral-disclosure { margin-top: 4px; color: #dce5f7; font-size: 12px; }
.referral-cta { display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; min-height: 44px; padding: 8px 14px; border-radius: 8px; color: #172656; background: #F57E20; font-size: 13px; font-weight: 700; text-align: center; text-decoration: none; }
.referral-cta:hover { background: #ffa356; }
.referral-advert { display: flex; flex-direction: column; align-items: center; gap: 0; }
.referral-banner { display: flex; align-items: center; justify-content: center; width: 100%; max-width: 320px; aspect-ratio: 728 / 90; overflow: hidden; border-radius: 6px; background: #fff; }
.referral-banner picture { display: block; width: 100%; }
.referral-banner img { display: block; width: 100%; height: auto; max-height: 40px; object-fit: contain; }
.referral-banner .referral-static-logo { width: auto; max-width: 100%; height: 40px; }
.referral-animation-toggle { min-height: 44px; padding: 4px 8px; border: 1px solid transparent; border-radius: 8px; color: #e0e8f7; background: transparent; font-size: 12px; line-height: 1.5; text-decoration: underline; text-underline-offset: 4px; cursor: pointer; }
.referral-animation-toggle:hover { color: #fff; background: rgb(255 255 255 / 8%); }
.referral-animation-toggle:focus-visible { outline: 2px solid #F57E20; outline-offset: 4px; }
.footer-bottom {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 20px 0;
  border-top: 1px solid rgb(255 255 255 / 16%);
  color: #dce5f7;
  font-size: 12px;
  line-height: 1.8;
}
.footer-bottom p { margin: 0; }
.footer-legal-links { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 20px; }
.footer-bottom a { display: inline-flex; align-items: center; min-height: 44px; color: #dce5f7; text-decoration: none; }
.footer-bottom a:hover { color: #fff; text-decoration: underline; text-underline-offset: 4px; }
.site-footer a:focus-visible { outline: 2px solid #F57E20; outline-offset: 4px; border-radius: 8px; }
@media (max-width: 1023px) {
  .footer-grid { gap: 32px; grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr); }
  .footer-about { grid-column: 1 / -1; }
  .footer-description { max-width: 70ch; }
  .footer-inner { padding: 40px 20px 0; }
}
@media (max-width: 480px) {
  .footer-inner { padding: 32px 20px 0; }
  .footer-grid { grid-template-columns: minmax(0, 1fr); gap: 28px; padding-bottom: 28px; }
  .footer-title { margin-top: 0; margin-bottom: 14px; }
  .footer-brand { margin-bottom: 20px; }
  .footer-bottom { flex-direction: column; align-items: flex-start; gap: 4px; padding-top: 20px; }
}
@media (max-width: 767px) {
  .footer-referral { grid-template-columns: minmax(0, 1fr); gap: 12px; padding: 14px; }
  .referral-heading { align-items: flex-start; }
  .referral-advert { align-items: flex-start; }
}
@media (prefers-reduced-motion: reduce) {
  .site-footer * { transition: none !important; }
  .referral-animation-toggle { display: none; }
}
</style>
