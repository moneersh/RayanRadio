import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { createPinia } from 'pinia';
import { reactive } from 'vue';
import { createHead } from '@unhead/vue';
import { createMemoryHistory, createRouter } from 'vue-router';
import { createI18n } from 'vue-i18n';
import ProgramDetailsPage from '../../src/pages/programs/ProgramDetailsPage.vue';
import programs from '../../deployment/cms/seed/programs.json';
import page from '../../deployment/cms/seed/programs-page.json';
const document = { programs, page: { ...page, revision: 1 } };
import en from '../../src/i18n/en.json';
import ar from '../../src/i18n/ar.json';
import { pageSeo } from '../../src/seo/site';

const { togglePlay } = vi.hoisted(() => ({ togglePlay: vi.fn().mockResolvedValue(undefined) }));
const radio = reactive({ isPlaying: false, isLoading: false, hasPlayIntent: false, togglePlay });
vi.mock('../../src/features/radio/stores/usePlayerStore', () => ({ usePlayerStore: () => radio }));
beforeEach(() => { radio.isPlaying = false; radio.isLoading = false; radio.hasPlayIntent = false; togglePlay.mockReset().mockResolvedValue(undefined); });

async function setup(id: string, locale = 'en') {
  const router = createRouter({ history: createMemoryHistory(), routes: [
    { path: '/programs/:id', alias: '/en/programs/:id', name: 'program-details', component: ProgramDetailsPage },
    { path: '/programs', alias: '/en/programs', component: { template: '<div>Programs</div>' } },
    { path: '/privacy-policy/', alias: '/en/privacy-policy/', component: { template: '<div>Privacy</div>' } },
  ] });
  await router.push(`/programs/${id}`);
  await router.isReady();
  return mount(ProgramDetailsPage, { global: { plugins: [createPinia(), createHead(), router, createI18n({ legacy: false, locale, messages: { en, ar } })] } });
}

afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });

describe('listed program detail pages', () => {
  it('renders Markdown program details with contextual headings and plain search metadata', async () => {
    const program = { ...programs[0], descriptionEn: '## Program stories\n\n**Heritage** and [our station](https://rayanfm.net/).\n\n<script>alert(1)</script>', seoDescription: '', seoDescriptionEn: '' };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ ...document, programs: [program] }) }));
    const wrapper = await setup(program.slug); await flushPromises();
    expect(wrapper.get('.description-panel h3').text()).toBe('Program stories');
    expect(wrapper.get('.description-panel strong').text()).toBe('Heritage');
    expect(wrapper.get('.description-panel a').attributes('href')).toBe('https://rayanfm.net/');
    expect(wrapper.find('.description-panel script').exists()).toBe(false);
    expect(wrapper.findAll('h1')).toHaveLength(1);
    const metadata = pageSeo(`/programs/${program.slug}`, 'en');
    expect(metadata.description).toContain('Program stories');
    expect(metadata.description).not.toMatch(/##|\*\*|\]\(/);
    wrapper.unmount();
  });

  for (const locale of ['ar', 'en']) {
    it.each(programs)(`renders program $id on a direct visit in ${locale}`, async program => {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => document }));
      const wrapper = await setup(program.id, locale);
      await flushPromises();
      expect(wrapper.get('h1').text()).toBe(locale === 'ar' ? program.title : program.titleEn);
      expect(wrapper.get('.program-host').text()).toContain(locale === 'ar' ? program.host : program.hostEn);
      expect(wrapper.get('.schedule-panel p').text()).toBe(locale === 'ar' ? program.schedule : program.scheduleEn);
      expect(wrapper.get('.description-panel p').text()).toBe(locale === 'ar' ? program.description : program.descriptionEn);
      expect(wrapper.get('.program-artwork img').attributes('src')).toContain(program.image);
      expect(wrapper.find('header').exists()).toBe(false);
      wrapper.unmount();
    });

    it.each(programs)(`renders descriptive program slug $slug on a direct visit in ${locale}`, async program => {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => document }));
      const wrapper = await setup(program.slug, locale);
      await flushPromises();
      expect(wrapper.get('h1').text()).toBe(locale === 'ar' ? program.title : program.titleEn);
      expect(wrapper.get('.description-panel p').text()).toBe(locale === 'ar' ? program.description : program.descriptionEn);
      wrapper.unmount();
    });
  }

  it('toggles the live stream from the listen button and reflects a pause action', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => document }));
    const wrapper = await setup('1');
    await flushPromises();
    await wrapper.get('.listen-button').trigger('click');
    await flushPromises();
    expect(togglePlay).toHaveBeenCalledOnce();
    radio.isPlaying = true;
    radio.hasPlayIntent = true;
    await flushPromises();
    expect(wrapper.get('.listen-button').text()).toBe(en.player.pause);
    expect(wrapper.get('.listen-button').attributes('aria-pressed')).toBe('true');
    await wrapper.get('.listen-button').trigger('click');
    expect(togglePlay).toHaveBeenCalledTimes(2);
    wrapper.unmount();
  });

  it.each(['ar', 'en'])('allows canceling a pending connection or interrupted play intent (%s)', async locale => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => document }));
    const wrapper = await setup('1', locale);
    await flushPromises();
    radio.hasPlayIntent = true;
    radio.isLoading = true;
    await flushPromises();
    const button = wrapper.get('.listen-button');
    expect(button.attributes('disabled')).toBeUndefined();
    expect(button.text()).toBe((locale === 'ar' ? ar : en).player.cancelPlayback);
    await button.trigger('click');
    expect(togglePlay).toHaveBeenCalledOnce();
    radio.isLoading = false;
    await flushPromises();
    expect(button.text()).toBe((locale === 'ar' ? ar : en).player.cancelPlayback);
    await button.trigger('click');
    expect(togglePlay).toHaveBeenCalledTimes(2);
    wrapper.unmount();
  });

  it('shows a missing program instead of loading forever', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => document }));
    const wrapper = await setup('missing');
    await flushPromises();
    expect(wrapper.text()).toContain('Program Not Found');
    expect(wrapper.find('[role="status"]').exists()).toBe(false);
    wrapper.unmount();
  });

  it('allows retrying a failed program request', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({ ok: true, json: async () => document }));
    const wrapper = await setup('1');
    await flushPromises();
    expect(wrapper.find('[role="alert"]').exists()).toBe(true);
    await wrapper.get('button').trigger('click');
    await flushPromises();
    expect(wrapper.get('h1').text()).toBe(programs[0].titleEn);
    wrapper.unmount();
  });
});
