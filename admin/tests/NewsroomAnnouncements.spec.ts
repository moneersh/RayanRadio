import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import App from '../src/App.vue';
import NewsroomAnnouncements from '../src/NewsroomAnnouncements.vue';
import { ApiError } from '../src/api';
import type { AdminSession } from '../src/types';
import type { NewsroomAnnouncement, NewsroomSettings } from '../src/newsroom';
import { liveStreamAnnouncementText } from '../../shared/newsroom-announcement.mjs';
import { detectArticleLanguage } from '../../shared/article-language.mjs';

const fixture = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('../src/api', async () => ({ ...await vi.importActual<typeof import('../src/api')>('../src/api'), request: fixture.request }));
const owner: AdminSession = { email: 'rayanfm90.2@gmail.com', csrfToken: 'owner-csrf', newsroomRole: 'owner', newsroomPermissions: ['newsroom.access'], newsroomCanPublish: true, platformOwner: true, cmsAccess: true };
const admin: AdminSession = { email: 'manager@example.com', csrfToken: 'admin-csrf', newsroomRole: 'manager', newsroomPermissions: ['newsroom.access', 'newsroom.announcements.read', 'newsroom.announcements.create', 'newsroom.announcements.publish', 'newsroom.settings.read'], newsroomCanPublishAnnouncements: false, cmsAccess: false };
const editor: AdminSession = { email: 'writer@example.com', csrfToken: 'editor-csrf', newsroomRole: 'writer', newsroomPermissions: ['newsroom.access', 'newsroom.posts.read'], cmsAccess: false };
const stamp = '2026-12-25T08:00:00Z';
const makeAnnouncement = (overrides: Partial<NewsroomAnnouncement> = {}): NewsroomAnnouncement => ({ id: 'announcement-1', kind: 'general', name: 'Special broadcast', sourceText: 'Special broadcast today', sourceLanguage: 'en', translationStatus: 'current', isLive: false, authorEmail: admin.email, announcementAr: 'بث خاص اليوم', announcementEn: 'Special broadcast today', announcementEnabled: true, liveNow: false, state: 'draft', revision: 3, liveRevision: 2, feedback: '', createdAt: stamp, updatedAt: stamp, submittedAt: null, publishedAt: null, publishedBy: null, ...overrides });
let session: AdminSession;
let items: NewsroomAnnouncement[];
let live: NewsroomSettings;
let mayPublish: boolean;
const wrappers: VueWrapper[] = [];
const writes = () => fixture.request.mock.calls.filter(([, options]) => options?.method);
const button = (view: VueWrapper, text: string) => { const value = view.findAll('button').find(item => item.text() === text); if (!value) throw Error(`Missing button ${text}`); return value; };
function record(value: NewsroomAnnouncement): NewsroomAnnouncement {
  const isOwner = session.email === owner.email; const own = value.authorEmail === session.email; const manage = isOwner || session.newsroomPermissions?.includes('newsroom.announcements.manage');
  const expired = value.expiresAt != null && Date.parse(value.expiresAt) <= Date.now();
  const published = value.state === 'published' && !expired;
  const editable = ['draft', 'changes_requested', 'unpublished', 'expired'].includes(value.state) || expired;
  return structuredClone({ ...value, availableActions: [
    ...((own || manage) && (editable || manage && value.state === 'in_review') ? ['update'] : []),
    ...(!isOwner && own && editable ? ['submit'] : []),
    ...(mayPublish && !published && (own || manage) ? ['publish'] : []),
    ...(manage && value.state === 'in_review' ? ['return'] : []),
    ...(mayPublish && (own || manage) && published && value.isLive === true ? ['unpublish'] : []),
    ...((own || manage) && (!published || value.isLive === false) ? ['delete'] : []),
  ] });
}
async function open(props = {}) { const view = mount(NewsroomAnnouncements, { props: { session, ...props } }); wrappers.push(view); await flushPromises(); return view; }
async function select(view: VueWrapper) { await view.get('.announcement-list-item').trigger('click'); await flushPromises(); }
beforeEach(() => {
  vi.spyOn(Date, 'now').mockReturnValue(Date.parse(stamp));
  session = { ...admin }; items = [makeAnnouncement()]; live = { announcementAr: 'الإعلان الحالي', announcementEn: 'Current banner', announcementEnabled: true, liveNow: false, revision: 6 }; mayPublish = false;
  window.history.replaceState(null, '', '/'); window.localStorage.removeItem('rayan-newsroom-language'); vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  fixture.request.mockReset().mockImplementation(async (path: string, options?: RequestInit) => {
    if (path === '/api/admin/session') return structuredClone(session);
    if (path === '/api/admin/newsroom/settings') return structuredClone(live);
    if (path === '/api/admin/newsroom/categories') return { categories: [] };
    if (path === '/api/admin/newsroom/announcements' && !options?.method) return { announcements: items.map(record), live: structuredClone(live), canPublish: mayPublish };
    const body = JSON.parse(String(options?.body || '{}'));
    if (path === '/api/admin/newsroom/announcements' && options?.method === 'POST') { const prepared = body.kind === 'livestream' ? liveStreamAnnouncementText(body.streamUrl) : null; const language = prepared ? 'en' : detectArticleLanguage(body.text); const item = makeAnnouncement({ ...body, authorEmail: session.email, expiresAt: null, sourceText: body.text, sourceLanguage: language, translationStatus: body.text ? 'current' : 'empty', announcementAr: prepared?.announcementAr || (language === 'ar' ? body.text : body.text ? 'ترجمة الإعلان للعربية' : ''), announcementEn: prepared?.announcementEn || (language === 'en' ? body.text : body.text ? 'English announcement translation' : ''), revision: 1 }); items.unshift(item); return { announcement: record(item) }; }
    if (path.endsWith('/announcement-1') && options?.method === 'PUT') { const language = detectArticleLanguage(body.text); Object.assign(items[0], body, { sourceText: body.text, sourceLanguage: language, translationStatus: body.text ? 'current' : 'empty', announcementAr: language === 'ar' ? body.text : body.text ? 'ترجمة الإعلان للعربية' : '', announcementEn: language === 'en' ? body.text : body.text ? 'English announcement translation' : '', revision: items[0].revision + 1 }); return { announcement: record(items[0]) }; }
    if (path.endsWith('/submit')) { Object.assign(items[0], { state: 'in_review', revision: items[0].revision + 1 }); return { announcement: record(items[0]) }; }
    if (path.endsWith('/return')) { Object.assign(items[0], { state: 'changes_requested', feedback: body.feedback, revision: items[0].revision + 1 }); return { announcement: record(items[0]) }; }
    if (path.endsWith('/unpublish')) { Object.assign(items[0], { state: 'unpublished', isLive: false, revision: items[0].revision + 1 }); live = { ...live, announcementAr: '', announcementEn: '', announcementEnabled: false, liveNow: false, revision: live.revision + 1 }; return { announcement: record(items[0]), live: structuredClone(live) }; }
    if (options?.method === 'DELETE') { const id = items[0].id; items.shift(); return { deleted: true, id }; }
    if (path.endsWith('/publish')) { const expiresAt = items[0].durationMinutes ? new Date(Date.parse(stamp) + items[0].durationMinutes * 60000).toISOString() : null; Object.assign(items[0], { state: 'published', isLive: true, expiresAt, revision: items[0].revision + 1 }); live = { ...live, announcementAr: items[0].announcementAr, announcementEn: items[0].announcementEn, durationMinutes: items[0].durationMinutes, expiresAt, revision: live.revision + 1 }; return { announcement: record(items[0]), live: structuredClone(live) }; }
    throw Error(`Unexpected request ${path}`);
  });
});
afterEach(() => { wrappers.splice(0).forEach(view => view.unmount()); vi.useRealTimers(); vi.restoreAllMocks(); window.history.replaceState(null, '', '/'); });

