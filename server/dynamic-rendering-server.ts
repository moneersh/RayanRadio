/**
 * Dynamic Rendering Server for Rayan FM
 * Pre-renders pages for search engines while serving SPA to users
 */

/* eslint-disable no-console */

import express from "express";
import {
  detectBot,
  shouldPrerender,
  detectDevice,
  detectLocale,
} from "./bot-detector";
import {
  PerformanceCache,
  BrowserPool,
  optimizePage,
  generateCacheKey,
} from "./performance";
import { sendEmail } from "./contact-api";
import compression from "compression";
import helmet from "helmet";
import cors from "cors";
import path from "path";
import { fileURLToPath } from "url";
import fs from "fs/promises";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = process.env.PORT || 8080;
const PUPPETEER_TIMEOUT = 15000;

// Performance optimizations
const performanceCache = new PerformanceCache(100, 24);
const browserPool = new BrowserPool(3);

async function prerenderPage(
  url: string,
  userAgent: string = ""
): Promise<string> {
  const cacheKey = generateCacheKey(url, userAgent);

  // Check performance cache first
  const cached = performanceCache.get(cacheKey);
  if (cached) {
    console.log(`📄 Serving cached page for: ${url}`);
    return cached.html;
  }

  console.log(`🔄 Pre-rendering page: ${url}`);

  try {
    const browser = await browserPool.getBrowser();
    const page = await browser.newPage();

    // Apply performance optimizations
    await optimizePage(page);

    // Set user agent
    if (userAgent) {
      await page.setUserAgent(userAgent);
    }

    // Navigate to the page
    await page.goto(url, {
      waitUntil: "networkidle0",
      timeout: PUPPETEER_TIMEOUT,
    });

    // Wait for Vue to fully render
    await page
      .waitForFunction(() => window.document.querySelector("#app") !== null, {
        timeout: 5000,
      })
      .catch(() => {
        console.log("⚠️ Vue app mount timeout, continuing anyway...");
      });

    // Wait a bit more for dynamic content
    await new Promise((resolve) => setTimeout(resolve, 2000));

    // Get the rendered HTML
    const html = await page.content();

    // Close the page and release browser
    await page.close();
    browserPool.releaseBrowser(browser);

    // Cache the result using performance cache
    performanceCache.set(cacheKey, html, userAgent, url);

    console.log(`✅ Successfully pre-rendered: ${url}`);
    return html;
  } catch (error) {
    console.error(`❌ Error pre-rendering ${url}:`, error);
    throw error;
  }
}

// Middleware
app.use(
  helmet({
    contentSecurityPolicy: false,
    crossOriginEmbedderPolicy: false,
  })
);
app.use(compression());
app.use(cors());

// Parse JSON bodies
app.use(express.json());

// Contact form API endpoint
app.options("/api/contact", cors());
app.post("/api/contact", async (req, res) => {
  // Set CORS headers
  res.header("Access-Control-Allow-Origin", "*");
  res.header("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.header("Access-Control-Allow-Headers", "Content-Type");

  try {
    const formData = req.body;

    // Validate required fields
    if (
      !formData.category ||
      !formData.name ||
      !formData.email ||
      !formData.message
    ) {
      return res.status(400).json({ error: "Missing required fields" });
    }

    // Validate email format
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(formData.email)) {
      return res.status(400).json({ error: "Invalid email format" });
    }

    // Send email
    const success = await sendEmail(formData);

    if (success) {
      res.json({ message: "Email sent successfully" });
    } else {
      res.status(500).json({ error: "Failed to send email" });
    }
  } catch (error) {
    console.error("Contact form error:", error);
    res.status(500).json({ error: "Internal server error" });
  }
});

// Health check endpoint
app.get("/api/health", (req, res) => {
  const cacheStats = performanceCache.getStats();
  const browserStats = browserPool.getStats();

  res.json({
    status: "ok",
    timestamp: new Date().toISOString(),
    cache: cacheStats,
    browsers: browserStats,
  });
});

// Cache management endpoint
app.get("/api/cache/clear", (req, res) => {
  performanceCache.clear();
  res.json({ message: "Cache cleared successfully" });
});

// Performance stats endpoint
app.get("/api/stats", (req, res) => {
  const cacheStats = performanceCache.getStats();
  const browserStats = browserPool.getStats();

  res.json({
    cache: cacheStats,
    browsers: browserStats,
    uptime: process.uptime(),
    memory: process.memoryUsage(),
  });
});

// Static files
app.use(express.static(path.join(__dirname, "../dist")));

// Dynamic rendering middleware - use app.use instead of app.get to avoid the path-to-regexp issue
app.use((req, res, next) => {
  // Skip API routes
  if (req.path.startsWith("/api/")) {
    return next();
  }

  const userAgent = req.get("User-Agent") || "";
  const botInfo = detectBot(userAgent);
  const deviceInfo = detectDevice(userAgent);
  const localeInfo = detectLocale(req.get("Accept-Language") || "");

  console.log(
    `🔍 Request: ${req.url} | Bot: ${botInfo.isBot} (${botInfo.name}) | Device: ${deviceInfo.type}`
  );

  // If it's a bot or prerender is requested, serve pre-rendered content
  if (shouldPrerender(userAgent, req.query as Record<string, string>)) {
    prerenderPage(`http://localhost:3000${req.path}`, userAgent)
      .then((html) => {
        // Add bot info as meta tags for debugging
        const enhancedHtml = html.replace(
          "</head>",
          `  <meta name="bot-detected" content="${botInfo.name}">
  <meta name="device-type" content="${deviceInfo.type}">
  <meta name="locale-detected" content="${localeInfo.region}">
  <meta name="prerender-timestamp" content="${new Date().toISOString()}">
</head>`
        );

        res.set("Content-Type", "text/html");
        res.set("Cache-Control", "public, max-age=3600");
        res.send(enhancedHtml);
      })
      .catch((error) => {
        console.error("❌ Pre-rendering failed:", error);
        next();
      });
  } else {
    // For regular users, serve the SPA
    next();
  }
});

// Fallback to index.html for SPA routing
app.use((req, res) => {
  const indexPath = path.join(__dirname, "../dist/index.html");
  fs.readFile(indexPath, "utf8")
    .then((html) => res.send(html))
    .catch((error) => {
      console.error("❌ Error serving index.html:", error);
      res.status(500).send("Server Error");
    });
});

// Graceful shutdown
process.on("SIGINT", async () => {
  console.log("🛑 Shutting down server...");
  await browserPool.closeAll();
  process.exit(0);
});

process.on("SIGTERM", async () => {
  console.log("🛑 Received SIGTERM, shutting down...");
  await browserPool.closeAll();
  process.exit(0);
});

// Start server
app.listen(PORT, () => {
  console.log("🎵 Rayan FM Dynamic Rendering Server");
  console.log(`📡 Server running on port ${PORT}`);
  console.log("🤖 Dynamic rendering enabled for search engines");
  console.log("⚡ SPA mode for regular users");
  console.log(`🌐 Health check: http://localhost:${PORT}/api/health`);
});

export default app;
