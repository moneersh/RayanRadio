import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSSRApp, nextTick } from 'vue';
import { renderToString } from '@vue/server-renderer';
import { mount, flushPromises, type VueWrapper } from '@vue/test-utils';
import { createI18n } from 'vue-i18n';
import NewsFeature from '../../src/features/news/components/NewsFeature.vue';
import { createMemoryHistory, createRouter } from 'vue-router';

const createNewsRouter = () => createRouter({ history: createMemoryHistory(), routes: [
  { path: '/', component: { template: '<p>Home</p>' } },
  { path: '/news/', component: { template: '<p>News</p>' } },
] });

let wrapper: VueWrapper | undefined;
afterEach(() => { wrapper?.unmount(); wrapper = undefined; vi.unstubAllGlobals(); });

describe('homepage news discovery', () => {
  it.each(['ar', 'en'])('ships a crawlable evergreen image and news link without fetching article snapshots (%s)', async locale => {
    const fetchMock = vi.fn(); vi.stubGlobal('fetch', fetchMock);
    const app = createSSRApp(NewsFeature);
    const router = createNewsRouter();
    app.use(router);
    await router.push('/');
    await router.isReady();
    app.use(createI18n({ legacy: false, locale, messages: {} }));
    const html = await renderToString(app);
    const document = new DOMParser().parseFromString(html, 'text/html');
    const section = document.querySelector('section.home-news-feature');
    expect(section?.getAttribute('aria-labelledby')).toBe('home-news-title');
    expect(section?.getAttribute('dir')).toBe(locale === 'ar' ? 'rtl' : 'ltr');
    expect(document.querySelector('#home-news-title')?.textContent).toContain(locale === 'ar' ? 'قلب الإذاعة' : 'our studio');
    const links = [...document.querySelectorAll('a[href]')];
    expect(links.length, html).toBeGreaterThan(0);
    expect(links.every(link => link.getAttribute('href') === (locale === 'ar' ? '/news/' : '/news/?lang=en'))).toBe(true);
    const image = document.querySelector('a.home-news-image-link img.home-news-image');
    expect(image?.getAttribute('src')).toBe('/assets/images/Sunset-Studio-Scene.webp');
    expect(image?.getAttribute('width')).toBe('1670'); expect(image?.getAttribute('height')).toBe('941');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('updates the real news destination when the visitor changes interface language', async () => {
    const i18n = createI18n({ legacy: false, locale: 'en', messages: {} });
    const router = createNewsRouter();
    await router.push('/');
    await router.isReady();
    wrapper = mount(NewsFeature, { global: { plugins: [i18n, router] } });
    expect(wrapper.get('.home-news-cta').attributes('href')).toBe('/news/?lang=en');
    i18n.global.locale.value = 'ar'; await nextTick();
    expect(wrapper.get('.home-news-cta').attributes('href')).toBe('/news/');
    expect(wrapper.get('.home-news-cta').text()).toContain('تصفّح جميع الأخبار');
    expect(wrapper.get('section').attributes('dir')).toBe('rtl');
    await wrapper.get('.home-news-cta').trigger('click');
    await flushPromises();
    expect(router.currentRoute.value.path).toBe('/news/');
  });
});
