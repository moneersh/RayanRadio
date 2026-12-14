import { fileURLToPath, URL } from "node:url";
import { defineConfig, loadEnv } from "vite";
import vue from "@vitejs/plugin-vue";

export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, process.cwd(), "VITE_");
  // Public reads work in the ordinary website preview without a local Worker:
  // every proxy defaults to the deployed public API. Set the matching
  // *_DEV_API_TARGET variable to use a local Worker instead, as
  // npm run dev:cloudflare does.
  const siteOrigin = "https://rayanfm.net";
  const staffDevApiTarget = process.env.STAFF_DEV_API_TARGET || "https://admin.rayanfm.net";
  const cmsDevApiTarget = process.env.CMS_DEV_API_TARGET || staffDevApiTarget;
  const newsDevApiTarget = process.env.NEWS_DEV_API_TARGET || siteOrigin;
  const contactDevApiTarget = process.env.CONTACT_DEV_API_TARGET
    || "https://rayan-fm-contact-api.rayanfm902.workers.dev";
  const youtubeDevApiTarget = process.env.YOUTUBE_DEV_API_TARGET
    || "https://rayan-fm-youtube-api.rayanfm902.workers.dev";
  const publicCmsProxy = {
    target: staffDevApiTarget,
    changeOrigin: true,
    // These routes expose only public GET data. Keep the upstream request
    // same-origin instead of forwarding localhost as a cross-origin caller.
    headers: { Origin: new URL(staffDevApiTarget).origin },
  };
  // The station APIs allow the public website origin only, so present that
  // origin instead of localhost.
  const siteCorsProxy = (target: string) => ({
    target,
    changeOrigin: true,
    headers: { Origin: siteOrigin },
  });
  const isGitHubPages =
    env.VITE_DEPLOY_TARGET === "github-pages" || mode === "github-pages";
  const base = env.VITE_BASE === "./"
    ? "./"
    : isGitHubPages || (command === "build" && mode === "production")
      ? "/"
      : env.VITE_BASE || "/";

  return {
    base,
    plugins: [vue()],
    resolve: {
      alias: { "@": fileURLToPath(new URL("../src", import.meta.url)) },
    },
    server: {
      host: true,
      port: 3000,
      proxy: {
        "/news": siteCorsProxy(newsDevApiTarget),
        "/api/radio": siteCorsProxy(cmsDevApiTarget),
        "/api/careers": siteCorsProxy(cmsDevApiTarget),
        "/api/public/facebook-comments": siteCorsProxy(cmsDevApiTarget),
        "/api/staff": publicCmsProxy,
        "/api/station-programs": publicCmsProxy,
        "/api/public/chairman-message": publicCmsProxy,
        "/media": publicCmsProxy,
        "/api/programs": siteCorsProxy(youtubeDevApiTarget),
        "/api/videos": siteCorsProxy(youtubeDevApiTarget),
        "/api": siteCorsProxy(contactDevApiTarget),
      },
      cors: true,
      hmr: { overlay: false, port: 24678 },
      watch: { ignored: ["**/node_modules/**", "**/dist/**"] },
      fs: { strict: false, allow: [".."] },
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
        "Access-Control-Allow-Headers": "*",
      },
    },
    preview: {
      host: true,
      port: 4173,
      cors: true,
      headers: {
        "Cache-Control": "no-cache",
        "Access-Control-Allow-Origin": "*",
      },
    },
    build: {
      target: "es2020",
      manifest: "asset-manifest.json",
      outDir: "dist",
      assetsDir: "assets",
      sourcemap: mode === "development",
      minify: mode === "production" ? "esbuild" : false,
      cssCodeSplit: true,
      rollupOptions: {
        output: {
          manualChunks: {
            vue: ["vue"],
            router: ["vue-router"],
            pinia: ["pinia"],
            ui: ["@unhead/vue", "vue-i18n"],
          },
        },
      },
      chunkSizeWarningLimit: 1000,
    },
    css: { devSourcemap: true },
    optimizeDeps: { include: ["vue", "vue-router", "pinia", "@unhead/vue", "vue-i18n"] },
    esbuild: { target: "es2020", keepNames: true },
  };
});
