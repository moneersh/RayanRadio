import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import App from '../src/App.vue';
import NewsroomUsers from '../src/NewsroomUsers.vue';
import NewsroomRoles from '../src/NewsroomRoles.vue';
import NewsroomSettings from '../src/NewsroomSettings.vue';
import PublishingCenter from '../src/PublishingCenter.vue';
import { ApiError } from '../src/api';
import { announcementAccess, announcementPublish, newsroomAccess, newsroomOwner, platformOwner, type NewsroomMember, type NewsroomRole } from '../src/newsroom';
import { publishingSession, type PublishingPost } from '../src/publishing';
import { DEFAULT_NEWSROOM_ROLES, NEWSROOM_CAPABILITIES } from '../../shared/newsroom-roles.mjs';
import type { AdminSession } from '../src/types';

const fixtures = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('../src/api', async () => ({ ...await vi.importActual<typeof import('../src/api')>('../src/api'), request: fixtures.request }));
const owner: AdminSession = { email: 'rayanfm90.2@gmail.com', csrfToken: 'csrf', platformOwner: true, cmsAccess: true, newsroomRole: 'owner', newsroomAccess: true, newsroomPermissions: ['newsroom.access', 'newsroom.members.manage', 'newsroom.settings.manage'], newsroomCategories: null, newsroomCanPublish: true };
const editor: AdminSession = { email: 'editor@example.com', csrfToken: 'csrf-editor', cmsAccess: false, platformOwner: false, newsroomRole: 'writer', newsroomAccess: true, newsroomPermissions: ['newsroom.access', 'newsroom.posts.read', 'newsroom.posts.create', 'newsroom.posts.edit-own', 'newsroom.posts.submit', 'newsroom.categories.read', 'newsroom.settings.read', 'newsroom.reviewers.read'], newsroomCategories: ['breaking-news'], newsroomCanPublish: false };
const categories = [{ id: 'general', nameAr: 'عام', nameEn: 'General', ownerApproval: false, active: true, revision: 1 }, { id: 'breaking-news', nameAr: 'أخبار عاجلة', nameEn: 'Breaking News', ownerApproval: true, active: true, revision: 2 }];
const member: NewsroomMember = { email: 'admin@example.com', role: 'manager', roleNameEn: 'Manager', roleNameAr: 'مدير', roleProfile: 'manager', active: true, categoryIds: ['breaking-news'], canPublish: false, revision: 3 };
const defaults = { announcementAr: '', announcementEn: '', announcementEnabled: false, liveNow: false, revision: 2 };
let session: AdminSession;
let currentPost: PublishingPost;
const wrappers: VueWrapper[] = [];
const newsroom = (overrides = {}) => ({ categoryId: 'breaking-news', authorEmail: editor.email, reviewerEmail: owner.email, requireOwnerApproval: false, effectiveOwnerApproval: true, ownerApprovalPending: false, editRequestedBy: null, editApprovedBy: null, editApprovedRevision: null, lastFeedback: '', availableActions: ['update', 'submit', 'approve-edit'], history: [], ...overrides });
function post(): PublishingPost { return { id: 'post-1', title: 'خبر الريّان', slug: 'rayan-news', summary: 'ملخص الخبر', body: 'نص الخبر من الإذاعة.', author: 'الريّان', imageUrl: '', facebookCaption: '', instagramCaption: '', channels: ['website'], revision: 4, state: 'draft', scheduledAt: null, createdAt: '2026-12-24T10:00:00Z', updatedAt: '2026-12-24T10:00:00Z', deliveries: [], newsroom: newsroom() }; }
function writes() { return fixtures.request.mock.calls.filter(([, options]) => options?.method); }
function button(view: VueWrapper, label: string) { const found = view.findAll('button').find(item => item.text() === label); if (!found) throw new Error(`Missing ${label}`); return found; }
function categoryButton(view: VueWrapper, name: string, label: string) {
  const row = view.findAll('.newsroom-member-list li').find(item => item.get('strong').text() === name);
  const found = row?.findAll('button').find(item => item.text() === label);
  if (!found) throw new Error(`Missing ${label} for ${name}`);
  return found;
}
async function open(component: Parameters<typeof mount>[0], props: Record<string, unknown> = {}) { const view = mount(component, { props }); wrappers.push(view); await flushPromises(); return view; }
beforeEach(() => {
  session = { ...owner }; currentPost = post();
  window.history.replaceState(null, '', '/'); window.localStorage.removeItem('rayan-newsroom-language');
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  fixtures.request.mockReset().mockImplementation(async (path: string, options?: RequestInit) => {
    if (path === '/api/admin/session') return structuredClone(session);
    if (path === '/api/admin/newsroom/roles' && !options?.method) return { roles: DEFAULT_NEWSROOM_ROLES.map(value => ({ ...value, permissions: [...value.permissions], active: true, builtIn: true, revision: 1 })), capabilities: NEWSROOM_CAPABILITIES };
    if (path === '/api/admin/newsroom/categories' && !options?.method) return { categories: structuredClone(categories) };
    if (path.startsWith('/api/admin/newsroom/reviewers?')) return { reviewers: [{ email: owner.email, role: 'owner', categoryIds: null, canPublish: true }] };
    if (path === '/api/admin/newsroom/members' && !options?.method) return { members: [structuredClone(member)], platformOwner: owner.email };
    if (path === '/api/admin/newsroom/staff/intake' && !options?.method) return { submissions: [], integration: { formUrl: null, responseSheetUrl: null, folderUrl: null } };
    if (path === '/api/admin/newsroom/settings' && !options?.method) return { ...defaults, emailReady: true };
    if (path === '/api/admin/publishing/status') return { enabled: true, channels: { website: { configured: true }, facebook: { configured: true }, instagram: { configured: true } } };
    if (path === '/api/admin/publishing/posts' && !options?.method) return { posts: [structuredClone(currentPost)] };
    if (path === '/api/admin/publishing/posts/post-1' && !options?.method) return structuredClone(currentPost);
    if (path === '/api/admin/publishing/posts/post-1' && options?.method === 'PUT') {
      const { translation, ...input } = JSON.parse(String(options.body));
      const nextRevision = currentPost.revision + 1;
      Object.assign(currentPost, input, { revision: nextRevision, state: 'draft' });
      if (translation) currentPost.translation = { ...translation, status: 'current' };
      return structuredClone(currentPost);
    }
    if (options?.method === 'DELETE' && path.startsWith('/api/admin/newsroom/categories/')) return { deleted: true, id: decodeURIComponent(path.slice('/api/admin/newsroom/categories/'.length)) };
    if (options?.method && path.startsWith('/api/admin/newsroom/')) return { success: true };
    if (options?.method && path.startsWith('/api/admin/publishing/posts/post-1/')) { currentPost.revision++; return structuredClone(currentPost); }
    throw new Error(`Unexpected request ${path}`);
  });
});
afterEach(() => { wrappers.splice(0).forEach(view => view.unmount()); vi.restoreAllMocks(); window.localStorage.removeItem('rayan-newsroom-language'); window.history.replaceState(null, '', '/'); });

