// vite.config.server.js - Additional server configuration for MIME type fixes
import { createServer } from "vite";
import { fileURLToPath, URL } from "node:url";

// Custom MIME type configuration for preview server
export const customMimeTypes = {
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".ts": "text/typescript",
  ".tsx": "text/tsx",
  ".jsx": "text/jsx",
  ".css": "text/css",
  ".json": "application/json",
  ".vue": "text/plain",
  ".webp": "image/webp",
  ".mp4": "video/mp4",
  ".mp3": "audio/mpeg",
};

// Custom middleware to fix MIME types
export const mimeFixMiddleware = (req, res, next) => {
  const ext = req.url.split(".").pop();
  const mimeType = customMimeTypes[`.${ext}`];

  if (mimeType && !res.getHeader("Content-Type")) {
    res.setHeader("Content-Type", mimeType);
  }

  next();
};

// Development server factory (Nuxt-like)
export async function createDevServer(options = {}) {
  const server = await createServer({
    configFile: fileURLToPath(new URL("./vite.config.ts", import.meta.url)),
    server: {
      middlewareMode: false,
      hmr: {
        port: 24678,
        overlay: true,
      },
      ...options.server,
    },
  });

  return server;
}

// Preview server factory with MIME fix
export async function createPreviewServer(options = {}) {
  const { preview } = await import("vite");

  return preview({
    configFile: fileURLToPath(new URL("./vite.config.ts", import.meta.url)),
    preview: {
      port: 4173,
      host: true,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
      },
      ...options.preview,
    },
  });
}
