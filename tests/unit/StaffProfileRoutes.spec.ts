import { describe, expect, it, vi } from 'vitest';
vi.mock('../../src/pages/StaffProfile.vue', () => ({ default: { template: '<div>Staff profile</div>' } }));
import router from '../../src/router';

describe('stable staff profile navigation', () => {
  it.each(['ar', 'en'])('opens the profile directly in %s', async locale => {
    await router.push(`${locale === 'en' ? '/en' : ''}/team/CMS-Editor-1/`);
    expect(router.currentRoute.value.name).toBe('staff-profile');
    expect(router.currentRoute.value.params.id).toBe('CMS-Editor-1');
  });
  it('normalizes the route prefix and trailing slash without changing a case-sensitive staff ID', async () => {
    await router.push('/EN/TEAM/CMS-Editor-1?source=shared#biography');
    expect(router.currentRoute.value.fullPath).toBe('/en/team/CMS-Editor-1/?source=shared#biography');
  });
  it('preserves legacy language links on the same stable profile', async () => {
    await router.push('/team/CMS-Editor-1?lang=en&source=shared');
    expect(router.currentRoute.value.fullPath).toBe('/en/team/CMS-Editor-1/?source=shared');
  });
});
