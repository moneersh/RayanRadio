import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mount, flushPromises, type VueWrapper } from '@vue/test-utils';
import { createPinia } from 'pinia';
import { createI18n } from 'vue-i18n';
import { reactive } from 'vue';
import YouTubeCatalog from '../../src/features/programs/components/YouTubeCatalog.vue';
import Programs from '../../src/pages/programs/main.vue';
import en from '../../src/i18n/en.json';
import ar from '../../src/i18n/ar.json';
import { resolveYouTubeApiOrigin } from '../../src/features/programs/services/youtubeApi';

vi.mock('../../src/composables/useSeo', () => ({ useSeo: vi.fn() }));
vi.mock('../../src/composables/useRandomBackground', () => ({ useRandomBackground: () => ({ currentBackground: '' }) }));
vi.mock('../../src/features/radio/stores/usePlayerStore', () => ({ usePlayerStore: () => radio }));

let radio: { isPlaying: boolean; isLoading: boolean; hasPlayIntent: boolean; stop: ReturnType<typeof vi.fn>; togglePlay: ReturnType<typeof vi.fn> };
let playerOptions: { events: { onError: () => void } }[];
let playerConstructor: ReturnType<typeof vi.fn>;
let destroyPlayer: ReturnType<typeof vi.fn>;
const browser = window as typeof window & { YT?: unknown; onYouTubeIframeAPIReady?: () => void };
const wrappers: VueWrapper[] = [];
const reply = (data: unknown, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => data }) as Response;
const video = (index: number, extra = {}) => ({
  id: `vid${String(index).padStart(8, '0')}`, title: `Station video ${index}`, description: `Original description ${index}`,
  thumbnailUrl: `https://i.ytimg.com/vi/vid${String(index).padStart(8, '0')}/hqdefault.jpg`,
  publishedAt: '2026-11-15T12:00:00.000Z', durationSeconds: 125, embeddable: true, liveBroadcastContent: 'none',
  watchUrl: `https://www.youtube.com/watch?v=vid${String(index).padStart(8, '0')}`, ...extra,
});
const catalog = (extra = {}) => ({
  channel: { id: 'UC-station-test', handle: 'RayanFMRadio', title: 'Rayan FM Radio', url: 'https://www.youtube.com/@RayanFMRadio' },
  categories: [{ id: 'PL-real-a', title: 'حوارات الريّان', videoCount: 2 }, { id: 'PL-real-b', title: 'Station Interviews', videoCount: 1 }],
  totalVideos: 2, syncedAt: '2026-11-17T12:00:00.000Z', status: 'ready', ...extra,
});
const page = (videos = [video(1), video(2)], nextCursor: string | null = null) => ({ videos, nextCursor, syncedAt: '2026-11-17T12:00:00.000Z' });
type Handler = (url: string, init?: RequestInit) => Response | Promise<Response>;

beforeEach(() => {
  vi.stubEnv('VITE_YOUTUBE_API_BASE_URL', '');
  radio = reactive({ isPlaying: false, isLoading: false, hasPlayIntent: false, stop: vi.fn(), togglePlay: vi.fn(async () => { radio.isPlaying = !radio.isPlaying; radio.hasPlayIntent = radio.isPlaying; }) });
  playerOptions = [];
  destroyPlayer = vi.fn();
  playerConstructor = vi.fn(function (_element: HTMLIFrameElement, options: { events: { onError: () => void } }) {
    playerOptions.push(options);
    return { destroy: destroyPlayer, stopVideo: vi.fn(), getCurrentTime: () => 0 };
  });
  browser.YT = { Player: playerConstructor };
});
afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount());
  document.querySelectorAll('[data-rayan-youtube]').forEach(element => element.remove());
  delete browser.YT;
  delete browser.onYouTubeIframeAPIReady;
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

