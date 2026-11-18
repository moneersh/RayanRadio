import { fileURLToPath, URL } from "node:url";
import { defineConfig, loadEnv } from "vite";
import vue from "@vitejs/plugin-vue";
import AutoImport from "unplugin-auto-import/vite";
import Components from "unplugin-vue-components/vite";
import { unheadVueComposablesImports } from "@unhead/vue";

// https://vitejs.dev/config/
// Nuxt-like configuration with proper MIME types and preview support
export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, process.cwd(), "VITE_");

  // GitHub Pages deployment detection
  const isGitHubPages =
    env.VITE_DEPLOY_TARGET === "github-pages" || mode === "github-pages";
  const baseFromEnv = env.VITE_BASE || "/";

  // Determine if we're in development, build, or preview mode
  const isDev = command === "serve";
  const isPreview = command === "build" && mode === "preview";

  // Fix base path for different deployment targets
  let basePath = "/";
  if (env.VITE_BASE === "./") {
    basePath = "./";
  } else if (isGitHubPages) {
    // Check if using custom domain (CNAME file exists) or GitHub Pages subdomain
    // Custom domain uses root path, subdomain uses repo name
    basePath = "/"; // Use root path for custom domain rayanfm.net
  } else {
    // For production builds, default to relative paths for better compatibility
    basePath = command === "build" && mode === "production" ? "/" : baseFromEnv;
  }

  return {
    base: basePath,

    // Environment variables and definitions
    define: {
      __APP_VERSION__: JSON.stringify(
        process.env.npm_package_version || "0.0.0"
      ),
      __DEV__: isDev,
      __PREVIEW__: isPreview,
    },

    // Plugins configuration (Nuxt-like auto-imports)
    plugins: [
      vue({
        // Vue-specific options
        template: {
          compilerOptions: {
            isCustomElement: (tag) => tag.startsWith("zeno-"),
          },
        },
        // Fix HMR issues
        reactivityTransform: false,
      }),
      AutoImport({
        imports: [
          "vue",
          "vue-router",
          "pinia",
          unheadVueComposablesImports,
          "vue-i18n",
          {
            "@vueuse/core": ["useLocalStorage", "useDark", "useToggle"],
          },
        ],
        dts: "./auto-imports.d.ts",
        eslintrc: {
          enabled: true,
          filepath: "./.eslintrc-auto-import.json",
        },
        vueTemplate: true, // Nuxt-like auto-imports in templates
      }),
      Components({
        dts: "./components.d.ts",
        dirs: ["src/components"], // Nuxt-like component auto-registration
        extensions: ["vue"],
        deep: true,
        include: [/\.vue$/, /\.vue\?vue/],
      }),
    ],

    // Path resolution (Nuxt-like aliases)
    resolve: {
      alias: {
        "@": fileURLToPath(new URL("../src", import.meta.url)),
        "~": fileURLToPath(new URL("../", import.meta.url)),
        "~~": fileURLToPath(new URL("../", import.meta.url)),
        "@@": fileURLToPath(new URL("../", import.meta.url)),
        assets: fileURLToPath(new URL("../src/assets", import.meta.url)),
        public: fileURLToPath(new URL("../public", import.meta.url)),
      },
    },

    // Development server configuration
    server: {
      host: true,
      port: 3000, // Nuxt-like default port
      strictPort: false,
      proxy: {
        "/api/programs": {
          target: "http://127.0.0.1:8788",
          changeOrigin: false,
        },
        "/api/videos": {
          target: "http://127.0.0.1:8788",
          changeOrigin: false,
        },
        "/api": {
          target: "http://127.0.0.1:3001",
          changeOrigin: false,
        },
      },
      cors: true,
      hmr: {
        overlay: false, // Disable error overlay to prevent HMR issues
        port: 24678,
      },
      watch: {
        usePolling: false,
        ignored: ["**/node_modules/**", "**/dist/**"],
      },
      fs: {
        strict: false,
        allow: [".."],
      },
      // Fix MIME type issues
      middlewareMode: false,
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
        "Access-Control-Allow-Headers": "*",
      },
    },

    // Preview server configuration (fixed MIME types)
    preview: {
      host: true,
      port: 4173,
      strictPort: false,
      cors: true,
      // Fix MIME type issues for preview server
      headers: {
        "Cache-Control": "no-cache",
        "Access-Control-Allow-Origin": "*",
      },
    }, // Build configuration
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
      // Fix for large chunks warning
      chunkSizeWarningLimit: 1000,
    },

    // CSS configuration
    css: {
      devSourcemap: true,
    },

    // Optimization configuration
    optimizeDeps: {
      include: [
        "vue",
        "vue-router",
        "pinia",
        "@unhead/vue",
        "vue-i18n",
        "@vueuse/core",
      ],
      exclude: ["@vite/client", "@vite/env"],
    },

    // ESBuild configuration
    esbuild: {
      target: "es2020",
      // Fix for decorators and other modern features
      keepNames: true,
    },

    // Remove experimental features that may cause MIME issues
  };
});
