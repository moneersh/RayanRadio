import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type DOMWrapper, type VueWrapper } from '@vue/test-utils';
import NewsroomRoles from '../src/NewsroomRoles.vue';
import { ApiError } from '../src/api';
import { DEFAULT_NEWSROOM_ROLES, NEWSROOM_CAPABILITIES } from '../../shared/newsroom-roles.mjs';
import type { AdminSession } from '../src/types';
import type { NewsroomRoleRecord } from '../src/newsroom';
const fixture = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('../src/api', async () => ({ ...await vi.importActual<typeof import('../src/api')>('../src/api'), request: fixture.request }));
const owner: AdminSession = { email: 'rayanfm90.2@gmail.com', csrfToken: 'fresh-role-token' };
let roles: NewsroomRoleRecord[];
const wrappers: VueWrapper[] = [];
const writes = () => fixture.request.mock.calls.filter(([, options]) => options?.method);
const button = (view: VueWrapper | DOMWrapper<Element>, label: string) => { const value = view.findAll('button').find(item => item.text() === label); if (!value) throw new Error(`Missing ${label}`); return value; };
async function open(locale: 'en' | 'ar' = 'en', session = owner) { const view = mount(NewsroomRoles, { props: { locale, session } }); wrappers.push(view); await flushPromises(); return view; }
function roleButton(view: VueWrapper, id: string, label: string) { return button(view.findAll('.newsroom-member-list li').find(row => row.text().includes(id))!, label); }
beforeEach(() => {
  roles = DEFAULT_NEWSROOM_ROLES.map(value => ({ ...value, permissions: [...value.permissions], active: true, builtIn: true, revision: 4, assignedCount: 2 }));
  fixture.request.mockReset().mockImplementation(async (path: string, options?: RequestInit) => {
    if (path === '/api/admin/session') return structuredClone(owner);
    if (path === '/api/admin/newsroom/roles' && !options?.method) return { roles: structuredClone(roles), capabilities: NEWSROOM_CAPABILITIES };
    if (options?.method === 'PUT') return { success: true };
    if (options?.method === 'DELETE') { const id = path.split('/').pop()!; roles = roles.map(value => value.id === id ? { ...value, active: false, deletedAt: '2026-12-25T10:00:00Z' } : value); return { deleted: true, id, assignedCount: 2 }; }
    throw Error(`Unexpected ${path}`);
  });
});
afterEach(() => { wrappers.splice(0).forEach(view => view.unmount()); vi.restoreAllMocks(); });

