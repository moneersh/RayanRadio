import programSeed from '../../deployment/cms/seed/programs.json';
import { setPublishedPrograms } from '../../src/seo/site';
setPublishedPrograms(programSeed);
import { describe, expect, it } from 'vitest';
import { defineComponent, h, nextTick } from 'vue';
import { mount, flushPromises } from '@vue/test-utils';
import { createHead } from '@unhead/vue';
import { createI18n } from 'vue-i18n';
import { createMemoryHistory, createRouter, RouterView } from 'vue-router';
import { createPinia } from 'pinia';
import { useSeo } from '../../src/composables/useSeo';
import AppHeader from '../../src/components/layout/AppHeader.vue';
import ar from '../../src/i18n/ar.json';
import en from '../../src/i18n/en.json';

async function setup() {
  const Page = defineComponent({ setup() { useSeo(); return () => h('div', 'Page content'); } });
  const i18n = createI18n({ legacy: false, locale: 'ar', messages: { ar, en } });
  const router = createRouter({ history: createMemoryHistory(), routes: [
    { path: '/programs/:id/', alias: '/en/programs/:id/', component: Page },
    { path: '/:pathMatch(.*)*', component: Page },
  ] });
  router.beforeEach(to => { i18n.global.locale.value = to.path.startsWith('/en/') ? 'en' : 'ar'; });
  await router.push('/programs/1/');
  await router.isReady();
  const head = createHead();
  const wrapper = mount(defineComponent({ render: () => h('div', [h(AppHeader), h(RouterView)]) }), { global: { plugins: [router, i18n, head, createPinia()] } });
  await flushPromises();
  return { wrapper, router, head };
}

describe('reactive page metadata and language navigation', () => {
  it('updates canonical, title and structured data as programs and language change', async () => {
    const { wrapper, router, head } = await setup();
    const canonical = async () => (await head.resolveTags()).filter(tag => tag.tag === 'link' && tag.props.rel === 'canonical');
    expect((await canonical())[0].props.href).toBe('https://rayanfm.net/programs/sabahak-ma-rama/');
    await router.push('/en/programs/2/');
    await nextTick();
    await flushPromises();
    expect((await canonical())).toHaveLength(1);
    expect((await canonical())[0].props.href).toBe('https://rayanfm.net/en/programs/sameena-sotak/');
    const tags = await head.resolveTags();
    expect(tags.find(tag => tag.tag === 'title')?.textContent).toContain('We Heard Your Voice');
    const schema = tags.filter(tag => tag.tag === 'script' && tag.props.type === 'application/ld+json');
    expect(schema).toHaveLength(1);
    expect(JSON.stringify(schema)).toContain('RadioSeries');
    wrapper.unmount();
  });

  it('keeps the same page when switching the header language', async () => {
    const { wrapper, router } = await setup();
    expect(wrapper.get('.language-button img').attributes('src')).toContain('/assets/languages/english.png');
    expect(wrapper.get('.language-button').attributes('aria-label')).toBe('Switch to English');
    await wrapper.get('.language-button').trigger('click');
    await flushPromises();
    expect(wrapper.get('.language-button img').attributes('src')).toContain('/assets/languages/arabic.png');
    expect(wrapper.get('.language-button').attributes('aria-label')).toBe('التبديل إلى العربية');
    expect(router.currentRoute.value.path).toBe('/en/programs/sabahak-ma-rama/');
    expect(wrapper.get('.brand').attributes('href')).toBe('/en/');
    await wrapper.get('.language-button').trigger('click');
    await flushPromises();
    expect(router.currentRoute.value.path).toBe('/programs/sabahak-ma-rama/');
    wrapper.unmount();
  });

  it('links to the dedicated live listening page in both languages', async () => {
    const { wrapper, router } = await setup();
    const liveLink = () => wrapper.findAll('.desktop-nav a')
      .find(link => link.text().trim() === ar.nav.live);
    expect(liveLink()?.attributes('href')).toBe('/live/');
    await router.push('/en/programs/sabahak-ma-rama/');
    await flushPromises();
    const englishLiveLink = wrapper.findAll('.desktop-nav a')
      .find(link => link.text().trim() === en.nav.live);
    expect(englishLiveLink?.attributes('href')).toBe('/en/live/');
    wrapper.unmount();
  });

  it('refreshes search and social summaries when the route and language change', async () => {
    const { wrapper, router, head } = await setup();
    const meta = async (attribute: 'name' | 'property', key: string) => {
      const matches = (await head.resolveTags()).filter(tag => tag.tag === 'meta' && tag.props[attribute] === key);
      expect(matches).toHaveLength(1);
      return matches[0].props.content;
    };
    try {
      await router.push('/en/about/');
      await flushPromises();
      expect(await meta('name', 'description')).toBe(en.pages.about.metaDescription);
      expect(await meta('property', 'og:title')).toBe(en.pages.about.ogTitle);
      expect(await meta('property', 'og:description')).toBe(en.pages.about.ogDescription);
      expect(await meta('name', 'twitter:description')).toBe(en.pages.about.ogDescription);
      expect(await meta('property', 'og:url')).toBe('https://rayanfm.net/en/about/');

      await router.push('/contact/');
      await flushPromises();
      expect(await meta('name', 'description')).toBe(ar.pages.contact.metaDescription);
      expect(await meta('property', 'og:title')).toBe(ar.pages.contact.ogTitle);
      expect(await meta('property', 'og:description')).toBe(ar.pages.contact.ogDescription);
      expect(await meta('name', 'twitter:description')).toBe(ar.pages.contact.ogDescription);
      expect(await meta('property', 'og:url')).toBe('https://rayanfm.net/contact/');
      expect(await meta('property', 'og:locale')).toBe('ar_SY');
    } finally {
      wrapper.unmount();
    }
  });

  it('marks missing routes noindex without advertising language alternates', async () => {
    const { wrapper, router, head } = await setup();
    await router.push('/missing');
    await flushPromises();
    const tags = await head.resolveTags();
    expect(tags.find(tag => tag.tag === 'meta' && tag.props.name === 'robots')?.props.content).toBe('noindex, follow');
    expect(tags.filter(tag => tag.tag === 'link' && tag.props.hreflang)).toHaveLength(0);
    wrapper.unmount();
  });
});
