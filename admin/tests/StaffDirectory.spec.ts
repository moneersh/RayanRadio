import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import NewsroomUsers from '../src/NewsroomUsers.vue';
import StaffIntake from '../src/StaffIntake.vue';
import App from '../src/App.vue';
import { ApiError } from '../src/api';
import { DEFAULT_NEWSROOM_ROLES, NEWSROOM_CAPABILITIES } from '../../shared/newsroom-roles.mjs';
import { emptyStaffProfileSocialLinks } from '../../shared/newsroom-staff.mjs';
import type { AdminSession } from '../src/types';
import type { NewsroomMember, NewsroomStaffProfile, StaffIntakeSubmission } from '../src/newsroom';

const fixtures = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('../src/api', async () => ({ ...await vi.importActual<typeof import('../src/api')>('../src/api'), request: fixtures.request }));
const owner: AdminSession = { email: 'rayanfm90.2@gmail.com', csrfToken: 'owner-fresh-token', platformOwner: true, cmsAccess: true, newsroomRole: 'owner', newsroomCategories: null, newsroomPermissions: ['newsroom.access'], newsroomCanPublish: true };
const manager: AdminSession = { email: 'manager@example.test', csrfToken: 'manager-token', platformOwner: false, cmsAccess: false, newsroomRole: 'manager', newsroomCategories: ['general'], newsroomPermissions: ['newsroom.access', 'newsroom.categories.read', 'newsroom.members.assign-writers'] };
const category = { id: 'general', nameAr: 'عام', nameEn: 'General', ownerApproval: false, active: true, revision: 1 };
const contact = (overrides = {}): NewsroomStaffProfile => ({ email: 'staff@example.test', firstName: 'Rayan', lastName: 'Staff', phone: '+1 555 123 4567', socialLinks: { ...emptyStaffProfileSocialLinks(), instagram: 'https://www.instagram.com/rayan.staff/' }, revision: 7, contactSync: { status: 'pending', syncedAt: null, lastError: null }, ...overrides });
const response = (overrides = {}): StaffIntakeSubmission => ({ submissionId: 'submission-one', formId: 'staff-form', submittedAt: '2026-12-25T12:00:00Z', firstName: 'Rayan', lastName: 'Staff', email: 'staff@example.test', phone: '+1 555 123 4567', socialLinks: { ...emptyStaffProfileSocialLinks(), instagram: 'https://www.instagram.com/rayan.staff/' }, state: 'pending', revision: 2, profileRevision: null, currentProfile: null, ...overrides });
let people: NewsroomMember[];
let responses: StaffIntakeSubmission[];
let currentSession: AdminSession;
const wrappers: VueWrapper[] = [];
const writes = () => fixtures.request.mock.calls.filter(([, options]) => options?.method);
function button(view: VueWrapper, label: string) { const found = view.findAll('button').find(value => value.text() === label); if (!found) throw Error(`Missing button: ${label}`); return found; }
async function open(component: Parameters<typeof mount>[0], props: Record<string, unknown> = {}) { const view = mount(component, { props }); wrappers.push(view); await flushPromises(); return view; }
async function fillNames(view: VueWrapper, firstName = 'Rayan', lastName = 'Staff') { await view.get('#newsroom-member-first-name').setValue(firstName); await view.get('#newsroom-member-last-name').setValue(lastName); }
beforeEach(() => {
  currentSession = { ...owner };
  people = [{ email: owner.email, role: 'owner', active: true, categoryIds: null, canPublish: true, revision: 0, profileRevision: null }, { email: 'staff@example.test', displayName: 'Legacy name kept', role: 'manager', roleNameEn: 'Manager', roleNameAr: 'مدير', active: true, categoryIds: ['general'], canPublish: false, canPublishAnnouncements: false, canPublishBreakingNews: false, revision: 3, profileRevision: null }];
  responses = [];
  window.history.replaceState(null, '', '/'); window.localStorage.removeItem('rayan-newsroom-language');
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  fixtures.request.mockReset().mockImplementation(async (path: string, options?: RequestInit) => {
    if (path === '/api/admin/session') return structuredClone(currentSession);
    if (path === '/api/admin/newsroom/roles' && !options?.method) return { roles: DEFAULT_NEWSROOM_ROLES.map(value => ({ ...value, active: true, builtIn: true, revision: 1 })), capabilities: NEWSROOM_CAPABILITIES };
    if (path === '/api/admin/newsroom/categories' && !options?.method) return { categories: [category] };
    if (path === '/api/admin/newsroom/members' && !options?.method) return { members: structuredClone(people), platformOwner: owner.email };
    if (path === '/api/admin/newsroom/staff/intake' && !options?.method) return { submissions: structuredClone(responses), integration: { formUrl: 'https://docs.google.com/forms/d/staff-form/viewform', responseSheetUrl: 'https://docs.google.com/spreadsheets/d/staff-responses/edit', folderUrl: 'https://drive.google.com/drive/folders/staff-folder' } };
    if (path === '/api/admin/newsroom/writer-categories' && !options?.method) return { members: [{ ...people[1], role: 'writer', roleNameEn: 'Writer', phone: 'PRIVATE PHONE', firstName: 'PRIVATE FIRST', socialLinks: { website: 'https://private.example.test/' } }], categories: [category], categoryIds: ['general'] };
    if (options?.method === 'PUT' && path === '/api/admin/newsroom/staff/profiles') return { profile: contact(JSON.parse(String(options.body))) };
    if (options?.method === 'POST' && path.endsWith('/accept')) { const item = responses.find(value => path.includes(value.submissionId))!; item.state = 'accepted'; item.currentProfile = contact(); item.profileRevision = 7; item.revision++; return { submission: structuredClone(item) }; }
    if (options?.method === 'POST' && path.endsWith('/dismiss')) { const item = responses.find(value => path.includes(value.submissionId))!; item.state = 'dismissed'; item.revision++; return { submission: structuredClone(item) }; }
    if (options?.method) return { success: true };
    throw Error(`Unexpected request: ${path}`);
  });
});
afterEach(() => { wrappers.splice(0).forEach(view => view.unmount()); vi.restoreAllMocks(); window.localStorage.removeItem('rayan-newsroom-language'); window.history.replaceState(null, '', '/'); });

