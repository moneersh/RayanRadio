import { createSSRApp, h } from 'vue';
import { renderToString } from '@vue/server-renderer';
import { createRouter, createMemoryHistory, RouterView } from 'vue-router';
import { createPinia } from 'pinia';
import { createI18n } from 'vue-i18n';
import { createHead } from '@unhead/vue';
import { routes } from './router/routes';
import AppHeader from './components/layout/AppHeader.vue';
import AppFooter from './components/layout/AppFooter.vue';
import { useProgramsStore } from './store/useProgramsStore';
import { useSiteStore } from './store/useSiteStore';
import programs from '../public/data/programs.json';
import ar from './i18n/ar.json';
import en from './i18n/en.json';

/** Render the same page components for all visitors, without running the audio player. */
export async function render(path: string, locale: 'ar' | 'en') {
  const router = createRouter({ history: createMemoryHistory(), routes });
  await router.push(path);
  await router.isReady();
  const pinia = createPinia();
  useProgramsStore(pinia).programs = programs;
  const site = useSiteStore(pinia);
  site.currentLocale = locale;
  site.isRTL = locale === 'ar';
  const app = createSSRApp({ render: () => h('div', { class: 'prerendered-site' }, [h(AppHeader), h('main', [h(RouterView)]), h(AppFooter)]) });
  app.use(pinia).use(router).use(createHead()).use(createI18n({ legacy: false, locale, fallbackLocale: 'en', messages: { ar, en }, globalInjection: true }));
  return renderToString(app);
}
