import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import App from '../src/App.vue';
import NewsroomUsers from '../src/NewsroomUsers.vue';
import NewsroomSettings from '../src/NewsroomSettings.vue';
import PublishingCenter from '../src/PublishingCenter.vue';
import { ApiError } from '../src/api';
import { announcementAccess, announcementPublish, newsroomAccess, newsroomOwner, platformOwner, type NewsroomMember, type NewsroomRole } from '../src/newsroom';
import { publishingSession, type PublishingPost } from '../src/publishing';
import type { AdminSession } from '../src/types';

const fixtures = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('../src/api', async () => ({ ...await vi.importActual<typeof import('../src/api')>('../src/api'), request: fixtures.request }));
const owner: AdminSession = { email: 'rayanfm90.2@gmail.com', csrfToken: 'csrf', platformOwner: true, cmsAccess: true, newsroomRole: 'owner', newsroomAccess: true, newsroomPermissions: ['newsroom.access', 'newsroom.members.manage', 'newsroom.settings.manage'], newsroomCategories: null, newsroomCanPublish: true };
const editor: AdminSession = { email: 'editor@example.com', csrfToken: 'csrf-editor', cmsAccess: false, platformOwner: false, newsroomRole: 'editor', newsroomAccess: true, newsroomPermissions: ['newsroom.access', 'newsroom.settings.read'], newsroomCategories: ['breaking-news'], newsroomCanPublish: false };
const categories = [{ id: 'general', nameAr: 'عام', nameEn: 'General', ownerApproval: false, active: true, revision: 1 }, { id: 'breaking-news', nameAr: 'أخبار عاجلة', nameEn: 'Breaking News', ownerApproval: true, active: true, revision: 2 }];
const member: NewsroomMember = { email: 'admin@example.com', role: 'admin', active: true, categoryIds: ['breaking-news'], canPublish: false, revision: 3 };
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
    if (path === '/api/admin/newsroom/categories' && !options?.method) return { categories: structuredClone(categories) };
    if (path.startsWith('/api/admin/newsroom/reviewers?')) return { reviewers: [{ email: owner.email, role: 'owner', categoryIds: null, canPublish: true }] };
    if (path === '/api/admin/newsroom/members' && !options?.method) return { members: [structuredClone(member)], platformOwner: owner.email };
    if (path === '/api/admin/newsroom/settings' && !options?.method) return { ...defaults, emailReady: true };
    if (path === '/api/admin/publishing/status') return { enabled: true, channels: { website: { configured: true }, facebook: { configured: true }, instagram: { configured: true } } };
    if (path === '/api/admin/publishing/posts' && !options?.method) return { posts: [structuredClone(currentPost)] };
    if (path === '/api/admin/publishing/posts/post-1' && !options?.method) return structuredClone(currentPost);
    if (options?.method === 'DELETE' && path.startsWith('/api/admin/newsroom/categories/')) return { deleted: true, id: decodeURIComponent(path.slice('/api/admin/newsroom/categories/'.length)) };
    if (options?.method && path.startsWith('/api/admin/newsroom/')) return { success: true };
    if (options?.method && path.startsWith('/api/admin/publishing/posts/post-1/')) { currentPost.revision++; return structuredClone(currentPost); }
    throw new Error(`Unexpected request ${path}`);
  });
});
afterEach(() => { wrappers.splice(0).forEach(view => view.unmount()); vi.restoreAllMocks(); window.localStorage.removeItem('rayan-newsroom-language'); window.history.replaceState(null, '', '/'); });

