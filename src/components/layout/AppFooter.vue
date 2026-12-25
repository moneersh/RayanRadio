<template>
  <footer
    class="site-footer"
    :dir="locale === 'ar' ? 'rtl' : 'ltr'"
  >
    <section
      ref="communitySection"
      class="footer-community"
      :data-footer-locale="locale === 'ar' ? 'ar' : 'en'"
      aria-labelledby="footer-social-title"
      :dir="locale === 'ar' ? 'rtl' : 'ltr'"
    >
      <div class="footer-community-inner container mx-auto">
        <div class="footer-community-header">
          <div class="footer-community-heading">
            <p class="footer-community-eyebrow">
              {{ communityCopy.eyebrow }}
            </p>
            <h2 id="footer-social-title">
              {{ communityCopy.title }}
            </h2>
            <p class="footer-community-description">
              {{ communityCopy.description }}
            </p>
          </div>
          <button
            class="footer-share-button footer-share-all"
            type="button"
            data-footer-share="all"
            :aria-label="communityCopy.sharing.shareAll"
            :title="communityCopy.sharing.shareAll"
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.8"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path :d="FOOTER_SHARE_ICON_PATH" />
            </svg>
            <span data-footer-share-label>{{ communityCopy.sharing.shareAll }}</span>
          </button>
        </div>
        <div class="footer-primary-links">
          <FooterSocialCard
            v-for="social in primarySocials"
            :key="social.key"
            :channel="social"
            priority="primary"
            :action="communityCopy.actions[social.key]"
            :share-copy="communityCopy.sharing"
          />
        </div>
        <div class="footer-other-channels">
          <p class="footer-more-label">
            {{ communityCopy.more }}
          </p>
          <div class="footer-secondary-links">
            <FooterSocialCard
              v-for="social in secondarySocials"
              :key="social.key"
              :channel="social"
              priority="secondary"
              :action="communityCopy.actions[social.key]"
              :share-copy="communityCopy.sharing"
            />
          </div>
          <div class="footer-tertiary-links">
            <FooterSocialCard
              v-for="social in tertiarySocials"
              :key="social.key"
              :channel="social"
              priority="tertiary"
              :action="communityCopy.actions[social.key]"
              :share-copy="communityCopy.sharing"
            />
          </div>
        </div>
        <p
          class="footer-share-status"
          data-footer-share-status
          role="status"
          aria-live="polite"
          aria-atomic="true"
          hidden
        />
      </div>
    </section>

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
              <router-link :to="locale === 'ar' ? '/news/' : '/news/?lang=en'">
                {{ t('nav.news') }}
              </router-link>
            </li>
            <li
              v-for="link in quickLinks"
              :key="link.path"
            >
              <router-link :to="localizedPath(link.path, locale)">
                {{ t(link.key) }}
              </router-link>
            </li>
          </ul>
        </nav>
      </div>
      <div class="footer-bottom">
        <p>{{ '© ' + currentYear + ' ' + (locale === 'ar' ? 'إذاعة الريان — جميع الحقوق محفوظة' : 'Rayan FM — All Rights Reserved') }}</p>
        <nav
          class="footer-legal-links"
          :aria-label="locale === 'ar' ? 'روابط تذييل الصفحة' : 'Footer links'"
        >
          <router-link :to="localizedPath('/privacy-policy', locale)">
            {{ t('privacy.title') }}
          </router-link>
          <PrivacySettings />
          <router-link :to="localizedPath('/terms-of-service', locale)">
            {{ t('terms.title') }}
          </router-link>
          <router-link :to="localizedPath('/careers', locale)">
            {{ t('nav.careers') }}
          </router-link>
          <a href="https://admin.rayanfm.net/#/publishing">
            {{ locale === 'ar' ? 'دخول الموظفين' : 'Staff Login' }}
          </a>
        </nav>
      </div>
    </div>
  </footer>
</template>

<script setup lang="ts">
import { computed, ref, onMounted, onBeforeUnmount } from "vue";
import { useI18n } from "vue-i18n";
import { localizedPath } from "../../seo/site";
import { useSiteStore } from "../../stores/useSiteStore";
import logoUrl from "../../assets/logos/logo.png";
import PrivacySettings from "../../features/monetization/PrivacySettings.vue";
import FooterSocialCard from "./FooterSocialCard.vue";
import { FOOTER_CHANNELS, FOOTER_PRIMARY_KEYS, FOOTER_SECONDARY_KEYS, FOOTER_TERTIARY_KEYS, FOOTER_COMMUNITY_COPY, FOOTER_SHARE_ICON_PATH } from "../../../shared/footer-community.mjs";
import { installFooterSharing } from "../../features/sharing/services/footer-share";

