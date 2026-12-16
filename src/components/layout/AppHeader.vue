<template>
  <header
    class="site-header"
    :dir="isArabic ? 'rtl' : 'ltr'"
    @keydown.esc="closeMobileMenu"
  >
    <div class="header-inner container mx-auto">
      <router-link
        :to="localizedPath('/', locale)"
        class="brand"
        @click="closeMobileMenu"
      >
        <span class="brand-logo">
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
            class="brand-fallback"
          >R</span>
        </span>
        <span class="brand-copy">
          <span class="brand-name">{{ isArabic ? "راديو الريان" : "Rayan FM" }}</span>
          <span
            class="brand-frequency"
            dir="ltr"
          >
            <span
              class="frequency-dot"
              aria-hidden="true"
            />
            FM 90.2
          </span>
        </span>
      </router-link>

      <nav
        class="desktop-nav"
        :aria-label="isArabic ? 'التنقل الرئيسي' : 'Main navigation'"
      >
        <router-link
          v-for="item in navItems"
          :key="item.path"
          :to="localizedPath(item.path, locale)"
          class="nav-link"
          active-class="is-active"
        >
          {{ t(item.key) }}
        </router-link>
        <router-link
          key="/news"
          :to="isArabic ? '/news/' : '/news/?lang=en'"
          class="nav-link"
          :class="{ 'is-active': isNewsPath(route.path) }"
        >
          {{ t('nav.news') }}
        </router-link>
      </nav>

      <div class="header-actions">
        <button
          type="button"
          class="language-button"
          :aria-label="isArabic ? 'Switch to English' : 'التبديل إلى العربية'"
          @click="toggleLanguage"
        >
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.5"
            aria-hidden="true"
          >
            <circle
              cx="12"
              cy="12"
              r="9"
            />
            <ellipse
              cx="12"
              cy="12"
              rx="4"
              ry="9"
            />
            <path d="M3 12h18" />
          </svg>
          <span :lang="isArabic ? 'en' : 'ar'">{{ isArabic ? "EN" : "العربية" }}</span>
        </button>
        <button
          type="button"
          class="menu-button"
          :class="{ 'is-open': isMobileMenuOpen }"
          :aria-label="isMobileMenuOpen ? (isArabic ? 'إغلاق القائمة' : 'Close menu') : (isArabic ? 'فتح القائمة' : 'Open menu')"
          :aria-expanded="isMobileMenuOpen"
          aria-controls="header-mobile-nav"
          @click="isMobileMenuOpen = !isMobileMenuOpen"
        >
          <svg
            width="22"
            height="22"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.8"
            stroke-linecap="round"
            aria-hidden="true"
          >
            <path
              v-if="isMobileMenuOpen"
              d="m6 6 12 12M6 18 18 6"
            />
            <path
              v-else
              d="M4 7h16M4 12h16M4 17h16"
            />
          </svg>
        </button>
      </div>
    </div>

    <transition name="mobile-menu">
      <nav
        v-if="isMobileMenuOpen"
        id="header-mobile-nav"
        class="mobile-nav"
        :aria-label="isArabic ? 'التنقل الرئيسي' : 'Main navigation'"
      >
        <router-link
          v-for="item in navItems"
          :key="item.path"
          :to="localizedPath(item.path, locale)"
          class="mobile-link"
          active-class="is-active"
          @click="closeMobileMenu"
        >
          <span>{{ t(item.key) }}</span>
          <svg
            class="nav-arrow"
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.6"
            aria-hidden="true"
          >
            <path d="m9 5 7 7-7 7" />
          </svg>
        </router-link>
        <router-link
          key="/news"
          :to="isArabic ? '/news/' : '/news/?lang=en'"
          class="mobile-link"
          :class="{ 'is-active': isNewsPath(route.path) }"
          @click="closeMobileMenu"
        >
          {{ t('nav.news') }}
        </router-link>
      </nav>
    </transition>
  </header>
  <div
    class="header-spacer"
    aria-hidden="true"
  />
</template>

<script setup lang="ts">
import { localizedPath } from "../../seo/site";
import { ref, watch, computed } from "vue";
import { useI18n } from "vue-i18n";
import { useRoute, useRouter } from "vue-router";
import { useSiteStore } from "../../stores/useSiteStore";
import logoUrl from "../../assets/logos/logo.png";
import { isNewsPath, newsCanonicalPath } from "../../features/news/utils/newsRoutes";

const { t, locale } = useI18n();
const siteStore = useSiteStore();
const route = useRoute();
const router = useRouter();
const isArabic = computed(() => locale.value === "ar");
const isMobileMenuOpen = ref(false);
const logoError = ref(false);

const closeMobileMenu = () => {
  isMobileMenuOpen.value = false;
};

const toggleLanguage = () => {
  const newLocale = locale.value === "ar" ? "en" : "ar";
  locale.value = newLocale;
  siteStore.setLocale(newLocale);
  // Localized URLs share route records; still navigate when changing language.
  const query = { ...route.query };
  if (isNewsPath(route.path)) {
    if (newLocale === 'en') query.lang = 'en';
    else delete query.lang;
  }
  router.replace({ path: isNewsPath(route.path) ? newsCanonicalPath(route.path) : localizedPath(route.path, newLocale), query, hash: route.hash, force: true });
  closeMobileMenu();
};

watch(locale, (newLocale) => {
  if (siteStore.currentLocale !== newLocale) {
    siteStore.setLocale(newLocale);
  }
}, { immediate: true });

watch(() => route.fullPath, closeMobileMenu);

const navItems = [
  { path: "/", key: "nav.home" },
  { path: "/live", key: "nav.live" },
  { path: "/about", key: "nav.about" },
  { path: "/programs", key: "nav.programs" },
  { path: "/contact", key: "nav.contact" },
];
</script>

