import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../src/pages/Contact.vue', () => ({ default: { template: '<div>Contact</div>' } }));
vi.mock('../../src/pages/Home.vue', () => ({ default: { template: '<div>Home</div>' } }));

import router from '../../src/router';

describe('previously published Arabic contact URL', () => {
  beforeEach(async () => { await router.push('/'); });

  it.each(['/اتصل-بنا/', '/اتصل-بنا', encodeURI('/اتصل-بنا/')])('opens the current contact page from %s while retaining query and anchor', async path => {
    await router.push(`${path}?source=legacy#contact-form`);
    expect(router.currentRoute.value.name).toBe('contact');
    expect(router.currentRoute.value.fullPath).toBe('/contact/?source=legacy#contact-form');
  });

  it.each(['ar', 'en'])('respects the legacy %s language choice', async locale => {
    await router.push(`${encodeURI('/اتصل-بنا/')}?lang=${locale}&source=legacy#contact-form`);
    expect(router.currentRoute.value.name).toBe('contact');
    expect(router.currentRoute.value.fullPath).toBe(`${locale === 'en' ? '/en' : ''}/contact/?source=legacy#contact-form`);
  });

  it('keeps unknown Arabic paths as missing pages', async () => {
    await router.push('/صفحة-غير-موجودة/');
    expect(router.currentRoute.value.name).toBe('NotFound');
  });
});
