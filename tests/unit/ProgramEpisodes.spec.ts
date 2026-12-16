import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { createI18n } from 'vue-i18n';
import { reactive } from 'vue';
import ProgramEpisodes from '../../src/features/programs/components/ProgramEpisodes.vue';
import en from '../../src/i18n/en.json';
import ar from '../../src/i18n/ar.json';

vi.mock('../../src/features/radio/stores/usePlayerStore', () => ({ usePlayerStore: () => radio }));

let radio: { isPlaying: boolean; stop: ReturnType<typeof vi.fn> };
const wrappers: VueWrapper[] = [];
const reply = (data: unknown, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => data }) as Response;
const video = (index: number, extra = {}) => ({
  id: `vid${String(index).padStart(8, '0')}`, title: `حلقة ${index}`, description: `وصف الحلقة ${index}`,
  thumbnailUrl: `https://i.ytimg.com/vi/vid${String(index).padStart(8, '0')}/hqdefault.jpg`,
  publishedAt: '2026-11-15T12:00:00.000Z', durationSeconds: 120, embeddable: true, liveBroadcastContent: 'none',
  ...extra,
});
const page = (videos = [video(1), video(2)], nextCursor: string | null = null) => ({ videos, nextCursor, syncedAt: null });
type Handler = (url: string, init?: RequestInit) => Response | Promise<Response>;

beforeEach(() => {
  vi.stubEnv('VITE_YOUTUBE_API_BASE_URL', '');
  radio = reactive({ isPlaying: false, stop: vi.fn() });
});
afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount());
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

function setup(handler: Handler = () => reply(page()), playlistId = 'PL-program-a', locale = 'ar') {
  const fetchMock = vi.fn((url: string, init?: RequestInit) => Promise.resolve(handler(url, init)));
  vi.stubGlobal('fetch', fetchMock);
  const wrapper = mount(ProgramEpisodes, {
    props: { playlistId },
    attachTo: document.body,
    global: {
      plugins: [createI18n({ legacy: false, locale, messages: { ar, en } })],
      stubs: {
        RouterLink: { props: ['to'], template: '<a :href="to"><slot /></a>' },
        YouTubePlayer: { props: ['video'], emits: ['close'], template: '<div class="selected-preview">{{ video.title }}<button @click="$emit(\'close\')">Close</button></div>' },
      },
    },
  });
  wrappers.push(wrapper);
  return { wrapper, fetchMock };
}

