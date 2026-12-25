import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import App from '../src/App.vue';
import NewsroomAnnouncements from '../src/NewsroomAnnouncements.vue';
import { ApiError } from '../src/api';
import type { AdminSession } from '../src/types';
import type { NewsroomAnnouncement, NewsroomSettings } from '../src/newsroom';
import { detectArticleLanguage } from '../../shared/article-language.mjs';

const fixture = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('../src/api', async () => ({ ...await vi.importActual<typeof import('../src/api')>('../src/api'), request: fixture.request }));
const owner: AdminSession = { email: 'rayanfm90.2@gmail.com', csrfToken: 'owner-csrf', newsroomRole: 'owner', newsroomPermissions: ['newsroom.access'], newsroomCanPublish: true, platformOwner: true, cmsAccess: true };
const admin: AdminSession = { email: 'admin@example.com', csrfToken: 'admin-csrf', newsroomRole: 'admin', newsroomPermissions: ['newsroom.access'], newsroomCanPublishAnnouncements: false, cmsAccess: false };
const editor: AdminSession = { email: 'editor@example.com', csrfToken: 'editor-csrf', newsroomRole: 'editor', newsroomPermissions: ['newsroom.access'], cmsAccess: false };
const stamp = '2026-12-25T08:00:00Z';
const makeAnnouncement = (overrides: Partial<NewsroomAnnouncement> = {}): NewsroomAnnouncement => ({ id: 'announcement-1', name: 'Special broadcast', sourceText: 'Special broadcast today', sourceLanguage: 'en', translationStatus: 'current', isLive: false, authorEmail: admin.email, announcementAr: 'بث خاص اليوم', announcementEn: 'Special broadcast today', announcementEnabled: true, liveNow: false, state: 'draft', revision: 3, liveRevision: 2, feedback: '', createdAt: stamp, updatedAt: stamp, submittedAt: null, publishedAt: null, publishedBy: null, ...overrides });
let session: AdminSession;
let items: NewsroomAnnouncement[];
let live: NewsroomSettings;
let mayPublish: boolean;
const wrappers: VueWrapper[] = [];
const writes = () => fixture.request.mock.calls.filter(([, options]) => options?.method);
const button = (view: VueWrapper, text: string) => { const value = view.findAll('button').find(item => item.text() === text); if (!value) throw Error(`Missing button ${text}`); return value; };
async function open(props = {}) { const view = mount(NewsroomAnnouncements, { props: { session, ...props } }); wrappers.push(view); await flushPromises(); return view; }
async function select(view: VueWrapper) { await view.get('.announcement-list-item').trigger('click'); await flushPromises(); }
beforeEach(() => {
  session = { ...admin }; items = [makeAnnouncement()]; live = { announcementAr: 'الإعلان الحالي', announcementEn: 'Current banner', announcementEnabled: true, liveNow: false, revision: 6 }; mayPublish = false;
  window.history.replaceState(null, '', '/'); window.localStorage.removeItem('rayan-newsroom-language'); vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  fixture.request.mockReset().mockImplementation(async (path: string, options?: RequestInit) => {
    if (path === '/api/admin/session') return structuredClone(session);
    if (path === '/api/admin/newsroom/settings') return structuredClone(live);
    if (path === '/api/admin/newsroom/categories') return { categories: [] };
    if (path === '/api/admin/newsroom/announcements' && !options?.method) return { announcements: structuredClone(items), live: structuredClone(live), canPublish: mayPublish };
    const body = JSON.parse(String(options?.body || '{}'));
    if (path === '/api/admin/newsroom/announcements' && options?.method === 'POST') { const language = detectArticleLanguage(body.text); const item = makeAnnouncement({ ...body, sourceText: body.text, sourceLanguage: language, translationStatus: body.text ? 'current' : 'empty', announcementAr: language === 'ar' ? body.text : body.text ? 'ترجمة الإعلان للعربية' : '', announcementEn: language === 'en' ? body.text : body.text ? 'English announcement translation' : '', revision: 1 }); items.unshift(item); return { announcement: structuredClone(item) }; }
    if (path.endsWith('/announcement-1') && options?.method === 'PUT') { const language = detectArticleLanguage(body.text); Object.assign(items[0], body, { sourceText: body.text, sourceLanguage: language, translationStatus: body.text ? 'current' : 'empty', announcementAr: language === 'ar' ? body.text : body.text ? 'ترجمة الإعلان للعربية' : '', announcementEn: language === 'en' ? body.text : body.text ? 'English announcement translation' : '', revision: items[0].revision + 1 }); return { announcement: structuredClone(items[0]) }; }
    if (path.endsWith('/submit')) { Object.assign(items[0], { state: 'in_review', revision: items[0].revision + 1 }); return { announcement: structuredClone(items[0]) }; }
    if (path.endsWith('/return')) { Object.assign(items[0], { state: 'changes_requested', feedback: body.feedback, revision: items[0].revision + 1 }); return { announcement: structuredClone(items[0]) }; }
    if (path.endsWith('/unpublish')) { Object.assign(items[0], { state: 'unpublished', isLive: false, revision: items[0].revision + 1 }); live = { ...live, announcementAr: '', announcementEn: '', announcementEnabled: false, liveNow: false, revision: live.revision + 1 }; return { announcement: structuredClone(items[0]), live: structuredClone(live) }; }
    if (options?.method === 'DELETE') { const id = items[0].id; items.shift(); return { deleted: true, id }; }
    if (path.endsWith('/publish')) { Object.assign(items[0], { state: 'published', isLive: true, revision: items[0].revision + 1 }); live = { ...live, announcementAr: items[0].announcementAr, announcementEn: items[0].announcementEn, revision: live.revision + 1 }; return { announcement: structuredClone(items[0]), live: structuredClone(live) }; }
    throw Error(`Unexpected request ${path}`);
  });
});
afterEach(() => { wrappers.splice(0).forEach(view => view.unmount()); vi.restoreAllMocks(); window.history.replaceState(null, '', '/'); });

