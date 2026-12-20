import { createSSRApp, h } from 'vue';
import { renderToString, type SSRContext } from '@vue/server-renderer';
import { createRouter, createMemoryHistory, RouterView } from 'vue-router';
import { createPinia } from 'pinia';
import { createI18n } from 'vue-i18n';
import { createHead } from '@unhead/vue';
import { routes } from './app/router/routes';
import AppHeader from './components/layout/AppHeader.vue';
import AppFooter from './components/layout/AppFooter.vue';
import { useProgramsStore } from './features/programs/stores/useProgramsStore';
import { useSiteStore } from './stores/useSiteStore';
import { setPublishedChairman, setPublishedPrograms, setPublishedOpportunities, setPublishedStaff } from './seo/site';
import ar from './i18n/ar.json';
import en from './i18n/en.json';
import { useStaffStore } from './features/staff/stores/useStaffStore';
import type { PrerenderContent } from './seo/prerender-content';

/** Render the same page components for all visitors, without running the audio player. */
export async function render(path: string, locale: 'ar' | 'en', content?: PrerenderContent, context?: SSRContext) {
  const router = createRouter({ history: createMemoryHistory(), routes });
  await router.push(path);
  await router.isReady();
  const pinia = createPinia();
  const programs = useProgramsStore(pinia);
  programs.programs = content?.programs?.programs || [];
  programs.page = content?.programs?.page || null;
  programs.loaded = Boolean(content?.programs);
  setPublishedPrograms(programs.programs);
  setPublishedOpportunities(content?.careers?.opportunities || []);
  setPublishedChairman(content?.chairman || null);
  const routeName = router.currentRoute.value.name;
  if (content?.staff && (routeName === 'team' || routeName === 'staff-profile')) useStaffStore(pinia).staffData = content.staff;
  setPublishedStaff(content?.staff?.members || []);
  const site = useSiteStore(pinia);
  site.currentLocale = locale;
  site.isRTL = locale === 'ar';
  const app = createSSRApp({ render: () => h('div', { class: 'prerendered-site' }, [h(AppHeader), h('main', [h(RouterView)]), h(AppFooter)]) });
  app.use(pinia).use(router).use(createHead()).use(createI18n({ legacy: false, locale, fallbackLocale: 'en', messages: { ar, en }, globalInjection: true }));
  app.provide('prerender-chairman-message', content?.chairman ?? null);
  app.provide('prerender-careers', content?.careers ?? null);
  return renderToString(app, context);
}