describe('program episode playlist', () => {
  it('loads only the assigned playlist, exposes a scrollable menu, and opens previews only after selection', async () => {
    const { wrapper, fetchMock } = setup();
    await flushPromises();
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(fetchMock.mock.calls[0][0]).toBe('/api/videos?limit=18&category=PL-program-a');
    expect(wrapper.attributes('dir')).toBe('rtl');
    expect(wrapper.get('h2').text()).toBe('حلقات البرنامج');
    expect(wrapper.get('.episode-list').attributes('tabindex')).toBe('0');
    expect(wrapper.findAll('[data-episode-id]')).toHaveLength(2);
    expect(wrapper.find('.selected-preview').exists()).toBe(false);
    expect(wrapper.find('iframe').exists()).toBe(false);
    expect(radio.stop).not.toHaveBeenCalled();
    expect(wrapper.get('.playlist-link').attributes('href')).toBe('https://www.youtube.com/playlist?list=PL-program-a');
    expect(wrapper.get('.episodes-disclosure').text()).toContain(ar.youtube.catalogNotice);

    const episode = wrapper.get(`[data-episode-id="${video(2).id}"]`);
    await episode.trigger('click');
    await flushPromises();
    expect(wrapper.get('.selected-preview').text()).toContain(video(2).title);
    expect(episode.attributes('aria-pressed')).toBe('true');
    expect(radio.stop).toHaveBeenCalledOnce();
    await wrapper.get('.selected-preview button').trigger('click');
    await flushPromises();
    expect(wrapper.find('.selected-preview').exists()).toBe(false);
    expect(document.activeElement).toBe(episode.element);
  });

  it('loads every page without duplicating episodes and preserves the list after a failed load-more request', async () => {
    let moreAttempts = 0;
    const { wrapper, fetchMock } = setup(url => {
      if (!url.includes('cursor=')) return reply(page([video(1)], 'next-page'));
      moreAttempts++;
      return moreAttempts === 1 ? reply({ error: 'service_unavailable' }, 503) : reply(page([video(1), video(2)]));
    });
    await flushPromises();
    await wrapper.get('.load-more-episodes').trigger('click');
    await flushPromises();
    expect(wrapper.get('[role="alert"]').text()).toContain(ar.youtube.loadMoreError);
    expect(wrapper.findAll('[data-episode-id]')).toHaveLength(1);
    await wrapper.get('.load-more-episodes').trigger('click');
    await flushPromises();
    expect(wrapper.findAll('[data-episode-id]')).toHaveLength(2);
    expect(wrapper.find('.load-more-episodes').exists()).toBe(false);
    expect(fetchMock.mock.calls[1][0]).toContain('category=PL-program-a&cursor=next-page');
  });

  it('refreshes an expired cursor without repeatedly sending it when the refreshed page fails', async () => {
    let firstPageCalls = 0;
    const { wrapper, fetchMock } = setup(url => {
      if (url.includes('cursor=')) return reply({ error: 'catalog_changed' }, 409);
      firstPageCalls++;
      if (firstPageCalls === 2) return reply({ error: 'service_unavailable' }, 503);
      return reply(page([video(firstPageCalls === 1 ? 1 : 3)], firstPageCalls === 1 ? 'expired' : null));
    });
    await flushPromises();
    await wrapper.get('.load-more-episodes').trigger('click');
    await flushPromises();
    expect(wrapper.find(`[data-episode-id="${video(1).id}"]`).exists()).toBe(true);
    await wrapper.get('.load-more-episodes').trigger('click');
    await flushPromises();
    expect(wrapper.find(`[data-episode-id="${video(3).id}"]`).exists()).toBe(true);
    expect(wrapper.find(`[data-episode-id="${video(1).id}"]`).exists()).toBe(false);
    expect(fetchMock.mock.calls.filter(([url]) => url.includes('cursor='))).toHaveLength(1);
    expect(fetchMock.mock.calls[3][1]?.cache).toBe('reload');
  });

  it('retries the assigned playlist after a load error and displays an empty playlist clearly', async () => {
    let attempts = 0;
    const { wrapper } = setup(() => ++attempts === 1 ? reply({}, 503) : reply(page([])), 'PL-empty', 'en');
    await flushPromises();
    expect(wrapper.get('[role="alert"]').text()).toContain(en.youtube.loadError);
    await wrapper.get('.retry-episodes').trigger('click');
    await flushPromises();
    expect(wrapper.get('[role="status"]').text()).toContain(en.youtube.emptyCategory);
    expect(wrapper.get('.playlist-link').attributes('href')).toContain('PL-empty');
  });

  it('aborts and ignores an old playlist response after switching programs', async () => {
    let resolveOld: (response: Response) => void = () => {};
    const oldResponse = new Promise<Response>(resolve => { resolveOld = resolve; });
    const { wrapper, fetchMock } = setup(url => url.includes('PL-program-a') ? oldResponse : reply(page([video(3)])));
    await wrapper.setProps({ playlistId: 'PL-program-b' });
    await flushPromises();
    expect(fetchMock.mock.calls[0][1]?.signal?.aborted).toBe(true);
    expect(wrapper.find(`[data-episode-id="${video(3).id}"]`).exists()).toBe(true);
    resolveOld(reply(page([video(1)])));
    await flushPromises();
    expect(wrapper.find(`[data-episode-id="${video(3).id}"]`).exists()).toBe(true);
    expect(wrapper.find(`[data-episode-id="${video(1).id}"]`).exists()).toBe(false);
  });

  it('hides and cancels the playlist and closes a preview when radio playback resumes', async () => {
    const { wrapper, fetchMock } = setup();
    await flushPromises();
    await wrapper.get(`[data-episode-id="${video(1).id}"]`).trigger('click');
    radio.isPlaying = true;
    await flushPromises();
    expect(wrapper.find('.selected-preview').exists()).toBe(false);
    await wrapper.get('.episodes-toggle').trigger('click');
    expect(wrapper.find('.episode-list').exists()).toBe(false);
    await wrapper.get('.episodes-toggle').trigger('click');
    await flushPromises();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(wrapper.find('.episode-list').exists()).toBe(true);
  });

  it('links unavailable embeds directly to YouTube and rejects unsafe playlist identifiers', async () => {
    const { wrapper } = setup(() => reply(page([video(1, { embeddable: false })])));
    await flushPromises();
    const episode = wrapper.get(`[data-episode-id="${video(1).id}"]`);
    expect(episode.element.tagName).toBe('A');
    expect(episode.attributes('href')).toBe(`https://www.youtube.com/watch?v=${video(1).id}`);
    expect(episode.attributes('rel')).toContain('noopener');
    await wrapper.setProps({ playlistId: 'javascript:alert(1)' });
    expect(wrapper.find('.program-episodes').exists()).toBe(false);
  });
});
