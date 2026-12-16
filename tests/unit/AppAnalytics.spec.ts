import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia } from 'pinia';
import { createI18n } from 'vue-i18n';
import { createMemoryHistory, createRouter } from 'vue-router';
import App from '../../src/app/App.vue';
import * as analytics from '../../src/services/analytics/analytics';
import ar from '../../src/i18n/ar.json';
import en from '../../src/i18n/en.json';

afterEach(() => { vi.restoreAllMocks(); });

describe('application analytics integration', () => {
  it('uses new view keys after navigation and Back without requiring a scroll between pages', async () => {
    const cleanup = vi.fn();
    const install = vi.spyOn(analytics, 'installContentScrollTracking').mockReturnValue(cleanup);
    const channelCleanup = vi.fn();
    const installChannels = vi.spyOn(analytics, 'installChannelClickTracking').mockReturnValue(channelCleanup);
    const Page = { template: '<p>Page content</p>' };
    const router = createRouter({ history: createMemoryHistory(), routes: [
      { path: '/', component: Page },
      { path: '/en/about/', component: Page },
    ] });
    await router.push('/');
    await router.isReady();
    const wrapper = mount(App, { global: {
      plugins: [router, createPinia(), createI18n({ legacy: false, locale: 'ar', messages: { ar, en } })],
      stubs: { AppHeader: true, AppFooter: true, ShoutstreamPlayer: true },
    } });
    try {
      expect(install).toHaveBeenCalledOnce();
      const [element, options] = install.mock.calls[0];
      expect(installChannels).toHaveBeenCalledOnce();
      expect(installChannels).toHaveBeenCalledWith(element, options);
      expect(element).toBe(wrapper.get('[data-page-scroll]').element);
      expect(options.enabled).toBe(import.meta.env.PROD);
      const initial = options.getPage();

      await router.push('/en/about/?email=private%40example.com#team');
      document.title = 'About Radio';
      document.documentElement.lang = 'en';
      const second = options.getPage();
      expect(second.key).not.toBe(initial.key);
      expect(second.location).toBe(window.location.origin + '/en/about/');
      expect(second).toMatchObject({ title: 'About Radio', language: 'en' });
      expect(second.location).not.toContain('private');

      router.back();
      await flushPromises();
      const returned = options.getPage();
      expect(returned.key).not.toBe(initial.key);
      expect(returned.key).not.toBe(second.key);
      expect(returned.location).toBe(initial.location);
      expect(install).toHaveBeenCalledOnce();
    } finally {
      wrapper.unmount();
    }
    expect(cleanup).toHaveBeenCalledOnce();
    expect(channelCleanup).toHaveBeenCalledOnce();
  });
});
