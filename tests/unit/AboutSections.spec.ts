import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { createPinia } from 'pinia';
import { createI18n } from 'vue-i18n';
import About from '../../src/pages/about/main.vue';
import { radioVisualization } from '../../src/features/radio/stores/radioVisualization';
import { IDLE_VISUALIZER_BARS } from '../../src/features/radio/services/shoutstream-player';
import { STATION_DIAL_WAVE } from '../../shared/station-hero.mjs';
import ar from '../../src/i18n/ar.json';
import en from '../../src/i18n/en.json';

vi.mock('../../src/composables/useSeo', () => ({ useSeo: vi.fn() }));
vi.mock('../../src/composables/useRandomBackground', () => ({ useRandomBackground: () => ({ currentBackground: '' }) }));

const sectionIds = ['mechanisms', 'goals', 'editorial'];
let wrapper: VueWrapper | undefined;
let host: HTMLDivElement;
let originalUrl: string;

const publishedMessage = {
  name_ar: 'طارق أبو صالح', name_en: 'Tarek Abu Saleh',
  message_ar: 'رسالتنا إلى المستمعين.', message_en: 'Our message to listeners.',
  photo_url: 'https://admin.rayanfm.net/media/12345678-abcd-1234-abcd-123456789abc.webp',
  status: 'published', published_at: '2026-11-22T00:30:00.000Z',
  first_published_at: '2026-11-22T00:30:00.000Z', last_published_at: '2026-11-23T14:00:00.000Z',
  created_at: null, version: 2, updated_at: '2026-11-23T14:00:00.000Z',
};
const response = (message: unknown) => new Response(JSON.stringify({ message }), {
  headers: { 'Content-Type': 'application/json' },
});

async function open(locale = 'en', message: typeof publishedMessage | null = null) {
  const fetch = vi.fn(async () => response(message));
  vi.stubGlobal('fetch', fetch);
  const i18n = createI18n({ legacy: false, locale, messages: { ar, en } });
  wrapper = mount(About, {
    attachTo: host,
    global: { plugins: [createPinia(), i18n], stubs: { RouterLink: { props: ['to'], template: '<a :href="to"><slot /></a>' } } },
  });
  await flushPromises();
  return { page: wrapper, i18n, fetch };
}

const control = (page: VueWrapper, id: string) => id === 'chairman-message'
  ? page.get(`#${id} a[aria-controls="${id}-panel"]`)
  : page.get(`#${id} button[aria-controls="${id}-panel"]`);
const panel = (page: VueWrapper, id: string) => page.get(`#${id}-panel`).element as HTMLElement;

beforeEach(() => {
  originalUrl = window.location.href;
  window.history.replaceState({}, '', '/about');
  host = document.createElement('div');
  document.body.append(host);
  vi.stubGlobal('matchMedia', vi.fn(() => ({
    matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn(),
  })));
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
});

