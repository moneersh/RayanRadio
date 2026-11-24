import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import FacebookComments from '../src/FacebookComments.vue';
import { ApiError } from '../src/api';

const endpoint = '/api/admin/facebook-comments';
const fixtures = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('../src/api', async importOriginal => ({ ...await importOriginal<typeof import('../src/api')>(), request: fixtures.request }));
const wrappers: VueWrapper[] = [];
let report: ReturnType<typeof data>;
function data() {
  return { comments: [{ id: '400_500', text: 'A genuine listener comment awaiting approval.', postUrl: 'https://www.facebook.com/160133870515753_400', createdAt: '2026-11-24T12:00:00Z', status: 'pending', pinned: false, sourceHidden: false, sourceDeleted: false, screeningReason: null as string | null, verifiedAt: '2026-11-24T12:10:00Z', validUntil: '2026-11-24T12:40:00Z', revision: 3 }],
    settings: { enabled: true, revision: 1, displayCount: 6, rotationHours: 6, maxAgeDays: 90 }, sync: { configured: true, webhookConfigured: false, lastSuccessAt: null as string | null, lastError: null as string | null, hasMore: true, probeCount: 0 }, nextCursor: null };
}
beforeEach(() => {
  report = data(); fixtures.request.mockReset();
  fixtures.request.mockImplementation(async (path, options) => {
    if (path === '/api/admin/session') return { email: 'rayanfm90.2@gmail.com', csrfToken: 'private-test-csrf' };
    if (options?.method) return {};
    return structuredClone(report);
  });
});
afterEach(() => wrappers.splice(0).forEach(wrapper => wrapper.unmount()));
async function open() { const wrapper = mount(FacebookComments); wrappers.push(wrapper); await flushPromises(); return wrapper; }
const button = (wrapper: VueWrapper, label: string) => wrapper.findAll('button').find(item => item.text() === label)!;
describe('Facebook comment moderation', () => {
  it('loads the protected session and pending queue without publishing any comments', async () => {
    const wrapper = await open();
    expect(wrapper.get('blockquote').text()).toBe(report.comments[0].text);
    expect(fixtures.request.mock.calls.map(([path]) => path)).toEqual(['/api/admin/session', `${endpoint}?status=pending`]);
    expect(wrapper.text()).toContain('Real-time webhooks need');
    expect(wrapper.text()).toContain('Test the connection');
  });
  it('sends an explicit exact-revision approval with CSRF and hides only through the local CMS route', async () => {
    const wrapper = await open();
    await button(wrapper, 'Approve for website').trigger('click'); await flushPromises();
    const mutation = fixtures.request.mock.calls.find(([, options]) => options?.method === 'PATCH');
    expect(mutation?.[0]).toBe(`${endpoint}/400_500`);
    expect(mutation?.[1].headers).toMatchObject({ 'X-CSRF-Token': 'private-test-csrf' });
    expect(JSON.parse(mutation?.[1].body)).toEqual({ action: 'approve', revision: 3 });
    expect(wrapper.text()).toContain('Saved.');
  });
  it('blocks screened comments and explains missing Meta permissions without requesting secrets', async () => {
    report.comments[0].screeningReason = 'contact_details';
    report.sync.lastError = 'facebook_comments_permission_required';
    const wrapper = await open();
    expect(button(wrapper, 'Approve for website').attributes('disabled')).toBeDefined();
    expect(wrapper.text()).toContain('pages_read_user_content');
    expect(wrapper.text()).toContain('Never paste the token here.');
    expect(wrapper.find('input[type="password"]').exists()).toBe(false);
  });
  it('changes filters and runs the bounded initial probe only after an explicit button click', async () => {
    const wrapper = await open(); await wrapper.get('select').setValue('approved'); await flushPromises();
    expect(fixtures.request).toHaveBeenCalledWith(`${endpoint}?status=approved`);
    await button(wrapper, 'Test up to 10 comments').trigger('click'); await flushPromises();
    const mutation = fixtures.request.mock.calls.find(([, options]) => options?.method === 'POST');
    expect(mutation?.[0]).toBe(`${endpoint}/sync`); expect(JSON.parse(mutation?.[1].body)).toEqual({ probe: true });
  });
  it.each([
    { code: 'facebook_comments_reconnect_required', status: 401, text: 'Facebook Page authorization needs renewal.' },
    { code: 'facebook_comments_permission_required', status: 403, text: 'Meta has not granted Facebook comment access.' },
  ])('explains $code as blocked collection while keeping the Google CMS session active', async ({ code, status, text }) => {
    report.comments = [];
    report.sync.lastError = code;
    fixtures.request.mockImplementation(async (path, options) => {
      if (path === '/api/admin/session') return { email: 'rayanfm90.2@gmail.com', csrfToken: 'private-test-csrf' };
      if (options?.method === 'POST') throw new ApiError(status, code);
      return structuredClone(report);
    });
    const wrapper = await open();
    expect(wrapper.get('.comments-setup').text()).toContain(text);
    expect(wrapper.get('.comments-empty').text()).toContain('collection is blocked');
    expect(wrapper.get('.comments-empty').text()).not.toContain('No comments in this view.');
    expect(wrapper.text()).not.toContain('more pages to scan');
    const help = wrapper.get('.comments-connection-help');
    expect(help.attributes('href')).toBe('https://developers.facebook.com/tools/explorer/');
    expect(help.attributes('target')).toBe('_blank');
    expect(help.attributes('rel')).toBe('noopener noreferrer');
    await button(wrapper, 'Test up to 10 comments').trigger('click');
    await flushPromises();
    expect(wrapper.get('.comments-error').text()).toContain(text);
    expect(wrapper.get('.comments-error').text()).toContain('Your Google CMS sign-in remains active.');
    expect(wrapper.text()).not.toContain('The request could not be confirmed.');
    expect(wrapper.find('a[href="/api/admin/login"]').exists()).toBe(false);
    expect(button(wrapper, 'Sync Facebook').attributes('disabled')).toBeUndefined();
    expect(fixtures.request.mock.calls.filter(([path]) => path === '/api/admin/session')).toHaveLength(1);
    expect(wrapper.find('input').exists()).toBe(false);
  });
  it('does not claim import pagination before the first successful sync', async () => {
    report.comments = [];
    const wrapper = await open();
    expect(wrapper.text()).not.toContain('more pages to scan');
    expect(wrapper.find('.comments-connection-help').exists()).toBe(false);
    report.sync.lastSuccessAt = '2026-11-24T12:10:00Z';
    await button(wrapper, 'Reload comments').trigger('click');
    await flushPromises();
    expect(wrapper.text()).toContain('more pages to scan');
  });
});
