import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mount, flushPromises, type VueWrapper } from '@vue/test-utils';
import { createPinia } from 'pinia';
import { createHead } from '@unhead/vue';
import { createI18n } from 'vue-i18n';
import { createMemoryHistory, createRouter } from 'vue-router';
import News from '../../src/pages/news/main.vue';
import { radioVisualization } from '../../src/features/radio/stores/radioVisualization';
import { IDLE_VISUALIZER_BARS } from '../../src/features/radio/services/shoutstream-player';
import { STATION_DIAL_WAVE } from '../../shared/station-hero.mjs';
import NewsArticle from '../../src/pages/news/NewsArticle.vue';
import ar from '../../src/i18n/ar.json';
import en from '../../src/i18n/en.json';
import type { NewsArticle as Article } from '../../src/features/news/types/news';

vi.mock('qrcode', () => ({ default: { toCanvas: vi.fn(async () => {}) } }));
let wrapper: VueWrapper | undefined;
const article = (overrides: Partial<Article> = {}): Article => ({
  id: 'post-1', slug: 'station-story', title: 'Station story', summary: 'News from our community.', author: 'Rayan FM',
  imageUrl: 'https://admin.rayanfm.net/media/story.webp', publishedAt: '2026-12-15T12:00:00.000Z', updatedAt: null,
  articleLanguage: 'en', originalLanguage: 'ar', automaticTranslation: true,
  canonicalUrl: 'https://rayanfm.net/news/station-story/?lang=en',
  alternates: [{ language: 'ar', url: 'https://rayanfm.net/news/station-story/' }, { language: 'en', url: 'https://rayanfm.net/news/station-story/?lang=en' }, { language: 'x-default', url: 'https://rayanfm.net/news/station-story/' }],
  body: '## Community stories\n\n**Heritage** and [our next story](https://rayanfm.net/news/next-story/?lang=en).\n\n<script>untrusted()</script>',
  ...overrides,
});
const response = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } });

async function setup(path = '/news/?lang=en') {
  const head = createHead();
  const router = createRouter({ history: createMemoryHistory(), routes: [
    { path: '/news/', name: 'news', component: News },
    { path: '/news/:slug/', name: 'news-article', component: NewsArticle },
    { path: '/programs', alias: '/en/programs/', component: { template: '<p>Programs</p>' } },
    { path: '/', alias: '/en/', component: { template: '<p>Home</p>' } },
  ] });
  await router.push(path); await router.isReady();
  const locale = path.includes('lang=en') ? 'en' : 'ar';
  wrapper = mount({ template: '<RouterView />' }, { global: { plugins: [router, head, createPinia(), createI18n({ legacy: false, locale, messages: { ar, en } })] } });
  await flushPromises();
  return { page: wrapper, router, head };
}