afterEach(() => {
  wrapper?.unmount();
  wrapper = undefined;
  radioVisualization.value = IDLE_VISUALIZER_BARS;
  host.remove();
  window.history.replaceState({}, '', originalUrl);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('About section disclosures', () => {
  it('renders the synchronized waveform only in the hero background', async () => {
    const { page } = await open();
    const wave = page.get('.about-hero > .about-background-wave');
    expect(wave.attributes('aria-hidden')).toBe('true');
    expect(page.find('.about-overview .about-background-wave').exists()).toBe(false);
    expect(wave.get('path').attributes('d')).toBe(STATION_DIAL_WAVE);
    radioVisualization.value = [{ height: 25, opacity: 0.9 }];
    await nextTick();
    expect(wave.get('path').attributes('d')).not.toBe(STATION_DIAL_WAVE);
  });
  it.each(['ar', 'en'])('links to the localized live page at the bottom (%s)', async locale => {
    const { page } = await open(locale);
    expect(page.find('.about-hero .smart-share-trigger').exists()).toBe(true);
    const link = page.get('.page-navigation a');
    expect(link.text()).toBe((locale === 'ar' ? ar : en).nav.live);
    expect(link.attributes('href')).toBe(locale === 'ar' ? '/live/' : '/en/live/');
  });

  it.each(['ar', 'en'])('offers the team as a read-more card that still reaches the directory (%s)', async locale => {
    const { page } = await open(locale);
    const trigger = control(page, 'team');
    expect(page.get('.section-nav a[href="#team"]').isVisible()).toBe(true);
    expect(trigger.isVisible()).toBe(true);
    expect(trigger.attributes('aria-expanded')).toBe('false');
    expect(trigger.text()).toContain((locale === 'ar' ? ar : en).about.meetOurTeam);
    expect(page.get('#team .about-team-directory-link').attributes('href')).toBe(`${locale === 'en' ? '/en' : ''}/team/`);
    expect(panel(page, 'team').hidden).toBe(true);
  });

  it('shows section headings and previews while keeping their details collapsed', async () => {
    const { page } = await open();
    for (const id of sectionIds) {
      const button = control(page, id);
      expect(button.isVisible()).toBe(true);
      expect(button.attributes('type')).toBe('button');
      expect(button.attributes('aria-expanded')).toBe('false');
      const previewId = button.attributes('aria-describedby');
      expect(previewId).toBeTruthy();
      expect(page.get(`#${previewId}`).isVisible()).toBe(true);
      expect(page.get(`#${previewId}`).text().trim().length).toBeGreaterThan(10);
      expect(panel(page, id).hidden).toBe(true);
    }
    // Collapsing changes visibility, preserving the page's full content.
    expect(page.text()).toContain(en.about.mechanisms.item1);
    expect(page.text()).toContain(en.about.goals.item1);
    expect(page.text()).toContain(en.about.editorialStandards.accuracy);
  });

  it('opens only the selected section and lets the same control close it', async () => {
    const { page } = await open();
    await control(page, 'mechanisms').trigger('click');
    expect(panel(page, 'mechanisms').hidden).toBe(false);
    expect(control(page, 'mechanisms').attributes('aria-expanded')).toBe('true');

    await control(page, 'goals').trigger('click');
    expect(panel(page, 'mechanisms').hidden).toBe(true);
    expect(control(page, 'mechanisms').attributes('aria-expanded')).toBe('false');
    expect(panel(page, 'goals').hidden).toBe(false);

    await control(page, 'goals').trigger('click');
    expect(sectionIds.every(id => panel(page, id).hidden)).toBe(true);
  });

  it('links the published chairman card to its permanent page and keeps content mounted', async () => {
    const { page, fetch } = await open('en', publishedMessage);
    const statementNode = page.get('.chairman-copy').element;
    expect(control(page, 'chairman-message').isVisible()).toBe(true);
    expect(control(page, 'chairman-message').attributes('href')).toBe('/en/about/chairman-message/');
    expect(page.find('#chairman-message .smart-share-trigger').exists()).toBe(false);
    expect(panel(page, 'chairman-message').hidden).toBe(true);

    await control(page, 'goals').trigger('click');
    expect(panel(page, 'chairman-message').hidden).toBe(true);
    await control(page, 'editorial').trigger('click');
    expect(page.get('.chairman-copy').element).toBe(statementNode);
    expect(fetch).toHaveBeenCalledOnce();
  });

  it('does not offer an empty chairman section when there is no published statement', async () => {
    const { page } = await open();
    const chairman = page.find('#chairman-message');
    expect(!chairman.exists() || !chairman.isVisible()).toBe(true);
    expect(page.find('.chairman-copy').exists()).toBe(false);
    expect(control(page, 'team').isVisible()).toBe(true);
  });

  it('preserves the selected section when switching between English and Arabic', async () => {
    const { page, i18n } = await open();
    await control(page, 'goals').trigger('click');
    expect(control(page, 'goals').text()).toContain(en.about.goals.title);
    i18n.global.locale.value = 'ar';
    await nextTick();
    expect(page.attributes('dir')).toBe('rtl');
    expect(control(page, 'goals').text()).toContain(ar.about.goals.title);
    expect(control(page, 'mechanisms').text()).toContain(ar.about.mechanisms.title);
    expect(panel(page, 'goals').hidden).toBe(false);
    expect(panel(page, 'mechanisms').hidden).toBe(true);
  });

  it('opens a section from an initial deep link and follows later descendant hashes', async () => {
    window.history.replaceState({}, '', '/about#editorial');
    const { page } = await open();
    expect(panel(page, 'editorial').hidden).toBe(false);

    window.history.replaceState({}, '', '/about#staff-team-title');
    window.dispatchEvent(new Event('hashchange'));
    await nextTick();
    expect(panel(page, 'editorial').hidden).toBe(true);
    expect(panel(page, 'team').hidden).toBe(false);
  });

  it('opens the destination when visitors use the page section links', async () => {
    const { page } = await open();
    // Exercise Vue's section-opening handler without jsdom scheduling native
    // fragment navigation after this mounted page has been torn down.
    for (const link of page.findAll('.section-nav a')) {
      link.element.addEventListener('click', event => event.preventDefault());
    }
    await page.get('.section-nav a[href="#mechanisms"]').trigger('click');
    expect(panel(page, 'mechanisms').hidden).toBe(false);
    await page.get('.section-nav a[href="#editorial"]').trigger('click');
    expect(panel(page, 'mechanisms').hidden).toBe(true);
    expect(panel(page, 'editorial').hidden).toBe(false);
  });
});
