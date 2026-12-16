import { describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import { createI18n } from 'vue-i18n';
import { createMemoryHistory, createRouter } from 'vue-router';
import PageNavigation from '../../src/components/common/PageNavigation.vue';
import { routes } from '../../src/app/router/routes';
import { pageNavigation, renderPageNavigation, PAGE_NAVIGATION_STYLES, type PageNavigationDestination } from '../../shared/page-navigation.mjs';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
const styles = readFileSync(resolve('src/assets/styles/page-navigation.css'), 'utf8');

const destinations: [PageNavigationDestination, string[]][] = [
  ['programs', ['/programs/']],
  ['about', ['/about/']],
  ['live', ['/live/']],
  ['news', ['/news/']],
  ['contact', ['/contact/']],
  ['careers', ['/careers/']],
  ['policies', ['/privacy-policy/', '/terms-of-service/']],
  ['home', ['/']],
];

describe('shared end-of-page navigation', () => {
  it.each(['en', 'ar'])('uses consistent localized links in Vue and server HTML (%s)', async language => {
    const router = createRouter({ history: createMemoryHistory(), routes });
    const i18n = createI18n({ legacy: false, locale: language, messages: { en: {}, ar: {} } });
    for (const [destination, paths] of destinations) {
      const expected = paths.map(path => language === 'ar' ? path : path === '/news/' ? '/news/?lang=en' : '/en' + path);
      const copy = pageNavigation(destination, language);
      const wrapper = mount(PageNavigation, { props: { destination }, global: { plugins: [i18n], stubs: { RouterLink: { props: ['to'], template: '<a :href="to" @click.prevent><slot /></a>' } } } });
      const server = new DOMParser().parseFromString(renderPageNavigation(destination, language), 'text/html');
      expect(wrapper.get('h2').text()).toBe(copy.title);
      expect(wrapper.get('p').text()).toBe(copy.description);
      expect(wrapper.findAll('a').map(a => a.attributes('href'))).toEqual(expected);
      expect([...server.querySelectorAll('a')].map(a => a.getAttribute('href'))).toEqual(expected);
      for (const path of expected) expect(router.resolve(path).name).not.toBe('NotFound');
      expect(wrapper.attributes('dir')).toBe(language === 'en' ? 'ltr' : 'rtl');
      await wrapper.get('a').trigger('click');
      expect(wrapper.emitted('navigate')).toHaveLength(1);
      wrapper.unmount();
    }
  });
  it('uses the same styles in both renderers', () => {
    expect(styles.trim()).toBe(PAGE_NAVIGATION_STYLES.trim());
  });
});
