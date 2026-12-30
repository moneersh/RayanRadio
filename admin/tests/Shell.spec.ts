import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import App from '../src/App.vue';
import EmployeeProfiles from '../src/EmployeeProfiles.vue';
import ChairmanMessage from '../src/ChairmanMessage.vue';
import { request } from '../src/api';

vi.mock('../src/FacebookComments.vue', () => ({
  default: { name: 'FacebookComments', template: '<main><h1>Facebook Comments</h1></main>' },
}));
vi.mock('../src/MessengerManagement.vue', () => ({
  default: { name: 'MessengerManagement', template: '<main><h1>Messenger management</h1></main>' },
}));

vi.mock('../src/analytics/WebsiteAnalytics.vue', () => ({
  default: { name: 'WebsiteAnalytics', template: '<main><h1>Website Analytics</h1></main>' },
}));
vi.mock('../src/analytics/LiveRadioAnalytics.vue', () => ({
  default: { name: 'LiveRadioAnalytics', props: ['session'], template: '<main><h1>Live Radio Analytics</h1></main>' },
}));
vi.mock('../src/analytics/YouTubeAnalytics.vue', () => ({
  default: { name: 'YouTubeAnalytics', template: '<main><h1>YouTube Analytics</h1></main>' },
}));
vi.mock('../src/analytics/FacebookAnalytics.vue', () => ({
  default: { name: 'FacebookAnalytics', props: ['session'], template: '<main><h1>Facebook Analytics</h1></main>' },
}));
vi.mock('../src/analytics/InstagramAnalytics.vue', () => ({
  default: { name: 'InstagramAnalytics', template: '<main><h1>Instagram Analytics</h1></main>' },
}));

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
const approvedSession = () => json({ email: 'rayanfm90.2@gmail.com', csrfToken: 'test-only-csrf' });
const cmsRoot = 'https://admin.rayanfm.net/';
const logoutSelector = 'a[href^="/cdn-cgi/access/logout"]';
function expectLogoutDestination(href: string | undefined) {
  expect(href).toBeTruthy();
  const url = new URL(href!, cmsRoot);
  expect(url.origin).toBe(new URL(cmsRoot).origin);
  expect(url.pathname).toBe('/cdn-cgi/access/logout');
  expect([...url.searchParams]).toEqual([['returnTo', cmsRoot]]);
  expect(url.hash).toBe('');
}
const profile = {
  id: 'manager-test', nameEn: 'Rama Abdul Kareem', nameAr: 'راما عبد الكريم',
  positionEn: 'Program Host', positionAr: 'مقدمة برامج', image: '',
  bio: { en: '', ar: '' }, sortOrder: 1, revision: 3,
};
const chairmanMessage = { name_ar: 'طارق أبو صالح', name_en: 'Tarek Abu Saleh', message_ar: 'رسالة رئيس مجلس الإدارة', message_en: 'The chairman message.', photo_url: '', status: 'draft', published_at: null, updated_at: '2026-11-22T18:00:00.000Z', revision: 1, published_revision: null, translation_status: 'current' };