beforeEach(() => { vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response({ posts: [article()], page: 1, total: 1, nextPage: null }))); });
afterEach(() => { wrapper?.unmount(); wrapper = undefined; radioVisualization.value = IDLE_VISUALIZER_BARS; vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('Vue News pages', () => {
  it('animates the archive content backdrop outside the hero', async () => {
    const { page } = await setup();
    const backdrop = page.get('.news-content > .news-content-wave-backdrop');
    expect(backdrop.attributes('aria-hidden')).toBe('true');
    expect(page.find('.news-hero .news-content-wave-backdrop').exists()).toBe(false);
    expect(backdrop.findAll('svg')).toHaveLength(3);
    expect(backdrop.get('path').attributes('d')).toBe(STATION_DIAL_WAVE);
    radioVisualization.value = [{ height: 26, opacity: 0.8 }];
    await flushPromises();
    expect(backdrop.findAll('path').every(path => path.attributes('d') !== STATION_DIAL_WAVE)).toBe(true);
    radioVisualization.value = IDLE_VISUALIZER_BARS;
    await flushPromises();
    expect(backdrop.get('path').attributes('d')).toBe(STATION_DIAL_WAVE);
  });
  it('renders a localized archive with Vue article/pagination links and no extra shell or player', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response({ posts: [article()], page: 1, total: 101, nextPage: 2 })));
    const { page, head } = await setup();
    expect(page.get('h1').text()).toBe('News & Updates');
    const rss = page.get('.news-rss-button');
    expect(page.get('.news-rss-open').attributes('href')).toBe('/news/rss.xml?lang=en');
    expect(page.get('.news-rss-open').attributes('target')).toBe('_blank');
    expect(rss.text()).toBe('News RSS feed');
    expect(rss.get('.news-rss-icon').attributes('aria-hidden')).toBe('true');
    expect(page.get('.news-hero .station-hero-action').attributes('href')).toBe('#news-latest-title');
    expect(page.find('.news-hero .smart-share-trigger').exists()).toBe(true);
    expect(page.get('h3 a').attributes('href')).toBe('/news/station-story/?lang=en');
    expect(page.get('.news-pagination a').attributes('href')).toBe('/news/?page=2&lang=en');
    expect(page.find('header').exists()).toBe(false); expect(page.find('.radio-player').exists()).toBe(false);
    const tags = await head.resolveTags();
    expect(tags.find(tag => tag.tag === 'link' && tag.props.rel === 'canonical')?.props.href).toBe('https://rayanfm.net/news/?lang=en');
    const schemaTag = tags.find(tag => tag.tag === 'script');
    const schema = JSON.parse(String(schemaTag?.innerHTML || schemaTag?.textContent));
    expect(schema['@graph'][0].mainEntity.itemListElement[0].url).toBe(article().canonicalUrl);
  });

  it('shares the player visualization with the article background, sidebar and article end', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response({ post: article() })));
    const { page } = await setup('/news/station-story/?lang=en');
    const selectors = ['.news-article-wrap > .news-content-wave-backdrop path', '.news-radio-sidebar .news-waveform path', '.news-article-end .news-waveform path'];
    for (const selector of selectors) expect(page.get(selector).attributes('d')).toBe(STATION_DIAL_WAVE);
    radioVisualization.value = [{ height: 31, opacity: 0.9 }];
    await flushPromises();
    for (const selector of selectors) expect(page.get(selector).attributes('d')).not.toBe(STATION_DIAL_WAVE);
    radioVisualization.value = IDLE_VISUALIZER_BARS;
    await flushPromises();
    for (const selector of selectors) expect(page.get(selector).attributes('d')).toBe(STATION_DIAL_WAVE);
  });

  it('renders safe Markdown, translation notes and article metadata inside the Vue route', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response({ post: article() })));
    const { page, head } = await setup('/news/station-story/?lang=en');
    expect(page.get('h1').text()).toBe('Station story'); expect(page.findAll('h1')).toHaveLength(1);
    expect(page.get('.news-article-body h2').text()).toBe('Community stories');
    expect(page.find('.adsbygoogle').exists()).toBe(false);
    expect(document.getElementById('rayan-adsense-script')).toBeNull();
    expect(page.get('.news-article-body strong').text()).toBe('Heritage');
    expect(page.find('.news-article-body script').exists()).toBe(false);
    expect(page.get('.news-translation-note').text()).toContain('Automatically translated from Arabic.');
    expect(page.get('.news-translation-note a').attributes('href')).toBe('/news/station-story/');
    const tags = await head.resolveTags();
    expect(tags.find(tag => tag.tag === 'link' && tag.props.rel === 'canonical')?.props.href).toBe(article().canonicalUrl);
    expect(tags.filter(tag => tag.tag === 'link' && tag.props.hreflang)).toHaveLength(3);
    expect(tags.find(tag => tag.props.property === 'og:type')?.props.content).toBe('article');
  });

  it('navigates normal internal Markdown links in Vue while modified and external links retain browser behavior', async () => {
    const fetcher = vi.fn().mockImplementation((input: string) => Promise.resolve(response({ post: input.includes('next-story')
      ? article({ slug: 'next-story', title: 'The next story', canonicalUrl: 'https://rayanfm.net/news/next-story/?lang=en', alternates: [] }) : article() })));
    vi.stubGlobal('fetch', fetcher);
    const { page, router } = await setup('/news/station-story/?lang=en');
    const link = page.get('.news-article-body a');
    expect(link.attributes('target')).toBe('_blank');
    const modified = new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true });
    link.element.addEventListener('click', event => event.preventDefault(), { once: true });
    link.element.dispatchEvent(modified);
    expect(router.currentRoute.value.params.slug).toBe('station-story');
    await link.trigger('click', { button: 0 }); await flushPromises();
    expect(router.currentRoute.value.fullPath).toBe('/news/next-story/?lang=en');
    expect(page.get('h1').text()).toBe('The next story');
  });

  it('clears old content, aborts old requests and ignores a response arriving after language navigation', async () => {
    const pending: { signal: AbortSignal; finish: (value: Response) => void }[] = [];
    vi.stubGlobal('fetch', vi.fn((_input, init) => new Promise<Response>(finish => pending.push({ signal: init.signal, finish }))));
    const { page, router } = await setup('/news/station-story/?lang=en');
    expect(page.get('[role="status"]').text()).toContain('Loading article');
    await router.push('/news/station-story/');
    expect(pending[0].signal.aborted).toBe(true);
    pending[1].finish(response({ post: article({ title: 'أخبار المجتمع', articleLanguage: 'ar', originalLanguage: 'ar', automaticTranslation: false, canonicalUrl: 'https://rayanfm.net/news/station-story/', alternates: [] }) }));
    await flushPromises(); expect(page.get('h1').text()).toBe('أخبار المجتمع');
    pending[0].finish(response({ post: article({ title: 'Obsolete English title' }) }));
    await flushPromises(); expect(page.text()).not.toContain('Obsolete English title');
    expect(page.get('.news-page').attributes('dir')).toBe('rtl');
    wrapper?.unmount(); wrapper = undefined;
  });

  it.each([404, 410, 503])('shows the published %s state without stale article content', async status => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response({ error: 'unavailable' }, status)));
    const { page, head } = await setup('/news/station-story/?lang=en');
    expect(page.get('[role="alert"]').text()).toContain(status === 404 ? 'Article not found' : status === 410 ? 'This publication has expired' : 'News temporarily unavailable');
    expect(page.find('.news-article-body').exists()).toBe(false);
    const tags = await head.resolveTags();
    expect(tags.find(tag => tag.props.name === 'robots')?.props.content).toBe('noindex, follow');
  });

  it('retries a temporary archive failure and validates pagination before sending a request', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(response({}, 503)).mockResolvedValueOnce(response({ posts: [], page: 1, total: 0, nextPage: null }));
    vi.stubGlobal('fetch', fetcher);
    const { page, router } = await setup();
    expect(page.get('[role="alert"]').text()).toContain('News temporarily unavailable');
    await page.get('[role="alert"] button').trigger('click'); await flushPromises();
    expect(page.text()).toContain('No articles have been published yet');
    await router.push('/news/?page=0&lang=en'); await flushPromises();
    expect(page.get('[role="alert"]').text()).toContain('Article not found');
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
});
