import { createRouter, createWebHistory } from 'vue-router';
import i18n from '../i18n';
import { routes } from './routes';
import { localizedPath } from '../seo/site';

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes,
  scrollBehavior(to, from, savedPosition) {
    if (savedPosition) return savedPosition;
    if (to.hash) return { el: to.hash, behavior: 'smooth', top: 112 };
    return { top: 0 };
  },
});
router.beforeEach(to => {
  const lower = to.path.toLowerCase();
  if (lower !== to.path && /^\/(?:en\/)?(?:about|programs|contact|privacy-policy|terms-of-service)(?:\/|$)/.test(lower)) {
    return { path: lower, query: to.query, hash: to.hash, replace: true };
  }
  // Preserve legacy language links while moving them to crawlable static URLs.
  if (to.query.lang === 'ar' || to.query.lang === 'en') {
    const { lang, ...query } = to.query;
    return { path: localizedPath(to.path, String(lang)), query, hash: to.hash, replace: true };
  }
  i18n.global.locale.value = /^\/en(?:\/|$)/.test(to.path) ? 'en' : 'ar';
});
export default router;
