import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Opportunity, RecruitmentPublicSettings } from '../../src/features/careers/types/hr';
import { CareersError, MAX_RESUME_BYTES, createSubmissionKey, fetchCareers, fetchOpportunity, isOpportunityOpen, opportunityHtml, parseCareersDocument, parseOpportunityDocument, rememberApplicationReceipt, resumeError, submitApplication, takeApplicationReceipt } from '../../src/features/careers/services/careersApi';

const opportunity: Opportunity = { id: 'position', slug: 'radio-presenter', title: 'Radio presenter', title_ar: 'مقدم برامج', description: '<p>Tell stories.</p>', description_ar: '<p>شاركنا القصص.</p>', department: 'Programs', opportunity_type: 'employment', employment_type: 'part_time', work_arrangement: 'on_site', location: 'As-Suwayda', location_ar: 'السويداء', responsibilities: '', responsibilities_ar: '', qualifications: '', qualifications_ar: '', vacancies: 1, cover_letter_required: true, language: 'ar', status: 'published', application_deadline: '2099-01-01T00:00:00.000Z', published_at: '2026-01-01T00:00:00.000Z', updated_at: '2026-01-02T00:00:00.000Z', revision: 1 };
const settings: RecruitmentPublicSettings = { turnstile_site_key: 'test-site-key', privacy_policy_version: 'recruitment-v1', privacy_notice_ar: 'نستخدم معلوماتك لأغراض طلب التوظيف.', privacy_notice_en: 'We use your information for your recruitment application.', retention_months: 12, accepting_applications: true, max_resume_bytes: MAX_RESUME_BYTES, accepted_resume_extensions: ['pdf', 'doc', 'docx', 'rtf', 'txt', 'odt'] };
const response = (value: unknown, status = 200) => ({ ok: status === 200, status, json: async () => value }) as Response;

