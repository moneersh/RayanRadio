import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import App from '../src/App.vue';

vi.mock('../src/analytics/WebsiteAnalytics.vue', () => ({
  default: { name: 'WebsiteAnalytics', template: '<main><h1>Website Analytics</h1></main>' },
}));
vi.mock('../src/analytics/LiveRadioAnalytics.vue', () => ({
  default: { name: 'LiveRadioAnalytics', template: '<main><h1>Live Radio Analytics</h1></main>' },
}));
vi.mock('../src/analytics/YouTubeAnalytics.vue', () => ({
  default: { name: 'YouTubeAnalytics', template: '<main><h1>YouTube Analytics</h1></main>' },
}));
vi.mock('../src/analytics/FacebookAnalytics.vue', () => ({
  default: { name: 'FacebookAnalytics', template: '<main><h1>Facebook Analytics</h1></main>' },
}));
vi.mock('../src/analytics/InstagramAnalytics.vue', () => ({
  default: { name: 'InstagramAnalytics', template: '<main><h1>Instagram Analytics</h1></main>' },
}));

const json = (data: unknown) => new Response(JSON.stringify(data), { headers: { 'Content-Type': 'application/json' } });
const profile = {
  id: 'manager-test', nameEn: 'Rama Abdul Kareem', nameAr: 'راما عبد الكريم',
  positionEn: 'Program Host', positionAr: 'مقدمة برامج', image: '',
  bio: { en: '', ar: '' }, sortOrder: 1, revision: 3,
};
const chairmanMessage = { name_ar: 'طارق أبو صالح', name_en: 'Tarek Abu Saleh', message_ar: 'رسالة رئيس مجلس الإدارة', message_en: 'The chairman message.', photo_url: '', status: 'draft', published_at: null, updated_at: '2026-11-22T18:00:00.000Z', revision: 1, published_revision: null, translation_status: 'current' };

