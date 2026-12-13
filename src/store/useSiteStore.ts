import { defineStore } from "pinia";
import type { SiteSettings } from "../types/content";
import logoUrl from "../assets/logos/logo.png";
import { SITE_FAVICON, STATION_EMAIL, WHATSAPP_CHANNEL, GOOGLE_PROFILE_URL } from "../seo/site";
import { SHOUTSTREAM_LINKS } from "../data/shoutstream";

interface SiteState {
  settings: SiteSettings;
  isRTL: boolean;
  currentLocale: string;
  theme: "light" | "dark";
}

export const useSiteStore = defineStore("site", {
  state: (): SiteState => ({
    settings: {
      siteName: "",
      siteNameEn: "",
      description:
        "إذاعة جبل البازلت و السهل والبادية إلى جنوب لبنان و دروز اسرائيل إلى الاردن و دروزها الأكثر انتشاراً في المنطقة الجنوبية",
      descriptionEn:
        "The Most Popular Basalt Mountain, the Plain and the Desert to south Lebanon and Druze Israel to Jordan and its Druze Radio in the Southern Region",
      logo: logoUrl,
      favicon: SITE_FAVICON,
      socialMedia: {
        facebook: "https://www.facebook.com/RayanFMRadio",
        youtube: "https://www.youtube.com/@RayanFMRadio",
        instagram: "https://www.instagram.com/rayanfm.90.2/",
        google: GOOGLE_PROFILE_URL,
        x: "https://x.com/RayanFMRadio",
        tiktok: "https://www.tiktok.com/@rayanfmradio",
        whatsapp: "https://wa.me/971555986871",
        whatsappChannel: WHATSAPP_CHANNEL,
      },
      contact: {
        email: STATION_EMAIL,
        phone: "+971 55 598 6871",
        address:
          "السويداء، جبل البازلت و السهل والبادية إلى جنوب لبنان و دروز اسرائيل إلى الاردن و دروزها",
        addressEn:
          "As-Suwayda, Basalt Mountain, the Plain and the Desert to south Lebanon and Druze Israel to Jordan and its Druze",
      },
      radioStream: {
        liveUrl: SHOUTSTREAM_LINKS.stream,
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
      if (typeof document !== "undefined") {
        document.documentElement.lang = locale;
        document.documentElement.dir = this.isRTL ? "rtl" : "ltr";
      }
    },

    setTheme(theme: "light" | "dark") {
      this.theme = theme;
      document.documentElement.setAttribute("data-theme", theme);
    },

    updateRadioStatus(isLive: boolean, currentShow?: string) {
      this.settings.radioStream.isLive = isLive;
      if (currentShow) {
        this.settings.radioStream.currentShow = currentShow;
      }
    },
  },
});
