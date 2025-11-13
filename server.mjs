#!/usr/bin/env node

// Custom development server for Rayan FM (Nuxt-like experience)
import { createServer } from "vite";
import { fileURLToPath, URL } from "url";
import path from "path";
import { readFile } from "fs/promises";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// MIME type fixes
const mimeTypes = {
  ".js": "application/javascript",
  ".mjs": "application/javascript",
  ".ts": "application/javascript", // Serve as JS after compilation
  ".vue": "application/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".html": "text/html",
  ".webp": "image/webp",
};

async function startDevServer() {
  try {
    console.log("🎵 Starting Rayan FM Development Server...");
    console.log("🔧 Nuxt-like configuration with MIME type fixes");

    const server = await createServer({
      configFile: path.resolve(__dirname, "vite.config.ts"),
      server: {
        port: 3000,
        host: true,
        open: true,
        cors: true,
        hmr: {
          overlay: true,
          port: 24678,
        },
        middlewareMode: false,
        // Custom middleware for MIME types
        middlewares: {
          use: (app) => {
            app.use((req, res, next) => {
              const ext = path.extname(req.url);
              const mimeType = mimeTypes[ext];

              if (mimeType && !res.getHeader("content-type")) {
                res.setHeader("content-type", mimeType);
              }

              // CORS headers
              res.setHeader("Access-Control-Allow-Origin", "*");
              res.setHeader(
                "Access-Control-Allow-Methods",
                "GET, POST, PUT, DELETE, OPTIONS"
              );
              res.setHeader(
                "Access-Control-Allow-Headers",
                "Content-Type, Authorization"
              );

              next();
            });
          },
        },
      },
      define: {
        __DEV__: true,
        __PREVIEW__: false,
        __NUXT_LIKE__: true,
      },
    });

    await server.listen();

    const info = server.config.server;
    const protocol = info.https ? "https" : "http";
    const host = info.host || "localhost";
    const port = info.port || 3000;

    console.log("");
    console.log("🎧 Rayan FM Development Server Ready!");
    console.log("📡 Broadcasting at:");
    console.log(`   ➜ Local:   ${protocol}://${host}:${port}/`);
    console.log(`   ➜ Network: ${protocol}://localhost:${port}/`);
    console.log("");
    console.log("🌟 Features:");
    console.log("   ✅ Hot Module Replacement (HMR)");
    console.log("   ✅ MIME Type Fixes");
    console.log("   ✅ CORS Enabled");
    console.log("   ✅ Shaka Player Support");
    console.log("   ✅ Arabic/English i18n");
    console.log("");
    console.log("📻 Ready to code your radio station!");
  } catch (error) {
    console.error("❌ Failed to start development server:", error);
    process.exit(1);
  }
}

async function startPreviewServer() {
  try {
    console.log("🎵 Starting Rayan FM Preview Server...");

    const { preview } = await import("vite");
    const server = await preview({
      configFile: path.resolve(__dirname, "vite.config.ts"),
      preview: {
        port: 4173,
        host: true,
        open: true,
        strictPort: false,
      },
    });

    console.log("📡 Rayan FM Preview Server Ready!");
    console.log("   ➜ Preview: http://localhost:4173/");
  } catch (error) {
    console.error("❌ Failed to start preview server:", error);
    process.exit(1);
  }
}

// Command line handling
const command = process.argv[2];

switch (command) {
  case "dev":
  case "development":
    startDevServer();
    break;
  case "preview":
    startPreviewServer();
    break;
  default:
    console.log("🎵 Rayan FM Server Commands:");
    console.log("  node server.mjs dev      - Start development server");
    console.log("  node server.mjs preview  - Start preview server");
    break;
}
