// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  compatibilityDate: "2025-07-15",
  devtools: { enabled: true },
  // Use `app/` directory as the Nuxt source directory so that pages, components
  // and other resources inside `app/` are discovered properly.
  srcDir: "app/",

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
    typeCheck: false,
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
      // Unified branding: Rayan FM
      title: "Rayan FM",
      meta: [
        { charset: "utf-8" },
        { name: "viewport", content: "width=device-width, initial-scale=1" },
        {
          name: "description",
          content: "Rayan FM - Your Voice, Your Choice",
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
    langDir: "../locales/",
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
