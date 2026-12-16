import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import NewsRssSubscribe from '../../src/features/news/components/NewsRssSubscribe.vue';
import { renderNewsRss, newsRssOptions } from '../../shared/news-rss.mjs';
import { installNewsRss } from '../../src/features/news/services/news-rss';
import { writeClipboardText } from '../../src/utils/clipboard';

vi.mock('../../src/utils/clipboard', () => ({ writeClipboardText: vi.fn() }));

afterEach(() => {
  vi.resetAllMocks();
  document.body.innerHTML = '';
  document.documentElement.lang = 'en';
});

describe('News RSS subscriptions', () => {
  it('exposes both real feeds without navigating away from the radio', async () => {
    const wrapper = mount(NewsRssSubscribe, { props: { language: 'en' } });
    const options = newsRssOptions('en');
    expect(wrapper.findAll('input').map(input => (input.element as HTMLInputElement).value)).toEqual(options.feeds.map(feed => feed.url));
    expect(wrapper.findAll('.news-rss-open').map(link => link.attributes('href'))).toEqual(options.feeds.map(feed => feed.path));
    expect(wrapper.findAll('.news-rss-open').every(link => link.attributes('target') === '_blank')).toBe(true);
    vi.mocked(writeClipboardText).mockResolvedValue(true);
    await wrapper.get('.news-rss-copy').trigger('click');
    await flushPromises();
    expect(writeClipboardText).toHaveBeenCalledWith(options.feeds[0].url);
    expect(wrapper.get('[role="status"]').text()).toBe(options.copied);
    await wrapper.setProps({ language: 'ar' });
    expect(wrapper.get('.news-rss-button').text()).toBe(newsRssOptions('ar').title);
    expect(wrapper.get('input').element.value).toBe(newsRssOptions('ar').feeds[0].url);
    wrapper.unmount();
  });

  it('offers a manual selection when the clipboard is unavailable', async () => {
    const wrapper = mount(NewsRssSubscribe, { props: { language: 'en' }, attachTo: document.body });
    vi.mocked(writeClipboardText).mockResolvedValue(false);
    await wrapper.get('.news-rss-copy').trigger('click');
    await flushPromises();
    expect(wrapper.get('[role="status"]').text()).toBe(newsRssOptions('en').manual);
    expect(wrapper.get('input').element.selectionEnd).toBe(wrapper.get('input').element.value.length);
    wrapper.unmount();
  });

  it('keeps the server-rendered subscription panel functional', async () => {
    const options = newsRssOptions('ar');
    document.documentElement.lang = 'ar';
    document.body.innerHTML = renderNewsRss('ar');
    installNewsRss();
    vi.mocked(writeClipboardText).mockResolvedValue(true);
    document.querySelector<HTMLButtonElement>('[data-news-rss-copy]')!.click();
    await flushPromises();
    expect(writeClipboardText).toHaveBeenCalledWith(options.feeds[0].url);
    expect(document.querySelector('[data-news-rss-feedback]')?.textContent).toBe(options.copied);
    expect([...document.querySelectorAll('a')].map(link => link.href)).toEqual(options.feeds.map(feed => feed.url));
  });
});
