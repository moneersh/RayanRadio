import type { PageSeo, SiteLocale } from './site';

/** Use the same search and social tags in generated HTML and client navigation. */
export function seoMetaTags(seo: PageSeo, locale: SiteLocale) {
  return [
    { name: 'description', content: seo.description },
    { name: 'robots', content: seo.noindex ? 'noindex, follow' : 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1' },
    { property: 'og:title', content: seo.ogTitle },
    { property: 'og:description', content: seo.ogDescription },
    { property: 'og:url', content: seo.url },
    { property: 'og:image', content: seo.image },
    { property: 'og:image:alt', content: seo.imageAlt },
    ...(seo.imageWidth && seo.imageHeight ? [
      { property: 'og:image:width', content: String(seo.imageWidth) },
      { property: 'og:image:height', content: String(seo.imageHeight) },
    ] : []),
    { property: 'og:type', content: seo.ogType || 'website' },
    ...(seo.publishedTime ? [{ property: 'article:published_time', content: seo.publishedTime }] : []),
    ...(seo.modifiedTime ? [{ property: 'article:modified_time', content: seo.modifiedTime }] : []),
    { property: 'og:site_name', content: 'Rayan FM' },
    { property: 'og:locale', content: locale === 'ar' ? 'ar_SY' : 'en_US' },
    { property: 'og:locale:alternate', content: locale === 'ar' ? 'en_US' : 'ar_SY' },
    { name: 'twitter:card', content: 'summary_large_image' },
    { name: 'twitter:title', content: seo.ogTitle },
    { name: 'twitter:description', content: seo.ogDescription },
    { name: 'twitter:image', content: seo.image },
    { name: 'twitter:image:alt', content: seo.imageAlt },
  ];
}

export function seoLinks(seo: PageSeo) {
  return [
    { rel: 'canonical', href: seo.url },
    ...(!seo.noindex ? seo.alternates.map(item => ({ rel: 'alternate', ...item })) : []),
  ];
}

/** Keep JSON data intact while preventing an HTML parser from closing the script. */
export function serializeSchema(graph: Record<string, unknown>[]) {
  return JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }).replace(/</g, '\\u003c');
}
