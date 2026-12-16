import { describe, expect, it, vi } from 'vitest';
import programs from '../../deployment/cms/seed/programs.json';

vi.mock('../../src/pages/programs/ProgramDetailsPage.vue', () => ({ default: { template: '<div>Program</div>' } }));

import router from '../../src/app/router';
import { setPublishedPrograms } from '../../src/seo/site';
setPublishedPrograms(programs);

const first = programs.find(program => program.isActive)!;

describe('canonical program navigation', () => {
  for (const locale of ['ar', 'en']) {
    const prefix = locale === 'en' ? '/en' : '';
    it(`preserves old numeric links, query and anchor in ${locale}`, async () => {
      await router.push(`${prefix}/programs/${first.id}?source=share#description`);
      expect(router.currentRoute.value.path).toBe(`${prefix}/programs/${first.slug}/`);
      expect(router.currentRoute.value.query).toEqual({ source: 'share' });
      expect(router.currentRoute.value.hash).toBe('#description');
    });

    it(`opens descriptive URLs directly in ${locale}`, async () => {
      await router.push(`${prefix}/programs/${first.slug}/`);
      expect(router.currentRoute.value.name).toBe('program-details');
      expect(router.currentRoute.value.params.id).toBe(first.slug);
    });
  }

  it('preserves the requested locale when opening a legacy language link', async () => {
    await router.push(`/programs/${first.id}?lang=en&source=legacy#description`);
    expect(router.currentRoute.value.fullPath).toBe(`/en/programs/${first.slug}/?source=legacy#description`);
  });

  it('does not guess a program for an unknown identifier', async () => {
    await router.push('/programs/not-a-real-program/');
    expect(router.currentRoute.value.path).toBe('/programs/not-a-real-program/');
  });
});
