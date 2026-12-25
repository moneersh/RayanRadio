import { afterEach, describe, expect, it, vi } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { createMemoryHistory, createRouter } from 'vue-router';
import { createPinia } from 'pinia';
import { createI18n } from 'vue-i18n';
import AppHeader from '../../src/components/layout/AppHeader.vue';
import AppFooter from '../../src/components/layout/AppFooter.vue';
import ar from '../../src/i18n/ar.json';
import en from '../../src/i18n/en.json';
import i18n from '../../src/i18n';
import { isNewsPath, newsCanonicalPath, newsRouteLocale } from '../../src/features/news/utils/newsRoutes';

vi.mock('../../src/pages/news/main.vue', () => ({ default: { template: '<h1>News</h1>' } }));
vi.mock('../../src/pages/news/NewsArticle.vue', () => ({ default: { template: '<h1>Article</h1>' } }));
import siteRouter from '../../src/app/router';

afterEach(() => { vi.restoreAllMocks(); });

describe('Vue News routes', () => {
  it.each([
    ['/news', '/news/', 'news', 'ar'],
    ['/news/?lang=en&page=2#latest', '/news/?lang=en&page=2#latest', 'news', 'en'],
    ['/news/station-update?lang=en#article', '/news/station-update/?lang=en#article', 'news-article', 'en'],
    ['/en/news/?page=2', '/news/?page=2&lang=en', 'news', 'en'],
    ['/en/news/station-update/?lang=ar', '/news/station-update/', 'news-article', 'ar'],
  ])('keeps %s inside Vue at its published address', async (source, target, name, language) => {
    await siteRouter.push(source);
    expect(siteRouter.currentRoute.value.fullPath).toBe(target);
    expect(siteRouter.currentRoute.value.name).toBe(name);
    expect(i18n.global.locale.value).toBe(language);
  });

  it('recognizes News language paths without treating unrelated URLs as News', () => {
    expect(isNewsPath('/newsroom/')).toBe(false);
    expect(isNewsPath('/en/news/station-update/')).toBe(true);
    expect(newsCanonicalPath('/en/news/station-update')).toBe('/news/station-update/');
    expect(newsRouteLocale('/en/news/', 'ar')).toBe('ar');
    expect(newsRouteLocale('/news/', 'en')).toBe('en');
  });

  it('uses in-app header/footer links and switches article language without losing pagination or anchors', async () => {
    const Page = { template: '<p>Page</p>' };
    const router = createRouter({ history: createMemoryHistory(), routes: [
      { path: '/', component: Page }, { path: '/en/', component: Page },
      { path: '/news/', component: Page }, { path: '/news/:slug/', component: Page },
    ] });
    await router.push('/news/station-update/?lang=en&page=2#article');
    await router.isReady();
    const locale = createI18n({ legacy: false, locale: 'en', messages: { ar, en } });
    const wrapper = mount({ components: { AppHeader, AppFooter }, template: '<AppHeader/><AppFooter/>' }, {
      global: { plugins: [router, createPinia(), locale] },
    });
    try {
      const links = wrapper.findAll('a').filter(link => link.attributes('href') === '/news/?lang=en');
      expect(links).toHaveLength(2);
      expect(links[0].classes()).toContain('is-active');
      expect(wrapper.get('.footer-legal-links a[href="https://admin.rayanfm.net/#/publishing"]').text()).toBe('Staff Login');
      await wrapper.get('.language-button').trigger('click');
      await flushPromises();
      expect(router.currentRoute.value.fullPath).toBe('/news/station-update/?page=2#article');
      expect(locale.global.locale.value).toBe('ar');
      expect(wrapper.get('.footer-legal-links a[href="https://admin.rayanfm.net/#/publishing"]').text()).toBe('دخول الموظفين');
      await wrapper.get('.language-button').trigger('click');
      await flushPromises();
      expect(router.currentRoute.value.path).toBe('/news/station-update/');
      expect(router.currentRoute.value.query).toEqual({ page: '2', lang: 'en' });
      expect(router.currentRoute.value.hash).toBe('#article');
      await wrapper.get('a.nav-link[href="/news/?lang=en"]').trigger('click');
      await flushPromises();
      expect(router.currentRoute.value.path).toBe('/news/');
      expect(router.currentRoute.value.query).toEqual({ lang: 'en' });
    } finally { wrapper.unmount(); }
  });
});