describe('CMS section navigation', () => {
  let wrapper: VueWrapper | undefined;
  beforeEach(() => {
    window.history.replaceState(null, '', '/#/employees');
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    vi.stubGlobal('fetch', vi.fn(async (path: string) => path === '/api/admin/session'
      ? json({ email: 'rayanfm90.2@gmail.com', csrfToken: 'test-only-csrf' })
      : path === '/api/admin/chairman-message' ? json({ message: chairmanMessage }) : json({ members: [profile] })));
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
    await wrapper.get('nav a[href="#/analytics/youtube"]').trigger('click');
    await flushPromises();
    expect(wrapper.text()).toContain('YouTube Analytics');
    await wrapper.get('nav a[href="#/analytics/facebook"]').trigger('click');
    await flushPromises();
    expect(wrapper.text()).toContain('Facebook Analytics');
    await wrapper.get('nav a[href="#/analytics/instagram"]').trigger('click');
    await flushPromises();
    expect(wrapper.text()).toContain('Instagram Analytics');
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

  it('opens chairman messages independently and preserves their draft when visiting staff profiles', async () => {
    window.history.replaceState(null, '', '/#/chairman-message');
    wrapper = mount(App);
    await flushPromises();
    expect(wrapper.get('nav a[aria-current="page"]').text()).toBe('Chairman Message');
    expect(vi.mocked(fetch).mock.calls.some(call => call[0] === '/api/admin/staff')).toBe(false);
    await wrapper.get('#chairman-message-en').setValue('A private unsaved chairman draft.');
    await wrapper.get('nav a[href="#/employees"]').trigger('click');
    await flushPromises();
    expect(wrapper.get('#name-en').element).toHaveProperty('value', profile.nameEn);
    await wrapper.get('nav a[href="#/chairman-message"]').trigger('click');
    await flushPromises();
    expect(wrapper.get('#chairman-message-en').element).toHaveProperty('value', 'A private unsaved chairman draft.');
    expect(vi.mocked(fetch).mock.calls.filter(call => call[0] === '/api/admin/chairman-message')).toHaveLength(1);
    expect(window.confirm).not.toHaveBeenCalled();
  });

  it('opens the YouTube analytics deep link independently of staff loading', async () => {
    window.history.replaceState(null, '', '/#/analytics/youtube');
    wrapper = mount(App);
    await flushPromises();
    expect(wrapper.text()).toContain('YouTube Analytics');
    expect(wrapper.get('nav a[aria-current="page"]').text()).toBe('YouTube');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('opens the Facebook analytics deep link independently of other platform reports', async () => {
    window.history.replaceState(null, '', '/#/analytics/facebook');
    wrapper = mount(App);
    await flushPromises();
    expect(wrapper.text()).toContain('Facebook Analytics');
    expect(wrapper.get('nav a[aria-current="page"]').text()).toBe('Facebook');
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

  it('opens the Instagram analytics deep link independently of other platform reports', async () => {
    window.history.replaceState(null, '', '/#/analytics/instagram');
    wrapper = mount(App);
    await flushPromises();
    expect(wrapper.text()).toContain('Instagram Analytics');
    expect(wrapper.get('nav a[aria-current="page"]').text()).toBe('Instagram');
    expect(fetch).not.toHaveBeenCalled();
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

  it.each([
    ['denied', 'not completed'],
    ['state_invalid', 'expired or could not be verified'],
    ['code_invalid', 'could not be verified'],
    ['channel_mismatch', 'select the Rayan FM YouTube channel'],
    ['offline_access_required', 'continued read-only access'],
    ['scope_required', 'required read-only channel permissions'],
    ['not_configured', 'still needs setup'],
    ['reconnect_required', 'needs to be renewed'],
    ['connection_failed', 'Try connecting the channel again'],
  ])('shows a safe explanation for the YouTube callback outcome %s and preserves unrelated URL state', async (reason, expected) => {
    window.history.replaceState({ keep: 'history-state' }, '', `/?campaign=retained&youtube=error&reason=${reason}#/analytics/youtube`);
    wrapper = mount(App);
    await flushPromises();
    expect(wrapper.get('.cms-oauth-notice').text()).toContain(expected);
    expect(wrapper.get('nav a[aria-current="page"]').text()).toBe('YouTube');
    const url = new URL(window.location.href);
    expect(url.searchParams.get('campaign')).toBe('retained');
    expect(url.searchParams.has('youtube')).toBe(false);
    expect(url.searchParams.has('reason')).toBe(false);
    expect(url.hash).toBe('#/analytics/youtube');
    expect(window.history.state).toEqual({ keep: 'history-state' });
    await wrapper.get('button[aria-label="Dismiss YouTube connection notice"]').trigger('click');
    expect(wrapper.find('.cms-oauth-notice').exists()).toBe(false);
  });

  it('never echoes arbitrary callback reasons into a notice, including inherited object keys', async () => {
    for (const reason of ['<script>alert(1)</script>', 'javascript:alert(1)', '__proto__', 'constructor']) {
      window.history.replaceState(null, '', `/?youtube=error&reason=${encodeURIComponent(reason)}#/analytics/youtube`);
      wrapper = mount(App);
      await flushPromises();
      expect(wrapper.get('.cms-oauth-notice p').text()).toBe('YouTube authorization could not be completed. Try connecting the channel again.');
      expect(wrapper.find('.cms-oauth-notice script').exists()).toBe(false);
      expect(wrapper.get('.cms-oauth-notice').text()).not.toContain(reason);
      wrapper.unmount(); wrapper = undefined;
    }
  });

  it('cleans a success marker without treating the URL as proof of a connected channel', async () => {
    window.history.replaceState(null, '', '/?youtube=connected&reason=denied&campaign=retained#/analytics/youtube');
    wrapper = mount(App);
    await flushPromises();
    expect(wrapper.find('.cms-oauth-notice').exists()).toBe(false);
    expect(wrapper.find('.yt-connected').exists()).toBe(false);
    expect(wrapper.get('nav a[aria-current="page"]').text()).toBe('YouTube');
    expect(window.location.search).toBe('?campaign=retained');
  });

  it('preserves an unrelated reason parameter when no YouTube callback marker is present', async () => {
    window.history.replaceState(null, '', '/?reason=unrelated&campaign=retained#/analytics/website');
    wrapper = mount(App);
    await flushPromises();
    expect(wrapper.find('.cms-oauth-notice').exists()).toBe(false);
    expect(new URLSearchParams(window.location.search).get('reason')).toBe('unrelated');
  });
});