describe('Newsroom access and administration', () => {
  it.each(['en', 'ar'] as const)('opens the actual Owner role catalog from the App route with session and %s locale', async locale => {
    window.history.replaceState(null, '', `/?lang=${locale}#/newsroom/roles`);
    const view = await open(App);
    const catalog = view.findComponent(NewsroomRoles);
    expect(catalog.exists()).toBe(true);
    expect(catalog.props('session')).toMatchObject({ email: owner.email, csrfToken: owner.csrfToken });
    expect(catalog.props('locale')).toBe(locale);
    expect(view.get('nav a[href="#/newsroom/roles"]').attributes('aria-current')).toBe('page');
    expect(catalog.get('h1').text()).toBe(locale === 'ar' ? 'الأدوار والصلاحيات' : 'Roles and privileges');
    expect(catalog.get('.newsroom-owner-lock').text()).toContain(locale === 'ar' ? 'مالك دائم واحد' : 'one permanent Owner');
    expect(catalog.findAll('.newsroom-member-list li strong').map(value => value.text())).toEqual(locale === 'ar' ? ['كاتب', 'ناشر', 'مذيع', 'مدير'] : ['Writer', 'Publisher', 'Broadcaster', 'Manager']);
    expect(fixtures.request.mock.calls.filter(([path]) => path === '/api/admin/newsroom/roles')).toHaveLength(1);
    expect(catalog.find('[role="alert"]').exists()).toBe(false);
    expect(writes()).toHaveLength(0);
  });
  it('accepts assigned Google staff for publishing and rejects an unassigned role', async () => {
    session = { ...editor };
    expect((await publishingSession()).email).toBe(editor.email);
    expect(newsroomAccess(session)).toBe(true);
    session = { ...editor, newsroomPermissions: [] };
    await expect(publishingSession()).rejects.toMatchObject({ status: 403 });
    expect(newsroomAccess({ ...editor, newsroomRole: null })).toBe(false);
  });
  it('redirects a category editor into the Newsroom without station or user-management navigation', async () => {
    session = { ...editor }; window.history.replaceState(null, '', '/#/employees');
    const view = mount(App, { global: { stubs: { PublishingCenter: { template: '<div data-newsroom-publishing />' } } } }); wrappers.push(view); await flushPromises();
    expect(window.location.hash).toBe('#/publishing'); expect(view.find('[data-newsroom-publishing]').exists()).toBe(true);
    expect(view.find('a[href="#/employees"]').exists()).toBe(false); expect(view.find('a[href="#/newsroom/users"]').exists()).toBe(false);
    expect(view.find('a[href="#/newsroom/announcements"]').exists()).toBe(false);
    expect(view.get('a[href="#/newsroom/settings"]').text()).toBe('Settings');
    await view.get('.cms-language-toggle').trigger('click');
    expect(view.get('.cms-shell').attributes('dir')).toBe('rtl'); expect(view.get('nav a[href="#/publishing"]').text()).toBe('النشر');
    session = { ...editor, newsroomPermissions: [] }; window.dispatchEvent(new Event('focus')); await flushPromises();
    expect(view.find('.cms-section').exists()).toBe(false);
  });
  it('rejects a legacy delegated-owner role even when an old session claims owner privileges', async () => {
    const limitedOwner = { ...editor, newsroomRole: 'owner' as const, newsroomCategories: null, newsroomCanPublish: true, newsroomCanPublishAnnouncements: true, platformOwner: true };
    expect(platformOwner(limitedOwner)).toBe(false); expect(newsroomOwner(limitedOwner)).toBe(false); expect(newsroomAccess(limitedOwner)).toBe(false);
    expect(announcementAccess(limitedOwner)).toBe(false); expect(announcementPublish(limitedOwner)).toBe(false);
    expect(platformOwner({ ...owner, email: 'RAYANFM90.2@GMAIL.COM', platformOwner: false })).toBe(true);
    const view = await open(NewsroomUsers, { session: limitedOwner });
    expect(view.text()).toContain('cannot manage Newsroom users'); expect(fixtures.request).not.toHaveBeenCalled();
  });
  it.each(['ar', 'en'] as const)('offers the four catalog roles in %s', async locale => {
    const view = await open(NewsroomUsers, { session: owner, locale });
    const options = view.findAll('#newsroom-member-role option');
    expect(options.map(option => option.attributes('value'))).toEqual(['writer', 'publisher', 'broadcaster', 'manager']);
    expect(options.map(option => option.text())).toEqual(locale === 'ar' ? ['كاتب', 'ناشر', 'مذيع', 'مدير'] : ['Writer', 'Publisher', 'Broadcaster', 'Manager']);
    expect(view.text()).toContain(locale === 'ar' ? 'للمنصة مالك واحد' : 'The platform has one Owner.');
  });
  it('does not open the workspace for another account with a delegated-owner session', async () => {
    session = { ...editor, newsroomRole: 'owner', platformOwner: true, newsroomPermissions: ['newsroom.access', 'newsroom.settings.manage', 'newsroom.members.manage'] };
    window.history.replaceState(null, '', '/#/newsroom/users');
    const view = await open(App);
    expect(view.find('nav[aria-label="CMS sections"]').exists()).toBe(false);
    expect(view.text()).toContain('Use an authorized Google account');
  });
  it('requires replacing a legacy owner membership with a supported role and clears inherited grants', async () => {
    const original = fixtures.request.getMockImplementation()!;
    fixtures.request.mockImplementation((path: string, options?: RequestInit) => path === '/api/admin/newsroom/members' && !options?.method
      ? Promise.resolve({ members: [{ ...member, role: 'owner', categoryIds: null, canPublish: true, canPublishAnnouncements: true, canPublishBreakingNews: true }], platformOwner: owner.email }) : original(path, options));
    const view = await open(NewsroomUsers, { session: owner }); await button(view, 'Edit').trigger('click');
    expect(view.get('#newsroom-member-role').element).toHaveProperty('value', 'owner');
    await view.get('form').trigger('submit'); await flushPromises();
    expect(writes()).toHaveLength(0);
    expect(view.get('[role="alert"]').text()).toContain('Choose an active role');
    await view.get('#newsroom-member-role').setValue('writer');
    await view.get('form').trigger('submit'); await flushPromises();
    expect(JSON.parse(String(writes()[0][1].body))).toMatchObject({ role: 'writer', canPublish: false, canPublishAnnouncements: false, canPublishBreakingNews: false, revision: member.revision });
  });
  it('keeps the form intact when the server rejects a staff-role assignment', async () => {
    const original = fixtures.request.getMockImplementation()!;
    fixtures.request.mockImplementation((path: string, options?: RequestInit) => options?.method ? Promise.reject(new ApiError(400, 'newsroom_member_invalid')) : original(path, options));
    const view = await open(NewsroomUsers, { session: owner }); await view.get('#newsroom-member-email').setValue('staff@example.com');
    await view.get('form').trigger('submit'); await flushPromises();
    expect(writes()).toHaveLength(1); expect(view.get('[role="alert"]').text()).toContain('Check the required fields');
    expect(view.get('#newsroom-member-email').element).toHaveProperty('value', 'staff@example.com'); expect(view.find('[role="status"]').exists()).toBe(false);
  });
  it('saves a category-scoped admin grant with a fresh CSRF token and explicit publishing permission', async () => {
    const view = await open(NewsroomUsers, { session: owner });
    await view.get('#newsroom-member-email').setValue('new-admin@example.com'); await view.get('#newsroom-member-role').setValue('manager');
    const checkbox = view.findAll('label.newsroom-check').find(item => item.text() === 'All categories')!;
    await checkbox.get('input').setValue(false);
    await view.get('input[value="breaking-news"]').setValue(true);
    const publish = view.findAll('label.newsroom-check').find(item => item.text().includes('Allow article publication actions'))!;
    await publish.get('input').setValue(true);
    await view.get('form').trigger('submit'); await flushPromises();
    const write = writes()[0]; expect(write[0]).toBe('/api/admin/newsroom/members');
    expect(JSON.parse(String(write[1].body))).toEqual({ email: 'new-admin@example.com', displayName: '', role: 'manager', active: true, categoryIds: ['breaking-news'], canPublish: true, canPublishAnnouncements: true, canPublishBreakingNews: false });
    expect(write[1].headers['X-CSRF-Token']).toBe(owner.csrfToken);
    expect(fixtures.request.mock.calls[fixtures.request.mock.calls.indexOf(write) - 1][0]).toBe('/api/admin/session');
  });
  it('requires an explicit second action to revoke an account and includes its revision', async () => {
    const view = await open(NewsroomUsers, { session: owner });
    await button(view, 'Revoke').trigger('click'); expect(writes()).toHaveLength(0);
    await button(view, 'Confirm revoke').trigger('click'); await flushPromises();
    expect(JSON.parse(String(writes()[0][1].body))).toEqual({ email: member.email, revision: 3 });
  });
  it('requires confirmation before permanently deleting a user and submits the saved revision', async () => {
    const view = await open(NewsroomUsers, { session: owner });
    await button(view, 'Delete user').trigger('click'); expect(writes()).toHaveLength(0);
    await button(view, 'Confirm delete').trigger('click'); await flushPromises();
    const deletion = writes()[0];
    expect(deletion[0]).toBe(`/api/admin/newsroom/members/${encodeURIComponent(member.email)}`);
    expect(deletion[1].method).toBe('DELETE');
    expect(JSON.parse(String(deletion[1].body))).toEqual({ revision: member.revision });
    expect(view.get('[role="status"]').text()).toContain('User deleted permanently.');
  });
  it('makes settings read-only for an editor and localizes the screen in Arabic', async () => {
    const view = await open(NewsroomSettings, { session: editor, locale: 'ar' });
    expect(view.attributes('dir')).toBe('rtl'); expect(view.get('h1').text()).toBe('إعدادات غرفة الأخبار');
    expect(view.find('form').exists()).toBe(false); expect(view.find('button[type="submit"]').exists()).toBe(false); expect(writes()).toHaveLength(0);
  });
  it('keeps announcements out of settings and saves category policies with their revision', async () => {
    const view = await open(NewsroomSettings, { session: owner });
    expect(view.find('#newsroom-announcement-ar').exists()).toBe(false);
    await categoryButton(view, 'Breaking News', 'Edit').trigger('click');
    await view.get('#newsroom-category-en').setValue('Breaking Updates');
    await view.get('form').trigger('submit'); await flushPromises();
    expect(writes()[0][0]).toBe('/api/admin/newsroom/categories');
    expect(JSON.parse(String(writes()[0][1].body))).toEqual({ id: 'breaking-news', nameAr: 'أخبار عاجلة', nameEn: 'Breaking Updates', ownerApproval: true, active: true, revision: 2 });
  });
  it('shows profile defaults and keeps direct Breaking News publishing opt-in', async () => {
    const view = await open(NewsroomUsers, { session: owner });
    await view.get('#newsroom-member-role').setValue('manager');
    expect(view.get('.newsroom-direct-permissions').text()).toContain('Account publishing grants');
    expect(view.get('.newsroom-direct-permissions').text()).toContain('Publish Announcements with the role’s privileges');
    expect(view.get('.newsroom-direct-permissions').text()).toContain('Publish Breaking News articles without owner approval');
    expect(view.get<HTMLInputElement>('#newsroom-publish-announcements').element.checked).toBe(true);
    expect(view.get<HTMLInputElement>('#newsroom-publish-breaking').element.checked).toBe(false);
    expect(view.get('#newsroom-publish-breaking').attributes('disabled')).toBeUndefined();
    await view.get('#newsroom-member-email').setValue('direct-admin@example.com');
    await view.findAll('label.newsroom-check').find(item => item.text().includes('Allow article publication actions'))!.get('input').setValue(true);
    await view.get('#newsroom-publish-announcements').setValue(true); await view.get('#newsroom-publish-breaking').setValue(true);
    await view.get('form').trigger('submit'); await flushPromises();
    expect(JSON.parse(String(writes()[0][1].body))).toMatchObject({ canPublish: true, canPublishAnnouncements: true, canPublishBreakingNews: true });
  });
  it('resets account grants to Writer defaults after an explicit role change', async () => {
    const view = await open(NewsroomUsers, { session: owner });
    await view.get('#newsroom-member-email').setValue('editor-after-admin@example.com'); await view.get('#newsroom-member-role').setValue('manager');
    await view.get('#newsroom-publish-announcements').setValue(true); await view.get('#newsroom-member-role').setValue('writer');
    await view.get('form').trigger('submit'); await flushPromises();
    expect(JSON.parse(String(writes()[0][1].body))).toMatchObject({ canPublish: false, canPublishAnnouncements: false, canPublishBreakingNews: false });
  });
  it('does not retry a failed membership mutation or claim success after conflict', async () => {
    fixtures.request.mockImplementation(async (path: string, options?: RequestInit) => { if (path === '/api/admin/session') return owner; if (options?.method) throw new ApiError(409, 'revision_conflict'); return path.endsWith('/roles') ? { roles: DEFAULT_NEWSROOM_ROLES.map(value => ({ ...value, active: true, revision: 1 })), capabilities: NEWSROOM_CAPABILITIES } : path.endsWith('categories') ? { categories } : { members: [member] }; });
    const view = await open(NewsroomUsers, { session: owner }); await button(view, 'Edit').trigger('click'); await view.get('form').trigger('submit'); await flushPromises();
    expect(writes()).toHaveLength(1); expect(view.get('[role="alert"]').text()).toContain('record changed'); expect(view.get('#newsroom-member-email').element).toHaveProperty('value', member.email);
  });
});

