import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { isPrivateRecruitmentPath, requiresPrivateDocumentNavigation } from '../../src/features/careers/utils/recruitmentPrivacy';

const bootstrap = readFileSync('index.html', 'utf8').match(/<script data-analytics-bootstrap>([\s\S]*?)<\/script>/)?.[1] || '';
afterEach(() => { vi.unstubAllGlobals(); });

describe('recruitment privacy boundary', () => {
  it('recognizes form and receipt routes in either language and case, independent of query parameters', () => {
    for (const path of ['/careers/radio-host/apply/', '/en/careers/radio-host/apply?retry=1', '/careers/success/', '/EN/CAREERS/RADIO-HOST/APPLY/']) expect(isPrivateRecruitmentPath(path)).toBe(true);
    for (const path of ['/', '/careers/', '/en/careers/radio-host/', '/about/']) expect(isPrivateRecruitmentPath(path)).toBe(false);
  });

  it('forces a new document when crossing into or out of a private form', () => {
    vi.stubGlobal('__RAYAN_HR_PRIVATE__', false);
    expect(requiresPrivateDocumentNavigation('/careers/host/apply/')).toBe(true);
    expect(requiresPrivateDocumentNavigation('/careers/host/')).toBe(false);
    vi.stubGlobal('__RAYAN_HR_PRIVATE__', true);
    expect(requiresPrivateDocumentNavigation('/en/careers/host/apply/')).toBe(false);
    expect(requiresPrivateDocumentNavigation('/careers/success/')).toBe(false);
    expect(requiresPrivateDocumentNavigation('/careers/')).toBe(true);
  });

  it('does not even insert the Google container or queue events on private first loads or legacy redirects', () => {
    expect(bootstrap).toContain('__RAYAN_HR_PRIVATE__');
    for (const path of ['/careers/host/apply/', '/en/careers/success/', '/EN/CAREERS/HOST/APPLY/', '/?/careers/host/apply/']) {
      const dom = new JSDOM('<html><head></head><body></body></html>', { url: 'https://rayanfm.net' + path, runScripts: 'outside-only' });
      dom.window.eval(bootstrap);
      expect(dom.window.document.querySelector('script[src]')).toBeNull();
      expect((dom.window as unknown as { dataLayer: unknown[] }).dataLayer).toEqual([]);
      dom.window.close();
    }
    const legacy = new JSDOM('<html><head></head><body></body></html>', { url: 'https://rayanfm.net/', runScripts: 'outside-only' });
    legacy.window.sessionStorage.setItem('spa-redirect', '/en/careers/host/apply/');
    legacy.window.eval(bootstrap);
    expect(legacy.window.document.querySelector('script[src]')).toBeNull();
    legacy.window.close();
  });

  it('retains the existing Google container on ordinary public pages', () => {
    const dom = new JSDOM('<html><head></head><body></body></html>', { url: 'https://rayanfm.net/careers/', runScripts: 'outside-only' });
    dom.window.eval(bootstrap);
    expect(dom.window.document.querySelector('script[src]')?.getAttribute('src')).toBe('https://www.googletagmanager.com/gtm.js?id=GTM-K5H322X8');
    expect((dom.window as unknown as { dataLayer: unknown[] }).dataLayer.length).toBe(1);
    dom.window.close();
  });

  it('keeps the production Google container off local development and preview origins', () => {
    for (const origin of ['http://localhost:3000', 'http://127.0.0.1:4173', 'http://127.4.5.6:3000', 'http://[::1]:3000']) {
      const dom = new JSDOM('<html><head></head><body></body></html>', { url: origin + '/en/programs/', runScripts: 'outside-only' });
      dom.window.eval(bootstrap);
      expect(dom.window.document.querySelector('script[src]')).toBeNull();
      expect((dom.window as unknown as { dataLayer: unknown[] }).dataLayer).toEqual([]);
      dom.window.close();
    }
  });
});
