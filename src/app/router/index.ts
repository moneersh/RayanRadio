import { createRouter, createWebHistory } from 'vue-router';
import { nextTick } from 'vue';
import i18n from '../../i18n';
import { routes } from './routes';
import { activeStaff, localizedPath, programPath, resolveLegacyPage, resolveProgram } from '../../seo/site';
import { createPageScroll } from '../../utils/pageScroll';
import { requiresPrivateDocumentNavigation } from '../../features/careers/utils/recruitmentPrivacy';
import { staffProfileMatches, staffProfilePath } from '../../../shared/staff-profile.mjs';
import { teamDirectoryPath } from '../../../shared/team-directory.mjs';
import { newsCanonicalPath, newsRouteLocale } from '../../features/news/utils/newsRoutes';

const history = createWebHistory(import.meta.env.BASE_URL);
const pageScroll = createPageScroll();

const router = createRouter({
  history,
  routes,
  async scrollBehavior(to, _from, savedPosition): Promise<false> {
    // Initial navigation completes before main.ts mounts App. One additional
    // tick also lets the destination's content render inside the scroller.
    await nextTick();
    if (router.currentRoute.value !== to) return false;
    if ((savedPosition || to.hash) && typeof document !== 'undefined') {
      // Font changes can alter document height and anchor positions, especially
      // when returning to Arabic content after switching languages.
      document.querySelector<HTMLElement>('[data-page-scroll]')?.getBoundingClientRect();
      if (document.fonts?.status === 'loading') await document.fonts.ready;
    }
    if (router.currentRoute.value === to) pageScroll.restore(to.hash, Boolean(savedPosition));
    return false;
  },
});
router.beforeResolve(() => pageScroll.save());
router.afterEach((_to, _from, failure) => {
  if (!failure) pageScroll.activate();
});
router.beforeEach(to => {
  if (typeof window !== 'undefined' && requiresPrivateDocumentNavigation(to.fullPath)) {
    window.location.assign(to.fullPath);
    return false;
  }
  const lower = to.path.toLowerCase();
  if (lower !== to.path && /^\/(?:en\/)?(?:about|live|programs|careers|contact|privacy-policy|terms-of-service)(?:\/|$)/.test(lower)) {
    return { path: lower, query: to.query, hash: to.hash, replace: true };
  }
  if (to.name === 'news' || to.name === 'news-article') {
    const language = newsRouteLocale(to.path, to.query.lang);
    const query = { ...to.query };
    if (language === 'en') query.lang = 'en';
    else delete query.lang;
    const path = newsCanonicalPath(to.path);
    i18n.global.locale.value = language;
    if (path !== to.path || query.lang !== to.query.lang) {
      return { path, query, hash: to.hash, replace: true };
    }
    return;
  }
  // Preserve legacy language links while moving them to crawlable static URLs.
  if (to.query.lang === 'ar' || to.query.lang === 'en') {
    const { lang, ...query } = to.query;
    return { path: localizedPath(to.path, String(lang)), query, hash: to.hash, replace: true };
  }
  if (to.name === 'team') {
    const canonical = teamDirectoryPath(/^\/en(?:\/|$)/i.test(to.path) ? 'en' : 'ar');
    if (canonical !== to.path) return { path: canonical, query: to.query, hash: to.hash, replace: true };
  }
  if (to.name === 'staff-profile') {
    const identifier = String(to.params.id);
    // Resolve published aliases without changing the case of legacy CMS IDs.
    try {
      const member = activeStaff.find(item => staffProfileMatches(item, identifier));
      const canonical = staffProfilePath(member || identifier, /^\/en(?:\/|$)/i.test(to.path) ? 'en' : 'ar');
      if (canonical !== to.path) return { path: canonical, query: to.query, hash: to.hash, replace: true };
    } catch { /* Invalid or unknown identifiers remain available to the 404 view. */ }
  }
  const legacyPage = resolveLegacyPage(to.path);
  if (legacyPage) {
    const locale = /^\/en(?:\/|$)/.test(to.path) ? 'en' : legacyPage.locale;
    return { path: localizedPath(legacyPage.target, locale), query: to.query, hash: to.hash, replace: true };
  }
  if (to.name === 'program-details') {
    const program = resolveProgram(String(to.params.id));
    const locale = /^\/en(?:\/|$)/.test(to.path) ? 'en' : 'ar';
    const canonical = program && localizedPath(programPath(program), locale);
    if (canonical && canonical !== to.path) {
      return { path: canonical, query: to.query, hash: to.hash, replace: true };
    }
  }
  i18n.global.locale.value = /^\/en(?:\/|$)/.test(to.path) ? 'en' : 'ar';
});
export default router;