describe('Newsroom category deletion', () => {
  it('names the saved category, requires a second action and allows cancellation without losing an unsaved form', async () => {
    const view = await open(NewsroomSettings, { session: owner });
    await view.get('#newsroom-category-id').setValue('new-category');
    await view.get('#newsroom-category-en').setValue('Unsaved category');
    await categoryButton(view, 'Breaking News', 'Delete').trigger('click');
    expect(writes()).toHaveLength(0);
    expect(view.get('.newsroom-category-delete').text()).toContain('“Breaking News” (breaking-news)');
    expect(view.get('.newsroom-category-delete').text()).toContain('This cannot be undone.');
    expect(view.get('#newsroom-category-en').element).toHaveProperty('value', 'Unsaved category');
    await button(view, 'Cancel').trigger('click');
    expect(view.find('.newsroom-category-delete').exists()).toBe(false);
    expect(view.get('#newsroom-category-id').element).toHaveProperty('value', 'new-category');
    expect(view.get('#newsroom-category-en').element).toHaveProperty('value', 'Unsaved category');
    expect(writes()).toHaveLength(0);
  });
  it('deletes the confirmed saved revision with a fresh CSRF token and clears only the deleted category’s edit form', async () => {
    const original = fixtures.request.getMockImplementation()!;
    let deleted = false;
    fixtures.request.mockImplementation((path: string, options?: RequestInit) => {
      if (path === '/api/admin/newsroom/categories/breaking-news' && options?.method === 'DELETE') {
        deleted = true; return Promise.resolve({ deleted: true, id: 'breaking-news' });
      }
      if (path === '/api/admin/newsroom/categories' && !options?.method && deleted) return Promise.resolve({ categories: [categories[0]] });
      return original(path, options);
    });
    const view = await open(NewsroomSettings, { session: owner });
    await categoryButton(view, 'Breaking News', 'Edit').trigger('click');
    await view.get('#newsroom-category-en').setValue('Unsaved renamed category');
    await categoryButton(view, 'Breaking News', 'Delete').trigger('click');
    expect(view.get('.newsroom-category-delete').text()).toContain('“Breaking News”');
    expect(view.get('#newsroom-category-en').element).toHaveProperty('value', 'Unsaved renamed category');
    expect(writes()).toHaveLength(0);
    session.csrfToken = 'fresh-delete-csrf';
    await button(view, 'Confirm delete').trigger('click'); await flushPromises();
    expect(writes()).toHaveLength(1);
    const deletion = writes()[0];
    expect(deletion[0]).toBe('/api/admin/newsroom/categories/breaking-news');
    expect(deletion[1].method).toBe('DELETE');
    expect(JSON.parse(String(deletion[1].body))).toEqual({ revision: 2 });
    expect(deletion[1].headers['X-CSRF-Token']).toBe('fresh-delete-csrf');
    expect(fixtures.request.mock.calls[fixtures.request.mock.calls.indexOf(deletion) - 1][0]).toBe('/api/admin/session');
    expect(view.get('[role="status"]').text()).toBe('Category deleted permanently.');
    expect(view.find('.newsroom-category-delete').exists()).toBe(false);
    expect(view.findAll('.newsroom-member-list li')).toHaveLength(1);
    expect(view.get('#newsroom-category-id').element).toHaveProperty('value', '');
    expect(view.get('#newsroom-category-en').element).toHaveProperty('value', '');
  });
  it('keeps an unrelated unsaved category form after a successful deletion', async () => {
    const view = await open(NewsroomSettings, { session: owner });
    await categoryButton(view, 'General', 'Edit').trigger('click');
    await view.get('#newsroom-category-en').setValue('Unsaved default name');
    await categoryButton(view, 'Breaking News', 'Delete').trigger('click');
    await button(view, 'Confirm delete').trigger('click'); await flushPromises();
    expect(view.get('#newsroom-category-id').element).toHaveProperty('value', 'general');
    expect(view.get('#newsroom-category-en').element).toHaveProperty('value', 'Unsaved default name');
  });
  it.each([undefined, {}, { deleted: false, id: 'breaking-news' }, { deleted: true, id: 'another-category' }])('keeps the form and reports no success when the deletion response is not confirmed: %j', async result => {
    const original = fixtures.request.getMockImplementation()!;
    fixtures.request.mockImplementation((path: string, options?: RequestInit) => options?.method === 'DELETE' ? Promise.resolve(result) : original(path, options));
    const view = await open(NewsroomSettings, { session: owner });
    await categoryButton(view, 'Breaking News', 'Edit').trigger('click');
    await view.get('#newsroom-category-en').setValue('Keep this unsaved name');
    await categoryButton(view, 'Breaking News', 'Delete').trigger('click');
    await button(view, 'Confirm delete').trigger('click'); await flushPromises();
    expect(writes()).toHaveLength(1);
    expect(view.get('[role="alert"]').text()).toContain('The request could not be confirmed.');
    expect(view.find('[role="status"]').exists()).toBe(false);
    expect(view.get('#newsroom-category-id').element).toHaveProperty('value', 'breaking-news');
    expect(view.get('#newsroom-category-en').element).toHaveProperty('value', 'Keep this unsaved name');
    expect(view.findAll('.newsroom-member-list li')).toHaveLength(2);
    expect(view.find('.newsroom-category-delete').exists()).toBe(true);
  });
  it('removes a confirmed deleted category even when reloading fails and preserves an unrelated unsaved form', async () => {
    const original = fixtures.request.getMockImplementation()!;
    let deleted = false;
    fixtures.request.mockImplementation((path: string, options?: RequestInit) => {
      if (path === '/api/admin/newsroom/categories/breaking-news' && options?.method === 'DELETE') {
        deleted = true; return Promise.resolve({ deleted: true, id: 'breaking-news' });
      }
      if (path === '/api/admin/newsroom/categories' && !options?.method && deleted) return Promise.reject(new ApiError(503, 'unavailable'));
      return original(path, options);
    });
    const view = await open(NewsroomSettings, { session: owner });
    await categoryButton(view, 'General', 'Edit').trigger('click');
    await view.get('#newsroom-category-en').setValue('Unsaved default name');
    await categoryButton(view, 'Breaking News', 'Delete').trigger('click');
    await button(view, 'Confirm delete').trigger('click'); await flushPromises();
    expect(writes()).toHaveLength(1);
    expect(view.get('[role="status"]').text()).toBe('Category deleted permanently.');
    expect(view.get('[role="alert"]').text()).toContain('unavailable');
    expect(view.findAll('.newsroom-member-list li')).toHaveLength(1);
    expect(view.get('.newsroom-member-list li strong').text()).toBe('General');
    expect(view.get('#newsroom-category-id').element).toHaveProperty('value', 'general');
    expect(view.get('#newsroom-category-en').element).toHaveProperty('value', 'Unsaved default name');
  });
  it.each([
    ['en', 409, 'newsroom_category_in_use', 'Reassign those articles and staff before deleting'],
    ['ar', 409, 'newsroom_category_in_use', 'أعد تعيين الأخبار والموظفين'],
    ['en', 400, 'newsroom_general_category_required', 'The default category cannot be deleted.'],
    ['ar', 400, 'newsroom_general_category_required', 'لا يمكن حذف القسم الافتراضي.'],
    ['en', 404, 'newsroom_category_not_found', 'This category no longer exists'],
    ['ar', 404, 'newsroom_category_not_found', 'لم يعد هذا القسم موجوداً'],
    ['en', 409, 'revision_conflict', 'This record changed'],
    ['ar', 409, 'revision_conflict', 'تغيّر هذا السجل'],
  ] as const)('shows the %s explanation for %s %s without retrying or losing the category form', async (locale, status, code, explanation) => {
    const original = fixtures.request.getMockImplementation()!;
    fixtures.request.mockImplementation((path: string, options?: RequestInit) => options?.method === 'DELETE' ? Promise.reject(new ApiError(status, code)) : original(path, options));
    const view = await open(NewsroomSettings, { session: owner, locale });
    const name = locale === 'ar' ? 'أخبار عاجلة' : 'Breaking News';
    await categoryButton(view, name, locale === 'ar' ? 'تعديل' : 'Edit').trigger('click');
    await view.get('#newsroom-category-en').setValue('Keep this unsaved name');
    await categoryButton(view, name, locale === 'ar' ? 'حذف' : 'Delete').trigger('click');
    await button(view, locale === 'ar' ? 'تأكيد الحذف' : 'Confirm delete').trigger('click'); await flushPromises();
    expect(writes()).toHaveLength(1);
    expect(view.get('[role="alert"]').text()).toContain(explanation);
    expect(view.find('[role="status"]').exists()).toBe(false);
    expect(view.get('#newsroom-category-id').element).toHaveProperty('value', 'breaking-news');
    expect(view.get('#newsroom-category-en').element).toHaveProperty('value', 'Keep this unsaved name');
    expect(view.find('.newsroom-category-delete').exists()).toBe(true);
  });
  it.each(['en', 'ar'] as const)('protects the default category with a readable reason in %s', async locale => {
    const view = await open(NewsroomSettings, { session: owner, locale });
    const deletion = categoryButton(view, locale === 'ar' ? 'عام' : 'General', locale === 'ar' ? 'حذف' : 'Delete');
    expect(deletion.attributes('disabled')).toBeDefined();
    expect(deletion.attributes('aria-describedby')).toBe('newsroom-category-default-help');
    expect(view.get('#newsroom-category-default-help').text()).toBe(locale === 'ar' ? 'لا يمكن حذف القسم الافتراضي.' : 'The default category cannot be deleted.');
    await deletion.trigger('click');
    expect(view.find('.newsroom-category-delete').exists()).toBe(false);
    expect(writes()).toHaveLength(0);
  });
  it.each(['admin', 'manager', 'editor', 'owner'] as NewsroomRole[])('keeps category management hidden for a non-platform %s', async role => {
    const view = await open(NewsroomSettings, { session: { ...editor, newsroomRole: role, platformOwner: true } });
    expect(view.find('.newsroom-member-list button').exists()).toBe(false);
    expect(view.find('form').exists()).toBe(false);
    expect(view.find('.newsroom-category-delete').exists()).toBe(false);
    expect(view.text()).toContain('Your access is limited to viewing settings.');
    expect(writes()).toHaveLength(0);
  });
  it('cancels the saved confirmation on reload and requires confirmation again for the new revision', async () => {
    const original = fixtures.request.getMockImplementation()!;
    let updated = false;
    fixtures.request.mockImplementation((path: string, options?: RequestInit) => path === '/api/admin/newsroom/categories' && !options?.method && updated
      ? Promise.resolve({ categories: [categories[0], { ...categories[1], nameEn: 'Updated Breaking News', revision: 9 }] }) : original(path, options));
    const view = await open(NewsroomSettings, { session: owner });
    await categoryButton(view, 'Breaking News', 'Delete').trigger('click');
    updated = true;
    await button(view, 'Reload').trigger('click'); await flushPromises();
    expect(view.find('.newsroom-category-delete').exists()).toBe(false);
    expect(writes()).toHaveLength(0);
    await categoryButton(view, 'Updated Breaking News', 'Delete').trigger('click');
    expect(view.get('.newsroom-category-delete').text()).toContain('“Updated Breaking News”');
    await button(view, 'Confirm delete').trigger('click'); await flushPromises();
    expect(JSON.parse(String(writes()[0][1].body))).toEqual({ revision: 9 });
  });
  it('locks category actions and the form while a deletion is pending', async () => {
    const original = fixtures.request.getMockImplementation()!;
    let finishDeletion!: (value: { deleted: boolean; id: string }) => void;
    const pending = new Promise(resolve => { finishDeletion = resolve; });
    fixtures.request.mockImplementation((path: string, options?: RequestInit) => options?.method === 'DELETE' ? pending : original(path, options));
    const view = await open(NewsroomSettings, { session: owner });
    await categoryButton(view, 'Breaking News', 'Delete').trigger('click');
    await button(view, 'Confirm delete').trigger('click'); await flushPromises();
    expect(writes()).toHaveLength(1);
    expect(view.findAll('button').every(item => item.attributes('disabled') !== undefined || item.element.closest('fieldset[disabled]'))).toBe(true);
    expect(view.get('form fieldset').attributes('disabled')).toBeDefined();
    await button(view, 'Confirm delete').trigger('click'); await flushPromises();
    expect(writes()).toHaveLength(1);
    finishDeletion({ deleted: true, id: 'breaking-news' }); await flushPromises();
    expect(button(view, 'Reload').attributes('disabled')).toBeUndefined();
  });
});

