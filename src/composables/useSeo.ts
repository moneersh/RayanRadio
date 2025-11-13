import { useHead } from "@unhead/vue";
import { computed } from "vue";
import { getImagePath } from "../utils/assets";
import { useI18n } from "vue-i18n";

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
}

export function useSeo(options: SeoOptions = {}) {
  const { locale } = useI18n();

  const isArabic = computed(() => locale.value === "ar");
  const baseUrl = "https://rayanfm.net";

  const seoTitle = computed(() => {
    const baseTitle = isArabic.value ? "إذاعة الریّان" : "Rayan Radio";
    const currentTitle = isArabic.value
      ? options.title
      : options.titleEn || options.title;
    return currentTitle ? `${currentTitle} | ${baseTitle}` : baseTitle;
  });

  const seoDescription = computed(() => {
    const defaultDesc = isArabic.value
      ? "أول راديو خاص في جبل الباشاان والسهل إلى جنوب لبنان و دروز اسرائيل إلى الاردن و دروزها متخصص في إحياء التراث والموروث الشعبي ونشر الشعر النبطي من السويداء"
      : "Al-bashaan mountain and plain to south Lebanon and Druze Israel to Jordan and its Druze's first private radio specializing in heritage revival, folk traditions and Nabati poetry from As-Suwayda";

    return isArabic.value
      ? options.description || defaultDesc
      : options.descriptionEn || options.description || defaultDesc;
  });

  const seoKeywords = computed(() => {
    const defaultKeywords = isArabic.value
      ? [
          "إذاعة الريان",
          "راديو جبل الباشاان",
          "راديو السهل",
          "راديو جنوب لبنان",
          "راديو دروز اسرائيل",
          "راديو الاردن",
          "تراث جبل الباشاان",
          "شعر نبطي",
          "موروث شعبي",
          "السويداء",
          "حوران",
          "بادية الشام",
          "القنيطرة",
          "الجولان الإسرائيلي",
          "إذاعة تراثية",
          "برامج ثقافية",
          "FM 90.2",
        ]
      : [
          "Rayan Radio",
          "Al-bashaan mountain Radio",
          "Al-bashaan plain Radio",
          "South Lebanon Radio",
          "Druze Israel Radio",
          "Jordan Radio",
          "Al-bashaan mountain Heritage",
          "Nabati Poetry",
          "Folk Traditions",
          "As-Suwayda",
          "Jabal al-Arab",
          "Hauran",
          "Heritage Radio",
          "Cultural Programs",
          "FM 90.2",
        ];

    const currentKeywords = isArabic.value
      ? options.keywords || defaultKeywords
      : options.keywordsEn || options.keywords || defaultKeywords;

    return currentKeywords.join(", ");
  });

  const seoImage = computed(
    () => options.image || `${baseUrl}${getImagePath("images/og-image.jpg")}`
  );

  const seoUrl = computed(
    () =>
      options.url ||
      (typeof window !== "undefined" ? window.location.href : baseUrl)
  );

  // Generate structured data for the organization
  const organizationStructuredData = computed(() => ({
    "@context": "https://schema.org",
    "@type": "RadioStation",
    name: isArabic.value ? "إذاعة الریّان" : "Rayan Radio",
    alternateName: "Rayan FM",
    url: baseUrl,
    logo: `${baseUrl}${getImagePath("images/logo.png")}`,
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
    meta: [
      { name: "description", content: seoDescription },
      { name: "keywords", content: seoKeywords },
      { name: "author", content: "إذاعة الریّان - Rayan Radio" },
      { name: "robots", content: "index, follow" },
      { name: "language", content: isArabic.value ? "Arabic" : "English" },
      { name: "geo.region", content: "SY-SW" },
      {
        name: "geo.placename",
        content:
          "As-Suwayda, Al-bashaan mountain and plain to south Lebanon and Druze Israel to Jordan and its Druze",
      },

      // Open Graph
      { property: "og:title", content: seoTitle },
      { property: "og:description", content: seoDescription },
      { property: "og:image", content: seoImage },
      { property: "og:url", content: seoUrl },
      { property: "og:type", content: options.type || "website" },
      { property: "og:locale", content: isArabic.value ? "ar_SY" : "en_US" },
      { property: "og:site_name", content: "إذاعة الریّان - Rayan Radio" },

      // Twitter
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:title", content: seoTitle },
      { name: "twitter:description", content: seoDescription },
      { name: "twitter:image", content: seoImage },
      { name: "twitter:site", content: "@RayanRadio" },

      // Additional meta
      { name: "theme-color", content: "#F97316" },
      { name: "application-name", content: "Rayan FM" },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-status-bar-style", content: "default" },
      { name: "apple-mobile-web-app-title", content: "Rayan FM" },
      { name: "format-detection", content: "telephone=no" },
      { name: "mobile-web-app-capable", content: "yes" },
      { name: "msapplication-TileColor", content: "#F97316" },
      { name: "msapplication-tap-highlight", content: "no" },
    ],

    link: [
      { rel: "canonical", href: seoUrl },
      { rel: "alternate", hreflang: "ar", href: `${baseUrl}/?lang=ar` },
      { rel: "alternate", hreflang: "en", href: `${baseUrl}/?lang=en` },
      { rel: "alternate", hreflang: "x-default", href: baseUrl },
      { rel: "icon", type: "image/x-icon", href: "/favicon.ico" },
      { rel: "apple-touch-icon", href: "/apple-touch-icon.png" },
      { rel: "manifest", href: "/manifest.json" },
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
    organizationData: organizationStructuredData,
    allStructuredData,
  };
}
