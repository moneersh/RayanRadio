import { fileURLToPath, URL } from "node:url";
import type { IncomingMessage, ServerResponse } from "node:http";
import { defineConfig, loadEnv, type ProxyOptions } from "vite";
import vue from "@vitejs/plugin-vue";
import { radioWidgetDev } from "./radio-widget-dev.mjs";

const localNewsCspHash = "'sha256-EHtmdUYlJ2KKinL6R/Xt7DXFInOLyw1Q3nK+fc6IFrA='";

function addSelfToCspDirective(policy: string, directive: string) {
  return policy.replace(new RegExp(`(\\b${directive}\\s+)([^;]*)`, "i"), (match, head: string, sources: string) => {
    if (sources.split(/\s+/).includes("'self'")) return match;
    return `${head}'self' ${sources}`;
  });
}

function localNewsCsp(policy: string) {
  let next = addSelfToCspDirective(policy, "img-src");
  next = addSelfToCspDirective(next, "connect-src");
  if (/\bscript-src\s/i.test(next) && !next.includes(localNewsCspHash)) {
    next = next.replace(/(\bscript-src\s+)([^;]*)/i, (_, head: string, sources: string) => `${head}${sources} ${localNewsCspHash}`);
  }
  return next;
}

function localNewsHref(href: string, siteOrigin: string) {
  if (!/^(?:https?:)?\/\//i.test(href)) return href;
  try {
    const target = new URL(href, siteOrigin);
    const station = new URL(siteOrigin);
    const stationHost = station.hostname.replace(/^www\./, "");
    if (target.protocol !== station.protocol || target.port !== station.port || target.username || target.password
      || ![stationHost, `www.${stationHost}`].includes(target.hostname)) return href;
    return `${target.pathname}${target.search}${target.hash}`;
  } catch { return href; }
}

function cleanLocalNewsHtml(html: string, siteOrigin: string) {
  const cleaned = html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, block =>
    /__CF\$cv\$params|cdn-cgi\/(?:challenge-platform|rum)|cloudflareinsights\.com/i.test(block) ? "" : block);
  return cleaned.replace(/<!--[\s\S]*?-->|<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>|<a\b(?:[^"'<>]|"[^"]*"|'[^']*')*>/gi, block => {
    if (!/^<a\b/i.test(block)) return block;
    return block.replace(/(\s+)([^\s=/>]+)(\s*=\s*)("[^"]*"|'[^']*'|[^\s>]+)/g, (attribute, space: string, name: string, equals: string, value: string) => {
      if (name.toLowerCase() !== "href") return attribute;
      const quote = /^["']/.test(value) ? value[0] : "";
      const href = quote ? value.slice(1, -1) : value;
      return `${space}${name}${equals}${quote}${localNewsHref(href, siteOrigin)}${quote}`;
    });
  });
}

function localNewsProxy(target: string, siteOrigin: string): ProxyOptions {
  return {
    target,
    changeOrigin: true,
    selfHandleResponse: true,
    headers: { Origin: siteOrigin },
    configure(proxy) {
      proxy.on("proxyReq", proxyReq => {
        proxyReq.setHeader("Accept-Encoding", "identity");
        proxyReq.removeHeader("If-None-Match");
        proxyReq.removeHeader("If-Modified-Since");
      });
      proxy.on("proxyRes", (proxyRes: IncomingMessage, req: IncomingMessage, res: ServerResponse) => {
        const headers = { ...proxyRes.headers };
        if (typeof headers.location === "string") {
          headers.location = localNewsHref(headers.location, siteOrigin);
        }
        if (typeof headers["content-security-policy"] === "string") {
          headers["content-security-policy"] = localNewsCsp(headers["content-security-policy"]);
        }
        const contentType = String(headers["content-type"] || "").toLowerCase();
        if (contentType.includes("text/html")) {
          headers["cache-control"] = "no-store";
          delete headers.etag;
          delete headers["last-modified"];
          delete headers["content-length"];
        }
        if (!contentType.includes("text/html") || req.method === "HEAD") {
          res.writeHead(proxyRes.statusCode || 502, headers);
          proxyRes.pipe(res);
          return;
        }
        const chunks: Buffer[] = [];
        proxyRes.on("data", (chunk: Buffer | string) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
        proxyRes.on("end", () => {
          const body = cleanLocalNewsHtml(Buffer.concat(chunks).toString("utf8"), siteOrigin);
          delete headers["content-encoding"];
          delete headers["transfer-encoding"];
          headers["content-length"] = String(Buffer.byteLength(body));
          res.writeHead(proxyRes.statusCode || 502, headers);
          res.end(body);
        });
        proxyRes.on("error", () => {
          if (!res.headersSent) res.writeHead(502);
          res.end();
        });
      });
    },
  };
}

export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, process.cwd(), "VITE_");
  // Schedule/country reads use the current local backend helpers by default.
  // Other APIs use deployed public endpoints unless *_DEV_API_TARGET selects
  // a local Worker, as npm run dev:cloudflare does.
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
    plugins: [vue(), radioWidgetDev(!process.env.CMS_DEV_API_TARGET && !process.env.STAFF_DEV_API_TARGET)],
    resolve: {
      alias: { "@": fileURLToPath(new URL("../src", import.meta.url)) },
    },
    server: {
      host: true,
      port: 3000,
      proxy: {
        "/news": localNewsProxy(newsDevApiTarget, siteOrigin),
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