describe('Announcements workspace', () => {
  it.each(['en', 'ar'] as const)('starts a new announcement draft with a two-hour duration in %s', async locale => {
    const view = await open({ locale });
    expect(view.get('h1').text()).toBe(locale === 'ar' ? 'الإعلانات' : 'Announcements');
    expect(view.get('#announcement-expiry-mode').element).toHaveProperty('value', 'duration');
    expect(view.get('#announcement-duration').element).toHaveProperty('value', '2');
    expect(view.get('#announcement-duration-unit').element).toHaveProperty('value', 'hours');
    expect(view.get('#announcement-duration-help').text()).toContain(locale === 'ar' ? 'عند نجاح النشر' : 'when publication succeeds');
    expect(view.find('.announcement-live time').exists()).toBe(false);
    expect(writes()).toHaveLength(0);
  });
  it('saves an incomplete draft without changing or publishing the live banner', async () => {
    const view = await open(); await view.get('#announcement-name').setValue('Morning bulletin'); await view.get('#announcement-text').setValue('مسودة غير مكتملة');
    await view.get('form').trigger('submit'); await flushPromises();
    expect(writes()).toHaveLength(1); expect(writes()[0][0]).toBe('/api/admin/newsroom/announcements');
    expect(JSON.parse(String(writes()[0][1].body))).toEqual({ name: 'Morning bulletin', kind: 'general', text: 'مسودة غير مكتملة', announcementEnabled: true, liveNow: false, durationMinutes: 120, liveRevision: 6 });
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
    expect(view.get('form fieldset').attributes('disabled')).toBeUndefined();
    expect(view.text()).toContain('Awaiting your review: 1');
    await button(view, 'Approve and publish').trigger('click'); await flushPromises();
    expect(JSON.parse(String(writes()[0][1].body))).toEqual({ revision: 3, liveRevision: 6 });
  });
  it('lets the Owner manage another account’s saved draft', async () => {
    session = { ...owner }; mayPublish = true; const view = await open(); await select(view);
    expect(view.findAll('button').some(value => ['Publish now', 'Approve and publish'].includes(value.text()))).toBe(true);
    expect(view.get('form fieldset').attributes('disabled')).toBeUndefined(); expect(writes()).toHaveLength(0);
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
    await view.get('#announcement-duration').setValue('3');
    await button(view, 'Reload').trigger('click'); await flushPromises();
    expect(view.get<HTMLTextAreaElement>('#announcement-text').element.value).toBe('Keep my unsaved announcement');
    expect(view.get('#announcement-duration').element).toHaveProperty('value', '3');
    await select(view); expect(view.get('[role="alert"]').text()).toContain('Save or discard');
    const event = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(event); expect(event.defaultPrevented).toBe(true);
    expect(writes()).toHaveLength(0);
  });
  it.each(['manager', 'editor', 'owner'] as const)('does not grant the Announcements module to a non-platform %s', async role => {
    session = { ...editor, newsroomRole: role, platformOwner: true, newsroomCanPublishAnnouncements: true };
    const view = await open();
    expect(view.find('form').exists()).toBe(false);
    expect(view.get('[role="alert"]').text()).toContain('does not have access to Announcements');
    expect(fixture.request).not.toHaveBeenCalled();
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
    expect(view.attributes('dir')).toBe('rtl'); expect(view.text()).toContain('لا يملك حسابك'); expect(fixture.request).not.toHaveBeenCalled();
  });
  it('labels the compatible route Announcements and preserves its draft while switching to Settings', async () => {
    session = { ...admin }; window.history.replaceState(null, '', '/#/newsroom/announcements');
    const view = mount(App); wrappers.push(view); await flushPromises();
    expect(view.get('nav a[href="#/newsroom/announcements"]').attributes('aria-current')).toBe('page');
    expect(view.get('nav a[href="#/newsroom/announcements"]').text()).toBe('Announcements');
    expect(view.get('h1').text()).toBe('Announcements');
    await view.get('#announcement-text').setValue('Draft across tabs'); await view.get('a[href="#/newsroom/settings"]').trigger('click'); await flushPromises();
    expect(view.find('#announcement-text').exists()).toBe(false);
    await view.get('nav a[href="#/newsroom/announcements"]').trigger('click'); await flushPromises();
    expect(view.get<HTMLTextAreaElement>('#announcement-text').element.value).toBe('Draft across tabs'); expect(writes()).toHaveLength(0);
  });
});

