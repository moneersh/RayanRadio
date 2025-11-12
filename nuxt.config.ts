// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  compatibilityDate: "2025-07-15",
  devtools: { enabled: true },

  modules: [
    "@nuxt/content",
    "@nuxt/eslint",
    "@nuxt/image",
    "@nuxt/scripts",
    "@nuxt/test-utils",
    "@nuxt/ui",
    "@pinia/nuxt",
    "@vueuse/nuxt",
    "@nuxtjs/i18n",
  ],

  // CSS Framework
  css: ["~/assets/main.css"],

  // Auto-import configuration
  imports: {
    dirs: ["composables/**", "stores/**", "utils/**"],
  },

  // TypeScript configuration
  typescript: {
    strict: true,
    typeCheck: true,
  },

  // Build configuration
  nitro: {
    preset:
      process.env.NUXT_DEPLOY_TARGET === "github-pages"
        ? "github-pages"
        : "node-server",
  },

  // App configuration
  app: {
    head: {
      title: "Rayan Radio",
      meta: [
        { charset: "utf-8" },
        { name: "viewport", content: "width=device-width, initial-scale=1" },
        {
          name: "description",
          content: "Rayan Radio - Your Voice, Your Choice",
        },
      ],
    },
  },

  // i18n configuration
  i18n: {
    locales: [
      { code: "en", file: "en.json" },
      { code: "ar", file: "ar.json", dir: "rtl" },
    ],
    lazy: true,
    langDir: "i18n/",
    defaultLocale: "en",
    strategy: "prefix_except_default",
  },

  // Vite configuration
  vite: {
    define: {
      __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: "false",
    },
  },
});
