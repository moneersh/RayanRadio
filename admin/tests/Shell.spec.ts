import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import App from '../src/App.vue';

vi.mock('../src/analytics/WebsiteAnalytics.vue', () => ({
  default: { name: 'WebsiteAnalytics', template: '<main><h1>Website Analytics</h1></main>' },
}));
vi.mock('../src/analytics/LiveRadioAnalytics.vue', () => ({
  default: { name: 'LiveRadioAnalytics', template: '<main><h1>Live Radio Analytics</h1></main>' },
}));

const json = (data: unknown) => new Response(JSON.stringify(data), { headers: { 'Content-Type': 'application/json' } });
const profile = {
  id: 'manager-test', nameEn: 'Rama Abdul Kareem', nameAr: 'راما عبد الكريم',
  positionEn: 'Program Host', positionAr: 'مقدمة برامج', image: '',
  bio: { en: '', ar: '' }, sortOrder: 1, revision: 3,
};

describe('CMS section navigation', () => {
  let wrapper: VueWrapper | undefined;
  beforeEach(() => {
    window.history.replaceState(null, '', '/#/employees');
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    vi.stubGlobal('fetch', vi.fn(async (path: string) => path === '/api/admin/session'
      ? json({ email: 'rayanfm90.2@gmail.com', csrfToken: 'test-only-csrf' })
      : json({ members: [profile] })));
  });
  afterEach(() => {
    wrapper?.unmount();
    wrapper = undefined;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    window.history.replaceState(null, '', '/');
    Object.defineProperty(window, 'scrollY', { configurable: true, value: 0 });
  });

  it('preserves an unsaved staff draft while switching to analytics and back', async () => {
    wrapper = mount(App);
    await flushPromises();
    await wrapper.get('#position-en').setValue('Unsaved Staff Title');
    await wrapper.get('nav a[href="#/analytics/website"]').trigger('click');
    await flushPromises();
    expect(wrapper.text()).toContain('Website Analytics');
    expect(wrapper.get('nav a[aria-current="page"]').text()).toBe('Website');
    await wrapper.get('nav a[href="#/analytics/radio"]').trigger('click');
    await flushPromises();
    expect(wrapper.text()).toContain('Live Radio Analytics');
    await wrapper.get('nav a[href="#/employees"]').trigger('click');
    await flushPromises();
    expect(wrapper.get('#position-en').element).toHaveProperty('value', 'Unsaved Staff Title');
    expect(window.confirm).not.toHaveBeenCalled();
    expect(vi.mocked(fetch).mock.calls.filter(call => call[0] === '/api/admin/staff')).toHaveLength(1);
  });

  it('opens the live radio section directly without loading staff or website reports', async () => {
    window.history.replaceState(null, '', '/#/analytics/radio');
    wrapper = mount(App);
    await flushPromises();
    expect(wrapper.text()).toContain('Live Radio Analytics');
    expect(wrapper.get('nav a[aria-current="page"]').text()).toBe('Live radio');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('opens the analytics deep link and responds to browser history navigation', async () => {
    window.history.replaceState(null, '', '/#/analytics/website');
    wrapper = mount(App);
    await flushPromises();
    expect(wrapper.text()).toContain('Website Analytics');
    expect(fetch).not.toHaveBeenCalled();
    window.history.replaceState(null, '', '/#/employees');
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    await flushPromises();
    expect(wrapper.get('#name-en').element).toHaveProperty('value', profile.nameEn);
  });

  it('restores each section scroll position rather than opening analytics midway down the page', async () => {
    wrapper = mount(App);
    await flushPromises();
    Object.defineProperty(window, 'scrollY', { configurable: true, value: 480 });
    await wrapper.get('nav a[href="#/analytics/website"]').trigger('click');
    await flushPromises();
    expect(window.scrollTo).toHaveBeenLastCalledWith({ top: 0, left: 0, behavior: 'auto' });
    Object.defineProperty(window, 'scrollY', { configurable: true, value: 720 });
    await wrapper.get('nav a[href="#/employees"]').trigger('click');
    await flushPromises();
    expect(window.scrollTo).toHaveBeenLastCalledWith({ top: 480, left: 0, behavior: 'auto' });
  });
});
