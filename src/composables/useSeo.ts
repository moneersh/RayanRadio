import { useHead } from '@unhead/vue';
import { useRoute } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { pageSeo } from '../seo/site';
import { seoLinks, seoMetaTags, serializeSchema } from '../seo/head';

/** One reactive source for runtime and build-time page metadata. */
export function useSeo() {
  const route = useRoute();
  const { locale } = useI18n();
  useHead(() => {
    const language = locale.value === 'en' ? 'en' : 'ar';
    const seo = pageSeo(route.path, language);
    return {
      title: seo.title,
      htmlAttrs: { lang: locale.value, dir: locale.value === 'ar' ? 'rtl' : 'ltr' },
      meta: seoMetaTags(seo, language),
      link: seoLinks(seo),
      script: [{ key: 'site-schema', type: 'application/ld+json', children: serializeSchema(seo.graph) }],
    };
  });
}