describe('Newsroom editorial controls', () => {
  it.each([['writer', 'en'], ['manager', 'ar']] as const)('lets a %s save an authorized English translation correction in the %s interface', async (role, locale) => {
    session = role === 'writer' ? { ...editor } : { ...editor, email: member.email, newsroomRole: 'manager',
      newsroomPermissions: [...editor.newsroomPermissions!, 'newsroom.posts.read-all', 'newsroom.posts.edit-direct'] };
    currentPost.sourceLanguage = 'ar';
    currentPost.translation = { language: 'en', status: 'current', title: 'Generated station news', summary: 'Generated summary.', body: 'The generated station report.', author: 'Generated byline' };
    currentPost.state = role === 'writer' ? 'draft' : 'review';
    currentPost.newsroom = newsroom({ availableActions: ['update'] });
    const source = { title: currentPost.title, summary: currentPost.summary, body: currentPost.body, author: currentPost.author };
    const view = await open(PublishingCenter, { session, locale });
    await view.get('.publishing-post-list button').trigger('click'); await flushPromises();
    expect(view.get('#publishing-edit-translation').text()).toBe(locale === 'ar' ? 'الإنجليزية · الترجمة' : 'English · Translation');
    await view.get('#publishing-edit-translation').trigger('click');
    expect(view.get('#publishing-translation-heading').text()).toBe(locale === 'ar' ? 'الترجمة الإنجليزية' : 'English translation');
    expect(view.get('#publishing-translation-title').attributes('dir')).toBe('ltr');
    expect(view.get('#publishing-translation-title').attributes('lang')).toBe('en');
    const correction = { language: 'en', title: 'Reviewed English headline', summary: 'The reviewed summary.',
      body: '**Reviewed** English report.\n\n[Source](https://example.com/report)', author: 'Reviewed English byline' };
    for (const field of ['title', 'summary', 'body', 'author'] as const) {
      expect(view.get(`#publishing-translation-${field}`).element.matches(':disabled')).toBe(false);
      await view.get(`#publishing-translation-${field}`).setValue(correction[field]);
    }
    await view.get('.publishing-form').trigger('submit'); await flushPromises();
    expect(writes()).toHaveLength(1);
    const [path, options] = writes()[0];
    expect(path).toBe('/api/admin/publishing/posts/post-1'); expect(options.method).toBe('PUT');
    expect(JSON.parse(String(options.body))).toMatchObject({ ...source, revision: 4, translation: correction });
    expect(JSON.parse(String(options.body)).translation).toEqual(correction);
    expect(options.headers['X-CSRF-Token']).toBe(session.csrfToken);
    expect(view.get('.publishing-editor-heading .publishing-state').text()).toBe(locale === 'ar' ? 'مسودة' : 'Draft');
    expect(view.text()).toContain(locale === 'ar' ? 'تم حفظ الترجمة.' : 'Translation saved.');
    expect(currentPost.translation).toEqual({ ...correction, status: 'current' });
    expect(currentPost).toMatchObject(source);
    await view.get('#publishing-edit-original').trigger('click');
    expect(view.get('#publishing-title').element).toHaveProperty('value', source.title);
    expect(view.get('#publishing-body').element).toHaveProperty('value', source.body);
  });
  it.each(['draft', 'scheduled'] as const)('keeps translated fields read-only when a %s article has no update action', async state => {
    session = { ...editor, email: member.email, newsroomRole: 'manager',
      newsroomPermissions: [...editor.newsroomPermissions!, 'newsroom.posts.read-all', 'newsroom.posts.edit-direct'] };
    currentPost.sourceLanguage = 'ar'; currentPost.state = state;
    currentPost.translation = { language: 'en', status: 'current', title: 'Saved English headline', summary: 'Saved summary.', body: 'The saved English report.', author: 'Saved byline' };
    currentPost.newsroom = newsroom({ availableActions: state === 'scheduled' ? ['translate'] : [] });
    const original = structuredClone(currentPost.translation);
    const view = await open(PublishingCenter, { session });
    await view.get('.publishing-post-list button').trigger('click'); await flushPromises();
    await view.get('#publishing-edit-translation').trigger('click');
    for (const field of ['title', 'summary', 'body', 'author']) {
      expect(view.get(`#publishing-translation-${field}`).element.matches(':disabled')).toBe(true);
    }
    await view.get('.publishing-form').trigger('submit'); await flushPromises();
    expect(writes()).toHaveLength(0); expect(currentPost.translation).toEqual(original);
  });
  it('shows category policy and exposes only server-authorized actions for an editor', async () => {
    session = { ...editor }; const view = await open(PublishingCenter, { session: editor });
    await view.get('.publishing-post-list button').trigger('click'); await flushPromises();
    expect(view.get('#newsroom-post-category').element).toHaveProperty('value', 'breaking-news');
    expect(view.text()).toContain('This category always requires owner approval.');
    expect(view.findAll('button').some(item => item.text() === 'Approve saved version')).toBe(false);
    expect(view.findAll('button').some(item => item.text() === 'Owner approve and publish')).toBe(false);
    await button(view, 'Approve this edit').trigger('click'); await flushPromises();
    expect(writes()[0][0]).toBe('/api/admin/publishing/posts/post-1/approve-edit'); expect(JSON.parse(String(writes()[0][1].body))).toEqual({ revision: 4 });
  });
  it('localizes controls without translating an article title that matches interface copy', async () => {
    currentPost.title = 'Draft'; currentPost.author = 'Author';
    const view = await open(PublishingCenter, { session: owner, locale: 'ar' });
    await view.get('.publishing-post-list button').trigger('click'); await flushPromises();
    expect(view.get('.publishing-heading h1').text()).toBe('غرفة الأخبار');
    expect(view.get('label[for="publishing-title"]').text()).toContain('العنوان');
    expect(view.get('.publishing-preview-card h4').text()).toBe('Draft');
    expect(view.get('#publishing-author').element).toHaveProperty('value', 'Author');
  });
  it.each(['ar', 'en'] as const)('shows readable history labels in %s and leaves feedback untouched', async locale => {
    currentPost.newsroom!.history = [{ id: 'event-1', revision: 4, actor: owner.email, action: 'article_edited', feedback: 'Keep this Title unchanged.', summary: ['title', 'imageUrl', 'future_field'], at: '2026-12-24T10:00:00Z' }];
    const view = await open(PublishingCenter, { session: owner, locale });
    await view.get('.publishing-post-list button').trigger('click'); await flushPromises();
    const history = view.get('.newsroom-history');
    expect(history.text()).toContain(locale === 'ar' ? 'تم تحديث الخبر' : 'Article updated');
    expect(history.text()).toContain(locale === 'ar' ? 'الصورة' : 'Image');
    expect(history.text()).not.toContain('article_edited'); expect(history.text()).not.toContain('imageUrl');
    expect(history.text()).toContain('future_field'); expect(history.text()).toContain('Keep this Title unchanged.');
  });
  it('formats saved dates and the publication calendar in Arabic', async () => {
    currentPost.state = 'scheduled'; currentPost.scheduledAt = new Date(Date.now() + 86400000).toISOString();
    currentPost.deliveries = [{ id: 'delivery-1', channel: 'website', status: 'queued', attempts: 0, externalId: null, publicUrl: null, error: null, containerId: null }];
    const view = await open(PublishingCenter, { session: owner, locale: 'ar' });
    const expected = new Intl.DateTimeFormat('ar-SY', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Damascus' }).format(new Date(currentPost.updatedAt));
    const expectedDay = new Intl.DateTimeFormat('ar-SY', { month: 'short', day: 'numeric', timeZone: 'Asia/Damascus' }).format(new Date(currentPost.scheduledAt));
    expect(view.get('.publishing-post-list time').text()).toBe(expected); expect(view.get('.publishing-calendar time').text()).toBe(expectedDay);
  });
  it('allows reopening cancelled content without requiring revision feedback', async () => {
    currentPost.state = 'cancelled'; currentPost.newsroom = newsroom({ availableActions: ['return', 'delete'] });
    const view = await open(PublishingCenter, { session: owner }); await view.get('.publishing-post-list button').trigger('click'); await flushPromises();
    expect(button(view, 'Return to draft').attributes('disabled')).toBeUndefined();
    await button(view, 'Return to draft').trigger('click'); await flushPromises();
    expect(writes()[0][0]).toBe('/api/admin/publishing/posts/post-1/return'); expect(JSON.parse(String(writes()[0][1].body))).toEqual({ revision: 4 });
  });
  it('requires feedback before sending a revision request and preserves the saved revision', async () => {
    session = { ...owner }; currentPost.state = 'review'; currentPost.newsroom = newsroom({ availableActions: ['return', 'request-edit', 'approve'] });
    const view = await open(PublishingCenter, { session: owner }); await view.get('.publishing-post-list button').trigger('click'); await flushPromises();
    expect(button(view, 'Request author’s edit approval').attributes('disabled')).toBeDefined();
    expect(view.get('#newsroom-review-feedback').attributes('maxlength')).toBe('2000');
    await view.get('#newsroom-review-feedback').setValue('Please confirm the source.');
    await button(view, 'Return to draft').trigger('click'); await flushPromises();
    expect(writes()[0][0]).toBe('/api/admin/publishing/posts/post-1/return'); expect(JSON.parse(String(writes()[0][1].body))).toEqual({ revision: 4, feedback: 'Please confirm the source.' });
  });
  it('provides explicit owner approval while keeping normal scheduling locked', async () => {
    currentPost.state = 'approved'; currentPost.newsroom = newsroom({ ownerApprovalPending: true, availableActions: ['owner-approve'] });
    const view = await open(PublishingCenter, { session: owner }); await view.get('.publishing-post-list button').trigger('click'); await flushPromises();
    expect(view.text()).toContain('Awaiting owner approval');
    expect(button(view, 'Publish now').attributes('disabled')).toBeDefined();
    await button(view, 'Owner approve and publish').trigger('click'); await flushPromises();
    expect(writes()[0][0]).toBe('/api/admin/publishing/posts/post-1/owner-approve'); expect(JSON.parse(String(writes()[0][1].body))).toEqual({ revision: 4 });
  });
  it.each(['en', 'ar'] as const)('identifies owner approval as the blocker for a scheduled article in %s without publishing it', async locale => {
    currentPost.state = 'scheduled'; currentPost.scheduledAt = new Date(Date.now() + 86400000).toISOString();
    currentPost.newsroom = newsroom({ ownerApprovalPending: true, availableActions: ['owner-approve'] });
    currentPost.deliveries = [{ id: 'delivery-1', channel: 'website', status: 'queued', attempts: 0, externalId: null, publicUrl: null, error: null, containerId: null }];
    const view = await open(PublishingCenter, { session: owner, locale });
    await view.get('.publishing-post-list button').trigger('click'); await flushPromises();
    const summary = view.get('.publishing-publication-status');
    expect(summary.classes()).toContain('is-pending-approval');
    expect(summary.get('h3').text()).toBe(locale === 'ar' ? 'بانتظار موافقة المالك' : 'Awaiting owner approval');
    expect(summary.text()).toContain(locale === 'ar' ? 'لا تزال موافقة المالك مطلوبة قبل بدء النشر.' : 'Owner approval is still required before publication can begin.');
    expect(summary.text()).toContain(locale === 'ar' ? 'السويداء' : 'As-Suwayda');
    expect(summary.text()).not.toContain('Approval complete');
    expect(summary.text()).not.toContain('اكتملت الموافقة');
    expect(view.get('.publishing-deliveries li').text()).toContain(locale === 'ar' ? 'لا تزال موافقة المالك مطلوبة' : 'Owner approval is still required');
    expect(view.get('.publishing-readonly').text()).not.toContain('Published content must be unpublished');
    expect(writes()).toHaveLength(0);
  });
});

describe('Reviewer identities', () => {
  it('shows one platform owner and trusts server-eligible custom reviewer labels and identities', async () => {
    const fallback = fixtures.request.getMockImplementation()!;
    fixtures.request.mockImplementation((path: string, options?: RequestInit) => path.startsWith('/api/admin/newsroom/reviewers?') ? Promise.resolve({ reviewers: [
      { email: owner.email, role: 'owner' }, { email: owner.email.toUpperCase(), role: 'manager', displayName: 'Duplicate owner' },
      { email: 'sarah@example.com', role: 'manager', roleNameEn: 'Manager', roleNameAr: 'مدير', displayName: 'سارة حسن' },
      { email: 'admin@example.com', role: 'weekend-reviewer', roleNameEn: 'Weekend Publisher', roleNameAr: 'ناشر المناوبة', displayName: 'Rayan Admin' },
      { email: 'fallback@example.com', role: 'manager', displayName: '' },
      { email: 'editor@example.com', role: 'custom-reviewer', roleNameEn: 'Custom reviewer', displayName: 'Editor' },
    ] }) : fallback(path, options));
    const view = await open(PublishingCenter, { session: editor });
    await view.get('.publishing-post-list button').trigger('click'); await flushPromises();
    expect(view.findAll('#newsroom-post-reviewer option').map(value => value.text())).toEqual(['Platform owner', 'Manager — سارة حسن', 'Weekend Publisher — Rayan Admin', 'manager — fallback@example.com', 'Custom reviewer — Editor']);
    expect(view.get<HTMLSelectElement>('#newsroom-post-reviewer').element.selectedOptions[0].text).toBe('Platform owner');
    expect(writes()).toHaveLength(0);
  });
  it('loads and saves the optional staff name while preserving the assigned role', async () => {
    const view = await open(NewsroomUsers, { session: owner });
    await button(view, 'Edit').trigger('click');
    await view.get('#newsroom-member-name').setValue('  Rayan Admin  ');
    await view.get('form').trigger('submit'); await flushPromises();
    expect(JSON.parse(String(writes()[0][1].body))).toMatchObject({ email: member.email, displayName: 'Rayan Admin', role: 'manager', revision: 3 });
  });
});

describe('Capability-driven roles and scoped management', () => {
  const managerSession = (): AdminSession => ({ email: 'desk-chief@example.com', csrfToken: 'manager-token', newsroomRole: 'desk-chief', newsroomRoleProfile: 'manager', newsroomPermissions: ['newsroom.access', 'newsroom.categories.read', 'newsroom.categories.manage', 'newsroom.members.assign-writers', 'newsroom.settings.read'], newsroomCategories: ['breaking-news'], cmsAccess: false });
  it('lets a custom management role change only an eligible Writer’s categories', async () => {
    session = managerSession();
    const fallback = fixtures.request.getMockImplementation()!;
    fixtures.request.mockImplementation((path: string, options?: RequestInit) => path === '/api/admin/newsroom/writer-categories' && !options?.method ? Promise.resolve({ members: [{ ...member, email: 'writer@example.com', role: 'writer', roleNameEn: 'Writer', roleProfile: 'writer' }], categories: [categories[1]], categoryIds: ['breaking-news'] }) : fallback(path, options));
    const view = await open(NewsroomUsers, { session });
    expect(view.get('h1').text()).toBe('Writer category access');
    expect(view.find('form').exists()).toBe(false); await button(view, 'Edit').trigger('click');
    expect(view.find('#newsroom-member-role').exists()).toBe(false); expect(view.find('#newsroom-member-name').exists()).toBe(false); expect(view.find('#newsroom-publish-articles').exists()).toBe(false);
    expect(view.findAll('button').some(value => ['Revoke', 'Delete user'].includes(value.text()))).toBe(false);
    expect(view.find('input[value="general"]').exists()).toBe(false);
    await view.get('form').trigger('submit'); await flushPromises();
    expect(writes()).toHaveLength(1); expect(writes()[0][0]).toBe('/api/admin/newsroom/writer-categories');
    expect(JSON.parse(String(writes()[0][1].body))).toEqual({ email: 'writer@example.com', categoryIds: ['breaking-news'], revision: 3 });
    expect(writes()[0][1].headers['X-CSRF-Token']).toBe('manager-token');
    expect(fixtures.request.mock.calls.some(([path]) => path === '/api/admin/newsroom/members' || path === '/api/admin/newsroom/roles')).toBe(false);
  });
  it('allows category policy edits through the capability and hides Owner email metrics', async () => {
    session = managerSession(); const view = await open(NewsroomSettings, { session });
    expect(view.find('form').exists()).toBe(true); expect(view.text()).not.toContain('Email notifications');
    await categoryButton(view, 'Breaking News', 'Edit').trigger('click'); await view.get('#newsroom-category-en').setValue('Desk updates');
    await view.get('form').trigger('submit'); await flushPromises();
    expect(JSON.parse(String(writes()[0][1].body))).toMatchObject({ id: 'breaking-news', nameEn: 'Desk updates', revision: 2 });
  });
  it('does not grant management access from the Manager label alone', async () => {
    session = { ...managerSession(), newsroomRole: 'manager', newsroomPermissions: ['newsroom.access'] };
    const view = await open(NewsroomUsers, { session });
    expect(view.find('form').exists()).toBe(false); expect(fixtures.request).not.toHaveBeenCalled();
  });
  it('routes a custom announcement-only role to Announcements without article or Owner navigation', async () => {
    session = { email: 'live@example.com', csrfToken: 'live-token', newsroomRole: 'live-desk', newsroomPermissions: ['newsroom.access', 'newsroom.announcements.read', 'newsroom.announcements.live'], newsroomCanPublishAnnouncements: true, cmsAccess: false };
    const view = mount(App, { global: { stubs: { NewsroomAnnouncements: { template: '<div data-live-module />' } } } }); wrappers.push(view); await flushPromises();
    expect(window.location.hash).toBe('#/newsroom/announcements'); expect(view.find('[data-live-module]').exists()).toBe(true);
    expect(view.find('nav a[href="#/publishing"]').exists()).toBe(false); expect(view.find('nav a[href="#/newsroom/settings"]').exists()).toBe(false); expect(view.find('nav a[href="#/newsroom/roles"]').exists()).toBe(false);
  });
  it('preserves same-role account publishing flags and applies defaults only after an explicit role change', async () => {
    const fallback = fixtures.request.getMockImplementation()!;
    fixtures.request.mockImplementation((path: string, options?: RequestInit) => path === '/api/admin/newsroom/members' && !options?.method ? Promise.resolve({ members: [{ ...member, canPublish: false, canPublishAnnouncements: false, canPublishBreakingNews: false }] }) : fallback(path, options));
    const view = await open(NewsroomUsers, { session: owner }); await button(view, 'Edit').trigger('click');
    await view.get('#newsroom-member-name').setValue('Updated name'); await view.get('form').trigger('submit'); await flushPromises();
    expect(JSON.parse(String(writes()[0][1].body))).toMatchObject({ role: 'manager', canPublish: false, canPublishAnnouncements: false, canPublishBreakingNews: false });
    await view.get('#newsroom-member-role').setValue('publisher');
    expect(view.get<HTMLInputElement>('#newsroom-publish-articles').element.checked).toBe(true); expect(view.get<HTMLInputElement>('#newsroom-publish-announcements').element.checked).toBe(false); expect(view.get<HTMLInputElement>('#newsroom-publish-breaking').element.checked).toBe(false);
  });
  it('honors server update actions for direct edits of a reviewed article and explains author notification', async () => {
    session = { ...editor, email: 'publisher@example.com', newsroomRole: 'weekend-publisher', newsroomPermissions: [...editor.newsroomPermissions!, 'newsroom.posts.read-all', 'newsroom.posts.edit-direct'] };
    currentPost.state = 'review'; currentPost.newsroom = newsroom({ availableActions: ['update', 'return'] });
    const fallback = fixtures.request.getMockImplementation()!;
    fixtures.request.mockImplementation((path: string, options?: RequestInit) => {
      if (path === '/api/admin/publishing/posts/post-1' && options?.method === 'PUT') { Object.assign(currentPost, JSON.parse(String(options.body)), { state: 'draft', revision: 5 }); return Promise.resolve(structuredClone(currentPost)); }
      return fallback(path, options);
    });
    const view = await open(PublishingCenter, { session }); await view.get('.publishing-post-list button').trigger('click'); await flushPromises();
    expect(view.get('#publishing-body').element.matches(':disabled')).toBe(false); expect(view.get('.newsroom-direct-edit-notice').text()).toContain('notifies the author');
    await view.get('#publishing-title').setValue('Reviewed source corrected'); await view.get('form').trigger('submit'); await flushPromises();
    expect(writes()[0][0]).toBe('/api/admin/publishing/posts/post-1'); expect(JSON.parse(String(writes()[0][1].body))).toMatchObject({ title: 'Reviewed source corrected', revision: 4 });
    expect(view.get('.publishing-editor-heading .publishing-state').text()).toBe('Draft');
  });
  it('fails closed for missing article actions and filters categories to session scope', async () => {
    session = { ...editor }; currentPost.newsroom = undefined;
    const view = await open(PublishingCenter, { session }); await view.get('.publishing-post-list button').trigger('click'); await flushPromises();
    expect(view.get('#publishing-body').element.matches(':disabled')).toBe(true); expect(view.findAll('button').some(value => value.text() === 'Submit for review')).toBe(false);
    expect(view.findAll('#newsroom-post-category option').map(value => value.attributes('value'))).toEqual(['breaking-news']);
  });
  it('keeps a historical category selected when it is no longer in the allowed active catalog', async () => {
    session = { ...editor }; currentPost.newsroom = newsroom({ categoryId: 'archived-desk', availableActions: ['update'] });
    const view = await open(PublishingCenter, { session }); await view.get('.publishing-post-list button').trigger('click'); await flushPromises();
    expect(view.get('#newsroom-post-category').element).toHaveProperty('value', 'archived-desk'); expect(view.get('option[value="archived-desk"]').text()).toContain('Historical category'); expect(writes()).toHaveLength(0);
  });
});