describe('Announcements workspace', () => {
  it('saves an incomplete draft without changing or publishing the live banner', async () => {
    const view = await open(); await view.get('#announcement-name').setValue('Morning bulletin'); await view.get('#announcement-text').setValue('مسودة غير مكتملة');
    await view.get('form').trigger('submit'); await flushPromises();
    expect(writes()).toHaveLength(1); expect(writes()[0][0]).toBe('/api/admin/newsroom/announcements');
    expect(JSON.parse(String(writes()[0][1].body))).toEqual({ name: 'Morning bulletin', text: 'مسودة غير مكتملة', announcementEnabled: true, liveNow: false, liveRevision: 6 });
    expect(writes()[0][1].headers['X-CSRF-Token']).toBe('admin-csrf'); expect(view.get('.announcement-live').text()).toContain('Current banner');
    expect(view.get('[role="status"]').text()).toContain('public banner has not changed');
  });
  it('lets an admin send a saved draft to the owner without direct publishing rights', async () => {
    const view = await open(); await select(view);
    expect(view.findAll('button').some(value => value.text() === 'Publish now')).toBe(false);
    await button(view, 'Send to owner').trigger('click'); await flushPromises();
    expect(writes()[0][0]).toBe('/api/admin/newsroom/announcements/announcement-1/submit');
    expect(JSON.parse(String(writes()[0][1].body))).toEqual({ revision: 3 });
    expect(view.get('form fieldset').attributes('disabled')).toBeDefined(); expect(view.text()).toContain('Sent to the owner for review.');
  });
  it('allows a separately authorized admin to publish and still send a draft to the owner', async () => {
    session.newsroomCanPublishAnnouncements = true; mayPublish = true; const view = await open(); await select(view);
    expect(button(view, 'Send to owner').exists()).toBe(true); await button(view, 'Publish now').trigger('click'); await flushPromises();
    expect(writes()[0][0]).toBe('/api/admin/newsroom/announcements/announcement-1/publish');
    expect(JSON.parse(String(writes()[0][1].body))).toEqual({ revision: 3, liveRevision: 6 });
    expect(view.get('.announcement-live').text()).toContain('Special broadcast today');
  });
  it('honors the current server permission even if an old session claimed direct access', async () => {
    session.newsroomCanPublishAnnouncements = true; mayPublish = false; const view = await open(); await select(view);
    expect(view.findAll('button').some(value => value.text() === 'Publish now')).toBe(false);
    expect(writes()).toHaveLength(0);
  });
  it('gives the owner a review action and binds publication to the currently displayed live revision', async () => {
    session = { ...owner }; mayPublish = true; items[0].state = 'in_review'; const view = await open(); await select(view);
    expect(view.get('form fieldset').attributes('disabled')).toBeDefined();
    expect(view.text()).toContain('Awaiting your review: 1');
    await button(view, 'Approve and publish').trigger('click'); await flushPromises();
    expect(JSON.parse(String(writes()[0][1].body))).toEqual({ revision: 3, liveRevision: 6 });
  });
  it('does not let an owner publish another admin’s unsubmitted draft', async () => {
    session = { ...owner }; mayPublish = true; const view = await open(); await select(view);
    expect(view.findAll('button').some(value => ['Publish now', 'Approve and publish'].includes(value.text()))).toBe(false);
    expect(view.get('form fieldset').attributes('disabled')).toBeDefined(); expect(writes()).toHaveLength(0);
  });
  it('requires a current saved translation before submitting a visible announcement', async () => {
    Object.assign(items[0], { sourceText: 'إعلان محفوظ', sourceLanguage: 'ar', announcementEn: '', translationStatus: 'failed' }); const view = await open(); await select(view);
    expect(button(view, 'Send to owner').attributes('disabled')).toBeDefined();
    expect(view.text()).toContain('Your original is saved.'); expect(writes()).toHaveLength(0);
  });
  it('requires owner feedback before returning a request and preserves it for the author', async () => {
    session = { ...owner }; mayPublish = true; items[0].state = 'in_review'; const view = await open(); await select(view);
    await button(view, 'Request changes').trigger('click'); expect(writes()).toHaveLength(0);
    await view.get('#announcement-feedback').setValue('Please clarify the time.'); await button(view, 'Request changes').trigger('click'); await flushPromises();
    expect(writes()[0][0]).toContain('/return'); expect(JSON.parse(String(writes()[0][1].body))).toEqual({ revision: 3, feedback: 'Please clarify the time.' });
    expect(view.get('.announcement-feedback').text()).toBe('Please clarify the time.');
  });
  it('keeps unsaved work across refresh and prevents opening a different draft', async () => {
    const view = await open(); await view.get('#announcement-text').setValue('Keep my unsaved announcement');
    await button(view, 'Reload').trigger('click'); await flushPromises();
    expect(view.get<HTMLTextAreaElement>('#announcement-text').element.value).toBe('Keep my unsaved announcement');
    await select(view); expect(view.get('[role="alert"]').text()).toContain('Save or discard');
    const event = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(event); expect(event.defaultPrevented).toBe(true);
    expect(writes()).toHaveLength(0);
  });
  it('preserves a draft after a revision conflict and never retries or claims publication', async () => {
    session.newsroomCanPublishAnnouncements = true; mayPublish = true; const view = await open(); await select(view);
    const original = fixture.request.getMockImplementation()!;
    fixture.request.mockImplementation((path: string, options?: RequestInit) => options?.method ? Promise.reject(new ApiError(409, 'revision_conflict')) : original(path, options));
    await button(view, 'Publish now').trigger('click'); await flushPromises();
    expect(writes()).toHaveLength(1); expect(view.get('[role="alert"]').text()).toContain('record changed');
    expect(view.get<HTMLTextAreaElement>('#announcement-text').element.value).toBe('Special broadcast today'); expect(view.get('.announcement-live').text()).toContain('Current banner');
  });
  it('does not request announcement records for an editor', async () => {
    session = { ...editor }; const view = await open({ locale: 'ar' });
    expect(view.attributes('dir')).toBe('rtl'); expect(view.text()).toContain('متاحة لمالك المنصة'); expect(fixture.request).not.toHaveBeenCalled();
  });
  it('separates Announcements navigation and preserves its draft while switching to Settings', async () => {
    session = { ...admin }; window.history.replaceState(null, '', '/#/newsroom/announcements');
    const view = mount(App); wrappers.push(view); await flushPromises();
    expect(view.get('a[href="#/newsroom/announcements"]').attributes('aria-current')).toBe('page');
    await view.get('#announcement-text').setValue('Draft across tabs'); await view.get('a[href="#/newsroom/settings"]').trigger('click'); await flushPromises();
    expect(view.find('#announcement-text').exists()).toBe(false);
    await view.get('a[href="#/newsroom/announcements"]').trigger('click'); await flushPromises();
    expect(view.get<HTMLTextAreaElement>('#announcement-text').element.value).toBe('Draft across tabs'); expect(writes()).toHaveLength(0);
  });
});