describe('Newsroom access and administration', () => {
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
    expect(view.text()).toContain('Only the platform owner'); expect(fixtures.request).not.toHaveBeenCalled();
  });
  it.each(['ar', 'en'] as const)('offers only the three staff roles in %s', async locale => {
    const view = await open(NewsroomUsers, { session: owner, locale });
    const options = view.findAll('#newsroom-member-role option');
    expect(options.map(option => option.attributes('value'))).toEqual(['admin', 'manager', 'editor']);
    expect(options.map(option => option.text())).toEqual(locale === 'ar' ? ['مسؤول', 'مدير', 'محرّر'] : ['Admin', 'Manager', 'Editor']);
    expect(view.text()).toContain(locale === 'ar' ? 'للمنصة مالك واحد' : 'The platform has one owner.');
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
    expect(view.get('#newsroom-member-role').element).toHaveProperty('value', 'editor');
    expect(view.get('[role="status"]').text()).toContain('legacy role is no longer available');
    await view.get('form').trigger('submit'); await flushPromises();
    expect(JSON.parse(String(writes()[0][1].body))).toMatchObject({ role: 'editor', canPublish: false, canPublishAnnouncements: false, canPublishBreakingNews: false, revision: member.revision });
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
    await view.get('#newsroom-member-email').setValue('new-admin@example.com'); await view.get('#newsroom-member-role').setValue('admin');
    const checkbox = view.findAll('label.newsroom-check').find(item => item.text() === 'All categories')!;
    await checkbox.get('input').setValue(false);
    await view.get('input[value="breaking-news"]').setValue(true);
    const publish = view.findAll('label.newsroom-check').find(item => item.text().includes('Allow direct publishing'))!;
    await publish.get('input').setValue(true);
    await view.get('form').trigger('submit'); await flushPromises();
    const write = writes()[0]; expect(write[0]).toBe('/api/admin/newsroom/members');
    expect(JSON.parse(String(write[1].body))).toEqual({ email: 'new-admin@example.com', displayName: '', role: 'admin', active: true, categoryIds: ['breaking-news'], canPublish: true, canPublishAnnouncements: false, canPublishBreakingNews: false });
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
  it('highlights separate direct-publishing grants and keeps both disabled for a new admin', async () => {
    const view = await open(NewsroomUsers, { session: owner });
    await view.get('#newsroom-member-role').setValue('admin');
    expect(view.get('.newsroom-direct-permissions').text()).toContain('Publish without owner approval');
    expect(view.get('.newsroom-direct-permissions').text()).toContain('Publish Breaking News banners without owner approval');
    expect(view.get('.newsroom-direct-permissions').text()).toContain('Publish Breaking News articles without owner approval');
    expect(view.get<HTMLInputElement>('#newsroom-publish-announcements').element.checked).toBe(false);
    expect(view.get<HTMLInputElement>('#newsroom-publish-breaking').element.checked).toBe(false);
    expect(view.get('#newsroom-publish-breaking').attributes('disabled')).toBeDefined();
    await view.get('#newsroom-member-email').setValue('direct-admin@example.com');
    await view.findAll('label.newsroom-check').find(item => item.text().includes('Allow direct publishing'))!.get('input').setValue(true);
    await view.get('#newsroom-publish-announcements').setValue(true); await view.get('#newsroom-publish-breaking').setValue(true);
    await view.get('form').trigger('submit'); await flushPromises();
    expect(JSON.parse(String(writes()[0][1].body))).toMatchObject({ canPublish: true, canPublishAnnouncements: true, canPublishBreakingNews: true });
  });
  it('clears privileged grants from the payload when an admin is changed to an editor', async () => {
    const view = await open(NewsroomUsers, { session: owner });
    await view.get('#newsroom-member-email').setValue('editor-after-admin@example.com'); await view.get('#newsroom-member-role').setValue('admin');
    await view.get('#newsroom-publish-announcements').setValue(true); await view.get('#newsroom-member-role').setValue('editor');
    await view.get('form').trigger('submit'); await flushPromises();
    expect(JSON.parse(String(writes()[0][1].body))).toMatchObject({ canPublish: false, canPublishAnnouncements: false, canPublishBreakingNews: false });
  });
  it('does not retry a failed membership mutation or claim success after conflict', async () => {
    fixtures.request.mockImplementation(async (path: string, options?: RequestInit) => { if (path === '/api/admin/session') return owner; if (options?.method) throw new ApiError(409, 'revision_conflict'); return path.endsWith('categories') ? { categories } : { members: [member] }; });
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
  it('shows category policy and exposes only server-authorized actions for an editor', async () => {
    session = { ...editor }; const view = await open(PublishingCenter, { session: editor });
    await view.get('.publishing-post-list button').trigger('click'); await flushPromises();
    expect(view.get('#newsroom-post-category').element).toHaveProperty('value', 'breaking-news');
    expect(view.text()).toContain('This category always requires owner approval.');
    expect(view.findAll('button').some(item => item.text() === 'Approve saved version')).toBe(false);
    expect(view.findAll('button').some(item => item.text() === 'Owner approve and publish')).toBe(false);
    await button(view, 'Approve this admin edit').trigger('click'); await flushPromises();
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
    const expected = new Intl.DateTimeFormat('ar-SY', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(currentPost.updatedAt));
    const expectedDay = new Intl.DateTimeFormat('ar-SY', { month: 'short', day: 'numeric' }).format(new Date(currentPost.scheduledAt));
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
});

describe('Reviewer identities', () => {
  it('shows one platform owner and labels eligible managers and admins with saved names or email', async () => {
    const fallback = fixtures.request.getMockImplementation()!;
    fixtures.request.mockImplementation((path: string, options?: RequestInit) => path.startsWith('/api/admin/newsroom/reviewers?') ? Promise.resolve({ reviewers: [
      { email: owner.email, role: 'owner' }, { email: owner.email.toUpperCase(), role: 'admin', displayName: 'Duplicate owner' },
      { email: 'sarah@example.com', role: 'manager', displayName: 'سارة حسن' },
      { email: 'admin@example.com', role: 'admin', displayName: 'Rayan Admin' },
      { email: 'fallback@example.com', role: 'admin', displayName: '' },
      { email: 'editor@example.com', role: 'editor', displayName: 'Editor' },
    ] }) : fallback(path, options));
    const view = await open(PublishingCenter, { session: editor });
    await view.get('.publishing-post-list button').trigger('click'); await flushPromises();
    expect(view.findAll('#newsroom-post-reviewer option').map(value => value.text())).toEqual(['Platform owner', 'Manager — سارة حسن', 'Admin — Rayan Admin', 'Admin — fallback@example.com']);
    expect(view.get<HTMLSelectElement>('#newsroom-post-reviewer').element.selectedOptions[0].text).toBe('Platform owner');
    expect(writes()).toHaveLength(0);
  });
  it('loads and saves the optional staff name while preserving the assigned role', async () => {
    const view = await open(NewsroomUsers, { session: owner });
    await button(view, 'Edit').trigger('click');
    await view.get('#newsroom-member-name').setValue('  Rayan Admin  ');
    await view.get('form').trigger('submit'); await flushPromises();
    expect(JSON.parse(String(writes()[0][1].body))).toMatchObject({ email: member.email, displayName: 'Rayan Admin', role: 'admin', revision: 3 });
  });
});
