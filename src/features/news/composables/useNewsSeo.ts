import { useHead } from '@unhead/vue';
import { type Ref } from 'vue';
import type { NewsAlternate, NewsLocale } from '../types/news';
import { serializeSchema } from '../../../seo/head';

export interface NewsSeo {
  title: string;
  description: string;
  url: string;
  locale: NewsLocale;
  contentLanguage?: NewsLocale;
  image?: string;
  noindex?: boolean;
  article?: boolean;
  publishedAt?: string | null;
  updatedAt?: string | null;
  alternates?: NewsAlternate[];
  graph?: Record<string, unknown>[];
}

export function useNewsSeo(value: Ref<NewsSeo>) {
  useHead(() => {
    const seo = value.value;
    const image = seo.image || 'https://rayanfm.net/assets/logos/rayan-preview.png';
    return {
      title: seo.title,
      htmlAttrs: { lang: seo.locale, dir: seo.locale === 'ar' ? 'rtl' : 'ltr' },
      meta: [
        { name: 'description', content: seo.description },
        { name: 'robots', content: seo.noindex ? 'noindex, follow' : 'index, follow, max-image-preview:large' },
        { property: 'og:site_name', content: 'Rayan FM' },
        { property: 'og:type', content: seo.article ? 'article' : 'website' },
        { property: 'og:title', content: seo.title },
        { property: 'og:description', content: seo.description },
        { property: 'og:url', content: seo.url },
        { property: 'og:image', content: image },
        { property: 'og:image:alt', content: seo.title },
        { property: 'og:locale', content: (seo.contentLanguage || seo.locale) === 'ar' ? 'ar_SY' : 'en_US' },
        { name: 'twitter:card', content: 'summary_large_image' },
        { name: 'twitter:title', content: seo.title },
        { name: 'twitter:description', content: seo.description },
        { name: 'twitter:image', content: image },
        ...(seo.publishedAt ? [{ property: 'article:published_time', content: seo.publishedAt }] : []),
        ...(seo.updatedAt ? [{ property: 'article:modified_time', content: seo.updatedAt }] : []),
      ],
      link: [
        { rel: 'canonical', href: seo.url },
        ...(!seo.noindex ? (seo.alternates || []).map(item => ({ rel: 'alternate', hreflang: item.language, href: item.url })) : []),
        { rel: 'alternate', type: 'application/rss+xml', title: 'Rayan FM News', href: `https://rayanfm.net/news/rss.xml${seo.locale === 'en' ? '?lang=en' : ''}` },
      ],
      script: [{ key: 'site-schema', type: 'application/ld+json', children: serializeSchema(seo.noindex ? [] : seo.graph || []) }],
    };
  });
}
