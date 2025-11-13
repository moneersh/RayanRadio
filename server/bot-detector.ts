/**
 * Bot Detection Utility for Dynamic Rendering
 * Detects search engine crawlers and social media bots
 */

export interface BotInfo {
  name: string;
  type: "search" | "social" | "bot";
  isBot: boolean;
  userAgent: string;
}

const SEARCH_ENGINE_BOTS = [
  "googlebot",
  "bingbot",
  "slurp", // Yahoo
  "duckduckbot",
  "baiduspider",
  "yandexbot",
  "sogou",
  "exabot",
  "facebot",
  "ia_archiver",
  "msnbot",
  "naverbot",
  "pingdom",
  "prerender",
];

const SOCIAL_MEDIA_BOTS = [
  "facebookexternalhit",
  "twitterbot",
  "linkedinbot",
  "whatsapp",
  "telegrambot",
  "skypeuripreview",
  "slackbot",
  "discordbot",
  "redditbot",
  "pinterestbot",
  "tumblr",
  "applebot",
];

const OTHER_BOTS = [
  "bot",
  "crawler",
  "spider",
  "scraper",
  "check",
  "monitoring",
  "validator",
  "lighthouse",
  "pagespeed",
];

/**
 * Detects if the user agent belongs to a search engine or social media bot
 */
export function detectBot(userAgent: string = ""): BotInfo {
  const ua = userAgent.toLowerCase();

  // Check for search engine bots
  for (const bot of SEARCH_ENGINE_BOTS) {
    if (ua.includes(bot)) {
      return {
        name: bot,
        type: "search",
        isBot: true,
        userAgent,
      };
    }
  }

  // Check for social media bots
  for (const bot of SOCIAL_MEDIA_BOTS) {
    if (ua.includes(bot)) {
      return {
        name: bot,
        type: "social",
        isBot: true,
        userAgent,
      };
    }
  }

  // Check for other bots
  for (const bot of OTHER_BOTS) {
    if (ua.includes(bot)) {
      return {
        name: bot,
        type: "bot",
        isBot: true,
        userAgent,
      };
    }
  }

  return {
    name: "user",
    type: "search",
    isBot: false,
    userAgent,
  };
}

/**
 * Checks if the request should be pre-rendered
 */
export function shouldPrerender(
  userAgent: string = "",
  query: Record<string, string> = {}
): boolean {
  // Force prerendering with query parameter
  if (query._escaped_fragment_ !== undefined || query.prerender === "1") {
    return true;
  }

  const botInfo = detectBot(userAgent);
  return botInfo.isBot;
}

/**
 * Device detection utility
 */
export interface DeviceInfo {
  type: "desktop" | "mobile" | "tablet";
  os: string;
  browser: string;
  isMobile: boolean;
  isTablet: boolean;
  isDesktop: boolean;
}

export function detectDevice(userAgent: string = ""): DeviceInfo {
  const ua = userAgent.toLowerCase();

  const isMobile = /mobile|android|iphone|ipod|blackberry|iemobile/.test(ua);
  const isTablet = /tablet|ipad/.test(ua);
  const isDesktop = !isMobile && !isTablet;

  let os = "Unknown";
  if (/android/.test(ua)) os = "Android";
  else if (/iphone|ipad|ipod/.test(ua)) os = "iOS";
  else if (/windows/.test(ua)) os = "Windows";
  else if (/mac/.test(ua)) os = "macOS";
  else if (/linux/.test(ua)) os = "Linux";

  let browser = "Unknown";
  if (/chrome/.test(ua)) browser = "Chrome";
  else if (/firefox/.test(ua)) browser = "Firefox";
  else if (/safari/.test(ua)) browser = "Safari";
  else if (/edge/.test(ua)) browser = "Edge";

  return {
    type: isMobile ? "mobile" : isTablet ? "tablet" : "desktop",
    os,
    browser,
    isMobile,
    isTablet,
    isDesktop,
  };
}

/**
 * Locale detection utility
 */
export interface LocaleInfo {
  language: string;
  country: string;
  region: string;
  isRTL: boolean;
}

export function detectLocale(acceptLanguage: string = ""): LocaleInfo {
  const lang = acceptLanguage.split(",")[0]?.split("-")[0] || "en";
  const country = acceptLanguage.split(",")[0]?.split("-")[1] || "US";

  const rtlLanguages = ["ar", "he", "fa", "ur", "ku", "dv"];
  const isRTL = rtlLanguages.includes(lang);

  return {
    language: lang,
    country: country.toUpperCase(),
    region: `${lang}-${country.toUpperCase()}`,
    isRTL,
  };
}
