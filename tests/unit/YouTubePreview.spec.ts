import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { createI18n } from 'vue-i18n';
import YouTubePlayer from '../../src/components/programs/YouTubePlayer.vue';
import type { YouTubeVideo } from '../../src/types/youtube';
import en from '../../src/i18n/en.json';
import ar from '../../src/i18n/ar.json';

interface Player {
  getCurrentTime: ReturnType<typeof vi.fn>;
  stopVideo: ReturnType<typeof vi.fn>;
  destroy: ReturnType<typeof vi.fn>;
}
interface PlayerEvents {
  onReady: (event: { target: Player }) => void;
  onStateChange: (event: { target: Player; data: number }) => void;
  onError: () => void;
}
const browser = window as typeof window & { YT?: unknown; onYouTubeIframeAPIReady?: () => void };
const video: YouTubeVideo = {
  id: 'vid00000001', title: 'Station interview', description: 'An interview from Rayan FM.',
  thumbnailUrl: '', publishedAt: '2026-11-23T12:00:00.000Z', durationSeconds: 125,
  embeddable: true, liveBroadcastContent: 'none', watchUrl: 'https://www.youtube.com/watch?v=vid00000001',
};
const wrappers: VueWrapper[] = [];
let instance: Player;
let events: PlayerEvents;
let constructor: ReturnType<typeof vi.fn>;
let currentTime: number;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
  currentTime = 0;
  instance = { getCurrentTime: vi.fn(() => currentTime), stopVideo: vi.fn(), destroy: vi.fn() };
  constructor = vi.fn(function (_frame: HTMLIFrameElement, options: { events: PlayerEvents }) {
    events = options.events;
    return instance;
  });
  browser.YT = { Player: constructor };
});
afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount());
  document.querySelectorAll('[data-rayan-youtube]').forEach(element => element.remove());
  delete browser.YT;
  delete browser.onYouTubeIframeAPIReady;
  vi.useRealTimers();
});

async function setup(overrides: Partial<YouTubeVideo> = {}, locale = 'en') {
  const wrapper = mount(YouTubePlayer, {
    attachTo: document.body,
    props: { video: { ...video, ...overrides } },
    global: { plugins: [createI18n({ legacy: false, locale, messages: { en, ar } })] },
  });
  wrappers.push(wrapper);
  await flushPromises();
  return wrapper;
}
function ready() { events.onReady({ target: instance }); }
function state(data: number) { events.onStateChange({ target: instance, data }); }

