import { afterEach, describe, expect, it, vi } from 'vitest';
import { transformVNodeArgs } from 'vue';
import { render } from '../../src/entry-prerender';
import { activeOpportunities, activePrograms, pageSeo, setPublishedOpportunities, setPublishedPrograms } from '../../src/seo/site';
import { parseCareersDocument } from '../../src/features/careers/services/careersApi';
import settingsDocument from '../fixtures/careers.json';
import programsPage from '../../deployment/cms/seed/programs-page.json';

const opportunities = [{ id: 'server-rendered-position', slug: 'current-position', title: 'Current media opportunity', title_ar: 'فرصة إعلامية حالية', description: '<p>Published editorial details from the CMS.</p>', description_ar: '<p>تفاصيل منشورة من لوحة الإدارة.</p>', department: 'Programs', opportunity_type: 'employment', employment_type: 'part_time', work_arrangement: 'remote', location: '', location_ar: '', responsibilities: '<ul><li>Produce radio stories.</li></ul>', responsibilities_ar: '<ul><li>إنتاج قصص إذاعية.</li></ul>', qualifications: '', qualifications_ar: '', vacancies: 2, cover_letter_required: true, language: 'ar', status: 'published', application_deadline: '2099-01-01T00:00:00.000Z', published_at: '2026-01-01T00:00:00.000Z', updated_at: '2026-01-02T00:00:00.000Z', revision: 1 }];
const programs = [...activePrograms], previousOpportunities = [...activeOpportunities];
afterEach(() => { setPublishedPrograms(programs); setPublishedOpportunities(previousOpportunities); vi.unstubAllGlobals(); });

describe('published Careers HTML before JavaScript', () => {
  it.each(['ar', 'en'] as const)('renders current CMS positions and details from the validated public snapshot (%s)', async locale => {
    transformVNodeArgs();
    vi.stubGlobal('DOMParser', undefined);
    const careers = parseCareersDocument({ ...settingsDocument, opportunities });
    const content = { programs: { programs: [], page: { ...programsPage, revision: 1 } }, careers, warnings: [] };
    const prefix = locale === 'en' ? '/en' : '';
    const listing = await render(`${prefix}/careers/`, locale, content);
    expect(listing).toContain(locale === 'ar' ? 'فرصة إعلامية حالية' : 'Current media opportunity');
    expect(listing).toContain(`${prefix}/careers/current-position/`);
    expect(listing).not.toContain(locale === 'ar' ? 'جارٍ تحميل الفرص' : 'Loading opportunities');
    const detail = await render(`${prefix}/careers/current-position/`, locale, content);
    expect(detail).toContain(locale === 'ar' ? 'تفاصيل منشورة من لوحة الإدارة.' : 'Published editorial details from the CMS.');
    expect(detail).toContain(locale === 'ar' ? 'إنتاج قصص إذاعية.' : 'Produce radio stories.');
    expect(detail).toContain('<ul>');
    expect(detail).not.toContain('&lt;p&gt;');
    expect(pageSeo('/careers/current-position', locale).noindex).toBe(false);
    expect(pageSeo('/careers/current-position/apply', locale).noindex).toBe(true);
    expect(pageSeo('/careers/success', locale).noindex).toBe(true);
  });
});