<style scoped>
.site-header {
  position: fixed;
  inset: 0 0 auto;
  z-index: 50;
  color: #fff;
  background: linear-gradient(110deg, rgb(37 57 124 / 98%), rgb(26 77 159 / 97%));
  border-bottom: 1px solid rgb(255 255 255 / 14%);
  box-shadow: 0 4px 24px rgb(37 57 124 / 16%);
  backdrop-filter: blur(16px);
}

.site-header::before {
  content: "";
  position: absolute;
  inset: 0 0 auto;
  height: 3px;
  background: linear-gradient(90deg, #F57E20, #F06225);
}

.header-inner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 24px;
  height: 92px;
  padding: 0 24px;
}

.brand {
  display: inline-flex;
  align-items: center;
  gap: 14px;
  flex-shrink: 0;
  text-decoration: none;
}

.brand-logo {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 58px;
  height: 72px;
  padding: 5px;
  border-radius: 12px;
  background: #fff;
  box-shadow: 0 2px 8px rgb(0 0 0 / 10%);
}

.brand-logo img { width: 100%; height: 100%; object-fit: contain; }
.brand-fallback { color: #25397C; font-size: 28px; font-weight: 800; }
.brand-copy { display: flex; flex-direction: column; gap: 5px; }
.brand-name { font-size: 23px; font-weight: 800; line-height: 1.4; color: #fff; }
.brand-frequency {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  align-self: flex-start;
  font-family: "Inter", "Segoe UI", sans-serif;
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.12em;
  color: #e0e8f8;
}
.frequency-dot { width: 6px; height: 6px; border-radius: 50%; background: #F57E20; }

.desktop-nav {
  display: flex;
  gap: 6px;
  padding: 5px;
  border: 1px solid rgb(255 255 255 / 10%);
  border-radius: 16px;
  background: rgb(0 0 0 / 7%);
}

.nav-link {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 44px;
  padding: 10px 20px;
  border-radius: 11px;
  color: #e1e8f7;
  font-size: 14px;
  font-weight: 600;
  text-decoration: none;
  transition: background 180ms ease, color 180ms ease;
}
.nav-link:hover { background: rgb(255 255 255 / 9%); color: #fff; }
.nav-link.is-active { color: #fff; background: rgb(255 255 255 / 14%); }
.nav-link.is-active::after {
  content: "";
  position: absolute;
  bottom: 4px;
  width: 18px;
  height: 3px;
  border-radius: 3px;
  background: #F57E20;
}

.header-actions { display: flex; align-items: center; gap: 8px; flex-shrink: 0; }
.language-button, .menu-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-height: 44px;
  padding: 0 14px;
  border: 1px solid rgb(255 255 255 / 22%);
  border-radius: 12px;
  background: rgb(255 255 255 / 5%);
  color: #fff;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  transition: background 180ms ease, border-color 180ms ease;
}
.language-button:hover, .menu-button:hover, .menu-button.is-open {
  background: rgb(255 255 255 / 12%);
  border-color: #F57E20;
}
.menu-button { display: none; width: 44px; padding: 0; }
.mobile-nav { display: none; }
.header-spacer { height: 92px; }
.site-header :is(a, button):focus-visible {
  outline: 2px solid #F57E20;
  outline-offset: 4px;
  border-radius: 12px;
}

@media (max-width: 1023px) {
  .header-inner { height: 80px; gap: 16px; padding: 0 20px; }
  .header-spacer { height: 80px; }
  .brand-logo { width: 48px; height: 60px; border-radius: 10px; }
  .brand-name { font-size: 20px; }
  .desktop-nav { display: none; }
  .menu-button { display: inline-flex; }
  .mobile-nav {
    display: grid;
    gap: 6px;
    padding: 12px 20px 20px;
    max-height: calc(100dvh - 80px - var(--radio-player-height, calc(108px + env(safe-area-inset-bottom))));
    overflow-y: auto;
    border-top: 1px solid rgb(255 255 255 / 12%);
    background: #25397C;
  }
  .mobile-link {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    min-height: 48px;
    padding: 12px 16px;
    border: 1px solid transparent;
    border-radius: 12px;
    color: #e1e8f7;
    font-size: 15px;
    font-weight: 600;
    text-decoration: none;
    transition: background 180ms ease;
  }
  .mobile-link:hover { background: rgb(255 255 255 / 7%); }
  .mobile-link.is-active {
    color: #fff;
    background: rgb(255 255 255 / 10%);
    border-inline-start: 3px solid #F57E20;
  }
  .nav-arrow { opacity: 0.6; }
  [dir="rtl"] .nav-arrow { transform: rotate(180deg); }
  .mobile-menu-enter-active, .mobile-menu-leave-active { transition: opacity 180ms ease, transform 180ms ease; }
  .mobile-menu-enter-from, .mobile-menu-leave-to { opacity: 0; transform: translateY(-8px); }
}

@media (max-width: 480px) {
  .header-inner { height: 76px; padding: 0 12px; gap: 8px; }
  .header-spacer { height: 76px; }
  .brand { gap: 10px; }
  .brand-logo { width: 43px; height: 56px; }
  .brand-name { font-size: 17px; }
  .brand-frequency { font-size: 10px; }
  .language-button { padding: 0 10px; }
  .language-button svg { display: none; }
  .mobile-nav { padding-inline: 12px; max-height: calc(100dvh - 76px - var(--radio-player-height, calc(108px + env(safe-area-inset-bottom)))); }
}

@media (prefers-reduced-motion: reduce) {
  .site-header *, .site-header *::after { transition: none !important; }
}
</style>
