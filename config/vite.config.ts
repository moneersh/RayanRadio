import { fileURLToPath, URL } from "node:url";
import { defineConfig, loadEnv } from "vite";
import vue from "@vitejs/plugin-vue";

export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, process.cwd(), "VITE_");
  const contactDevApiTarget = process.env.CONTACT_DEV_API_TARGET || "http://127.0.0.1:8787";
  // Public CMS reads work in the ordinary website preview without a local
  // Worker. Full-stack development opts into its own CMS explicitly.
  const staffDevApiTarget = process.env.STAFF_DEV_API_TARGET || "https://admin.rayanfm.net";
  const publicCmsProxy = {
    target: staffDevApiTarget,
    changeOrigin: true,
    // These routes expose only public GET data. Keep the upstream request
    // same-origin instead of forwarding localhost as a cross-origin caller.
    headers: { Origin: new URL(staffDevApiTarget).origin },
  };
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
        "/news": { target: "http://127.0.0.1:8789", changeOrigin: false },
        "/api/radio": { target: "http://127.0.0.1:8789", changeOrigin: false },
        "/api/careers": { target: "http://127.0.0.1:8789", changeOrigin: false },
        "/api/staff": publicCmsProxy,
        "/api/station-programs": publicCmsProxy,
        "/api/public/chairman-message": publicCmsProxy,
        "/api/public/facebook-comments": { target: "http://127.0.0.1:8789", changeOrigin: false },
        "/media": publicCmsProxy,
        "/api/programs": { target: "http://127.0.0.1:8788", changeOrigin: false },
        "/api/videos": { target: "http://127.0.0.1:8788", changeOrigin: false },
        "/api": { target: contactDevApiTarget, changeOrigin: false },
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