describe('Owner role catalog', () => {
  it.each(['en', 'ar'] as const)('shows a locked single Owner and bilingual role labels in %s', async locale => {
    roles.push({ ...roles[0], id: 'legacy-owner', nameEn: 'Legacy Owner', nameAr: 'مالك قديم', active: false, deletedAt: '2026-12-25T10:00:00Z' });
    const view = await open(locale);
    expect(view.get('#newsroom-role-id').attributes('maxlength')).toBe('80');
    expect(view.get('h1').text()).toBe(locale === 'ar' ? 'الأدوار والصلاحيات' : 'Roles and privileges');
    expect(view.get('.newsroom-owner-lock').find('button').exists()).toBe(false);
    expect(view.get('.newsroom-owner-lock').text()).toContain(locale === 'ar' ? 'مالك دائم واحد' : 'one permanent Owner');
    expect(view.findAll('.newsroom-member-list li strong').map(value => value.text())).toEqual(locale === 'ar' ? ['كاتب', 'ناشر', 'مذيع', 'مدير'] : ['Writer', 'Publisher', 'Broadcaster', 'Manager']);
    expect(view.findAll('input[type="checkbox"]').some(value => value.attributes('value') === 'newsroom.roles.manage')).toBe(false);
  });
  it('does not load a catalog for another account claiming owner-only privileges', async () => {
    const view = await open('en', { email: 'other@example.com', csrfToken: 'x', newsroomRole: 'manager', newsroomPermissions: ['newsroom.access', 'newsroom.roles.manage'], platformOwner: true });
    expect(view.find('form').exists()).toBe(false); expect(fixture.request).not.toHaveBeenCalled();
  });
  it('creates a custom role using an explicit profile preset and known privileges with a fresh token', async () => {
    const view = await open();
    await view.get('#newsroom-role-id').setValue('weekend-publisher'); await view.get('#newsroom-role-en').setValue('Weekend Publisher'); await view.get('#newsroom-role-ar').setValue('ناشر نهاية الأسبوع');
    await view.get('#newsroom-role-profile').setValue('publisher'); await button(view, 'Apply profile privileges').trigger('click');
    await view.get('form').trigger('submit'); await flushPromises();
    expect(writes()).toHaveLength(1);
    expect(JSON.parse(String(writes()[0][1].body))).toMatchObject({ id: 'weekend-publisher', nameEn: 'Weekend Publisher', nameAr: 'ناشر نهاية الأسبوع', profile: 'publisher', permissions: [...DEFAULT_NEWSROOM_ROLES[1].permissions], active: true });
    expect(writes()[0][1].headers['X-CSRF-Token']).toBe('fresh-role-token');
  });
  it('preserves changed fields and revision after a conflict and never retries', async () => {
    const fallback = fixture.request.getMockImplementation()!;
    fixture.request.mockImplementation((path: string, options?: RequestInit) => options?.method ? Promise.reject(new ApiError(409, 'revision_conflict')) : fallback(path, options));
    const view = await open(); await roleButton(view, 'publisher', 'Edit').trigger('click'); await view.get('#newsroom-role-en').setValue('Changed publisher');
    await view.get('form').trigger('submit'); await flushPromises();
    expect(writes()).toHaveLength(1); expect(JSON.parse(String(writes()[0][1].body)).revision).toBe(4);
    expect(view.get('#newsroom-role-en').element).toHaveProperty('value', 'Changed publisher'); expect(view.get('[role="alert"]').text()).toContain('record changed');
  });
  it('keeps unsaved privileges when refreshing and blocks switching to another role', async () => {
    const view = await open(); await view.get('#newsroom-role-en').setValue('Unsaved role'); await button(view, 'Reload').trigger('click'); await flushPromises();
    expect(view.get('#newsroom-role-en').element).toHaveProperty('value', 'Unsaved role');
    await roleButton(view, 'publisher', 'Edit').trigger('click'); expect(view.get('[role="alert"]').text()).toContain('Save or cancel'); expect(writes()).toHaveLength(0);
  });
  it('names a removed role, warns affected accounts, requires confirmation and sends its revision', async () => {
    const view = await open(); await roleButton(view, 'broadcaster', 'Remove role').trigger('click');
    expect(writes()).toHaveLength(0); expect(view.get('.newsroom-role-delete').text()).toContain('Broadcaster (broadcaster)'); expect(view.get('.newsroom-role-delete').text()).toContain('2 assigned accounts will lose access');
    await button(view, 'Confirm removal').trigger('click'); await flushPromises();
    expect(writes()[0][0]).toBe('/api/admin/newsroom/roles/broadcaster'); expect(JSON.parse(String(writes()[0][1].body))).toEqual({ revision: 4 });
    expect(view.findAll('.newsroom-member-list li').find(value => value.text().includes('broadcaster'))!.text()).toContain('Removed');
    expect(view.findAll('.newsroom-member-list li').find(value => value.text().includes('broadcaster'))!.find('button').exists()).toBe(false);
  });
  it('blocks reserved Owner ID and privilege combinations missing prerequisites', async () => {
    const view = await open(); await view.get('#newsroom-role-id').setValue('owner'); await view.get('form').trigger('submit'); expect(writes()).toHaveLength(0);
    await view.get('#newsroom-role-id').setValue('custom'); await view.get('input[value="newsroom.access"]').setValue(false); await view.get('form').trigger('submit');
    expect(writes()).toHaveLength(0); expect(view.get('[role="alert"]').text()).toContain('Include Newsroom access');
  });
});