describe('Announcement lifecycle and source language', () => {
  it('hides Send to owner from the owner while retaining draft and publish actions', async () => {
    session = { ...owner }; mayPublish = true; items[0].authorEmail = owner.email;
    const view = await open(); await select(view);
    expect(view.findAll('button').some(value => value.text() === 'Send to owner')).toBe(false);
    expect(button(view, 'Save draft').exists()).toBe(true); expect(button(view, 'Publish now').exists()).toBe(true);
  });
  it('detects Arabic before save and displays both saved language versions', async () => {
    const view = await open(); await view.get('#announcement-name').setValue('Evening show'); await view.get('#announcement-text').setValue('برنامج إذاعي خاص الليلة');
    expect(view.text()).toContain('Detected writing language: Arabic'); expect(writes()).toHaveLength(0);
    await view.get('form').trigger('submit'); await flushPromises();
    expect(view.text()).toContain('English announcement translation'); expect(view.text()).toContain('Both language versions are ready');
  });
  it('unpublishes only after confirmation and permits editing the saved unpublished original', async () => {
    session.newsroomCanPublishAnnouncements = true; mayPublish = true; Object.assign(items[0], { state: 'published', isLive: true });
    const view = await open(); await select(view);
    expect(button(view, 'Delete announcement').attributes('disabled')).toBeDefined();
    await button(view, 'Unpublish').trigger('click'); expect(writes()).toHaveLength(0);
    await button(view, 'Confirm unpublish').trigger('click'); await flushPromises();
    expect(JSON.parse(String(writes()[0][1].body))).toEqual({ revision: 3, liveRevision: 6 });
    expect(view.get('form fieldset').attributes('disabled')).toBeUndefined();
    expect(button(view, 'Publish now').exists()).toBe(true);
  });
  it('allows confirmed deletion of historical announcements without offering Unpublish', async () => {
    Object.assign(items[0], { state: 'published', isLive: false }); const view = await open(); await select(view);
    expect(view.findAll('button').some(value => value.text() === 'Unpublish')).toBe(false);
    await button(view, 'Delete announcement').trigger('click'); expect(writes()).toHaveLength(0);
    await button(view, 'Confirm delete').trigger('click'); await flushPromises();
    expect(writes()[0][1].method).toBe('DELETE'); expect(JSON.parse(String(writes()[0][1].body))).toEqual({ revision: 3 });
    expect(view.find('.announcement-list-item').exists()).toBe(false);
  });
});
