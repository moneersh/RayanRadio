import { useHead } from '@unhead/vue';
import { useRoute } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { pageSeo } from '../seo/site';

/** One reactive source for runtime and build-time page metadata. */
export function useSeo() {
  const route = useRoute();
  const { locale } = useI18n();
  useHead(() => {
    const seo = pageSeo(route.path, locale.value === 'en' ? 'en' : 'ar');
    return {
      title: seo.title,
      htmlAttrs: { lang: locale.value, dir: locale.value === 'ar' ? 'rtl' : 'ltr' },
      meta: [
        { name: 'description', content: seo.description },
        { name: 'robots', content: seo.noindex ? 'noindex, follow' : 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1' },
        { property: 'og:title', content: seo.title },
        { property: 'og:description', content: seo.description },
        { property: 'og:url', content: seo.url },
        { property: 'og:image', content: seo.image },
        { property: 'og:image:alt', content: seo.imageAlt },
        ...(seo.imageWidth && seo.imageHeight ? [
          { property: 'og:image:width', content: String(seo.imageWidth) },
          { property: 'og:image:height', content: String(seo.imageHeight) },
        ] : []),
        { property: 'og:type', content: 'website' },
        { property: 'og:site_name', content: 'Rayan FM' },
        { property: 'og:locale', content: locale.value === 'ar' ? 'ar_SY' : 'en_US' },
        { property: 'og:locale:alternate', content: locale.value === 'ar' ? 'en_US' : 'ar_SY' },
        { name: 'twitter:card', content: 'summary_large_image' },
        { name: 'twitter:title', content: seo.title },
        { name: 'twitter:description', content: seo.description },
        { name: 'twitter:image', content: seo.image },
        { name: 'twitter:image:alt', content: seo.imageAlt },
      ],
      link: [{ rel: 'canonical', href: seo.url }, ...(!seo.noindex ? seo.alternates.map(item => ({ rel: 'alternate', ...item })) : [])],
      script: [{ key: 'site-schema', type: 'application/ld+json', children: JSON.stringify({ '@context': 'https://schema.org', '@graph': seo.graph }).replace(/</g, '\\u003c') }],
    };
  });
}
