import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('../../src/pages/team/StaffProfile.vue', () => ({ default: { template: '<div>Staff profile</div>' } }));
import router from '../../src/app/router';
import { setPublishedStaff } from '../../src/seo/site';

beforeEach(() => setPublishedStaff([{
  id: 'CMS-Editor-1', profileSlug: 'nadia_qadi', profileAliases: ['nadia_legacy'],
  nameAr: 'نادية القاضي', nameEn: 'Nadia Qadi', positionAr: 'محررة', positionEn: 'Editor',
  image: '', bio: { ar: '', en: '' },
}]));
afterEach(() => setPublishedStaff([]));

describe('stable staff profile navigation', () => {
  it.each(['ar', 'en'])('opens the dedicated team directory in %s', async locale => {
    await router.push({ path: `${locale === 'en' ? '/en' : ''}/team/`, force: true });
    expect(router.currentRoute.value.name).toBe('team');
    expect(router.currentRoute.value.path).toBe(`${locale === 'en' ? '/en' : ''}/team/`);
  });
  it('normalizes a directory route without changing a profile identifier', async () => {
    await router.push('/EN/TEAM?source=shared#staff-team-title');
    expect(router.currentRoute.value.fullPath).toBe('/en/team/?source=shared#staff-team-title');
  });
  it.each(['ar', 'en'])('opens the profile directly in %s', async locale => {
    await router.push({ path: `${locale === 'en' ? '/en' : ''}/team/nadia_qadi/`, force: true });
    expect(router.currentRoute.value.name).toBe('staff-profile');
    expect(router.currentRoute.value.params.id).toBe('nadia_qadi');
  });
  it('resolves a legacy ID while normalizing the route prefix and trailing slash', async () => {
    await router.push('/EN/TEAM/CMS-Editor-1?source=shared#biography');
    expect(router.currentRoute.value.fullPath).toBe('/en/team/nadia_qadi/?source=shared#biography');
  });
  it('preserves legacy language links on the same stable profile', async () => {
    await router.push('/team/CMS-Editor-1?lang=en&source=shared');
    expect(router.currentRoute.value.fullPath).toBe('/en/team/nadia_qadi/?source=shared');
  });
  it('resolves a previous name alias to the current name URL', async () => {
    await router.push('/team/nadia_legacy/?source=old-link');
    expect(router.currentRoute.value.fullPath).toBe('/team/nadia_qadi/?source=old-link');
  });
  it('does not guess a person by changing the case of a legacy ID', async () => {
    await router.push('/team/cms-editor-1/');
    expect(router.currentRoute.value.path).toBe('/team/cms-editor-1/');
  });
});