describe('CMS section navigation', () => {
  let wrapper: VueWrapper | undefined;
  let sessionReply: () => Promise<Response>;
  let actionReply: () => Promise<Response>;
  const onlySessionRequested = () => expect(vi.mocked(fetch).mock.calls.map(([path]) => path)).toEqual(['/api/admin/session']);
  beforeEach(() => {
    window.history.replaceState(null, '', '/#/employees');
    window.localStorage.removeItem('rayan-newsroom-language');
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    sessionReply = async () => approvedSession();
    actionReply = async () => json({ success: true });
    vi.stubGlobal('fetch', vi.fn(async (path: string) => path === '/api/admin/session'
      ? sessionReply()
      : path === '/api/admin/test-action' ? actionReply()
      : path === '/api/admin/chairman-message' ? json({ message: chairmanMessage }) : json({ members: [profile] })));
  });
  afterEach(() => {
    wrapper?.unmount();
    wrapper = undefined;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    window.history.replaceState(null, '', '/');
    Object.defineProperty(window, 'scrollY', { configurable: true, value: 0 });
    window.localStorage.removeItem('rayan-newsroom-language');
  });

  it.each(['#/employees', '#/chairman-message', '#/facebook-comments', '#/messenger', '#/youtube-sync', '#/analytics/website', '#/analytics/radio', '#/analytics/youtube', '#/analytics/facebook', '#/analytics/instagram'])('does not mount CMS navigation or content before the session check completes (%s)', async hash => {
    let finish!: (response: Response) => void;
    sessionReply = () => new Promise(resolve => { finish = resolve; });
    window.history.replaceState(null, '', `/${hash}`);
    wrapper = mount(App);
    await flushPromises();
    expect(wrapper.find('.cms-login').exists()).toBe(true);
    expect(wrapper.find('.cms-navigation').exists()).toBe(false);
    expect(wrapper.find('.cms-section').exists()).toBe(false);
    expect(wrapper.find('nav').exists()).toBe(false);
    onlySessionRequested();
    finish(json({ error: 'sign_in_required' }, 401));
    await flushPromises();
    expect(wrapper.get('.cms-login h1').text()).toBe('Sign in to Rayan FM CMS');
    expect(wrapper.find('.cms-navigation').exists()).toBe(false);
    expect(wrapper.find('.cms-section').exists()).toBe(false);
  });

  it.each(['en', 'ar'] as const)('links to the public privacy policy before and after sign-in (%s)', async locale => {
    window.history.replaceState(null, '', `/?lang=${locale}#/employees`);
    sessionReply = async () => json({ error: 'sign_in_required' }, 401);
    wrapper = mount(App);
    await flushPromises();
    const url = `https://rayanfm.net${locale === 'en' ? '/en' : ''}/privacy-policy/#privacy-google`;
    expect(wrapper.find(`.cms-login a[href="${url}"]`).exists()).toBe(true);
    wrapper.unmount();
    sessionReply = async () => approvedSession();
    wrapper = mount(App);
    await flushPromises();
    expect(wrapper.find(`.cms-account-actions a[href="${url}"]`).exists()).toBe(true);
  });

  it.each([
    { data: { error: 'sign_in_required' }, status: 401 },
    { data: { error: 'access_denied' }, status: 403 },
    { data: { email: 'unapproved@example.com', csrfToken: 'test-csrf' }, status: 200 },
    { data: { email: 'rayanfm90.2@gmail.com' }, status: 200 },
  ])('keeps rejected sessions outside every CMS view (%#)', async ({ data, status }) => {
    sessionReply = async () => json(data, status);
    wrapper = mount(App);
    await flushPromises();
    expect(wrapper.find('.cms-navigation').exists()).toBe(false);
    expect(wrapper.find('.cms-section').exists()).toBe(false);
    expect(wrapper.get('.cms-login a[href="/api/admin/login"]').text()).toBe('Continue with Google');
    const accountSwitch = wrapper.findAll(`.cms-login ${logoutSelector}`);
    expect(accountSwitch).toHaveLength(status === 401 ? 0 : 1);
    if (accountSwitch.length) {
      expect(accountSwitch[0].text()).toBe('Use another account');
      expectLogoutDestination(accountSwitch[0].attributes('href'));
    }
    expect(wrapper.text()).not.toContain('rayanfm90.2@gmail.com');
    expect(wrapper.text()).not.toContain('A home for your team');
    onlySessionRequested();
  });

  it.each([
    { name: 'employee', component: EmployeeProfiles },
    { name: 'chairman', component: ChairmanMessage },
  ])('returns the standalone $name account-switch link to the CMS sign-in screen', async ({ component }) => {
    sessionReply = async () => json({ error: 'access_denied' }, 403);
    wrapper = mount(component);
    await flushPromises();
    expectLogoutDestination(wrapper.get('.entry-switch').attributes('href'));
    onlySessionRequested();
  });

  it('offers a clean retry screen after a session-service failure and restores the requested section', async () => {
    window.history.replaceState(null, '', '/#/analytics/radio');
    sessionReply = async () => json({ error: 'cms_unavailable' }, 503);
    wrapper = mount(App);
    await flushPromises();
    expect(wrapper.find('.cms-navigation').exists()).toBe(false);
    expect(wrapper.find('.cms-section').exists()).toBe(false);
    const retry = wrapper.get('.cms-login button');
    expect(retry.text()).toMatch(/Retry|Try again/);
    sessionReply = async () => approvedSession();
    await retry.trigger('click');
    await flushPromises();
    expect(wrapper.get('nav a[aria-current="page"]').text()).toBe('Live radio');
    expect(wrapper.text()).toContain('Live Radio Analytics');
  });

  it('provides one global website and sign-out link in every authenticated section', async () => {
    wrapper = mount(App);
    await flushPromises();
    for (const hash of ['#/employees', '#/chairman-message', '#/facebook-comments', '#/messenger', '#/analytics/website', '#/analytics/radio', '#/analytics/youtube', '#/analytics/facebook', '#/analytics/instagram']) {
      await wrapper.get(`nav a[href="${hash}"]`).trigger('click');
      await flushPromises();
      const website = wrapper.get('.cms-account-actions a[href="https://rayanfm.net/about/"]');
      expect(website.text()).toBe('View website');
      expect(website.attributes('target')).toBe('_blank');
      expect(website.attributes('rel')).toContain('noopener');
      expect(website.attributes('rel')).toContain('noreferrer');
      expect(wrapper.findAll(logoutSelector)).toHaveLength(1);
      const signOut = wrapper.get(`.cms-account-actions ${logoutSelector}`);
      expect(signOut.text()).toBe('Sign out');
      expectLogoutDestination(signOut.attributes('href'));
    }
  });

  it('removes the entire authenticated shell as soon as sign out is selected', async () => {
    wrapper = mount(App);
    await flushPromises();
    const link = wrapper.get(`.cms-account-actions ${logoutSelector}`);
    expectLogoutDestination(link.attributes('href'));
    link.element.addEventListener('click', event => event.preventDefault(), { once: true });
    await link.trigger('click');
    await flushPromises();
    expect(wrapper.find('.cms-navigation').exists()).toBe(false);
    expect(wrapper.find('.cms-section').exists()).toBe(false);
    expect(wrapper.find('nav').exists()).toBe(false);
    expect(wrapper.get('.cms-login h1').text()).toBe('Sign in to Rayan FM CMS');
  });

  it('unmounts cached private views on session expiry and ignores a late successful recheck', async () => {
    wrapper = mount(App);
    await flushPromises();
    const staff = wrapper.getComponent(EmployeeProfiles);
    await wrapper.get('nav a[href="#/chairman-message"]').trigger('click');
    await flushPromises();
    const chairman = wrapper.getComponent(ChairmanMessage);
    let finish!: (response: Response) => void;
    sessionReply = () => new Promise(resolve => { finish = resolve; });
    window.dispatchEvent(new Event('focus'));
    await flushPromises();
    actionReply = async () => json({ error: 'access_denied' }, 403);
    await expect(request('/api/admin/test-action')).rejects.toMatchObject({ status: 403 });
    await flushPromises();
    expect(wrapper.find('.cms-section').exists()).toBe(false);
    expect(staff.vm.$.isUnmounted).toBe(true);
    expect(chairman.vm.$.isUnmounted).toBe(true);
    finish(approvedSession());
    await flushPromises();
    expect(wrapper.find('.cms-navigation').exists()).toBe(false);
    expect(wrapper.find('.cms-section').exists()).toBe(false);
  });

  it('coalesces simultaneous focus, visible-tab and normal pageshow session checks', async () => {
    window.history.replaceState(null, '', '/#/analytics/website');
    wrapper = mount(App);
    await flushPromises();
    let finish!: (response: Response) => void;
    sessionReply = () => new Promise(resolve => { finish = resolve; });
    window.dispatchEvent(new Event('focus'));
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('pageshow'));
    await flushPromises();
    expect(vi.mocked(fetch).mock.calls.filter(([path]) => path === '/api/admin/session')).toHaveLength(2);
    finish(json({ error: 'sign_in_required' }, 401));
    await flushPromises();
    expect(wrapper.find('.cms-navigation').exists()).toBe(false);
    expect(wrapper.find('.cms-section').exists()).toBe(false);
  });

  it('hides a restored cached page until a fresh session check succeeds', async () => {
    window.history.replaceState(null, '', '/#/analytics/website');
    wrapper = mount(App);
    await flushPromises();
    let finish!: (response: Response) => void;
    sessionReply = () => new Promise(resolve => { finish = resolve; });
    const restored = new Event('pageshow');
    Object.defineProperty(restored, 'persisted', { value: true });
    window.dispatchEvent(restored);
    await flushPromises();
    expect(wrapper.find('.cms-navigation').exists()).toBe(false);
    expect(wrapper.find('.cms-section').exists()).toBe(false);
    finish(approvedSession());
    await flushPromises();
    expect(wrapper.get('nav a[aria-current="page"]').text()).toBe('Website');
  });

  it.each(['analytics_permission_denied', 'youtube_analytics_scope_required', 'facebook_analytics_permission_required', 'instagram_analytics_permission_required', 'facebook_comments_permission_required'])('keeps provider authorization failure %s separate from CMS sign-in', async code => {
    window.history.replaceState(null, '', '/#/analytics/website');
    wrapper = mount(App);
    await flushPromises();
    actionReply = async () => json({ error: code }, 403);
    await expect(request('/api/admin/test-action')).rejects.toMatchObject({ code });
    await flushPromises();
    expect(wrapper.find('.cms-navigation').exists()).toBe(true);
    expect(wrapper.find('.cms-login').exists()).toBe(false);
  });

  it('preserves an unsaved staff draft while switching to analytics and back', async () => {
    wrapper = mount(App);
    await flushPromises();
    await wrapper.get('#position-ar').setValue('عنوان غير محفوظ');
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
    expect(wrapper.get('#position-ar').element).toHaveProperty('value', 'عنوان غير محفوظ');
    expect(window.confirm).not.toHaveBeenCalled();
    expect(vi.mocked(fetch).mock.calls.filter(call => call[0] === '/api/admin/staff')).toHaveLength(1);
  });

  it('opens the live radio section directly without loading staff or website reports', async () => {
    window.history.replaceState(null, '', '/#/analytics/radio');
    wrapper = mount(App);
    await flushPromises();
    expect(wrapper.text()).toContain('Live Radio Analytics');
    expect(wrapper.get('nav a[aria-current="page"]').text()).toBe('Live radio');
    onlySessionRequested();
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

  it('opens Messenger independently and preserves the mounted employee draft when visiting it', async () => {
    window.history.replaceState(null, '', '/#/messenger');
    wrapper = mount(App);
    await flushPromises();
    expect(wrapper.get('nav a[aria-current="page"]').text()).toBe('Messenger');
    onlySessionRequested();
    await wrapper.get('nav a[href="#/employees"]').trigger('click');
    await flushPromises();
    await wrapper.get('#name-en').setValue('Unsaved employee name');
    const employeeInput = wrapper.get('#name-en').element;
    await wrapper.get('nav a[href="#/messenger"]').trigger('click');
    await flushPromises();
    expect(wrapper.text()).toContain('Messenger management');
    await wrapper.get('nav a[href="#/employees"]').trigger('click');
    await flushPromises();
    expect(wrapper.get('#name-en').element).toBe(employeeInput);
    expect(wrapper.get('#name-en').element).toHaveProperty('value', 'Unsaved employee name');
  });

  it('opens the YouTube analytics deep link independently of staff loading', async () => {
    window.history.replaceState(null, '', '/#/analytics/youtube');
    wrapper = mount(App);
    await flushPromises();
    expect(wrapper.text()).toContain('YouTube Analytics');
    expect(wrapper.get('nav a[aria-current="page"]').text()).toBe('YouTube');
    onlySessionRequested();
  });

  it('opens the Facebook analytics deep link independently of other platform reports', async () => {
    window.history.replaceState(null, '', '/#/analytics/facebook');
    wrapper = mount(App);
    await flushPromises();
    expect(wrapper.text()).toContain('Facebook Analytics');
    expect(wrapper.get('nav a[aria-current="page"]').text()).toBe('Facebook');
    onlySessionRequested();
  });

  it('opens the analytics deep link and responds to browser history navigation', async () => {
    window.history.replaceState(null, '', '/#/analytics/website');
    wrapper = mount(App);
    await flushPromises();
    expect(wrapper.text()).toContain('Website Analytics');
    onlySessionRequested();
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
    onlySessionRequested();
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

  const analyticsReader = (permissions = ['newsroom.access', 'newsroom.analytics.website.read', 'newsroom.analytics.radio.read']) => ({ email: 'host@example.test', csrfToken: 'host-csrf', cmsAccess: false, newsroomRole: 'broadcaster', newsroomPermissions: permissions });
  it.each(['website', 'radio'])('opens the Broadcaster %s report with only the two authorized analytics links', async report => {
    const reader = analyticsReader(); sessionReply = async () => json(reader);
    window.history.replaceState(null, '', `/#/analytics/${report}`);
    wrapper = mount(App); await flushPromises();
    expect(window.location.hash).toBe(`#/analytics/${report}`);
    expect(wrapper.get('.cms-analytics-navigation').findAll('a').map(link => link.attributes('href'))).toEqual(['#/analytics/website', '#/analytics/radio']);
    expect(wrapper.find('a[href="#/employees"]').exists()).toBe(false);
    expect(wrapper.find('a[href="#/newsroom/users"]').exists()).toBe(false);
    expect(wrapper.find('a[href="#/newsroom/roles"]').exists()).toBe(false);
    expect(wrapper.get('nav a[aria-current="page"]').attributes('href')).toBe(`#/analytics/${report}`);
    if (report === 'radio') expect(wrapper.getComponent({ name: 'LiveRadioAnalytics' }).props('session')).toEqual(reader);
    onlySessionRequested();
  });
  it('falls back to an available report for a role with analytics-only access', async () => {
    sessionReply = async () => json({ ...analyticsReader(['newsroom.access', 'newsroom.analytics.radio.read']), newsroomRole: 'analytics-reader' });
    wrapper = mount(App); await flushPromises();
    expect(window.location.hash).toBe('#/analytics/radio');
    expect(wrapper.text()).toContain('Live Radio Analytics');
    expect(wrapper.get('.cms-analytics-navigation').findAll('a').map(link => link.attributes('href'))).toEqual(['#/analytics/radio']);
    onlySessionRequested();
  });
  it('opens only the explicitly granted Facebook report and removes its cached view after revocation', async () => {
    let reader = analyticsReader(['newsroom.access', 'newsroom.analytics.facebook.read']);
    sessionReply = async () => json(reader);
    wrapper = mount(App); await flushPromises();
    expect(window.location.hash).toBe('#/analytics/facebook');
    expect(wrapper.get('.cms-analytics-navigation').findAll('a').map(link => link.attributes('href'))).toEqual(['#/analytics/facebook']);
    const facebook = wrapper.getComponent({ name: 'FacebookAnalytics' });
    expect(facebook.props('session')).toEqual(reader);
    expect(wrapper.find('a[href="#/employees"]').exists()).toBe(false);
    expect(wrapper.find('a[href="#/newsroom/roles"]').exists()).toBe(false);
    reader = analyticsReader(['newsroom.access', 'newsroom.analytics.website.read']);
    window.dispatchEvent(new Event('focus')); await flushPromises();
    expect(window.location.hash).toBe('#/analytics/website');
    expect(facebook.vm.$.isUnmounted).toBe(true);
    expect(wrapper.find('a[href="#/analytics/facebook"]').exists()).toBe(false);
    expect(vi.mocked(fetch).mock.calls.map(([path]) => path)).toEqual(['/api/admin/session', '/api/admin/session']);
  });
  it.each(['writer', 'publisher'])('denies report deep links without an explicit read grant for a %s', async newsroomRole => {
    sessionReply = async () => json({ ...analyticsReader(['newsroom.access', 'newsroom.posts.read']), newsroomRole });
    window.history.replaceState(null, '', '/#/analytics/radio');
    wrapper = mount(App, { global: { stubs: { PublishingCenter: { template: '<main data-publishing />' } } } }); await flushPromises();
    expect(window.location.hash).toBe('#/publishing');
    expect(wrapper.find('.cms-analytics-navigation').exists()).toBe(false);
    expect(wrapper.find('[data-publishing]').exists()).toBe(true);
    onlySessionRequested();
  });
  it('does not turn a Broadcaster analytics grant or claimed CMS flag into station-management access', async () => {
    sessionReply = async () => json({ ...analyticsReader(), cmsAccess: true, platformOwner: true });
    window.history.replaceState(null, '', '/#/analytics/youtube');
    wrapper = mount(App); await flushPromises();
    expect(window.location.hash).toBe('#/analytics/website');
    expect(wrapper.find('a[href="#/employees"]').exists()).toBe(false);
    expect(wrapper.find('a[href="#/analytics/youtube"]').exists()).toBe(false);
    expect(wrapper.find('a[href="#/analytics/facebook"]').exists()).toBe(false);
    expect(wrapper.find('a[href="#/analytics/instagram"]').exists()).toBe(false);
    expect(wrapper.find('a[href="#/newsroom/roles"]').exists()).toBe(false);
    onlySessionRequested();
  });
  it('removes a revoked analytics route and its cached private view when the session is revalidated', async () => {
    let reader = analyticsReader(); sessionReply = async () => json(reader);
    window.history.replaceState(null, '', '/#/analytics/radio');
    wrapper = mount(App); await flushPromises();
    expect(wrapper.findComponent({ name: 'LiveRadioAnalytics' }).exists()).toBe(true);
    reader = analyticsReader(['newsroom.access', 'newsroom.analytics.website.read']);
    window.dispatchEvent(new Event('focus')); await flushPromises();
    expect(window.location.hash).toBe('#/analytics/website');
    expect(wrapper.findComponent({ name: 'LiveRadioAnalytics' }).exists()).toBe(false);
    expect(wrapper.find('a[href="#/analytics/radio"]').exists()).toBe(false);
    reader = analyticsReader([]); window.dispatchEvent(new Event('focus')); await flushPromises();
    expect(wrapper.find('.cms-navigation').exists()).toBe(false);
    expect(wrapper.find('.cms-section').exists()).toBe(false);
  });
});
