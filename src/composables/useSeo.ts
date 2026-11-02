import { useHead } from "@unhead/vue";
import { computed } from "vue";
import { getImagePath } from "../utils/assets";
import { useI18n } from "vue-i18n";
import logoUrl from "../assets/logos/logo.png";

interface SeoOptions {
  title?: string;
  titleEn?: string;
  description?: string;
  descriptionEn?: string;
  image?: string;
  url?: string;
  type?: string;
  keywords?: string[];
  keywordsEn?: string[];
  structuredData?: Record<string, unknown>;
  breadcrumbs?: Array<{ name: string; url: string }>;
  ogTitle?: string;
  ogDescription?: string;
  twitterTitle?: string;
  twitterDescription?: string;
  noindex?: boolean;
  canonicalUrl?: string;
}

export function useSeo(options: SeoOptions = {}) {
  const { locale, t } = useI18n();

  const isArabic = computed(() => locale.value === "ar");
  const baseUrl = "https://rayanfm.net";

  // Get base SEO configuration from i18n
  const siteName = computed(() => t("seo.siteName"));
  const seoAuthor = computed(() => t("seo.author"));
  const twitterHandle = computed(() => t("seo.twitterHandle"));

  const seoTitle = computed(() => {
    const currentTitle = isArabic.value
      ? options.title
      : options.titleEn || options.title;
    if (!currentTitle) {
      return siteName.value;
    }

    return currentTitle.includes(siteName.value)
      ? currentTitle
      : `${currentTitle} | ${siteName.value}`;
  });

  const seoDescription = computed(() => {
    const defaultDesc = t("seo.baseDescription");
    return isArabic.value
      ? options.description || defaultDesc
      : options.descriptionEn || options.description || defaultDesc;
  });

  const seoKeywords = computed(() => {
    const defaultKeywords = t("seo.keywords")
      .split(",")
      .map((keyword) => keyword.trim())
      .filter(Boolean);
    const customKeywords =
      (isArabic.value
        ? options.keywords
        : options.keywordsEn || options.keywords) ?? [];

    return [...new Set([...customKeywords, ...defaultKeywords])]
      .map((keyword) => keyword.trim())
      .filter(Boolean)
      .join(", ");
  });

  const seoImage = computed(
    () => options.image || `${baseUrl}${getImagePath("images/og-image.jpg")}`,
  );

  const seoUrl = computed(
    () =>
      options.canonicalUrl ||
      options.url ||
      (typeof window !== "undefined" ? window.location.href : baseUrl),
  );

  // Open Graph titles and descriptions (can be different from meta)
  const ogTitle = computed(() => options.ogTitle || seoTitle.value);
  const ogDescription = computed(
    () => options.ogDescription || seoDescription.value,
  );

  // Twitter Card titles and descriptions
  const twitterTitle = computed(() => options.twitterTitle || ogTitle.value);
  const twitterDescription = computed(
    () => options.twitterDescription || ogDescription.value,
  );

  // Generate structured data for the organization
  const organizationStructuredData = computed(() => ({
    "@context": "https://schema.org",
    "@type": "RadioStation",
    name: siteName.value,
    alternateName: "Rayan FM",
    url: baseUrl,
    logo: new URL(logoUrl, `${baseUrl}/`).href,
    description: seoDescription.value,
    address: {
      "@type": "PostalAddress",
      addressCountry: "SY",
      addressRegion: "As-Suwayda",
      addressLocality: "As-Suwayda",
    },
    geo: {
      "@type": "GeoCoordinates",
      latitude: 32.7,
      longitude: 36.6,
    },
    broadcastFrequency: "90.2 FM",
    broadcastTimezone: "Asia/Damascus",
    inLanguage: isArabic.value ? "ar" : "en",
    audience: {
      "@type": "Audience",
      geographicArea: {
        "@type": "Place",
        name: isArabic.value
          ? "جبل الباشاان والسهل إلى جنوب لبنان و دروز اسرائيل إلى الاردن"
          : "Al-bashaan mountain and plain to south Lebanon and Druze Israel to Jordan",
      },
    },
    genre: [
      isArabic.value ? "تراث شعبي" : "Folk Heritage",
      isArabic.value ? "شعر نبطي" : "Nabati Poetry",
      isArabic.value ? "موروث ثقافي" : "Cultural Heritage",
    ],
    sameAs: [
      "https://www.facebook.com/RayanRadioFM",
      "https://twitter.com/RayanRadio",
      "https://www.instagram.com/rayanradio",
      "https://www.youtube.com/@rayanradio",
    ],
    contactPoint: {
      "@type": "ContactPoint",
      telephone: "+963-16-222222",
      contactType: "customer service",
      areaServed: "SY",
      availableLanguage: ["ar", "en"],
    },
  }));

  // Generate breadcrumb structured data
  const breadcrumbStructuredData = computed(() => {
    if (!options.breadcrumbs || options.breadcrumbs.length === 0) return null;

    return {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: options.breadcrumbs.map((item, index) => ({
        "@type": "ListItem",
        position: index + 1,
        name: item.name,
        item: item.url,
      })),
    };
  });

  // Combine all structured data
  const allStructuredData = computed(() => {
    const data: Array<Record<string, unknown>> = [
      organizationStructuredData.value,
    ];

    if (breadcrumbStructuredData.value) {
      data.push(breadcrumbStructuredData.value);
    }

    if (options.structuredData) {
      data.push(options.structuredData);
    }

    return data;
  });

  useHead({
    title: seoTitle.value,
    htmlAttrs: {
      lang: isArabic.value ? "ar" : "en",
      dir: isArabic.value ? "rtl" : "ltr",
    },
    meta: [
      // Basic meta tags
      { name: "description", content: seoDescription },
      { name: "keywords", content: seoKeywords },
      { name: "author", content: seoAuthor },
      {
        name: "robots",
        content: options.noindex ? "noindex, nofollow" : "index, follow",
      },
      { name: "language", content: isArabic.value ? "Arabic" : "English" },
      { name: "geo.region", content: "SY-SW" },
      { name: "geo.placename", content: "As-Suwayda, Al-bashaan mountain" },
      { name: "geo.position", content: "32.7;36.6" },
      { name: "ICBM", content: "32.7, 36.6" },

      // Open Graph meta tags
      { property: "og:title", content: ogTitle },
      { property: "og:description", content: ogDescription },
      { property: "og:image", content: seoImage },
      { property: "og:image:alt", content: t("seo.ogImageAlt") },
      { property: "og:url", content: seoUrl },
      { property: "og:type", content: options.type || "website" },
      { property: "og:locale", content: isArabic.value ? "ar_SY" : "en_US" },
      {
        property: "og:locale:alternate",
        content: isArabic.value ? "en_US" : "ar_SY",
      },
      { property: "og:site_name", content: siteName },

      // Twitter Card meta tags
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:site", content: twitterHandle },
      { name: "twitter:creator", content: twitterHandle },
      { name: "twitter:title", content: twitterTitle },
      { name: "twitter:description", content: twitterDescription },
      { name: "twitter:image", content: seoImage },
      { name: "twitter:image:alt", content: t("seo.ogImageAlt") },

      // Mobile & PWA meta tags
      { name: "theme-color", content: "#25397C" },
      { name: "application-name", content: "Rayan FM" },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-status-bar-style", content: "default" },
      { name: "apple-mobile-web-app-title", content: "Rayan FM" },
      { name: "format-detection", content: "telephone=no" },
      { name: "mobile-web-app-capable", content: "yes" },
      { name: "msapplication-TileColor", content: "#25397C" },
      { name: "msapplication-tap-highlight", content: "no" },

      // Additional SEO tags
      { name: "revisit-after", content: "7 days" },
      { name: "distribution", content: "global" },
      { name: "rating", content: "general" },
      { name: "HandheldFriendly", content: "True" },
      { name: "MobileOptimized", content: "320" },
    ],

    link: [
      // Canonical URL
      { rel: "canonical", href: seoUrl },

      // Alternate language versions (hreflang)
      { rel: "alternate", hreflang: "ar", href: `${baseUrl}/?lang=ar` },
      { rel: "alternate", hreflang: "en", href: `${baseUrl}/?lang=en` },
      { rel: "alternate", hreflang: "x-default", href: baseUrl },

      // Icons and manifest
      { rel: "icon", type: "image/x-icon", href: "/favicon.ico" },
      { rel: "manifest", href: "/manifest.json" },

      // Preconnect for performance
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      {
        rel: "preconnect",
        href: "https://fonts.gstatic.com",
        crossorigin: "anonymous",
      },
      { rel: "dns-prefetch", href: "https://www.google-analytics.com" },
    ],

    script: allStructuredData.value.map((data) => ({
      type: "application/ld+json",
      children: JSON.stringify(data),
    })),
  });

  return {
    setSeoTitle: (title: string) => (options.title = title),
    setSeoDescription: (description: string) =>
      (options.description = description),
    setSeoImage: (image: string) => (options.image = image),
    setStructuredData: (data: Record<string, unknown>) =>
      (options.structuredData = data),
    setBreadcrumbs: (breadcrumbs: Array<{ name: string; url: string }>) =>
      (options.breadcrumbs = breadcrumbs),
    setOgTitle: (title: string) => (options.ogTitle = title),
    setOgDescription: (description: string) =>
      (options.ogDescription = description),
    setKeywords: (keywords: string[]) => (options.keywords = keywords),
    organizationData: organizationStructuredData,
    allStructuredData,
  };
}
