import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import App from '../src/App.vue';
import { HR_PERMISSIONS } from '../src/hr/types';
import type { AdminSession } from '../src/types';

vi.mock('../src/hr/HRWorkspace.vue', () => ({ default: { props: ['session'], template: '<section data-hr-workspace>HR private workspace {{ session.email }}</section>' } }));
vi.mock('../src/EmployeeProfiles.vue', () => ({ default: { template: '<section data-cms-employees>Employee profiles</section>' } }));
const json = (data: unknown) => new Response(JSON.stringify(data), { headers: { 'Content-Type': 'application/json' } });
const main: AdminSession = { email: 'rayanfm90.2@gmail.com', csrfToken: 'main-test', hrRole: 'super_admin', hrPermissions: [...HR_PERMISSIONS], cmsAccess: true };
const reviewer: AdminSession = { email: 'approved.reviewer@example.com', csrfToken: 'reviewer-test', hrRole: 'hr_reviewer', hrPermissions: ['hr.access', 'hr.opportunities.read', 'hr.applications.read', 'hr.applications.review', 'hr.files.download'], cmsAccess: false };

describe('HR workspace shell permissions', () => {
  let view: VueWrapper | undefined;
  let session: AdminSession;
  beforeEach(() => {
    session = { ...main };
    window.history.replaceState(null, '', '/#/opportunities');
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    vi.stubGlobal('fetch', vi.fn(async (path: string) => path === '/api/admin/session' ? json(session) : json({})));
  });
  afterEach(() => { view?.unmount(); view = undefined; vi.restoreAllMocks(); vi.unstubAllGlobals(); window.history.replaceState(null, '', '/'); });

  it('adds the English Opportunities primary navigation and passes the verified session', async () => {
    view = mount(App); await flushPromises();
    expect(view.get('a[href="#/opportunities"]').text()).toBe('Opportunities');
    expect(view.get('[data-hr-workspace]').text()).toContain(main.email);
    expect(view.find('a[href="#/employees"]').exists()).toBe(true);
  });

  it('restricts an HR reviewer to the HR workspace even when opening a content URL', async () => {
    session = { ...reviewer };
    window.history.replaceState(null, '', '/#/employees');
    view = mount(App); await flushPromises();
    expect(view.get('[data-hr-workspace]').text()).toContain(reviewer.email);
    expect(view.find('[data-cms-employees]').exists()).toBe(false);
    expect(view.find('a[href="#/employees"]').exists()).toBe(false);
    expect(view.find('a[href="#/analytics/website"]').exists()).toBe(false);
    expect(view.get('nav[aria-label="CMS sections"]').findAll('a')).toHaveLength(1);
    expect(window.location.hash).toBe('#/opportunities');
  });

  it('rejects an unrecognized account without an explicit verified HR role and access permission', async () => {
    session = { email: 'not-approved@example.com', csrfToken: 'test' };
    view = mount(App); await flushPromises();
    expect(view.find('.cms-login').exists()).toBe(true);
    expect(view.find('[data-hr-workspace]').exists()).toBe(false);
  });

  it('clears the protected workspace when HR access is revoked during session revalidation', async () => {
    session = { ...reviewer };
    view = mount(App); await flushPromises();
    expect(view.find('[data-hr-workspace]').exists()).toBe(true);
    session = { ...reviewer, hrPermissions: [] };
    window.dispatchEvent(new Event('focus')); await flushPromises();
    expect(view.find('[data-hr-workspace]').exists()).toBe(false);
    expect(view.find('.cms-login').exists()).toBe(true);
  });
});
