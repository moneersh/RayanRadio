import { defineStore } from "pinia";
import { SITE_SETTINGS } from "../config/site";

interface SiteState {
  isRTL: boolean;
  currentLocale: string;
  theme: "light" | "dark";
}

export const useSiteStore = defineStore("site", {
  state: (): SiteState => ({
    isRTL: true,
    currentLocale: "ar",
    theme: "light",
  }),

  getters: {
    settings: () => SITE_SETTINGS,
    siteName: (state) =>
      state.currentLocale === "ar"
        ? SITE_SETTINGS.siteName
        : SITE_SETTINGS.siteNameEn,
    siteDescription: (state) =>
      state.currentLocale === "ar"
        ? SITE_SETTINGS.description
        : SITE_SETTINGS.descriptionEn,
    siteVision: (state) =>
      state.currentLocale === "ar"
        ? SITE_SETTINGS.vision
        : SITE_SETTINGS.visionEn,
    siteMission: (state) =>
      state.currentLocale === "ar"
        ? SITE_SETTINGS.mission
        : SITE_SETTINGS.missionEn,
    contactAddress: (state) =>
      state.currentLocale === "ar"
        ? SITE_SETTINGS.contact.address
        : SITE_SETTINGS.contact.addressEn,
  },

  actions: {
    setLocale(locale: string) {
      this.currentLocale = locale;
      this.isRTL = locale === "ar";
      if (typeof document !== "undefined") {
        document.documentElement.lang = locale;
        document.documentElement.dir = this.isRTL ? "rtl" : "ltr";
      }
    },

    setTheme(theme: "light" | "dark") {
      this.theme = theme;
      document.documentElement.setAttribute("data-theme", theme);
    },
  },
});
