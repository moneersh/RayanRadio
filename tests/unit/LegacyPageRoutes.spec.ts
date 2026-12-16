import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../src/pages/contact/main.vue', () => ({ default: { template: '<div>Contact</div>' } }));
vi.mock('../../src/pages/home/main.vue', () => ({ default: { template: '<div>Home</div>' } }));
vi.mock('../../src/pages/privacy-policy/main.vue', () => ({ default: { template: '<div>Privacy policy</div>' } }));

import router from '../../src/app/router';

const legacyPages = [
  { path: '/اتصل-بنا/', target: '/contact/', name: 'contact', hash: '#contact-form' },
  { path: '/Home/', target: '/', name: 'home', hash: '#welcome' },
  { path: '/PrivacyPolicy/', target: '/privacy-policy/', name: 'privacy-policy', hash: '#privacy' },
];

describe.each(legacyPages)('previously published $path', legacy => {
  beforeEach(async () => { await router.push('/'); });

  const variants = [...new Set([legacy.path, legacy.path.slice(0, -1), encodeURI(legacy.path)])];
  it.each(variants)('opens the current page from %s while retaining query and anchor', async path => {
    await router.push(`${path}?source=legacy${legacy.hash}`);
    expect(router.currentRoute.value.name).toBe(legacy.name);
    expect(router.currentRoute.value.fullPath).toBe(`${legacy.target}?source=legacy${legacy.hash}`);
  });

  it.each(['ar', 'en'])('respects the legacy %s language choice', async locale => {
    await router.push(`${encodeURI(legacy.path)}?lang=${locale}&source=legacy${legacy.hash}`);
    expect(router.currentRoute.value.name).toBe(legacy.name);
    expect(router.currentRoute.value.fullPath).toBe(`${locale === 'en' ? '/en' : ''}${legacy.target}?source=legacy${legacy.hash}`);
  });
});

it('keeps unknown Arabic paths as missing pages', async () => {
  await router.push('/صفحة-غير-موجودة/');
  expect(router.currentRoute.value.name).toBe('NotFound');
});
