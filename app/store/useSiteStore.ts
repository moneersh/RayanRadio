import { defineStore } from "pinia";
import type { SiteSettings } from "../types/content";
import { getImagePath } from "../utils/assets";

interface SiteState {
  settings: SiteSettings;
  isRTL: boolean;
  currentLocale: string;
  theme: "light" | "dark";
}

export const useSiteStore = defineStore("site", {
  state: (): SiteState => ({
    settings: {
      // Unified branding values
      siteName: "إذاعة ريان إف إم",
      siteNameEn: "Rayan FM",
      description:
        "إذاعة جبل الباشاان والسهل إلى جنوب لبنان و دروز اسرائيل إلى الاردن و دروزها الأكثر انتشاراً في المنطقة الجنوبية",
      descriptionEn:
        "The Most Popular Al-bashaan mountain and plain to south Lebanon and Druze Israel to Jordan and its Druze Radio in the Southern Region",
      logo: getImagePath("logo.webp"),
      favicon: "/favicon.ico",
      socialMedia: {
        facebook: "https://www.facebook.com/RayanFMRadio",
        youtube: "https://www.youtube.com/@RayanFMRadio",
        instagram: "https://www.instagram.com/rayanfm.90.2/",
        telegram: "https://t.me/RayanFMRadio",
        whatsapp: "https://wa.me/971507811815",
      },
      contact: {
        email: "info@rayanradio.com",
        phone: "+971 55 598 6871",
        address:
          "السويداء، جبل الباشاان والسهل إلى جنوب لبنان و دروز اسرائيل إلى الاردن و دروزها",
        addressEn:
          "As-Suwayda, Al-bashaan mountain and plain to south Lebanon and Druze Israel to Jordan and its Druze",
      },
      radioStream: {
        liveUrl: "https://stream.zeno.fm/zi5cuqejzjttv",
        isLive: true,
        currentShow: "صباحك مع راما",
      },
    },
    isRTL: true,
    currentLocale: "ar",
    theme: "light",
  }),

  getters: {
    siteName: (state) =>
      state.currentLocale === "ar"
        ? state.settings.siteName
        : state.settings.siteNameEn,
    siteDescription: (state) =>
      state.currentLocale === "ar"
        ? state.settings.description
        : state.settings.descriptionEn,
    contactAddress: (state) =>
      state.currentLocale === "ar"
        ? state.settings.contact.address
        : state.settings.contact.addressEn,
  },

  actions: {
    setLocale(locale: string) {
      this.currentLocale = locale;
      this.isRTL = locale === "ar";

      // Only update DOM on client side
      if (process.client && typeof document !== "undefined") {
        document.documentElement.lang = locale;
        document.documentElement.dir = this.isRTL ? "rtl" : "ltr";
      }
    },

    setTheme(theme: "light" | "dark") {
      this.theme = theme;

      // Only update DOM on client side
      if (process.client && typeof document !== "undefined") {
        document.documentElement.setAttribute("data-theme", theme);
      }
    },

    updateRadioStatus(isLive: boolean, currentShow?: string) {
      this.settings.radioStream.isLive = isLive;
      if (currentShow) {
        this.settings.radioStream.currentShow = currentShow;
      }
    },
  },
});
