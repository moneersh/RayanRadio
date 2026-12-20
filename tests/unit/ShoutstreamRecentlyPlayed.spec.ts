import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mount, type VueWrapper } from '@vue/test-utils';
import { createI18n } from 'vue-i18n';
import ShoutstreamRecentlyPlayed from '../../src/features/radio/components/ShoutstreamRecentlyPlayed.vue';
import { RECENTLY_PLAYED_MESSAGE } from '../../src/features/radio/services/recently-played-widget';
import ar from '../../src/i18n/ar.json';
import en from '../../src/i18n/en.json';

let wrapper: VueWrapper | undefined;
let changeLocale: (locale: 'en' | 'ar') => void;
const setup = (fallbackTracks: string[] = []) => {
  const i18n = createI18n({ legacy: false, locale: 'en', messages: { ar, en } });
  changeLocale = locale => { i18n.global.locale.value = locale; };
  wrapper = mount(ShoutstreamRecentlyPlayed, {
    attachTo: document.body,
    props: { active: true, fallbackTracks },
    global: { plugins: [i18n] },
  });
  return wrapper;
};
const notify = (source: Window | null, height = 320) => window.dispatchEvent(new MessageEvent('message', {
  source, data: { type: RECENTLY_PLAYED_MESSAGE, ready: true, height },
}));
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => {
  wrapper?.unmount();
  wrapper = undefined;
  document.body.innerHTML = '';
  vi.useRealTimers();
});

describe('recently played provider embed', () => {
  it('keeps fallback tracks until its own frame renders, bounds height, and ignores messages from a closed frame', async () => {
    const component = setup(['Track one', 'Track two']);
    const frame = component.get('iframe').element as HTMLIFrameElement;
    expect(component.findAll('li').map(item => item.text())).toEqual(['Track one', 'Track two']);
    notify(window);
    await component.vm.$nextTick();
    expect(component.find('ol').exists()).toBe(true);
    const previous = frame.contentWindow;
    notify(previous, 9000);
    await component.vm.$nextTick();
    expect(component.find('ol').exists()).toBe(false);
    expect(component.get('iframe').attributes('height')).toBe('400');
    expect(component.get('iframe').attributes('sandbox')).toBe('allow-scripts');
    changeLocale('ar');
    await component.vm.$nextTick();
    notify(previous);
    await component.vm.$nextTick();
    expect(component.find('ol').exists()).toBe(true);
    expect(component.get('iframe').attributes('title')).toBe(ar.radio.recentlyPlayed);
    await component.setProps({ active: false });
    expect(component.find('iframe').exists()).toBe(false);
    expect(component.findAll('li')).toHaveLength(2);
    await component.setProps({ active: true });
    notify(previous);
    await component.vm.$nextTick();
    expect(component.find('ol').exists()).toBe(true);
  });

  it('shows an unavailable message after a failed load, accepts late recovery, and clears scheduled work', async () => {
    const component = setup();
    expect(component.get('[role="status"]').text()).toBe(en.radio.historyLoading);
    await vi.advanceTimersByTimeAsync(10000);
    expect(component.get('[role="status"]').text()).toBe(en.radio.historyUnavailable);
    notify((component.get('iframe').element as HTMLIFrameElement).contentWindow, 314);
    await component.vm.$nextTick();
    expect(component.find('[role="status"]').exists()).toBe(false);
    expect(component.get('iframe').classes()).toContain('is-ready');
    await component.setProps({ active: false });
    await component.setProps({ active: true });
    component.unmount();
    wrapper = undefined;
    expect(vi.getTimerCount()).toBe(0);
  });
});