describe('Announcements duration and links', () => {
  it('marks an open published record expired at its deadline without a reload', async () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date(stamp));
    const expiresAt = new Date(Date.parse(stamp) + 1000).toISOString();
    session.newsroomCanPublishAnnouncements = true; mayPublish = true;
    items[0] = makeAnnouncement({ state: 'published', durationMinutes: 120, expiresAt, isLive: true });
    live = { ...live, expiresAt, liveNow: true };
    const view = await open(); await select(view);
    expect(view.get('.announcement-list-item').text()).toContain('Currently live');
    expect(view.get('form fieldset').attributes('disabled')).toBeDefined();
    const readsBeforeExpiry = fixture.request.mock.calls.length;
    await vi.advanceTimersByTimeAsync(1100); await flushPromises();
    expect(view.get('form h2').text()).toBe('Expired');
    expect(view.get('.announcement-expiry-status').text()).toContain('Expired at:');
    expect(view.get('.announcement-live').text()).toContain('Announcement banner hidden');
    expect(view.get('.announcement-live').text()).toContain('LIVE NOW hidden');
    expect(view.get('.announcement-list-item').text()).not.toContain('Currently live');
    expect(view.get('form fieldset').attributes('disabled')).toBeUndefined();
    expect(button(view, 'Publish now').attributes('disabled')).toBeUndefined();
    expect(fixture.request.mock.calls).toHaveLength(readsBeforeExpiry + 1);
    expect(writes()).toHaveLength(0);
  });
  it('preserves an unsaved text and duration while the live banner expires', async () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date(stamp));
    live = { ...live, expiresAt: new Date(Date.parse(stamp) + 1000).toISOString(), liveNow: true };
    const view = await open();
    await view.get('#announcement-text').setValue('Keep the draft during expiry');
    await view.get('#announcement-duration').setValue('4');
    await vi.advanceTimersByTimeAsync(1100); await flushPromises();
    expect(view.get('.announcement-live').text()).toContain('Expired');
    expect(view.get('#announcement-text').element).toHaveProperty('value', 'Keep the draft during expiry');
    expect(view.get('#announcement-duration').element).toHaveProperty('value', '4');
    expect(view.get('form h2').text()).toContain('Unsaved');
    expect(writes()).toHaveLength(0);
  });
  it('converts custom hours to minutes and starts a deadline only after successful publication', async () => {
    session.newsroomCanPublishAnnouncements = true; mayPublish = true;
    const view = await open();
    await view.get('#announcement-name').setValue('Three-hour bulletin');
    await view.get('#announcement-text').setValue('Breaking radio coverage');
    await view.get('#announcement-duration').setValue('3');
    await view.get('form').trigger('submit'); await flushPromises();
    const saved = JSON.parse(String(writes()[0][1].body));
    expect(saved.durationMinutes).toBe(180);
    expect(saved).not.toHaveProperty('expiresAt');
    expect(items[0].expiresAt).toBeNull();
    expect(view.find('.announcement-live time').exists()).toBe(false);
    await button(view, 'Publish now').trigger('click'); await flushPromises();
    expect(writes()).toHaveLength(2);
    expect(JSON.parse(String(writes()[1][1].body))).toEqual({ revision: 1, liveRevision: 6 });
    const expectedEnd = '2026-12-25T11:00:00.000Z';
    expect(view.get('.announcement-live time').attributes('datetime')).toBe(expectedEnd);
    expect(view.get('.announcement-live time').text()).toContain('14:00:00');
    expect(view.get('.announcement-expiry-status time').attributes('datetime')).toBe(expectedEnd);
    expect(view.get('.announcement-expiry-status').text()).toContain('Ends at:');
  });
  it('saves custom minutes without starting the duration when sent for review', async () => {
    const view = await open();
    await view.get('#announcement-name').setValue('Short bulletin');
    await view.get('#announcement-text').setValue('A quick station update');
    await view.get('#announcement-duration-unit').setValue('minutes');
    await view.get('#announcement-duration').setValue('45');
    await view.get('form').trigger('submit'); await flushPromises();
    await button(view, 'Send to owner').trigger('click'); await flushPromises();
    expect(JSON.parse(String(writes()[0][1].body)).durationMinutes).toBe(45);
    expect(writes()[1][0]).toContain('/submit');
    expect(items[0].expiresAt).toBeNull();
    expect(view.find('.announcement-live time').exists()).toBe(false);
  });
  it('allows a new draft to use no automatic expiry', async () => {
    const view = await open();
    await view.get('#announcement-name').setValue('Ongoing coverage');
    await view.get('#announcement-text').setValue('Follow the radio coverage');
    await view.get('#announcement-expiry-mode').setValue('none');
    expect(view.find('#announcement-duration').exists()).toBe(false);
    await view.get('form').trigger('submit'); await flushPromises();
    expect(JSON.parse(String(writes()[0][1].body)).durationMinutes).toBeNull();
  });
  it('keeps existing records without duration fields free of automatic expiry', async () => {
    const view = await open(); await select(view);
    expect(view.get('#announcement-expiry-mode').element).toHaveProperty('value', 'none');
    expect(view.find('#announcement-duration').exists()).toBe(false);
    expect(button(view, 'Send to owner').attributes('disabled')).toBeUndefined();
    expect(writes()).toHaveLength(0);
  });
  it.each(['', '0', '-1', '8761', '0.001'])('rejects invalid unsaved hours %j and keeps the draft intact', async value => {
    const view = await open();
    await view.get('#announcement-name').setValue('Keep duration draft');
    await view.get('#announcement-text').setValue('Keep this source text');
    await view.get('#announcement-duration').setValue(value);
    expect(view.get('#announcement-duration').attributes('aria-invalid')).toBe('true');
    expect(button(view, 'Save draft').attributes('disabled')).toBeDefined();
    await view.get('form').trigger('submit'); await flushPromises();
    expect(writes()).toHaveLength(0);
    expect(view.get('[role="alert"]').text()).toContain('1 minute to 365 days');
    expect(view.get('#announcement-name').element).toHaveProperty('value', 'Keep duration draft');
    expect(view.get('#announcement-text').element).toHaveProperty('value', 'Keep this source text');
  });
  it('requires saving a duration change before publishing and preserves it after a failed save', async () => {
    session.newsroomCanPublishAnnouncements = true; mayPublish = true; items[0].durationMinutes = 120;
    const view = await open(); await select(view);
    await view.get('#announcement-duration').setValue('4');
    expect(button(view, 'Publish now').attributes('disabled')).toBeDefined();
    expect(button(view, 'Send to owner').attributes('disabled')).toBeDefined();
    const original = fixture.request.getMockImplementation()!;
    fixture.request.mockImplementation((path: string, options?: RequestInit) => options?.method ? Promise.reject(new ApiError(409, 'revision_conflict')) : original(path, options));
    await view.get('form').trigger('submit'); await flushPromises();
    expect(writes()).toHaveLength(1);
    expect(JSON.parse(String(writes()[0][1].body)).durationMinutes).toBe(240);
    expect(view.get('#announcement-duration').element).toHaveProperty('value', '4');
    expect(view.get('[role="alert"]').text()).toContain('record changed');
    expect(view.find('.announcement-live time').exists()).toBe(false);
  });
  it.each(['en', 'ar'] as const)('allows the author to edit expired announcement and publish a fresh deadline in %s', async locale => {
    session.newsroomCanPublishAnnouncements = true; mayPublish = true;
    items[0] = makeAnnouncement({ state: 'expired', durationMinutes: 120, expiresAt: '2026-12-24T10:00:00.000Z', isLive: false });
    const view = await open({ locale }); await select(view);
    expect(view.get('form h2').text()).toBe(locale === 'ar' ? 'انتهت المدة' : 'Expired');
    expect(view.get('.announcement-expiry-status time').attributes('datetime')).toBe('2026-12-24T10:00:00.000Z');
    expect(view.get('form fieldset').attributes('disabled')).toBeUndefined();
    await view.get('#announcement-duration').setValue('1');
    await view.get('form').trigger('submit'); await flushPromises();
    await button(view, locale === 'ar' ? 'نشر الآن' : 'Publish now').trigger('click'); await flushPromises();
    expect(JSON.parse(String(writes()[0][1].body))).toMatchObject({ durationMinutes: 60, revision: 3 });
    expect(view.get('.announcement-live time').attributes('datetime')).toBe('2026-12-25T09:00:00.000Z');
  });
  it('lets the author send an expired record for owner review again', async () => {
    items[0].state = 'expired'; items[0].durationMinutes = 120;
    const view = await open(); await select(view);
    await button(view, 'Send to owner').trigger('click'); await flushPromises();
    expect(writes()[0][0]).toContain('/submit');
    expect(view.get('form fieldset').attributes('disabled')).toBeDefined();
  });
  it('renders safe full and named links in both saved and live language previews while keeping source text unchanged', async () => {
    const english = 'Read [Station update](https://rayanfm.net/news/) and https://rayanfm.net/live/ <img src=x onerror=alert(1)> [bad](javascript:alert(1))';
    const arabic = 'تابع [خبر الإذاعة](https://rayanfm.net/ar/) والرابط https://rayanfm.net/live/ <script>alert(1)</script>';
    Object.assign(items[0], { sourceText: english, announcementEn: english, announcementAr: arabic });
    Object.assign(live, { announcementEn: english, announcementAr: arabic });
    const view = await open(); await select(view);
    for (const region of [view.get('.announcement-live'), view.get('.announcement-language-previews')]) {
      const links = region.findAll('a');
      expect(links.map(link => link.attributes('href'))).toEqual(['https://rayanfm.net/ar/', 'https://rayanfm.net/live/', 'https://rayanfm.net/news/', 'https://rayanfm.net/live/']);
      expect(links.every(link => link.attributes('target') === '_blank' && link.attributes('rel')?.includes('noopener') && link.attributes('rel')?.includes('noreferrer'))).toBe(true);
      expect(region.find('img, script').exists()).toBe(false);
      expect(region.text()).toContain('<img src=x onerror=alert(1)>');
      expect(region.text()).toContain('[bad](javascript:alert(1))');
    }
    expect(view.get('#announcement-text').element).toHaveProperty('value', english);
    expect(writes()).toHaveLength(0);
  });
});