async function setup(handler: Handler = url => reply(url.endsWith('/api/programs') ? catalog() : page()), locale = 'en') {
  const fetchMock = vi.fn((url: string, init?: RequestInit) => Promise.resolve(handler(url, init)));
  vi.stubGlobal('fetch', fetchMock);
  const wrapper = mount(YouTubeCatalog, {
    attachTo: document.body,
    global: {
      plugins: [createPinia(), createI18n({ legacy: false, locale, messages: { en, ar } })],
      stubs: { StationPrograms: true, RouterLink: { props: ['to'], template: '<a :href="to"><slot /></a>' } },
    },
  });
  wrappers.push(wrapper);
  await flushPromises();
  return { wrapper, fetchMock };
}
const select = (wrapper: VueWrapper, id: string) => wrapper.get(`[data-category="${id}"]`).trigger('click');
const chooseVideo = async (wrapper: VueWrapper, index: number) => {
  await wrapper.get(`[data-video-id="${video(index).id}"]`).trigger('click');
  await flushPromises();
  const iframe = wrapper.find('iframe');
  if (iframe.exists()) await iframe.trigger('load');
};

describe('Public Programs page', () => {
  it.each(['ar', 'en'])('shows the station directory and About link without loading the full YouTube catalog (%s)', async locale => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const wrapper = mount(Programs, { global: {
      plugins: [createPinia(), createI18n({ legacy: false, locale, messages: { en, ar } })],
      stubs: { StationPrograms: true, RouterLink: { props: ['to'], template: '<a :href="to"><slot /></a>' } },
    } });
    wrappers.push(wrapper);
    await flushPromises();
    expect(wrapper.find('station-programs-stub').exists()).toBe(true);
    expect(wrapper.get('#programs-hero h1').text()).toBe((locale === 'ar' ? ar : en).programs.title);
    expect(wrapper.get('#programs-hero p').text()).toBe((locale === 'ar' ? ar : en).programs.subtitle);
    expect(wrapper.get('#programs-hero .station-hero-action').attributes('href')).toBe('#station-programs');
    expect(wrapper.find('#programs-hero .smart-share-trigger').exists()).toBe(true);
    expect(wrapper.find('#youtube-catalog').exists()).toBe(false);
    expect(wrapper.find('.youtube-disclosure').exists()).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(wrapper.get('.page-navigation a').attributes('href')).toBe(locale === 'ar' ? '/about/' : '/en/about/');
  });
});