const { t, locale } = useI18n();
const siteStore = useSiteStore();
const logoError = ref(false);
const communitySection = ref<HTMLElement | null>(null);
let stopFooterSharing: (() => void) | undefined;
onMounted(() => { if (communitySection.value) stopFooterSharing = installFooterSharing(communitySection.value); });
onBeforeUnmount(() => stopFooterSharing?.());
const currentYear = new Date().getFullYear();
const communityCopy = computed(() => FOOTER_COMMUNITY_COPY[locale.value === 'ar' ? 'ar' : 'en']);
const socialItems = computed(() => {
  const urls = siteStore.settings.socialMedia;
  return FOOTER_CHANNELS.flatMap(channel => {
    const url = urls[channel.key as keyof typeof urls];
    return url ? [{ ...channel, url }] : [];
  });
});
const primarySocials = computed(() => FOOTER_PRIMARY_KEYS.flatMap(key => socialItems.value.filter(channel => channel.key === key)));
const secondarySocials = computed(() => FOOTER_SECONDARY_KEYS.flatMap(key => socialItems.value.filter(channel => channel.key === key)));
const tertiarySocials = computed(() => FOOTER_TERTIARY_KEYS.flatMap(key => socialItems.value.filter(channel => channel.key === key)));
const quickLinks = [
  { path: "/", key: "nav.home" },
  { path: "/live", key: "nav.live" },
  { path: "/about", key: "nav.about" },
  { path: "/programs#station-programs", key: "nav.programs" },
  { path: "/contact", key: "nav.contact" },
];
</script>

<style src="../../assets/styles/footer-community.css"></style>
<style scoped>
.site-footer { position: relative; color: #fff; background: #101e43; }
.site-footer::before { content: ""; position: absolute; inset: 0 0 auto; z-index: 1; height: 3px; background: linear-gradient(90deg, #f57e20, #f06225); }
.footer-inner { padding: 32px 24px 0; }
.footer-grid { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: start; gap: 48px; padding-bottom: 24px; }
.footer-brand { display: inline-flex; align-items: center; gap: 12px; margin-bottom: 14px; text-decoration: none; }
.footer-logo { display: grid; place-items: center; flex: none; width: 40px; height: 50px; padding: 4px; border-radius: 9px; background: #fff; }
.footer-logo img { width: 100%; height: 100%; object-fit: contain; }
.logo-fallback { color: #25397c; font-size: 24px; font-weight: 800; }
.brand-copy { display: flex; flex-direction: column; gap: 4px; }
.brand-name { color: #fff; font-size: 18px; font-weight: 800; line-height: 1.4; }
.brand-frequency { display: inline-flex; align-items: center; align-self: flex-start; gap: 6px; font: 600 10px/1.5 "Inter", "Segoe UI", sans-serif; letter-spacing: .1em; color: #bac6df; }
.brand-frequency span { width: 5px; height: 5px; border-radius: 50%; background: #f57e20; }
.about-title, .footer-title { margin: 0 0 8px; opacity: 1; color: #bac6df; font-size: 13px; font-weight: 700; text-transform: none; }
.footer-description { max-width: 58ch; margin: 0; color: #bac6df; font-size: 13px; line-height: 1.85; }
.footer-navigation { max-width: 420px; }
.footer-links { display: flex; flex-wrap: wrap; gap: 4px 20px; list-style: none; margin: 0; padding: 0; }
.footer-links a { display: inline-flex; align-items: center; min-height: 44px; color: #bac6df; font-size: 12px; text-decoration: none; }
.footer-links a:hover { color: #fff; text-decoration: underline; text-underline-offset: 4px; }
.footer-bottom { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 24px; padding: 16px 0; border-top: 1px solid rgb(255 255 255 / 14%); color: #bac6df; font-size: 12px; line-height: 1.8; }
.footer-bottom p { margin: 0; }
.footer-legal-links { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 20px; }
.footer-bottom a { display: inline-flex; align-items: center; min-height: 44px; color: #bac6df; text-decoration: none; }
.footer-bottom a:hover { color: #fff; text-decoration: underline; text-underline-offset: 4px; }
.footer-inner a:focus-visible { outline: 2px solid #f57e20; outline-offset: 4px; border-radius: 8px; }
@media (max-width: 767px) {
  .footer-inner { padding: 24px 20px 0; }
  .footer-grid { grid-template-columns: minmax(0, 1fr); gap: 20px; }
  .footer-navigation { max-width: none; }
  .footer-bottom { flex-direction: column; align-items: flex-start; gap: 4px; }
}
</style>