describe('Announcements lifecycle and source language', () => {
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
    expect(view.findAll('button').some(value => value.text() === 'Delete announcement')).toBe(false);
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

describe('Structured livestream and delegated announcement access', () => {
  const liveSession = (grant = true): AdminSession => ({ email: 'live@example.com', csrfToken: 'live-token', newsroomRole: 'live-desk', newsroomPermissions: ['newsroom.access', 'newsroom.announcements.read', 'newsroom.announcements.live'], newsroomCanPublishAnnouncements: grant });
  it.each(['en', 'ar'] as const)('offers only structured livestream fields and fixed bilingual previews for a live-only role in %s', async locale => {
    session = liveSession(); items = []; mayPublish = true; const view = await open({ locale });
    expect(view.find('#announcement-text').exists()).toBe(false); expect(view.find('#announcement-kind').exists()).toBe(false); expect(view.find('#announcement-enabled').exists()).toBe(false); expect(view.find('#announcement-live-now').exists()).toBe(false);
    expect(view.get('#announcement-duration').element).toHaveProperty('value', '2');
    await view.get('#announcement-name').setValue('Morning livestream'); await view.get('#announcement-stream-url').setValue('https://example.com/live?channel=1');
    const prepared = liveStreamAnnouncementText('https://example.com/live?channel=1')!;
    expect(view.get('.announcement-language-previews').text()).toContain('https://example.com/live?channel=1');
    expect(view.get('#announcement-stream-url').attributes('maxlength')).toBe('400');
    await view.get('form').trigger('submit'); await flushPromises();
    expect(writes()).toHaveLength(1); expect(JSON.parse(String(writes()[0][1].body))).toEqual({ name: 'Morning livestream', kind: 'livestream', streamUrl: prepared.streamUrl, durationMinutes: 120, liveRevision: 6 });
    expect(writes()[0][1].headers['X-CSRF-Token']).toBe('live-token');
  });
  it.each(['javascript:alert(1)', 'ftp://example.com/live', 'https://name:secret@example.com/live', `https://example.com/${'a'.repeat(400)}`])('rejects an invalid structured stream link without a write: %s', async streamUrl => {
    session = liveSession(); items = []; const view = await open(); await view.get('#announcement-name').setValue('Livestream'); await view.get('#announcement-stream-url').setValue(streamUrl);
    await view.get('form').trigger('submit'); await flushPromises();
    expect(writes()).toHaveLength(0); expect(view.get('[role="alert"]').text()).toContain('valid http:// or https:// stream link');
  });
  it('lets a live-only account without the publishing grant save a stream draft and send it to the Owner', async () => {
    session = liveSession(false); items = []; mayPublish = false; const view = await open();
    await view.get('#announcement-name').setValue('Owner-reviewed livestream'); await view.get('#announcement-stream-url').setValue('https://example.com/live'); await view.get('form').trigger('submit'); await flushPromises();
    expect(view.findAll('button').some(value => value.text() === 'Publish now')).toBe(false);
    await button(view, 'Send to owner').trigger('click'); await flushPromises(); expect(writes()[1][0]).toContain('/submit');
  });
  it('lets general announcement creators choose the structured stream template', async () => {
    const view = await open(); await view.get('#announcement-kind').setValue('livestream');
    expect(view.find('#announcement-text').exists()).toBe(false); expect(view.find('#announcement-stream-url').exists()).toBe(true);
  });
  it('lets a manage-only capability edit another author’s draft without granting new creation or publishing', async () => {
    session = { email: 'coordinator@example.com', csrfToken: 'manager-token', newsroomRole: 'announcement-coordinator', newsroomPermissions: ['newsroom.access', 'newsroom.announcements.read', 'newsroom.announcements.manage'], newsroomCanPublishAnnouncements: true };
    const view = await open(); await select(view);
    expect(view.get('form fieldset').attributes('disabled')).toBeUndefined(); expect(view.findAll('button').some(value => value.text() === 'New announcement' || value.text() === 'Publish now')).toBe(false);
    await view.get('#announcement-text').setValue('Coordinated station update'); await view.get('form').trigger('submit'); await flushPromises(); expect(writes()[0][1].method).toBe('PUT');
  });
  it('shows a live-slot conflict without retrying or overwriting the saved draft', async () => {
    session = liveSession(); mayPublish = true;
    items = [makeAnnouncement({ authorEmail: session.email, kind: 'livestream', streamUrl: 'https://example.com/live', sourceText: '', announcementAr: 'البث المباشر', announcementEn: 'Live stream' })];
    const fallback = fixture.request.getMockImplementation()!;
    fixture.request.mockImplementation((path: string, options?: RequestInit) => path.endsWith('/publish') ? Promise.reject(new ApiError(409, 'newsroom_announcement_live_slot_restricted')) : fallback(path, options));
    const view = await open(); await select(view); await button(view, 'Publish now').trigger('click'); await flushPromises();
    expect(writes()).toHaveLength(1); expect(view.get('[role="alert"]').text()).toContain('Another author’s announcement is currently live'); expect(view.get('#announcement-stream-url').element).toHaveProperty('value', 'https://example.com/live');
  });
});
