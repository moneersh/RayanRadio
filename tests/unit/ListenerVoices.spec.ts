import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { createI18n } from 'vue-i18n';
import ListenerVoices from '../../src/components/home/ListenerVoices.vue';
import en from '../../src/i18n/en.json';
import ar from '../../src/i18n/ar.json';

const wrappers: VueWrapper[] = [];
const payload = () => ({ source: 'facebook', comments: [{ id: '400_500', text: 'شكراً لبرامجكم الثقافية الرائعة.', postUrl: 'https://www.facebook.com/160133870515753_400' }], validUntil: new Date(Date.now() + 25 * 60000).toISOString() });
const reply = (value: unknown) => ({ ok: true, json: async () => value });
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  vi.stubEnv('VITE_STAFF_API_BASE_URL', '');
});
afterEach(() => { wrappers.splice(0).forEach(wrapper => wrapper.unmount()); vi.useRealTimers(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
async function open(locale = 'en') {
  const wrapper = mount(ListenerVoices, { global: { plugins: [createI18n({ legacy: false, locale, messages: { en, ar } })] } });
  wrappers.push(wrapper); await flushPromises(); return wrapper;
}
describe('authentic listener voices', () => {
  it.each(['ar', 'en'])('renders original comment text with anonymous attribution and the source post (%s)', async locale => {
    const fetchMock = vi.fn().mockResolvedValue(reply(payload())); vi.stubGlobal('fetch', fetchMock);
    const wrapper = await open(locale);
    expect(wrapper.get('h2').text()).toBe((locale === 'ar' ? ar : en).listenerVoices.title);
    expect(wrapper.get('blockquote').text()).toBe(payload().comments[0].text);
    expect(wrapper.get('blockquote').attributes('dir')).toBe('auto');
    expect(wrapper.get('a').attributes('href')).toBe(payload().comments[0].postUrl);
    expect(wrapper.findAll('img, iframe, script')).toHaveLength(0);
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ credentials: 'omit', cache: 'no-store', redirect: 'error' });
  });
  it('hides all content on empty, failed or invalid provider data instead of showing sample comments', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(reply(payload())).mockResolvedValueOnce(reply({ ...payload(), comments: [] })).mockRejectedValue(new Error('offline'));
    vi.stubGlobal('fetch', fetchMock); const wrapper = await open();
    expect(wrapper.find('section').exists()).toBe(true);
    await vi.advanceTimersByTimeAsync(60000); await flushPromises();
    expect(wrapper.find('section').exists()).toBe(false);
    await vi.advanceTimersByTimeAsync(60000); await flushPromises();
    expect(wrapper.text()).toBe('');
  });
  it('rejects unsafe source URLs and renders markup as plain text', async () => {
    const value = payload(); value.comments[0].text = '<script>Do not run this</script>';
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(reply(value)));
    const wrapper = await open(); expect(wrapper.find('script').exists()).toBe(false); expect(wrapper.get('blockquote').text()).toBe(value.comments[0].text);
    value.comments[0].postUrl = 'https://evil.example/';
    await vi.advanceTimersByTimeAsync(60000); await flushPromises();
    expect(wrapper.find('section').exists()).toBe(false);
  });
  it('removes comments at verification expiry even while a refresh is stalled', async () => {
    const value = payload(); value.validUntil = new Date(Date.now() + 30000).toISOString();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(reply(value)).mockImplementation(() => new Promise(() => {})));
    const wrapper = await open(); expect(wrapper.find('section').exists()).toBe(true);
    await vi.advanceTimersByTimeAsync(30000); await flushPromises();
    expect(wrapper.find('section').exists()).toBe(false);
  });
});
