import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { createPinia } from 'pinia';
import { createI18n } from 'vue-i18n';
import { createHead } from '@unhead/vue';
import { createMemoryHistory, createRouter } from 'vue-router';
import App from '../../src/app/App.vue';
import News from '../../src/pages/news/main.vue';
import NewsArticle from '../../src/pages/news/NewsArticle.vue';
import ar from '../../src/i18n/ar.json';
import en from '../../src/i18n/en.json';

class NewsRouteAudio extends EventTarget {
  static instances: NewsRouteAudio[] = [];
  src = ''; preload = ''; volume = 1; muted = false; paused = true;
  currentTime = 0; readyState = 4; ended = false; error: MediaError | null = null;
  play = vi.fn(async () => { this.paused = false; this.dispatchEvent(new Event('play')); this.dispatchEvent(new Event('playing')); });
  pause = vi.fn(() => { const changed = !this.paused; this.paused = true; if (changed) this.dispatchEvent(new Event('pause')); });
  load = vi.fn(() => { this.paused = true; this.error = null; });
  removeAttribute(name: string) { if (name === 'src') this.src = ''; }
  constructor() { super(); NewsRouteAudio.instances.push(this); }
}

let wrapper: VueWrapper | undefined;
const post = {
  id: 'published-1', slug: 'station-update', title: 'A published station update', summary: 'News from our community.',
  author: 'Rayan FM', imageUrl: '', publishedAt: '2026-12-15T12:00:00.000Z', updatedAt: '2026-12-15T12:00:00.000Z',
  articleLanguage: 'en', originalLanguage: 'en', automaticTranslation: false,
  canonicalUrl: 'https://rayanfm.net/news/station-update/', alternates: [],
};

beforeEach(() => {
  localStorage.clear();
  NewsRouteAudio.instances = [];
  vi.stubGlobal('Audio', NewsRouteAudio);
  vi.stubGlobal('requestAnimationFrame', vi.fn(() => 1));
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input), 'https://rayanfm.net');
    if (url.pathname === '/api/news') return Response.json({ posts: [post], page: 1, total: 1, nextPage: null });
    if (url.pathname === '/api/news/station-update') return Response.json({ post: { ...post, body: 'Published article body.' } });
    if (url.pathname === '/api/radio/status') return Response.json({ station: 'Rayan FM', online: true,
      currentListeners: 12, currentSong: 'Live programme', activeSource: null, updatedAt: new Date().toISOString(), stale: false });
    return Response.json({ status: true, nowplaying: 'Live programme', servername: 'Rayan FM' });
  }));
});

afterEach(() => {
  wrapper?.unmount(); wrapper = undefined;
  vi.unstubAllGlobals(); vi.restoreAllMocks();
});

describe('shared player across Vue News navigation', () => {
  it('keeps the same audio and app shell from Home to News, an article, language change, and Live', async () => {
    const Page = { template: '<h1>Station page</h1>' };
    const router = createRouter({ history: createMemoryHistory(), routes: [
      { path: '/', alias: '/en/', component: Page }, { path: '/live/', alias: '/en/live/', component: Page },
      { path: '/news/', name: 'news', component: News },
      { path: '/news/:slug/', name: 'news-article', component: NewsArticle },
    ] });
    await router.push('/en/'); await router.isReady();
    wrapper = mount(App, { global: { plugins: [router, createPinia(), createHead(),
      createI18n({ legacy: false, locale: 'en', messages: { ar, en } })] } });
    await flushPromises();
    const player = wrapper.get('.radio-player').element;
    await wrapper.get('.player-play').trigger('click'); await flushPromises();
    const audio = NewsRouteAudio.instances[0];
    expect(audio.paused).toBe(false);

    await wrapper.get('a.nav-link[href="/news/?lang=en"]').trigger('click'); await flushPromises();
    expect(router.currentRoute.value.name).toBe('news');
    expect(wrapper.get('main').text()).toContain(post.title);
    const articleLink = wrapper.findAll('main a').find(link => link.attributes('href') === '/news/station-update/?lang=en');
    expect(articleLink).toBeDefined();
    await articleLink!.trigger('click'); await flushPromises();
    expect(router.currentRoute.value.name).toBe('news-article');
    expect(wrapper.get('main').text()).toContain('Published article body.');
    await wrapper.get('.language-button').trigger('click'); await flushPromises();
    expect(router.currentRoute.value.path).toBe('/news/station-update/');
    expect(router.currentRoute.value.query.lang).toBeUndefined();
    await wrapper.get('.player-expand').trigger('click'); await flushPromises();
    expect(router.currentRoute.value.path).toBe('/live/');
    expect(wrapper.findAll('.site-header')).toHaveLength(1);
    expect(wrapper.findAll('.site-footer')).toHaveLength(1);
    expect(wrapper.findAll('.radio-player')).toHaveLength(1);
    expect(wrapper.get('.radio-player').element).toBe(player);
    expect(NewsRouteAudio.instances).toEqual([audio]);
    expect(audio.play).toHaveBeenCalledOnce();
    expect(audio.paused).toBe(false);
  });
});
