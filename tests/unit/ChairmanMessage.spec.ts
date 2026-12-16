import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSSRApp, nextTick } from 'vue';
import { renderToString } from '@vue/server-renderer';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { createI18n } from 'vue-i18n';
import { createPinia } from 'pinia';
import ChairmanMessage from '../../src/features/about/components/ChairmanMessage.vue';
import About from '../../src/pages/about/main.vue';
import { fetchPublicChairmanMessage, parseChairmanMessage } from '../../src/features/about/services/chairmanApi';
import en from '../../src/i18n/en.json';
import ar from '../../src/i18n/ar.json';

vi.mock('../../src/composables/useSeo', () => ({ useSeo: vi.fn() }));
vi.mock('../../src/composables/useRandomBackground', () => ({ useRandomBackground: () => ({ currentBackground: '' }) }));

const wrappers: VueWrapper[] = [];
const languages = (locale = 'en') => createI18n({ legacy: false, locale, messages: { ar, en } });
const published = () => ({
  name_ar: 'طارق أبو صالح', name_en: 'Tarek Abu Saleh',
  message_ar: 'رسالتنا إلى المستمعين.\n\nشكراً لدعمكم.',
  message_en: 'Our message to listeners.\n\nThank you for your support.',
  photo_url: 'https://admin.rayanfm.net/media/12345678-abcd-1234-abcd-123456789abc.webp',
  status: 'published', published_at: '2026-11-22T00:30:00.000Z',
  first_published_at: '2026-11-22T00:30:00.000Z', last_published_at: '2026-11-23T14:00:00.000Z',
  created_at: null, version: 2, updated_at: '2026-11-23T14:00:00.000Z',
});
const response = (message: unknown, status = 200) => new Response(JSON.stringify({ message }), { status, headers: { 'Content-Type': 'application/json' } });
const setup = (locale = 'en') => {
  const i18n = languages(locale);
  const wrapper = mount(ChairmanMessage, { global: { plugins: [i18n] } });
  wrappers.push(wrapper);
  return { wrapper, i18n };
};

afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount());
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe('public chairman statement', () => {
  it('renders safe message Markdown beneath the chairman heading in both languages', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => response({ ...published(),
      message_ar: '## رسالتنا\n\n**صوت المجتمع** و[الإذاعة](https://rayanfm.net/).\n\n<script>alert(1)</script>',
      message_en: '## Our mission\n\n**Community voices** and [the station](https://rayanfm.net/).\n\n<script>alert(1)</script>',
    })));
    const { wrapper, i18n } = setup(); await flushPromises();
    expect(wrapper.get('.chairman-copy h3').text()).toBe('Our mission');
    expect(wrapper.get('.chairman-copy strong').text()).toBe('Community voices');
    expect(wrapper.get('.chairman-copy a').attributes('href')).toBe('https://rayanfm.net/');
    expect(wrapper.find('.chairman-copy script').exists()).toBe(false);
    i18n.global.locale.value = 'ar'; await nextTick();
    expect(wrapper.get('.chairman-copy h3').text()).toBe('رسالتنا');
    expect(wrapper.get('.chairman-copy strong').text()).toBe('صوت المجتمع');
  });

  it('does not prerender draft copy or a placeholder publication date', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const html = await renderToString(createSSRApp(ChairmanMessage).use(languages()));
    expect(html).not.toContain('Tarek');
    expect(html).not.toContain('Published');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('loads the approved statement without credentials and switches the copy, identity and date together', async () => {
    const fetch = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => response(published()));
    vi.stubGlobal('fetch', fetch);
    vi.stubEnv('VITE_STAFF_API_BASE_URL', 'https://admin.rayanfm.net');
    const { wrapper, i18n } = setup();
    expect(wrapper.find('section').exists()).toBe(false);
    await flushPromises();
    expect(fetch).toHaveBeenCalledOnce();
    expect(fetch.mock.calls[0][0]).toBe('https://admin.rayanfm.net/api/public/chairman-message');
    expect(fetch.mock.calls[0][1]).toMatchObject({ method: 'GET', credentials: 'omit', cache: 'no-store' });
    expect(wrapper.get('h2').text()).toBe(en.about.chairman.title);
    expect(wrapper.get('h3').text()).toBe('Tarek Abu Saleh');
    expect(wrapper.findAll('.chairman-copy p').map(item => item.text())).toEqual(['Our message to listeners.', 'Thank you for your support.']);
    expect(wrapper.get('img').attributes('src')).toBe(published().photo_url);
    expect(wrapper.get('time').attributes('datetime')).toBe(published().published_at);
    expect(wrapper.get('time').text()).toBe('November 22, 2026');
    expect(wrapper.text()).not.toContain('November 23');
    i18n.global.locale.value = 'ar';
    await nextTick();
    expect(wrapper.get('section').attributes('dir')).toBe('rtl');
    expect(wrapper.get('h2').text()).toBe(ar.about.chairman.title);
    expect(wrapper.get('h3').text()).toBe('طارق أبو صالح');
    expect(wrapper.get('img').attributes('alt')).toBe('طارق أبو صالح');
    expect(wrapper.findAll('.chairman-copy p').map(item => item.text())).toEqual(['رسالتنا إلى المستمعين.', 'شكراً لدعمكم.']);
    expect(wrapper.get('time').text()).toBe(new Intl.DateTimeFormat('ar', { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(published().published_at)));
  });

  it('offers localized About navigation beside centralized sharing on the dedicated chairman page', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => response(published())));
    const i18n = languages();
    const wrapper = mount(ChairmanMessage, {
      props: { dedicated: true },
      global: {
        plugins: [i18n],
        stubs: { RouterLink: { props: ['to'], template: '<a :href="to"><slot /></a>' } },
      },
    });
    wrappers.push(wrapper);
    await flushPromises();
    expect(wrapper.get('.chairman-share').classes()).toContain('smart-share--icon');
    expect(wrapper.find('.chairman-share .smart-share-label').exists()).toBe(false);
    expect(wrapper.get('.chairman-share .smart-share-trigger').attributes('aria-label'))
      .toBe('Share Message from the Chairman of the Board');
    expect(wrapper.get('.chairman-back').attributes('href')).toBe('/en/about/');
    expect(wrapper.get('.chairman-back').text()).toBe('Back to About');
    i18n.global.locale.value = 'ar';
    await nextTick();
    expect(wrapper.get('.chairman-back').attributes('href')).toBe('/about/');
    expect(wrapper.get('.chairman-back').text()).toBe('العودة إلى صفحة حول الإذاعة');
  });

  it.each(['unpublished', 'network', 'draft', 'incomplete'])('keeps the section absent for %s content', async state => {
    vi.stubGlobal('fetch', vi.fn(async () => {
      if (state === 'network') throw new Error('offline');
      if (state === 'unpublished') return response(null);
      if (state === 'draft') return response({ ...published(), status: 'draft' });
      return response({ ...published(), published_at: null });
    }));
    const { wrapper } = setup();
    await flushPromises();
    expect(wrapper.find('section').exists()).toBe(false);
    expect(wrapper.text()).toBe('');
  });

  it('renders message text safely and retains identity if the approved portrait fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => response({ ...published(), message_en: '<script>alert(1)</script>\n\nA second paragraph.' })));
    const { wrapper } = setup();
    await flushPromises();
    expect(wrapper.find('script').exists()).toBe(false);
    expect(wrapper.get('.chairman-copy').text()).toContain('<script>alert(1)</script>');
    await wrapper.get('img').trigger('error');
    expect(wrapper.find('img').exists()).toBe(false);
    expect(wrapper.get('.chairman-portrait-fallback').text()).toBe('TA');
    expect(wrapper.get('h3').text()).toBe('Tarek Abu Saleh');
  });

  it('places the statement on About with Team navigation and the station frequency', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => response(published())));
    const wrapper = mount(About, { global: { plugins: [createPinia(), languages()], stubs: { RouterLink: { props: ['to'], template: '<a :href="to"><slot /></a>' } } } });
    wrappers.push(wrapper);
    await flushPromises();
    expect(wrapper.text()).toContain('Tarek Abu Saleh');
    expect(wrapper.get('#team button[aria-controls="team-panel"]').text()).toContain(en.about.meetOurTeam);
    expect(wrapper.get('#team .about-team-directory-link').attributes('href')).toBe('/en/team/');
    expect(wrapper.text()).toContain('90.2');
    expect(wrapper.text()).not.toContain('2009');
    expect(wrapper.find('#statistics').exists()).toBe(false);
  });

  it('rejects missing translation, missing portrait, unsafe media and invalid dates', () => {
    expect(parseChairmanMessage({ message: null })).toBeNull();
    for (const change of [
      { message_en: '' }, { photo_url: '' }, { photo_url: 'https://other.example/track.png' },
      { published_at: 'invalid' }, { updated_at: 'invalid' },
    ]) expect(() => parseChairmanMessage({ message: { ...published(), ...change } })).toThrow('invalid_chairman_response');
  });

  it('accepts published statements up to 50,000 characters per language and rejects oversized content', () => {
    const message = { ...published(), message_ar: 'ن'.repeat(50000), message_en: 'a'.repeat(50000) };
    expect(parseChairmanMessage({ message })?.message_en).toHaveLength(50000);
    for (const field of ['message_ar', 'message_en'] as const) {
      expect(() => parseChairmanMessage({ message: { ...message, [field]: message[field] + 'x' } })).toThrow('invalid_chairman_response');
    }
  });

  it('fails closed when the CMS origin is invalid', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    vi.stubEnv('VITE_STAFF_API_BASE_URL', 'https://owner:secret@cms.example.com');
    await expect(fetchPublicChairmanMessage()).rejects.toThrow('invalid_chairman_configuration');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('cancels a slow request when the visitor leaves the page', async () => {
    let signal: AbortSignal | null | undefined;
    vi.stubGlobal('fetch', vi.fn((_input: RequestInfo | URL, init?: RequestInit) => new Promise((_resolve, reject) => {
      signal = init?.signal;
      signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
    })));
    const { wrapper } = setup();
    expect(signal?.aborted).toBe(false);
    wrapper.unmount();
    wrappers.pop();
    await flushPromises();
    expect(signal?.aborted).toBe(true);
  });
});