describe('private staff contacts in User management', () => {
  it.each(['en', 'ar'] as const)('loads staff contact fields through the real App route in %s', async locale => {
    window.history.replaceState(null, '', `/?lang=${locale}#/newsroom/users`);
    const view = await open(App);
    const users = view.findComponent(NewsroomUsers);
    expect(users.props('session')).toMatchObject({ email: owner.email }); expect(users.props('locale')).toBe(locale);
    expect(view.get('#newsroom-member-first-name').attributes('autocomplete')).toBe('given-name'); expect(view.get('#newsroom-member-last-name').attributes('autocomplete')).toBe('family-name');
    expect(view.get('#newsroom-member-phone').attributes('type')).toBe('tel'); expect(view.get('#newsroom-member-phone').attributes('dir')).toBe('ltr');
    expect(view.findAll('.staff-social-fields input[type="url"]')).toHaveLength(12);
    expect(view.get('.staff-contact-fields').text()).toContain(locale === 'ar' ? 'لا تُنشر هذه البيانات على الموقع' : 'not published on the website');
    expect(view.findComponent(StaffIntake).props('locale')).toBe(locale); expect(writes()).toHaveLength(0);
  });
  it('saves normalized private contact fields with the captured profile revision and existing account grants', async () => {
    people[1] = { ...people[1], ...contact(), profileRevision: 7, revision: 3, canPublish: false };
    const view = await open(NewsroomUsers, { session: owner }); await button(view, 'Edit').trigger('click');
    await fillNames(view, '  Rayan  ', '  Producer  '); await view.get('#newsroom-member-phone').setValue('+963 944 123456'); await view.get('#staff-social-tiktok').setValue('https://www.tiktok.com/@rayanfmradio');
    await view.get('form').trigger('submit'); await flushPromises();
    const [path, options] = writes()[0]; expect(path).toBe('/api/admin/newsroom/members');
    const input = JSON.parse(String(options.body)); expect(input).toMatchObject({ email: 'staff@example.test', firstName: 'Rayan', lastName: 'Producer', phone: '+963 944 123456', profileRevision: 7, revision: 3, role: 'manager', canPublish: false, canPublishAnnouncements: false, canPublishBreakingNews: false, categoryIds: ['general'] });
    expect(input.socialLinks.tiktok).toBe('https://www.tiktok.com/@rayanfmradio'); expect(Object.keys(input.socialLinks)).toHaveLength(12); expect(input).not.toHaveProperty('displayName');
    expect(options.headers['X-CSRF-Token']).toBe(owner.csrfToken);
  });
  it('preserves a legacy display name without guessing first and last names or clearing profile fields', async () => {
    const view = await open(NewsroomUsers, { session: owner }); await button(view, 'Edit').trigger('click');
    expect(view.get<HTMLInputElement>('#newsroom-member-first-name').element.value).toBe(''); expect(view.get<HTMLInputElement>('#newsroom-member-last-name').element.value).toBe(''); expect(view.get<HTMLInputElement>('#newsroom-member-name').element.value).toBe('Legacy name kept');
    await view.get('form').trigger('submit'); await flushPromises();
    const input = JSON.parse(String(writes()[0][1].body)); expect(input.displayName).toBe('Legacy name kept'); expect(input).not.toHaveProperty('firstName'); expect(input).not.toHaveProperty('profileRevision');
  });
  it('allows bare role assignment, but requires complete names once private contact information is entered', async () => {
    const view = await open(NewsroomUsers, { session: owner }); await view.get('#newsroom-member-email').setValue('new@example.test'); await view.get('#newsroom-member-phone').setValue('+963 944 123456');
    await view.get('form').trigger('submit'); await flushPromises(); expect(writes()).toHaveLength(0); expect(view.get('[role="alert"]').text()).toContain('both first and last names');
    await fillNames(view); await view.get('#staff-social-facebook').setValue('javascript:alert(1)'); await view.get('form').trigger('submit'); await flushPromises(); expect(writes()).toHaveLength(0);
    await view.get('#staff-social-facebook').setValue(''); await view.get('form').trigger('submit'); await flushPromises(); expect(writes()).toHaveLength(1);
  });
  it('keeps staff contact edits when the saved profile revision is stale', async () => {
    const fallback = fixtures.request.getMockImplementation()!; fixtures.request.mockImplementation((path: string, options?: RequestInit) => options?.method ? Promise.reject(new ApiError(409, 'revision_conflict')) : fallback(path, options));
    const view = await open(NewsroomUsers, { session: owner }); await view.get('#newsroom-member-email').setValue('new@example.test'); await fillNames(view); await view.get('form').trigger('submit'); await flushPromises();
    expect(view.get<HTMLInputElement>('#newsroom-member-first-name').element.value).toBe('Rayan'); expect(view.get<HTMLInputElement>('#newsroom-member-email').element.value).toBe('new@example.test'); expect(view.find('[role="alert"]').exists()).toBe(true);
  });
  it('edits the permanent Owner contact without changing the Owner role or access', async () => {
    const view = await open(NewsroomUsers, { session: owner }); await button(view, 'Edit contact').trigger('click'); await fillNames(view, 'Station', 'Owner'); await view.get('#newsroom-member-phone').setValue('+1 555 999 9999');
    expect(view.get<HTMLInputElement>('#newsroom-member-email').element.readOnly).toBe(true); expect(view.find('#newsroom-member-role').exists()).toBe(false); expect(view.find('.newsroom-direct-permissions').exists()).toBe(false);
    await view.get('form').trigger('submit'); await flushPromises();
    expect(writes()[0][0]).toBe('/api/admin/newsroom/staff/profiles'); const input = JSON.parse(String(writes()[0][1].body)); expect(input).toMatchObject({ email: owner.email, firstName: 'Station', lastName: 'Owner', revision: null }); expect(input).not.toHaveProperty('role'); expect(input).not.toHaveProperty('active');
  });
  it('shows contact delivery outcomes and allows only safe revisioned retry actions', async () => {
    people[1] = { ...people[1], ...contact({ contactSync: { status: 'failed', lastError: 'google_unavailable', syncedAt: null } }), profileRevision: 7, revision: 3 };
    const view = await open(NewsroomUsers, { session: owner }); expect(view.text()).toContain('Google Contacts · Needs attention'); await button(view, 'Retry contact sync').trigger('click'); await flushPromises();
    expect(writes()[0][0]).toBe('/api/admin/newsroom/staff/profiles/staff%40example.test/retry'); expect(JSON.parse(String(writes()[0][1].body))).toEqual({ revision: 7 });
    people[1].contactSync = { status: 'ambiguous', lastError: 'staff_contacts_ambiguous', syncedAt: null }; await button(view, 'Reload').trigger('click'); await flushPromises();
    expect(view.text()).toContain('Check Google Contacts before retrying'); expect(view.findAll('button').some(value => value.text() === 'Retry contact sync')).toBe(false);
  });
  it('does not load or expose private fields, intake responses or profile actions to a scoped Manager', async () => {
    currentSession = { ...manager };
    const view = await open(NewsroomUsers, { session: manager }); await button(view, 'Edit').trigger('click');
    expect(view.find('#newsroom-member-first-name').exists()).toBe(false); expect(view.find('#newsroom-member-phone').exists()).toBe(false); expect(view.findComponent(StaffIntake).exists()).toBe(false); expect(view.text()).not.toContain('PRIVATE PHONE');
    await view.get('form').trigger('submit'); await flushPromises(); expect(writes()).toHaveLength(1); expect(writes()[0][0]).toBe('/api/admin/newsroom/writer-categories'); expect(JSON.parse(String(writes()[0][1].body))).toEqual({ email: 'staff@example.test', categoryIds: ['general'], revision: 3 });
    expect(fixtures.request.mock.calls.some(([path]) => path.includes('/staff/'))).toBe(false);
  });
  it.each(['en', 'ar'] as const)('keeps readable effective privilege names when API labels are missing in %s', async locale => {
    const fallback = fixtures.request.getMockImplementation()!; fixtures.request.mockImplementation((path: string, options?: RequestInit) => path === '/api/admin/newsroom/roles' && !options?.method ? Promise.resolve({ roles: DEFAULT_NEWSROOM_ROLES.map(value => ({ ...value, active: true, revision: 1 })), capabilities: NEWSROOM_CAPABILITIES.map(value => ({ id: value.id, nameEn: '', nameAr: '' })) }) : fallback(path, options));
    const view = await open(NewsroomUsers, { session: owner, locale }); const labels = view.findAll('.newsroom-effective-permissions li').map(value => value.text()); expect(labels.length).toBeGreaterThan(5); expect(labels.every(Boolean)).toBe(true); expect(labels).toContain(locale === 'ar' ? 'إنشاء الأخبار' : 'Create articles');
  });
});