beforeEach(() => { vi.stubEnv('VITE_CAREERS_API_BASE_URL', ''); });
afterEach(() => { takeApplicationReceipt(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe('public Careers data and privacy boundary', () => {
  it('uses only public feeds, no credentials, no redirect following, and no source-code positions', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(response({ opportunities: [], settings })).mockResolvedValueOnce(response({ opportunity, settings }));
    vi.stubGlobal('fetch', fetch);
    expect((await fetchCareers()).opportunities).toEqual([]);
    expect((await fetchOpportunity(opportunity.slug)).opportunity.title_ar).toBe('مقدم برامج');
    expect(fetch.mock.calls.map(([path]) => path)).toEqual(['/api/careers', '/api/careers/radio-presenter']);
    expect(fetch.mock.calls[0][1]).toMatchObject({ method: 'GET', credentials: 'omit', redirect: 'manual', cache: 'no-store', headers: { Accept: 'application/json' } });
    expect(fetch.mock.calls[0][1].signal).toBeInstanceOf(AbortSignal);
  });

  it('validates whole documents and refuses draft listings, bad slugs, incomplete or duplicate records', () => {
    for (const value of [null, {}, { opportunities: [opportunity] }, { opportunities: [{ ...opportunity, status: 'draft' }], settings }, { opportunities: [opportunity, opportunity], settings }, { opportunities: [{ ...opportunity, slug: '../admin' }], settings }, { opportunities: [opportunity], settings: { ...settings, accepted_resume_extensions: ['exe'] } }]) {
      expect(() => parseCareersDocument(value)).toThrow();
    }
    expect(parseOpportunityDocument({ opportunity: { ...opportunity, status: 'closed' }, settings }).opportunity.status).toBe('closed');
  });

  it('keeps only the approved public fields rather than propagating accidental private metadata', () => {
    const result = parseCareersDocument({ opportunities: [{ ...opportunity, applicants: [{ email: 'private@example.org' }], created_by: 'private@example.org' }], settings: { ...settings, hr_notification_email: 'private@example.org' } });
    expect(JSON.stringify(result)).not.toContain('private@example.org');
  });

  it('renders only safe editorial formatting and HTTPS links', () => {
    const html = opportunityHtml('<p onclick="steal()">Hello <strong>team</strong></p><script>steal()</script><iframe src="https://bad.example"></iframe><img src="x" onerror="steal()"><a href="javascript:steal()">Unsafe</a><a href="https://rayanfm.net/careers/" style="color:red">Safe</a>');
    const container = document.createElement('div'); container.innerHTML = html;
    expect(container.querySelector('strong')?.textContent).toBe('team');
    expect(container.querySelector('script,iframe,img,[onclick],[onerror],[style]')).toBeNull();
    expect(container.querySelector('a')?.getAttribute('href')).toBeNull();
    expect(container.querySelectorAll('a')[1].getAttribute('href')).toBe('https://rayanfm.net/careers/');
  });

  it('honors publication status, deadline and recruitment availability before offering an application', () => {
    expect(isOpportunityOpen(opportunity, settings, Date.parse('2026-12-11'))).toBe(true);
    expect(isOpportunityOpen({ ...opportunity, status: 'closed' }, settings)).toBe(false);
    expect(isOpportunityOpen({ ...opportunity, application_deadline: '2026-01-01T00:00:00Z' }, settings)).toBe(false);
    expect(isOpportunityOpen(opportunity, { ...settings, accepting_applications: false })).toBe(false);
  });

  it('checks all six resume extensions and the complete 10 MB boundary without reading file content', () => {
    expect(resumeError(null)).toBe('required');
    for (const extension of settings.accepted_resume_extensions) expect(resumeError(new File(['cv'], `resume.${extension.toUpperCase()}`), settings)).toBeNull();
    expect(resumeError(new File(['malicious'], 'resume.exe'))).toBe('format');
    expect(resumeError(new File([], 'empty.pdf'))).toBe('size');
    const limit = new File([new Uint8Array(MAX_RESUME_BYTES)], 'limit.pdf');
    expect(resumeError(limit)).toBeNull();
    expect(resumeError(new File([limit, 'x'], 'too-large.pdf'))).toBe('size');
  });

  it('submits multipart data to the fixed position and preserves the same idempotency key for a retry', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(response({ error: 'upstream_failed' }, 503)).mockResolvedValueOnce(response({ success: true, application_reference: 'RFM-2026-000001', position: 'Radio presenter', status: 'submitted', email: 'private@example.org' }));
    vi.stubGlobal('fetch', fetch);
    const form = new FormData(); form.append('submission_key', createSubmissionKey()); form.append('email', 'private@example.org');
    await expect(submitApplication('radio-presenter', form)).rejects.toBeInstanceOf(CareersError);
    const accepted = await submitApplication('radio-presenter', form);
    expect(fetch.mock.calls[0][0]).toBe('/api/careers/radio-presenter/apply');
    expect(fetch.mock.calls[0][1].body).toBe(form);
    expect(fetch.mock.calls[0][1].body.get('submission_key')).toBe(fetch.mock.calls[1][1].body.get('submission_key'));
    expect(fetch.mock.calls[0][1].headers).not.toHaveProperty('Content-Type');
    expect(accepted).not.toHaveProperty('email');
  });

  it('uses a UUID and keeps confirmation details in tab memory rather than browser storage or URLs', () => {
    expect(createSubmissionKey()).toMatch(/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/);
    const local = vi.spyOn(Storage.prototype, 'setItem');
    rememberApplicationReceipt({ success: true, application_reference: 'RFM-2026-000001', position: 'Radio presenter', status: 'submitted' });
    expect(takeApplicationReceipt()?.application_reference).toBe('RFM-2026-000001');
    expect(takeApplicationReceipt()).toBeNull();
    expect(local).not.toHaveBeenCalled(); local.mockRestore();
  });
});