describe('one-minute YouTube excerpts', () => {
  it.each(['en', 'ar'])('explains the excerpt before playback and retains visible official controls (%s)', async locale => {
    const wrapper = await setup({}, locale);
    const messages = locale === 'ar' ? ar : en;
    expect(wrapper.get('.preview-notice').text()).toBe(messages.youtube.previewNotice);
    const source = new URL(wrapper.get('iframe').attributes('src') || '');
    expect(source.origin).toBe('https://www.youtube-nocookie.com');
    expect(source.searchParams.get('end')).toBe('60');
    expect(source.searchParams.get('controls')).toBe('1');
    expect(source.searchParams.get('autoplay')).toBe('0');
    expect(source.searchParams.get('enablejsapi')).toBe('1');
    expect(wrapper.get('.player-viewport').element.children).toHaveLength(1);
    expect(wrapper.get('.player-viewport').element.firstElementChild?.tagName).toBe('IFRAME');
    ready();
    await flushPromises();
    expect(wrapper.find('.player-loading').exists()).toBe(false);
    expect(wrapper.get('.watch-link').text()).toBe(messages.youtube.watchOnYouTube);
  });

  it('ends on the content clock, removes the iframe and offers continuation without redirecting', async () => {
    const wrapper = await setup();
    const location = window.location.href;
    ready();
    state(1);
    currentTime = 59.9;
    await vi.advanceTimersByTimeAsync(250);
    expect(wrapper.find('iframe').exists()).toBe(true);
    currentTime = 60;
    await vi.advanceTimersByTimeAsync(250);
    expect(wrapper.find('iframe').exists()).toBe(false);
    expect(instance.stopVideo).toHaveBeenCalledOnce();
    expect(instance.destroy).toHaveBeenCalledOnce();
    expect(wrapper.get('.preview-complete').text()).toBe(en.youtube.previewEnded);
    expect(wrapper.get('.watch-link').text()).toBe(en.youtube.continueOnYouTube);
    expect(wrapper.get('.watch-link').attributes('href')).toBe(`${video.watchUrl}&t=60s`);
    expect(wrapper.get('.watch-link').attributes('target')).toBe('_blank');
    expect(window.location.href).toBe(location);
    expect(vi.getTimerCount()).toBe(0);
    state(1);
    await vi.advanceTimersByTimeAsync(1000);
    expect(wrapper.find('iframe').exists()).toBe(false);
    expect(instance.destroy).toHaveBeenCalledOnce();
  });

  it('does not count buffering, paused time or an unchanged content position as preview playback', async () => {
    const wrapper = await setup();
    ready();
    currentTime = 20;
    state(1);
    await vi.advanceTimersByTimeAsync(70000);
    expect(wrapper.find('iframe').exists()).toBe(true);
    state(2);
    currentTime = 30;
    await vi.advanceTimersByTimeAsync(70000);
    expect(wrapper.find('iframe').exists()).toBe(true);
    state(3);
    await vi.advanceTimersByTimeAsync(70000);
    expect(wrapper.find('iframe').exists()).toBe(true);
    currentTime = 60;
    state(1);
    await flushPromises();
    expect(wrapper.find('iframe').exists()).toBe(false);
  });

  it('also removes the player when its native end=60 boundary emits ENDED', async () => {
    const wrapper = await setup();
    ready();
    currentTime = 60;
    state(0);
    await flushPromises();
    expect(wrapper.find('iframe').exists()).toBe(false);
    expect(wrapper.get('.watch-link').attributes('href')).toBe(`${video.watchUrl}&t=60s`);
  });

  it('keeps continuation at the preview boundary when native ENDED is a fraction early', async () => {
    const wrapper = await setup();
    ready();
    currentTime = 59.99;
    state(0);
    await flushPromises();
    expect(wrapper.get('.watch-link').attributes('href')).toBe(`${video.watchUrl}&t=60s`);
  });

  it('returns iframe keyboard focus to continuation without moving focus from another control', async () => {
    const wrapper = await setup();
    ready();
    wrapper.get('iframe').element.focus();
    expect(document.activeElement).toBe(wrapper.get('iframe').element);
    currentTime = 60;
    state(0);
    await flushPromises();
    expect(document.activeElement).toBe(wrapper.get('.watch-link').element);
    const next = await setup();
    ready();
    next.get<HTMLButtonElement>('.close-player').element.focus();
    state(0);
    await flushPromises();
    expect(document.activeElement).toBe(next.get('.close-player').element);
  });

  it.each([35, null])('ends shorter videos naturally and never links past their end (duration %s)', async durationSeconds => {
    const wrapper = await setup({ durationSeconds });
    ready();
    currentTime = 35;
    state(0);
    await flushPromises();
    expect(wrapper.find('iframe').exists()).toBe(false);
    expect(wrapper.get('.watch-link').attributes('href')).toBe(video.watchUrl);
    expect(wrapper.get('.watch-link').text()).toBe(en.youtube.continueOnYouTube);
  });

  it.each(['live', 'upcoming'] as const)('offers direct viewing for %s videos without an unrestricted embed', async liveBroadcastContent => {
    const wrapper = await setup({ liveBroadcastContent });
    expect(wrapper.find('iframe').exists()).toBe(false);
    expect(constructor).not.toHaveBeenCalled();
    expect(wrapper.get('.player-error').text()).toBe(en.youtube.embedUnavailable);
    expect(wrapper.get('.watch-link').attributes('href')).toBe(video.watchUrl);
  });

  it('fails closed if the player never becomes ready', async () => {
    const wrapper = await setup();
    expect(wrapper.find('iframe').exists()).toBe(true);
    await vi.advanceTimersByTimeAsync(15000);
    expect(wrapper.find('iframe').exists()).toBe(false);
    expect(wrapper.get('.player-error').text()).toBe(en.youtube.embedUnavailable);
    expect(wrapper.get('.watch-link').attributes('href')).toBe(video.watchUrl);
    expect(instance.destroy).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('removes the iframe on provider errors or a broken time API instead of allowing full playback', async () => {
    const wrapper = await setup();
    ready();
    state(1);
    instance.getCurrentTime.mockImplementation(() => { throw new Error('API stopped working'); });
    await vi.advanceTimersByTimeAsync(250);
    expect(wrapper.find('iframe').exists()).toBe(false);
    expect(wrapper.get('.player-error').text()).toBe(en.youtube.embedUnavailable);
    expect(wrapper.get('.watch-link').attributes('href')).toBe(video.watchUrl);
    expect(instance.destroy).toHaveBeenCalledOnce();
    events.onError();
    expect(instance.destroy).toHaveBeenCalledOnce();
  });

  it('handles a synchronous ready callback and releases a failed constructor result exactly once', async () => {
    currentTime = Number.NaN;
    constructor.mockImplementation(function (_frame: HTMLIFrameElement, options: { events: PlayerEvents }) {
      events = options.events;
      events.onReady({ target: instance });
      return instance;
    });
    const wrapper = await setup();
    expect(wrapper.find('iframe').exists()).toBe(false);
    expect(wrapper.get('.player-error').text()).toBe(en.youtube.embedUnavailable);
    expect(instance.destroy).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('cleans up progress polling and ignores late callbacks when the visitor closes the player', async () => {
    const wrapper = await setup();
    ready();
    state(1);
    const reads = instance.getCurrentTime.mock.calls.length;
    wrapper.unmount();
    wrappers.pop();
    currentTime = 61;
    state(1);
    events.onError();
    await vi.advanceTimersByTimeAsync(1000);
    expect(instance.getCurrentTime).toHaveBeenCalledTimes(reads);
    expect(instance.destroy).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('does not create an iframe if the official API script fails, and a later selection can retry', async () => {
    delete browser.YT;
    const wrapper = await setup();
    expect(wrapper.find('iframe').exists()).toBe(false);
    const script = document.querySelector<HTMLScriptElement>('[data-rayan-youtube]');
    expect(script?.src).toBe('https://www.youtube.com/iframe_api');
    script?.dispatchEvent(new Event('error'));
    await flushPromises();
    expect(wrapper.get('.player-error').text()).toBe(en.youtube.embedUnavailable);
    expect(wrapper.get('.watch-link').attributes('href')).toBe(video.watchUrl);
    expect(document.querySelector('[data-rayan-youtube]')).toBeNull();
    browser.YT = { Player: constructor };
    const retry = await setup();
    expect(retry.find('iframe').exists()).toBe(true);
    expect(constructor).toHaveBeenCalledOnce();
  });
});