describe('Owner review of Google staff form responses', () => {
  it.each(['en', 'ar'] as const)('shows pending form activation without blocking private contact saves in %s', async locale => {
    const fallback = fixtures.request.getMockImplementation()!;
    fixtures.request.mockImplementation((path: string, options?: RequestInit) => path.endsWith('/staff/intake') ? Promise.resolve({ submissions: [], integration: { formUrl: 'https://docs.google.com/forms/d/staff-form/viewform', responseSheetUrl: 'https://docs.google.com/spreadsheets/d/staff-responses/edit', folderUrl: null, intakeEnabled: false } }) : fallback(path, options));
    const view = await open(NewsroomUsers, { session: owner, locale });
    expect(view.get('.staff-intake-activation').text()).toContain(locale === 'ar' ? 'ينتظر ربط استمارة Google التفعيل' : 'Google form connection is waiting for activation');
    expect(view.get('.staff-intake nav a').attributes('href')).toBe('https://docs.google.com/forms/d/staff-form/viewform');
    await view.get('#newsroom-member-email').setValue('new@example.test'); await fillNames(view); await view.get('form').trigger('submit'); await flushPromises(); expect(writes()).toHaveLength(1); expect(writes()[0][0]).toBe('/api/admin/newsroom/members');
  });
  it('shows connected Google files and safe social profile links without submitting any access changes', async () => {
    responses = [response()]; const view = await open(StaffIntake, { session: owner }); expect(view.get('h2').text()).toBe('Staff form responses');
    expect(view.findAll('nav a')).toHaveLength(3); expect(view.get('.staff-intake-socials a').attributes('href')).toBe('https://www.instagram.com/rayan.staff/'); expect(writes()).toHaveLength(0);
  });
  it('accepts a new response only after confirmation and sends the captured profile revision without assigning a role', async () => {
    responses = [response()]; const view = await open(StaffIntake, { session: owner }); await button(view, 'Accept contact details').trigger('click'); expect(writes()).toHaveLength(0); expect(view.text()).toContain('Staff label in Google Contacts');
    await button(view, 'Confirm save profile').trigger('click'); await flushPromises(); expect(writes()).toHaveLength(1); expect(writes()[0][0]).toBe('/api/admin/newsroom/staff/intake/submission-one/accept'); expect(JSON.parse(String(writes()[0][1].body))).toEqual({ revision: 2, profileRevision: null }); expect(view.text()).toContain('Website access is managed separately'); expect(view.emitted('saved')).toHaveLength(1);
    await view.get('#staff-intake-filter').setValue('accepted'); expect(view.text()).toContain('Google Contacts · Queued'); expect(view.findAll('button').some(value => value.text() === 'Edit saved contact')).toBe(true);
  });
  it('requires explicit replacement of existing details and retains the response on a revision conflict', async () => {
    responses = [response({ currentProfile: contact(), profileRevision: 7 })]; const fallback = fixtures.request.getMockImplementation()!; fixtures.request.mockImplementation((path: string, options?: RequestInit) => path.endsWith('/accept') ? Promise.reject(new ApiError(409, 'revision_conflict')) : fallback(path, options));
    const view = await open(StaffIntake, { session: owner }); await button(view, 'Accept contact details').trigger('click'); expect(view.text()).toContain('Replace the saved contact details'); expect(writes()).toHaveLength(0); await button(view, 'Confirm replace').trigger('click'); await flushPromises();
    expect(JSON.parse(String(writes()[0][1].body))).toEqual({ revision: 2, profileRevision: 7 }); expect(view.find('[role="alert"]').exists()).toBe(true); expect(view.findAll('.staff-intake-response')).toHaveLength(1); expect(view.emitted('saved')).toBeUndefined();
  });
  it('dismisses a response after confirmation without changing the saved profile or access', async () => {
    responses = [response()]; const view = await open(StaffIntake, { session: owner }); await button(view, 'Dismiss').trigger('click'); expect(writes()).toHaveLength(0); await button(view, 'Confirm dismiss').trigger('click'); await flushPromises(); expect(writes()).toHaveLength(1); expect(writes()[0][0]).toBe('/api/admin/newsroom/staff/intake/submission-one/dismiss'); expect(JSON.parse(String(writes()[0][1].body))).toEqual({ revision: 2 }); expect(view.emitted('saved')).toBeUndefined();
  });
  it('retries and edits an accepted contact without requiring or assigning website membership', async () => {
    responses = [response({ state: 'accepted', currentProfile: contact(), profileRevision: 7 })];
    const view = await open(StaffIntake, { session: owner }); await view.get('#staff-intake-filter').setValue('accepted');
    await button(view, 'Edit saved contact').trigger('click'); expect(view.emitted('editProfile')?.[0]?.[0]).toMatchObject({ email: 'staff@example.test', revision: 7 }); expect(writes()).toHaveLength(0);
    await button(view, 'Retry contact sync').trigger('click'); await flushPromises(); expect(writes()).toHaveLength(1); expect(writes()[0][0]).toBe('/api/admin/newsroom/staff/profiles/staff%40example.test/retry'); expect(JSON.parse(String(writes()[0][1].body))).toEqual({ revision: 7 });
    responses[0].currentProfile!.contactSync.status = 'ambiguous'; await button(view, 'Reload responses').trigger('click'); await flushPromises(); expect(view.text()).toContain('Review required'); expect(view.findAll('button').some(value => value.text() === 'Retry contact sync')).toBe(false);
  });
  it('does not load or expose the response panel to a non-Owner', async () => { const view = await open(StaffIntake, { session: manager }); expect(view.find('section').exists()).toBe(false); expect(fixtures.request).not.toHaveBeenCalled(); });
  it('hides unsafe integration and social URLs returned by an invalid response', async () => {
    const fallback = fixtures.request.getMockImplementation()!; fixtures.request.mockImplementation((path: string, options?: RequestInit) => path.endsWith('/staff/intake') ? Promise.resolve({ submissions: [response({ socialLinks: { website: 'javascript:alert(1)' } })], integration: { formUrl: 'javascript:alert(1)', responseSheetUrl: 'https://attacker.example.test/private', folderUrl: 'https://user:password@drive.google.com/drive/folders/example' } }) : fallback(path, options));
    const view = await open(StaffIntake, { session: owner }); expect(view.findAll('a')).toHaveLength(0);
  });
});
