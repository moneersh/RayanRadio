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
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
  vi.setSystemTime(new Date('2026-11-24T12:20:00.000Z'));
  report = data(); fixtures.request.mockReset();
  fixtures.request.mockImplementation(async (path, options) => {
    if (path === '/api/admin/session') return { email: 'rayanfm90.2@gmail.com', csrfToken: 'private-test-csrf' };
    if (options?.method) return {};
    return structuredClone(report);
  });
});
afterEach(() => { wrappers.splice(0).forEach(wrapper => wrapper.unmount()); vi.useRealTimers(); vi.restoreAllMocks(); });
async function open() { const wrapper = mount(FacebookComments); wrappers.push(wrapper); await flushPromises(); return wrapper; }
const button = (wrapper: VueWrapper, label: string) => wrapper.findAll('button').find(item => item.text() === label)!;
describe('Facebook comment moderation', () => {
  it('loads the protected session and pending queue without publishing any comments', async () => {
    const wrapper = await open();
    expect(wrapper.get('blockquote').text()).toBe(report.comments[0].text);
    expect(fixtures.request.mock.calls.map(([path]) => path)).toEqual(['/api/admin/session', `${endpoint}?status=pending`]);
    expect(wrapper.text()).toContain('Real-time webhooks need');
    expect(wrapper.text()).toContain('Test the connection');
    expect(wrapper.get('time').text()).toBe('Nov 24, 2026, 3:00 PM As-Suwayda');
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
    expect(fixtures.request.mock.calls.filter(([path]) => path === '/api/admin/session')).toHaveLength(2);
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

  it('fetches fresh protected-session tokens before every explicit mutation', async () => {
    let tokens = 0;
    fixtures.request.mockImplementation(async (path, options) => {
      if (path === '/api/admin/session') return { email: 'rayanfm90.2@gmail.com', csrfToken: `fresh-token-${++tokens}` };
      if (options?.method) return {};
      return structuredClone(report);
    });
    const wrapper = await open();
    await button(wrapper, 'Approve for website').trigger('click'); await flushPromises();
    await button(wrapper, 'Hide from website').trigger('click'); await flushPromises();
    const writes = fixtures.request.mock.calls.filter(([, options]) => options?.method);
    expect(writes).toHaveLength(2);
    expect(writes[0][1].headers['X-CSRF-Token']).toBe('fresh-token-2');
    expect(writes[1][1].headers['X-CSRF-Token']).toBe('fresh-token-3');
    for (const write of writes) expect(fixtures.request.mock.calls[fixtures.request.mock.calls.indexOf(write) - 1][0]).toBe('/api/admin/session');
    expect(JSON.parse(writes[0][1].body)).toEqual({ action: 'approve', revision: 3 });
    expect(JSON.parse(writes[1][1].body)).toEqual({ action: 'hide', revision: 3 });
  });

  it('explains CSRF rotation without claiming Google sign-out or replaying the write', async () => {
    fixtures.request.mockImplementation(async (path, options) => {
      if (path === '/api/admin/session') return { email: 'rayanfm90.2@gmail.com', csrfToken: 'fresh-token' };
      if (options?.method) throw new ApiError(403, 'csrf_token_invalid');
      return structuredClone(report);
    });
    const wrapper = await open();
    await button(wrapper, 'Approve for website').trigger('click'); await flushPromises();
    expect(wrapper.get('.comments-error').text()).toContain('Your CMS session changed.');
    expect(wrapper.get('.comments-error').text()).toContain('Reload the saved comments');
    expect(wrapper.find('a[href="/api/admin/login"]').exists()).toBe(false);
    expect(fixtures.request.mock.calls.filter(([, options]) => options?.method)).toHaveLength(1);
    expect(button(wrapper, 'Approve for website').attributes('disabled')).toBeDefined();
    await button(wrapper, 'Reload comments').trigger('click'); await flushPromises();
    expect(fixtures.request.mock.calls.filter(([path]) => path === '/api/admin/session')).toHaveLength(3);
    expect(button(wrapper, 'Approve for website').attributes('disabled')).toBeUndefined();
  });

  it('does not send a mutation if fresh manager verification fails', async () => {
    let sessions = 0;
    fixtures.request.mockImplementation(async (path, options) => {
      if (path === '/api/admin/session') {
        if (++sessions > 1) throw new ApiError(403, 'access_denied');
        return { email: 'rayanfm90.2@gmail.com', csrfToken: 'original-token' };
      }
      if (options?.method) return {};
      return structuredClone(report);
    });
    const wrapper = await open();
    await button(wrapper, 'Approve for website').trigger('click'); await flushPromises();
    expect(fixtures.request.mock.calls.filter(([, options]) => options?.method)).toHaveLength(0);
    expect(wrapper.get('.comments-error').text()).toContain('Sign in with the approved Google');
    expect(wrapper.find('a[href="/api/admin/login"]').exists()).toBe(true);
    expect(wrapper.find('blockquote').exists()).toBe(false);
  });

  it.each([
    { code: 'facebook_comments_invalid_response', status: 502, message: 'Facebook returned an incomplete or unsupported response.' },
    { code: 'facebook_comments_timeout', status: 504, message: 'Facebook did not respond in time.' },
    { code: 'facebook_comments_unavailable', status: 502, message: 'Facebook could not be reached.' },
    { code: 'facebook_comments_source_unavailable', status: 404, message: 'The Facebook post or comment is unavailable at its source.' },
    { code: 'connection_failed', status: 0, message: 'The CMS could not be reached.' },
  ])('explains $code and reloads saved state without repeating the request', async ({ code, status, message }) => {
    fixtures.request.mockImplementation(async (path, options) => {
      if (path === '/api/admin/session') return { email: 'rayanfm90.2@gmail.com', csrfToken: 'fresh-token' };
      if (options?.method) throw new ApiError(status, code);
      return structuredClone(report);
    });
    const wrapper = await open();
    await button(wrapper, 'Sync Facebook').trigger('click'); await flushPromises();
    expect(wrapper.get('.comments-error').text()).toContain(message);
    expect(wrapper.get('.comments-error').text()).not.toContain('The request could not be confirmed.');
    expect(wrapper.find('a[href="/api/admin/login"]').exists()).toBe(false);
    expect(fixtures.request.mock.calls.filter(([, options]) => options?.method)).toHaveLength(1);
    expect(fixtures.request.mock.calls.at(-1)![0]).toBe(`${endpoint}?status=pending`);
  });

  it('describes a saved synchronization error without suggesting pagination is still progressing', async () => {
    report.sync.lastSuccessAt = '2026-11-20T12:10:00Z';
    report.sync.lastError = 'facebook_comments_invalid_response';
    const wrapper = await open();
    expect(wrapper.get('.comments-setup').text()).toContain('Facebook returned an incomplete or unsupported response.');
    expect(wrapper.text()).not.toContain('more pages to scan');
  });

  it('marks expired approved comments as not publicly visible and updates that warning while open', async () => {
    report.comments[0].status = 'approved';
    report.comments[0].validUntil = '2026-11-24T12:21:00Z';
    const wrapper = await open();
    expect(wrapper.find('.comment-warning').exists()).toBe(false);
    await vi.advanceTimersByTimeAsync(60000);
    expect(wrapper.get('.comment-warning').text()).toContain('Source verification expired.');
    expect(wrapper.get('.comment-warning').text()).toContain('not shown on the website');
    expect(wrapper.get('.comment-meta strong').text()).toBe('approved');
  });

  it('allows explicit approval to reverify an expired pending comment at the backend', async () => {
    report.comments[0].validUntil = '2026-11-24T12:19:59Z';
    fixtures.request.mockImplementation(async (path, options) => {
      if (path === '/api/admin/session') return { email: 'rayanfm90.2@gmail.com', csrfToken: 'fresh-token' };
      if (options?.method === 'PATCH') {
        report.comments[0].status = 'approved'; report.comments[0].validUntil = '2026-11-24T12:50:00Z';
        return {};
      }
      return structuredClone(report);
    });
    const wrapper = await open();
    expect(wrapper.get('.comment-warning').text()).toContain('Source verification expired.');
    expect(button(wrapper, 'Approve for website').attributes('disabled')).toBeUndefined();
    await button(wrapper, 'Approve for website').trigger('click'); await flushPromises();
    const writes = fixtures.request.mock.calls.filter(([, options]) => options?.method === 'PATCH');
    expect(writes).toHaveLength(1); expect(JSON.parse(writes[0][1].body)).toEqual({ action: 'approve', revision: 3 });
    expect(wrapper.find('.comment-warning').exists()).toBe(false);
    expect(wrapper.get('.comment-meta strong').text()).toBe('approved');
  });

  it('explains the age limit separately from source verification', async () => {
    report.comments[0].createdAt = new Date(Date.now() - 91 * 86400000).toISOString();
    const wrapper = await open();
    expect(wrapper.get('.comment-warning').text()).toContain('older than 90 days');
    expect(wrapper.get('.comment-warning').text()).toContain('cannot appear on the website');
    expect(wrapper.get('.comment-warning').text()).not.toContain('Source verification expired');
  });

  it('reloads exact new comment text after a revision conflict and waits for another explicit approval', async () => {
    let writes = 0;
    fixtures.request.mockImplementation(async (path, options) => {
      if (path === '/api/admin/session') return { email: 'rayanfm90.2@gmail.com', csrfToken: 'fresh-token' };
      if (options?.method === 'PATCH') {
        if (++writes === 1) {
          report.comments[0].text = 'New source text that requires a new review.'; report.comments[0].revision = 4;
          throw new ApiError(409, 'revision_conflict');
        }
        return {};
      }
      return structuredClone(report);
    });
    const wrapper = await open();
    await button(wrapper, 'Approve for website').trigger('click'); await flushPromises();
    expect(wrapper.get('.comments-error').text()).toContain('changed. Reload');
    expect(wrapper.get('blockquote').text()).toBe('New source text that requires a new review.');
    expect(writes).toBe(1);
    await button(wrapper, 'Approve for website').trigger('click'); await flushPromises();
    expect(writes).toBe(2);
    const mutations = fixtures.request.mock.calls.filter(([, options]) => options?.method === 'PATCH');
    expect(JSON.parse(mutations[1][1].body)).toEqual({ action: 'approve', revision: 4 });
  });
});
