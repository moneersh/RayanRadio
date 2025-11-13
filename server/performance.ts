/**
 * Performance optimization utilities for dynamic rendering
 */

import { Browser, Page } from "puppeteer";

export interface CacheEntry {
  html: string;
  timestamp: number;
  userAgent: string;
  url: string;
  size: number;
}

export class PerformanceCache {
  private cache = new Map<string, CacheEntry>();
  private readonly maxSize: number;
  private readonly ttl: number;

  constructor(maxSize = 100, ttlHours = 24) {
    this.maxSize = maxSize;
    this.ttl = ttlHours * 60 * 60 * 1000; // Convert to milliseconds
  }

  get(key: string): CacheEntry | undefined {
    const entry = this.cache.get(key);

    if (!entry) return undefined;

    // Check if entry is expired
    if (Date.now() - entry.timestamp > this.ttl) {
      this.cache.delete(key);
      return undefined;
    }

    return entry;
  }

  set(key: string, html: string, userAgent: string, url: string): void {
    // Clean up expired entries before adding new ones
    this.cleanup();

    // If cache is at max size, remove oldest entry
    if (this.cache.size >= this.maxSize) {
      this.evictOldest();
    }

    const entry: CacheEntry = {
      html,
      timestamp: Date.now(),
      userAgent,
      url,
      size: html.length,
    };

    this.cache.set(key, entry);
  }

  private cleanup(): void {
    const now = Date.now();
    for (const [key, entry] of this.cache.entries()) {
      if (now - entry.timestamp > this.ttl) {
        this.cache.delete(key);
      }
    }
  }

  private evictOldest(): void {
    let oldestKey = "";
    let oldestTime = Date.now();

    for (const [key, entry] of this.cache.entries()) {
      if (entry.timestamp < oldestTime) {
        oldestTime = entry.timestamp;
        oldestKey = key;
      }
    }

    if (oldestKey) {
      this.cache.delete(oldestKey);
    }
  }

  clear(): void {
    this.cache.clear();
  }

  getStats() {
    let totalSize = 0;
    for (const entry of this.cache.values()) {
      totalSize += entry.size;
    }

    return {
      size: this.cache.size,
      maxSize: this.maxSize,
      totalMemoryUsage: totalSize,
      averageEntrySize: this.cache.size > 0 ? totalSize / this.cache.size : 0,
    };
  }
}

export class BrowserPool {
  private browsers: Browser[] = [];
  private freeBrowsers: Browser[] = [];
  private readonly maxBrowsers: number;
  private browserConfig: Record<string, unknown>;

  constructor(maxBrowsers = 3, browserConfig = {}) {
    this.maxBrowsers = maxBrowsers;
    this.browserConfig = {
      headless: true,
      args: [
        "--no-sandbox",
        "--disable-setuid-sandbox",
        "--disable-dev-shm-usage",
        "--disable-gpu",
        "--no-first-run",
        "--no-zygote",
        "--single-process",
        "--disable-web-security",
        "--disable-features=VizDisplayCompositor",
      ],
      ...browserConfig,
    };
  }

  async getBrowser(): Promise<Browser> {
    // Return free browser if available
    if (this.freeBrowsers.length > 0) {
      return this.freeBrowsers.pop()!;
    }

    // Create new browser if under limit
    if (this.browsers.length < this.maxBrowsers) {
      const puppeteer = await import("puppeteer");
      const browser = await puppeteer.default.launch(this.browserConfig);
      this.browsers.push(browser);
      return browser;
    }

    // Wait for a browser to become available
    return new Promise((resolve) => {
      const checkForBrowser = () => {
        if (this.freeBrowsers.length > 0) {
          resolve(this.freeBrowsers.pop()!);
        } else {
          setTimeout(checkForBrowser, 100);
        }
      };
      checkForBrowser();
    });
  }

  releaseBrowser(browser: Browser): void {
    if (this.browsers.includes(browser)) {
      this.freeBrowsers.push(browser);
    }
  }

  async closeAll(): Promise<void> {
    for (const browser of this.browsers) {
      await browser.close();
    }
    this.browsers = [];
    this.freeBrowsers = [];
  }

  getStats() {
    return {
      total: this.browsers.length,
      free: this.freeBrowsers.length,
      busy: this.browsers.length - this.freeBrowsers.length,
      maxBrowsers: this.maxBrowsers,
    };
  }
}

export async function optimizePage(page: Page): Promise<void> {
  // Block unnecessary resources to speed up rendering
  await page.setRequestInterception(true);

  page.on("request", (req) => {
    const resourceType = req.resourceType();
    const url = req.url();

    // Block ads, analytics, and other non-essential resources
    if (
      (resourceType === "image" && !url.includes("og-image")) ||
      resourceType === "media" ||
      resourceType === "font" ||
      url.includes("google-analytics") ||
      url.includes("googletagmanager") ||
      url.includes("facebook.com") ||
      url.includes("twitter.com") ||
      url.includes("linkedin.com")
    ) {
      req.abort();
    } else {
      req.continue();
    }
  });

  // Set cache headers for better performance
  await page.setCacheEnabled(true);

  // Optimize viewport for faster rendering
  await page.setViewport({
    width: 1200,
    height: 800,
    deviceScaleFactor: 1,
  });
}

export function generateCacheKey(url: string, userAgent: string): string {
  // Create a simple hash for the cache key
  const str = `${url}-${userAgent}`;
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    const char = str.charCodeAt(i);
    hash = (hash << 5) - hash + char;
    hash = hash & hash; // Convert to 32-bit integer
  }
  return Math.abs(hash).toString(36);
}