describe('YouTube program catalog', () => {
  it.each(['en', 'ar'])('automatically loads the catalog and thumbnails with localized disclosure while deferring the player until selection (%s)', async locale => {
    const { wrapper, fetchMock } = await setup(undefined, locale);
    expect(document.querySelector('script[src*="youtube"]')).toBeNull();
    expect(wrapper.attributes('dir')).toBe(locale === 'ar' ? 'rtl' : 'ltr');
    expect(wrapper.find('.accept-youtube').exists()).toBe(false);
    expect(wrapper.get('.youtube-disclosure').text()).toContain((locale === 'ar' ? ar : en).youtube.catalogNotice);
    expect(wrapper.get('.disclosure-links a').attributes('href')).toBe(locale === 'ar' ? '/privacy-policy/' : '/en/privacy-policy/');
    expect(wrapper.find('a[href="https://www.youtube.com/t/terms"]').exists()).toBe(true);
    expect(wrapper.find('a[href="https://policies.google.com/privacy"]').exists()).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0][0]).toBe('/api/programs');
    expect(fetchMock.mock.calls[1][0]).toBe('/api/videos?limit=18');
    expect(fetchMock.mock.calls.every(([, init]) => init?.credentials === 'omit')).toBe(true);
    expect(wrapper.findAll('.video-card')).toHaveLength(2);
    expect(wrapper.findAll('.video-preview img')).toHaveLength(2);
    expect(wrapper.findAll('.video-preview-label').every(label => label.text() === (locale === 'ar' ? ar : en).youtube.previewLabel)).toBe(true);
    expect(wrapper.findAll('iframe')).toHaveLength(0);
    expect(playerConstructor).not.toHaveBeenCalled();
    expect(wrapper.text()).toContain('Station video 1');
    expect(wrapper.text()).toContain('حوارات الريّان');
    expect(wrapper.text()).toContain('Station Interviews');
    expect(wrapper.text()).toContain('2:05');
  });

  it('loads the catalog without interrupting radio and keeps live radio controls usable', async () => {
    const { wrapper, fetchMock } = await setup();
    expect(radio.stop).not.toHaveBeenCalled();
    expect(radio.togglePlay).not.toHaveBeenCalled();
    await wrapper.get('.button-glass').trigger('click');
    expect(radio.togglePlay).toHaveBeenCalledOnce();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it.each(['ar', 'en'])('keeps the extracted catalog radio control working (%s)', async locale => {
    const { wrapper } = await setup(undefined, locale);
    const top = wrapper.get('.catalog-actions .programs-button');
    const messages = locale === 'ar' ? ar : en;
    expect(wrapper.find('.listen-panel').exists()).toBe(false);
    expect(wrapper.text()).not.toContain(messages.youtube.appComingSoon);
    expect(top.text()).toBe(messages.hero.listenLive);
    await top.trigger('click');
    await flushPromises();
    expect(top.text()).toBe(messages.player.pause);
    expect(top.attributes('aria-pressed')).toBe('true');
    await top.trigger('click');
    await flushPromises();
    expect(top.text()).toBe(messages.hero.listenLive);
    expect(top.attributes('aria-pressed')).toBe('false');
    radio.hasPlayIntent = true;
    radio.isLoading = true;
    await flushPromises();
    expect(top.text()).toBe(messages.player.cancelPlayback);
    expect(top.attributes('disabled')).toBeUndefined();
    await top.trigger('click');
    expect(radio.togglePlay).toHaveBeenCalledTimes(3);
  });

  it('loads eighteen initially and appends later pages without duplicate videos', async () => {
    const { wrapper, fetchMock } = await setup(url => {
      if (url.endsWith('/api/programs')) return reply(catalog({ totalVideos: 20 }));
      if (url.includes('cursor=')) return reply(page([video(18), video(19), video(20)]));
      return reply(page(Array.from({ length: 18 }, (_, index) => video(index + 1)), 'opaque-page-two'));
    });
    expect(wrapper.findAll('.video-card')).toHaveLength(18);
    await wrapper.get('.load-more').trigger('click');
    await flushPromises();
    expect(wrapper.findAll('.video-card')).toHaveLength(20);
    expect(fetchMock.mock.calls[2][0]).toBe('/api/videos?limit=18&cursor=opaque-page-two');
    expect(wrapper.find('.load-more').exists()).toBe(false);
    expect(wrapper.text()).toContain('20 of 20');
  });

  it('uses actual playlist IDs and prevents a slow previous filter from replacing newer results', async () => {
    let resolveA!: (value: Response) => void;
    let resolveB!: (value: Response) => void;
    let signalA: AbortSignal | null | undefined;
    const { wrapper } = await setup((url, init) => {
      if (url.endsWith('/api/programs')) return reply(catalog());
      if (url.includes('category=PL-real-a')) { signalA = init?.signal; return new Promise(resolve => { resolveA = resolve; }); }
      if (url.includes('category=PL-real-b')) return new Promise(resolve => { resolveB = resolve; });
      return reply(page());
    });
    await select(wrapper, 'PL-real-a');
    await select(wrapper, 'PL-real-b');
    expect(signalA?.aborted).toBe(true);
    resolveB(reply(page([video(4, { title: 'New selection' })])));
    await flushPromises();
    expect(wrapper.text()).toContain('New selection');
    resolveA(reply(page([video(3, { title: 'Stale selection' })])));
    await flushPromises();
    expect(wrapper.text()).not.toContain('Stale selection');
    expect(wrapper.get('[data-category="PL-real-b"]').attributes('aria-pressed')).toBe('true');
    await select(wrapper, '');
    await flushPromises();
    expect(wrapper.findAll('.video-card')).toHaveLength(2);
  });

  it('ignores a late load-more response after the category changes', async () => {
    let resolveMore!: (value: Response) => void;
    const { wrapper } = await setup(url => {
      if (url.endsWith('/api/programs')) return reply(catalog());
      if (url.includes('cursor=')) return new Promise(resolve => { resolveMore = resolve; });
      if (url.includes('category=')) return reply(page([video(7, { title: 'Filtered video' })]));
      return reply(page([video(1)], 'next'));
    });
    await wrapper.get('.load-more').trigger('click');
    await select(wrapper, 'PL-real-a');
    await flushPromises();
    resolveMore(reply(page([video(8, { title: 'Old page' })])));
    await flushPromises();
    expect(wrapper.findAll('.video-card')).toHaveLength(1);
    expect(wrapper.text()).toContain('Filtered video');
    expect(wrapper.text()).not.toContain('Old page');
  });

  it('shows an empty catalog and accepts a channel that has not finished bootstrapping', async () => {
    const { wrapper, fetchMock } = await setup(() => reply(catalog({ channel: { id: null, title: null, handle: 'RayanFMRadio', url: 'https://www.youtube.com/@RayanFMRadio' }, categories: [], totalVideos: 0, status: 'syncing', syncedAt: null })));
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(wrapper.text()).toContain(en.youtube.initialSync);
    expect(wrapper.findAll('.video-card')).toHaveLength(0);
    expect(wrapper.find('[role="alert"]').exists()).toBe(false);
  });

  it('shows a clear empty playlist without retaining the previous category videos', async () => {
    const { wrapper } = await setup(url => reply(url.endsWith('/api/programs') ? catalog() : url.includes('category=') ? page([]) : page()));
    await select(wrapper, 'PL-real-a');
    await flushPromises();
    expect(wrapper.text()).toContain(en.youtube.emptyCategory);
    expect(wrapper.findAll('.video-card')).toHaveLength(0);
  });

  it('recovers from a catalog failure through an explicit retry', async () => {
    let failed = true;
    const { wrapper } = await setup(url => {
      if (failed) return reply({}, 503);
      return reply(url.endsWith('/api/programs') ? catalog() : page());
    });
    expect(wrapper.get('[role="alert"]').text()).toContain(en.youtube.loadError);
    failed = false;
    await wrapper.get('.retry-youtube').trigger('click');
    await flushPromises();
    expect(wrapper.findAll('.video-card')).toHaveLength(2);
  });

  it('retains loaded videos when another page fails and retries the same cursor', async () => {
    let failed = true;
    const { wrapper } = await setup(url => {
      if (url.endsWith('/api/programs')) return reply(catalog());
      if (url.includes('cursor=')) return failed ? reply({}, 503) : reply(page([video(2)]));
      return reply(page([video(1)], 'retry-cursor'));
    });
    await wrapper.get('.load-more').trigger('click');
    await flushPromises();
    expect(wrapper.findAll('.video-card')).toHaveLength(1);
    expect(wrapper.get('.load-more-error').text()).toBe(en.youtube.loadMoreError);
    failed = false;
    await wrapper.get('.load-more').trigger('click');
    await flushPromises();
    expect(wrapper.findAll('.video-card')).toHaveLength(2);
  });

  it.each([true, false])('refreshes a changed catalog instead of appending another version (playlist retained: %s)', async retained => {
    let changed = false;
    let catalogReads = 0;
    const { wrapper, fetchMock } = await setup((url, init) => {
      if (url.endsWith('/api/programs')) {
        catalogReads++;
        return reply(catalog(changed && init?.cache === 'reload' && !retained ? { categories: [] } : {}));
      }
      if (url.includes('cursor=new-catalog-cursor')) return reply(page([video(10)]));
      if (url.includes('cursor=')) { changed = true; return reply({ error: 'catalog_changed' }, 409); }
      // Simulate an old first-page HTTP cache entry until explicitly reloaded.
      return reply(changed && init?.cache === 'reload' ? page([video(9, { title: 'New catalog video' })], 'new-catalog-cursor') : page([video(1)], 'old-catalog-cursor'));
    });
    await select(wrapper, 'PL-real-a');
    await flushPromises();
    await wrapper.get('.load-more').trigger('click');
    await flushPromises();
    expect(catalogReads).toBe(2);
    expect(wrapper.findAll('.video-card')).toHaveLength(1);
    expect(wrapper.text()).toContain('New catalog video');
    expect(wrapper.text()).not.toContain('Station video 1');
    expect(wrapper.text()).toContain(en.youtube.catalogUpdated);
    expect(fetchMock.mock.calls.filter(([url]) => url.includes('cursor=old-catalog-cursor'))).toHaveLength(1);
    expect(fetchMock.mock.calls.at(-1)?.[0]).toBe(retained ? '/api/videos?limit=18&category=PL-real-a' : '/api/videos?limit=18');
    expect(fetchMock.mock.calls.at(-2)?.[1]?.cache).toBe('reload');
    expect(fetchMock.mock.calls.at(-1)?.[1]?.cache).toBe('reload');
    expect(wrapper.get(`[data-category="${retained ? 'PL-real-a' : ''}"]`).attributes('aria-pressed')).toBe('true');
    await wrapper.get('.load-more').trigger('click');
    await flushPromises();
    expect(wrapper.findAll('.video-card')).toHaveLength(2);
    expect(wrapper.text()).toContain('Station video 10');
    expect(fetchMock.mock.calls.at(-1)?.[0]).toContain('cursor=new-catalog-cursor');
    expect(fetchMock.mock.calls.at(-1)?.[1]?.cache).toBe('default');
    expect(wrapper.find('.load-more').exists()).toBe(false);
  });

  it('keeps displayed videos during a failed version refresh and never retries the expired cursor', async () => {
    let changed = false;
    let available = false;
    const { wrapper, fetchMock } = await setup(url => {
      if (url.endsWith('/api/programs')) return changed && !available ? reply({}, 503) : reply(catalog());
      if (url.includes('cursor=')) { changed = true; return reply({ error: 'catalog_changed' }, 409); }
      return reply(changed ? page([video(9)]) : page([video(1)], 'expired-cursor'));
    });
    await wrapper.get('.load-more').trigger('click');
    await flushPromises();
    expect(wrapper.findAll('.video-card')).toHaveLength(1);
    expect(wrapper.text()).toContain('Station video 1');
    expect(wrapper.get('.load-more-error').text()).toBe(en.youtube.loadMoreError);
    expect(wrapper.get('.load-more').text()).toBe(en.youtube.refresh);
    available = true;
    await wrapper.get('.load-more').trigger('click');
    await flushPromises();
    expect(wrapper.text()).toContain('Station video 9');
    expect(wrapper.text()).not.toContain('Station video 1');
    expect(fetchMock.mock.calls.filter(([url]) => url.includes('cursor=expired-cursor'))).toHaveLength(1);
    expect(wrapper.find('.load-more').exists()).toBe(false);
  });

  it('does not overwrite a newer category selection when a version refresh arrives late', async () => {
    let catalogReads = 0;
    let resolveRefresh!: (value: Response) => void;
    const { wrapper, fetchMock } = await setup(url => {
      if (url.endsWith('/api/programs')) {
        if (++catalogReads === 2) return new Promise(resolve => { resolveRefresh = resolve; });
        return reply(catalog());
      }
      if (url.includes('cursor=')) return reply({ error: 'catalog_changed' }, 409);
      if (url.includes('category=PL-real-b')) return reply(page([video(4, { title: 'New category selection' })]));
      return reply(page([video(1)], 'old-version'));
    });
    await wrapper.get('.load-more').trigger('click');
    await flushPromises();
    await select(wrapper, 'PL-real-b');
    await flushPromises();
    const requests = fetchMock.mock.calls.length;
    resolveRefresh(reply(catalog({ categories: [] })));
    await flushPromises();
    expect(wrapper.text()).toContain('New category selection');
    expect(wrapper.get('[data-category="PL-real-b"]').attributes('aria-pressed')).toBe('true');
    expect(fetchMock).toHaveBeenCalledTimes(requests);
  });

  it('opens only one privacy-enhanced player, pauses radio audio, and returns focus on close', async () => {
    const { wrapper } = await setup();
    await chooseVideo(wrapper, 1);
    await flushPromises();
    const source = new URL(wrapper.get('iframe').attributes('src') || '');
    expect(source.origin).toBe('https://www.youtube-nocookie.com');
    expect(source.pathname).toBe(`/embed/${video(1).id}`);
    expect(source.searchParams.get('autoplay')).toBe('0');
    expect(source.searchParams.get('controls')).toBe('1');
    expect(source.searchParams.get('playsinline')).toBe('1');
    expect(source.searchParams.get('end')).toBe('60');
    expect(wrapper.get('iframe').attributes('referrerpolicy')).toBe('strict-origin-when-cross-origin');
    expect(wrapper.get('iframe').attributes('allowfullscreen')).toBeDefined();
    expect(document.activeElement).toBe(wrapper.get('.close-player').element);
    await chooseVideo(wrapper, 2);
    await flushPromises();
    expect(wrapper.findAll('iframe')).toHaveLength(1);
    expect(wrapper.get('iframe').attributes('src')).toContain(video(2).id);
    expect(radio.stop).toHaveBeenCalledTimes(2);
    expect(destroyPlayer).toHaveBeenCalledOnce();
    await wrapper.get('.close-player').trigger('click');
    await flushPromises();
    expect(wrapper.find('iframe').exists()).toBe(false);
    expect(document.activeElement).toBe(wrapper.get(`[data-video-id="${video(2).id}"]`).element);
    expect(radio.togglePlay).not.toHaveBeenCalled();
  });

  it('loads the official player API only after a video click and preserves a direct fallback', async () => {
    delete browser.YT;
    const { wrapper } = await setup();
    expect(document.querySelector('[data-rayan-youtube]')).toBeNull();
    await chooseVideo(wrapper, 1);
    expect(document.querySelector('[data-rayan-youtube]')?.getAttribute('src')).toBe('https://www.youtube.com/iframe_api');
    expect(wrapper.get('.player-fallback a').attributes('href')).toBe(video(1).watchUrl);
    browser.YT = { Player: playerConstructor };
    browser.onYouTubeIframeAPIReady?.();
    await flushPromises();
    expect(playerConstructor).not.toHaveBeenCalled();
    await wrapper.get('iframe').trigger('load');
    expect(playerConstructor).toHaveBeenCalledOnce();
    playerOptions[0].events.onError();
    await flushPromises();
    expect(wrapper.get('.player-error').text()).toBe(en.youtube.embedUnavailable);
    expect(wrapper.get('.player-fallback a').attributes('href')).toBe(video(1).watchUrl);
  });

  it('links nonembeddable videos directly to YouTube without creating an iframe or interrupting radio', async () => {
    const { wrapper } = await setup(url => reply(url.endsWith('/api/programs') ? catalog() : page([video(1, { embeddable: false })])));
    const thumbnail = wrapper.get(`[data-video-id="${video(1).id}"]`);
    expect(thumbnail.element.tagName).toBe('A');
    expect(thumbnail.attributes('href')).toBe(video(1).watchUrl);
    expect(thumbnail.attributes('target')).toBe('_blank');
    expect(thumbnail.attributes('aria-label')).toContain('YouTube');
    expect(wrapper.find('iframe').exists()).toBe(false);
    expect(playerConstructor).not.toHaveBeenCalled();
    expect(radio.stop).not.toHaveBeenCalled();
    expect(wrapper.find('.video-preview-label').exists()).toBe(false);
  });

  it.each(['live', 'upcoming'])('links %s broadcasts directly to YouTube without a recorded preview label or radio interruption', async liveBroadcastContent => {
    const { wrapper } = await setup(url => reply(url.endsWith('/api/programs') ? catalog() : page([video(1, { liveBroadcastContent })])));
    const thumbnail = wrapper.get(`[data-video-id="${video(1).id}"]`);
    expect(thumbnail.element.tagName).toBe('A');
    expect(thumbnail.attributes('href')).toBe(video(1).watchUrl);
    expect(thumbnail.attributes('aria-label')).toBe(en.youtube.openExternalVideo.replace('{title}', video(1).title));
    expect(wrapper.find('.video-preview-label').exists()).toBe(false);
    expect(wrapper.find('iframe').exists()).toBe(false);
    expect(playerConstructor).not.toHaveBeenCalled();
    expect(radio.stop).not.toHaveBeenCalled();
  });

  it('can hide external images and the selected player, then show the catalog again without an acceptance gate', async () => {
    const { wrapper, fetchMock } = await setup();
    await chooseVideo(wrapper, 1);
    await wrapper.get('.hide-youtube').trigger('click');
    await flushPromises();
    expect(wrapper.findAll('img, iframe')).toHaveLength(0);
    expect(wrapper.get('.show-youtube').text()).toBe(en.youtube.showVideos);
    expect(wrapper.get('.show-youtube').attributes('aria-expanded')).toBe('false');
    expect(wrapper.find('.youtube-disclosure').exists()).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await wrapper.get('.show-youtube').trigger('click');
    await flushPromises();
    expect(wrapper.findAll('.video-card')).toHaveLength(2);
    expect(wrapper.find('iframe').exists()).toBe(false);
    expect(wrapper.get('.hide-youtube').attributes('aria-expanded')).toBe('true');
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(radio.togglePlay).not.toHaveBeenCalled();
  });

  it('cancels an automatic catalog request when hidden and ignores its late response', async () => {
    let resolveCatalog!: (value: Response) => void;
    let initialSignal: AbortSignal | null | undefined;
    let reads = 0;
    const { wrapper, fetchMock } = await setup((url, init) => {
      if (url.endsWith('/api/programs') && ++reads === 1) {
        initialSignal = init?.signal;
        return new Promise(resolve => { resolveCatalog = resolve; });
      }
      return reply(url.endsWith('/api/programs') ? catalog() : page());
    });
    expect(fetchMock).toHaveBeenCalledOnce();
    await wrapper.get('.hide-youtube').trigger('click');
    expect(initialSignal?.aborted).toBe(true);
    resolveCatalog(reply(catalog()));
    await flushPromises();
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(wrapper.findAll('.video-card, img, iframe')).toHaveLength(0);
    await wrapper.get('.show-youtube').trigger('click');
    await flushPromises();
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(wrapper.findAll('.video-card')).toHaveLength(2);
  });

  it('closes the selected preview before starting live radio and never restarts radio just by closing it', async () => {
    const { wrapper } = await setup();
    await chooseVideo(wrapper, 1);
    await flushPromises();
    expect(wrapper.find('iframe').exists()).toBe(true);
    expect(radio.stop).toHaveBeenCalledOnce();
    await wrapper.get('.button-glass').trigger('click');
    await flushPromises();
    expect(wrapper.find('iframe').exists()).toBe(false);
    expect(destroyPlayer).toHaveBeenCalledOnce();
    expect(radio.togglePlay).toHaveBeenCalledOnce();
  });

  it('uses a configured public API origin without placing credentials in browser requests', async () => {
    vi.stubEnv('VITE_YOUTUBE_API_BASE_URL', 'https://rayan-fm-youtube-api.example.com/');
    const { fetchMock } = await setup();
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(['https://rayan-fm-youtube-api.example.com/api/programs', 'https://rayan-fm-youtube-api.example.com/api/videos?limit=18']);
    expect(fetchMock.mock.calls.every(([, init]) => !('Authorization' in (init?.headers || {})))).toBe(true);
  });

  it.each(['https://user:secret@example.com', 'http://example.com', '//example.com', 'https://example.com/nested', 'https://example.com/?key=secret'])('rejects invalid public API configuration %s without a request', async base => {
    vi.stubEnv('VITE_YOUTUBE_API_BASE_URL', base);
    const { wrapper, fetchMock } = await setup();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(wrapper.get('[role="alert"]').text()).toContain(en.youtube.loadError);
  });

  it('rejects invalid video IDs before creating thumbnails, embeds, or unsafe links', async () => {
    const { wrapper } = await setup(url => reply(url.endsWith('/api/programs') ? catalog() : page([video(1, { id: '../../src/malicious' })])));
    expect(wrapper.findAll('img, iframe, .video-card')).toHaveLength(0);
    expect(wrapper.get('[role="alert"]').text()).toContain(en.youtube.loadError);
  });

  it('uses a local placeholder for missing or untrusted thumbnails and does not invent metadata', async () => {
    const { wrapper } = await setup(url => reply(url.endsWith('/api/programs') ? catalog() : page([
      video(1, { thumbnailUrl: 'https://unrelated.example.com/image.jpg', durationSeconds: null, publishedAt: null, watchUrl: 'javascript:alert(1)' }),
      video(2, { thumbnailUrl: null, durationSeconds: null, liveBroadcastContent: 'live' }),
    ])));
    expect(wrapper.findAll('.video-preview img')).toHaveLength(0);
    expect(wrapper.findAll('.thumbnail-placeholder')).toHaveLength(2);
    expect(wrapper.findAll('.video-date')).toHaveLength(1);
    expect(wrapper.findAll('.video-duration')).toHaveLength(1);
    expect(wrapper.get('.live-badge').text()).toBe(en.youtube.live);
    expect(wrapper.get('.video-watch').attributes('href')).toBe(video(1).watchUrl);
  });

  it('keeps fractional API durations and displays whole elapsed seconds', async () => {
    const { wrapper } = await setup(url => reply(url.endsWith('/api/programs') ? catalog() : page([video(1, { durationSeconds: 125.75 })])));
    expect(wrapper.get('.video-duration').text()).toBe('2:05');
  });

  it('allows only HTTPS origins in production and loopback HTTP for development', () => {
    expect(resolveYouTubeApiOrigin('', false)).toBe('');
    expect(resolveYouTubeApiOrigin('https://api.example.com/', false)).toBe('https://api.example.com');
    expect(resolveYouTubeApiOrigin('http://localhost:8787', true)).toBe('http://localhost:8787');
    expect(resolveYouTubeApiOrigin('http://localhost:8787', false)).toBeNull();
  });
});
