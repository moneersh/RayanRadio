import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import HRWorkspace from '../src/hr/HRWorkspace.vue';
import OpportunityEditor from '../src/hr/OpportunityEditor.vue';
import ApplicantDetails from '../src/hr/ApplicantDetails.vue';
import HRSettings from '../src/hr/HRSettings.vue';
import { HR_PERMISSIONS, blankOpportunity, type ApplicationDetail, type Opportunity } from '../src/hr/types';
import { safeRichText } from '../src/hr/richText';
import type { AdminSession } from '../src/types';

const session: AdminSession = { email: 'rayanfm90.2@gmail.com', csrfToken: 'hr-test-csrf', hrRole: 'super_admin', cmsAccess: true, hrPermissions: [...HR_PERMISSIONS] };
const reviewer: AdminSession = { email: 'reviewer@example.com', csrfToken: 'reviewer-test-csrf', hrRole: 'hr_reviewer', cmsAccess: false, hrPermissions: ['hr.access', 'hr.opportunities.read', 'hr.applications.read', 'hr.applications.review', 'hr.files.download'] };
const opportunity = (): Opportunity => ({ ...blankOpportunity(), id: 'position-one', title: 'Radio Presenter', title_ar: 'مقدم برامج', description: '<p>Present engaging radio programs.</p>', description_ar: '<p>إعداد وتقديم برامج إذاعية.</p>', slug: 'radio-presenter', revision: 3, status: 'draft', application_count: 2 });
const application = (): ApplicationDetail => ({
  application: { id: 'app-one', revision: 4, opportunity_id: 'position-one', opportunity_title: 'Radio Presenter', application_reference: 'RFM-2026-000001', first_name: 'Test', last_name: 'Applicant', email: 'candidate@example.com', phone: '', cover_letter: '<script>Not executable cover letter</script>', submitted_at: '2026-12-11T12:00:00Z', status: 'under_review', assigned_to: reviewer.email, rating: null, privacy_policy_version: 'hr-1', consent_at: '2026-12-11T12:00:00Z' },
  files: [{ id: 'file-one', original_filename: 'resume.pdf', mime_type: 'application/pdf', file_size: 2048, scan_status: 'pending' }],
  notes: [], history: [{ id: 'history-one', new_status: 'submitted', changed_at: '2026-12-11T12:00:00Z' }],
});
const settings = () => ({ revision: 1, privacy_policy_version: 'hr-1', privacy_notice_ar: 'خصوصية التوظيف', privacy_notice_en: 'Recruitment privacy', retention_months: 12, accepting_applications: false, hr_notification_email: session.email, scanner_configured: false, email_configured: false });
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } });

describe('HR recruitment management', () => {
  let view: VueWrapper | undefined;
  let saved: Opportunity;
  let detail: ApplicationDetail;
  let writes: { path: string; method: string; body: Record<string, unknown>; headers: HeadersInit | undefined }[];
  beforeEach(() => {
    window.history.replaceState(null, '', '/#/opportunities');
    saved = opportunity(); detail = application(); writes = [];
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    vi.stubGlobal('fetch', vi.fn(async (path: string, options: RequestInit = {}) => {
      const url = new URL(path, 'https://admin.rayanfm.net');
      if (url.pathname === '/api/admin/session') return json(session);
      if (options.method) {
        const body = JSON.parse(String(options.body || '{}')) as Record<string, unknown>;
        writes.push({ path, method: options.method, body, headers: options.headers });
        if (url.pathname.endsWith('/notes')) { detail.notes.push({ id: 'note-one', author_id: session.email, note: String(body.note), created_at: '2026-12-11T13:00:00Z' }); return json({ note: detail.notes[0] }); }
        if (url.pathname.endsWith('/applications/app-one')) { Object.assign(detail.application, body, { revision: detail.application.revision + 1 }); return json(detail); }
        if (url.pathname.endsWith('/settings')) return json({ settings: { ...settings(), ...body, revision: 2 } });
        if (/\/(publish|close|archive)$/.test(url.pathname)) {
          saved.status = url.pathname.endsWith('/publish') ? 'published' : url.pathname.endsWith('/close') ? 'closed' : 'archived'; saved.revision++;
        } else if (url.pathname.includes('/opportunities')) saved = { ...saved, ...body, revision: saved.revision + 1 } as Opportunity;
        return json({ opportunity: { ...saved } });
      }
      if (url.pathname.endsWith('/dashboard')) return json({ counts: { total_applications: 0, open_opportunities: 0, under_review: 0, selected: 0, hired: 0 }, funnel: [], byDepartment: [], averageTimeToHire: null });
      if (url.pathname.endsWith('/reviewers')) return json({ reviewers: [{ email: reviewer.email, role: 'hr_reviewer' }] });
      if (url.pathname.endsWith('/members')) return json({ members: [], super_admin: session.email });
      if (url.pathname.endsWith('/settings')) return json({ settings: settings() });
      if (url.pathname.endsWith('/applications/app-one')) return json(structuredClone(detail));
      if (url.pathname.endsWith('/applications')) return json({ applications: [detail.application], total: 1, page: 1, pageSize: 25 });
      if (url.pathname.endsWith('/opportunities/position-one')) return json({ opportunity: { ...saved } });
      if (url.pathname.endsWith('/opportunities')) return json({ opportunities: [{ ...saved }], total: 1, page: 1, pageSize: 25 });
      throw Error(`Unexpected HR request: ${path}`);
    }));
  });
  afterEach(() => { view?.unmount(); view = undefined; vi.restoreAllMocks(); vi.unstubAllGlobals(); window.history.replaceState(null, '', '/'); });
  const open = async () => { view = mount(HRWorkspace, { props: { session } }); await flushPromises(); return view; };
  const button = (wrapper: VueWrapper, text: string) => wrapper.findAll('button').find(item => item.text() === text)!;

  it('uses real dashboard zero counts and keeps all administrator-facing navigation English', async () => {
    const wrapper = await open();
    expect(wrapper.get('h1').text()).toBe('Opportunities');
    expect(wrapper.findAll('.hr-stat strong').map(item => item.text())).toEqual(['0', '0', '0', '0']);
    expect(wrapper.text()).toContain('No completed hires yet');
    expect(wrapper.get('nav[aria-label="Opportunities sections"]').text()).toContain('Recruitment settings');
    expect(vi.mocked(fetch).mock.calls[0][0]).toBe('/api/admin/hr/dashboard');
  });

  it('filters and paginates per-position applications without exposing public document links', async () => {
    const wrapper = await open();
    await button(wrapper, 'All opportunities').trigger('click'); await flushPromises();
    await button(wrapper, 'View applications').trigger('click'); await flushPromises();
    await wrapper.get('#hr-search').setValue('candidate@example.com');
    await wrapper.get('#hr-filter-status').setValue('under_review');
    await wrapper.get('form.hr-filters').trigger('submit'); await flushPromises();
    const paths = vi.mocked(fetch).mock.calls.map(call => String(call[0]));
    const requested = new URL(paths.at(-1)!, 'https://admin.rayanfm.net');
    expect(requested.pathname).toBe('/api/admin/hr/opportunities/position-one/applications');
    expect(requested.searchParams.get('q')).toBe('candidate@example.com');
    expect(requested.searchParams.get('status')).toBe('under_review');
    expect(requested.searchParams.get('page_size')).toBe('25');
    expect(wrapper.find('a[href*="resume"]').exists()).toBe(false);
  });

  it('saves Arabic and English opportunity content before publishing the saved revision', async () => {
    view = mount(OpportunityEditor, { props: { session, opportunity: null } }); await flushPromises();
    await view.get('#hr-title-ar').setValue('فرصة جديدة');
    await view.get('#hr-title').setValue('New Radio Position');
    const rich = view.get('#hr-description-ar'); rich.element.innerHTML = '<p>معلومات <strong>الفرصة</strong></p>'; await rich.trigger('input');
    await button(view, 'Publish').trigger('click'); await flushPromises();
    expect(writes.map(item => item.method)).toEqual(['POST', 'POST']);
    expect(writes[0]).toMatchObject({ path: '/api/admin/hr/opportunities', body: { title_ar: 'فرصة جديدة', title: 'New Radio Position', slug: 'new-radio-position', description_ar: '<p>معلومات <strong>الفرصة</strong></p>', cover_letter_required: false } });
    expect(writes[0].headers).toMatchObject({ 'X-CSRF-Token': session.csrfToken });
    expect(writes[1]).toMatchObject({ path: '/api/admin/hr/opportunities/position-one/publish', body: { revision: 4 } });
    expect(view.text()).toContain('Opportunity published');
  });

  it('retains draft text and blocks stale writes after a revision conflict', async () => {
    view = mount(OpportunityEditor, { props: { session, opportunity: saved } }); await flushPromises();
    await view.get('#hr-title-ar').setValue('تعديل لم يحفظ');
    vi.mocked(fetch).mockResolvedValueOnce(json({ error: 'revision_conflict' }, 409));
    await view.get('form').trigger('submit'); await flushPromises();
    expect(view.get('#hr-title-ar').element).toHaveProperty('value', 'تعديل لم يحفظ');
    expect(view.text()).toContain('changed in another session');
    expect(view.get('button[type="submit"]').attributes('disabled')).toBeDefined();
  });

  it('edits application deadlines in Damascus time and saves the matching instant', async () => {
    saved.application_deadline = '2027-01-05T11:30:00.000Z';
    view = mount(OpportunityEditor, { props: { session, opportunity: saved } }); await flushPromises();
    expect(view.get('#hr-deadline').element).toHaveProperty('value', '2027-01-05T14:30');
    expect(view.text()).toContain('Application deadline · As-Suwayda');
    await view.get('#hr-deadline').setValue('2027-01-06T00:30');
    await view.get('form').trigger('submit'); await flushPromises();
    expect(writes[0].body.application_deadline).toBe('2027-01-05T21:30:00.000Z');
    expect(view.get('#hr-deadline').element).toHaveProperty('value', '2027-01-06T00:30');
  });

  it('requires correction of an invalid Damascus deadline before saving', async () => {
    saved.application_deadline = '2027-01-05T11:30:00.000Z';
    view = mount(OpportunityEditor, { props: { session, opportunity: saved } }); await flushPromises();
    await view.get('#hr-deadline').setValue('2021-03-26T00:30');
    await view.get('form').trigger('submit'); await flushPromises();
    expect(writes).toHaveLength(0);
    expect(view.text()).toContain('Enter a valid application deadline in As-Suwayda time.');
    await view.get('#hr-deadline').setValue('2027-01-06T00:30');
    await view.get('form').trigger('submit'); await flushPromises();
    expect(writes[0].body.application_deadline).toBe('2027-01-05T21:30:00.000Z');
  });

  it('closes an opportunity without deleting its existing applications', async () => {
    saved.status = 'published';
    view = mount(OpportunityEditor, { props: { session, opportunity: saved } }); await flushPromises();
    await button(view, 'Close applications').trigger('click'); await flushPromises();
    expect(writes).toHaveLength(1);
    expect(writes[0]).toMatchObject({ path: '/api/admin/hr/opportunities/position-one/close', method: 'POST', body: { revision: 3 } });
    expect(view.text()).toContain('Applications closed');
  });

  it('keeps quarantined CVs unavailable to reviewers and renders cover letters as plain text', async () => {
    view = mount(ApplicantDetails, { props: { session: reviewer, applicationId: 'app-one' } }); await flushPromises();
    expect(button(view, 'Quarantined').attributes('disabled')).toBeDefined();
    expect(view.findAll('button').some(item => item.text() === 'Download unscanned resume')).toBe(false);
    expect(view.find('script').exists()).toBe(false);
    expect(view.text()).toContain('<script>Not executable cover letter</script>');
    expect(vi.mocked(fetch).mock.calls.every(call => !String(call[0]).includes('/files/'))).toBe(true);
  });

  it('warns Super Admin before an authenticated unscanned download and preserves the scan status', async () => {
    view = mount(ApplicantDetails, { props: { session, applicationId: 'app-one' } }); await flushPromises();
    const control = button(view, 'Download unscanned resume');
    expect(control.attributes('disabled')).toBeUndefined();
    vi.mocked(window.confirm).mockReturnValueOnce(false);
    await control.trigger('click'); await flushPromises();
    expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining('unscanned and could contain malware'));
    expect(vi.mocked(fetch).mock.calls.every(call => !String(call[0]).includes('/files/'))).toBe(true);
    vi.stubGlobal('URL', class extends URL {
      static createObjectURL = vi.fn(() => 'blob:private-document');
      static revokeObjectURL = vi.fn();
    });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    vi.spyOn(window, 'setTimeout').mockReturnValue(0 as unknown as ReturnType<typeof window.setTimeout>);
    vi.mocked(fetch).mockResolvedValueOnce(new Response('private document', { headers: { 'Content-Type': 'application/octet-stream' } }));
    await control.trigger('click'); await flushPromises();
    expect(vi.mocked(fetch).mock.calls.at(-1)).toMatchObject([
      '/api/admin/hr/files/file-one/download-unscanned', {
        method: 'POST', credentials: 'same-origin', redirect: 'manual',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': session.csrfToken },
        body: JSON.stringify({ acknowledge_unscanned: true }),
      },
    ]);
    expect(view.text()).toContain('Pending · Unscanned');
    expect(view.text()).toContain('The document remains quarantined');
    expect(detail.files[0].scan_status).toBe('pending');
  });

  it('does not offer an infected-document download even to Super Admin', async () => {
    detail.files[0].scan_status = 'infected';
    view = mount(ApplicantDetails, { props: { session, applicationId: 'app-one' } }); await flushPromises();
    expect(button(view, 'Infected — download blocked').attributes('disabled')).toBeDefined();
    expect(view.findAll('button').some(item => item.text() === 'Download unscanned resume')).toBe(false);
  });

  it('shows delivery status and retries only a failed, non-ambiguous item without editing recipients', async () => {
    detail.delivery = [
      { event: 'application_received', status: 'sent', attempts: 1, last_error: null, sent_at: '2026-12-11T12:01:00Z' },
      { event: 'new_application', status: 'failed', attempts: 2, last_error: 'google_authorization_required', sent_at: null },
      { event: 'applicant_contact', status: 'failed', attempts: 1, last_error: 'hr_contacts_ambiguous', sent_at: null },
    ];
    view = mount(ApplicantDetails, { props: { session, applicationId: 'app-one' } }); await flushPromises();
    expect(view.text()).toContain('Applicant confirmation');
    expect(view.text()).toContain('Reconnect Google');
    expect(view.text()).toContain('Manual check required');
    expect(view.findAll('button').filter(item => item.text() === 'Retry failed delivery')).toHaveLength(1);
    const queued = detail.delivery.map(item => item.event === 'new_application' ? { ...item, status: 'pending' as const, last_error: null } : item);
    vi.mocked(fetch).mockResolvedValueOnce(json({ delivery: queued }));
    await button(view, 'Retry failed delivery').trigger('click'); await flushPromises();
    expect(vi.mocked(fetch).mock.calls.at(-1)).toMatchObject([
      '/api/admin/hr/applications/app-one/delivery', { method: 'POST', headers: { 'X-CSRF-Token': session.csrfToken }, body: JSON.stringify({ event: 'new_application' }) },
    ]);
    expect(view.text()).toContain('Queued');
    expect(view.findAll('button').some(item => item.text() === 'Retry failed delivery')).toBe(false);
    vi.mocked(fetch).mockResolvedValueOnce(json({ delivery: queued.map(item => ({ ...item, status: 'sent', last_error: null, sent_at: '2026-12-11T12:05:00Z' })) }));
    await button(view, 'Refresh delivery status').trigger('click'); await flushPromises();
    expect(vi.mocked(fetch).mock.calls.at(-1)?.[0]).toBe('/api/admin/hr/applications/app-one/delivery');
    expect(view.text()).toContain('Synced');
    expect(view.text()).not.toContain('Manual check required');
  });

  it('allows only human-selected status changes and explicit notification choices', async () => {
    view = mount(ApplicantDetails, { props: { session, applicationId: 'app-one' } }); await flushPromises();
    await view.get('#hr-status').setValue('interview_scheduled');
    await view.get('#hr-interview-at').setValue('2027-01-05T14:30');
    await view.get('#hr-interview-details').setValue('A remote interview with the HR team.');
    expect(view.get('#hr-send-notification').element).toHaveProperty('checked', false);
    await view.get('#hr-send-notification').setValue(true);
    await view.findAll('form').find(item => item.text().includes('Recruitment review'))!.trigger('submit'); await flushPromises();
    expect(writes[0]).toMatchObject({ method: 'PATCH', body: { revision: 4, status: 'interview_scheduled', send_notification: true, interview_details: 'A remote interview with the HR team.' } });
    expect(writes[0].body.interview_at).toBe('2027-01-05T11:30:00.000Z');
  });

  it('restricts a reviewer to review controls and leaves hiring, assignment and deletion hidden', async () => {
    detail.delivery = [{ event: 'new_application', status: 'failed', attempts: 1, last_error: 'google_authorization_required', sent_at: null }];
    view = mount(ApplicantDetails, { props: { session: reviewer, applicationId: 'app-one' } }); await flushPromises();
    expect(view.find('#hr-assignee').exists()).toBe(false);
    expect(view.find('#hr-delete-reference').exists()).toBe(false);
    expect(view.get('#hr-status').text()).not.toContain('Offer Sent');
    expect(view.text()).toContain('Confidential HR notes');
    expect(view.findAll('button').some(item => item.text() === 'Retry failed delivery')).toBe(false);
  });

  it('adds confidential notes without changing the applicant status', async () => {
    view = mount(ApplicantDetails, { props: { session: reviewer, applicationId: 'app-one' } }); await flushPromises();
    await view.get('#hr-note').setValue('Ask about availability for the weekly show.');
    await view.findAll('form').find(item => item.find('#hr-note').exists())!.trigger('submit'); await flushPromises();
    expect(writes[0]).toMatchObject({ path: '/api/admin/hr/applications/app-one/notes', body: { note: 'Ask about availability for the weekly show.' } });
    expect(writes[0].body).not.toHaveProperty('status');
    expect(view.text()).toContain('Confidential note added');
  });

  it('preserves an unsaved note when saving a rating on an already scheduled interview', async () => {
    detail.application.status = 'interview_scheduled';
    detail.application.interview_at = '2027-01-05T12:00:00Z';
    detail.application.interview_details = 'Approved interview details.';
    view = mount(ApplicantDetails, { props: { session, applicationId: 'app-one' } }); await flushPromises();
    await view.get('#hr-note').setValue('A note I have not added yet.');
    await view.get('#hr-rating').setValue(4);
    await view.findAll('form').find(item => item.text().includes('Recruitment review'))!.trigger('submit'); await flushPromises();
    expect(writes[0].body).toMatchObject({ revision: 4, rating: 4 });
    expect(writes[0].body).not.toHaveProperty('interview_at');
    expect(writes[0].body).not.toHaveProperty('interview_details');
    expect(view.get('#hr-note').element).toHaveProperty('value', 'A note I have not added yet.');
  });

  it('requires an exact reference plus confirmation before permanent personal-data deletion', async () => {
    view = mount(ApplicantDetails, { props: { session, applicationId: 'app-one' } }); await flushPromises();
    expect(button(view, 'Delete applicant data').attributes('disabled')).toBeDefined();
    await view.get('#hr-delete-reference').setValue(detail.application.application_reference);
    await button(view, 'Delete applicant data').trigger('click'); await flushPromises();
    expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining('cannot be undone'));
    expect(writes[0]).toMatchObject({ path: '/api/admin/hr/applications/app-one', method: 'DELETE', body: { revision: 4 } });
    expect(view.emitted('back')).toHaveLength(1);
  });

  it('saves only editable retention and privacy settings, excluding system configuration flags', async () => {
    view = mount(HRSettings, { props: { session } }); await flushPromises();
    await view.get('#hr-retention').setValue(6);
    await view.findAll('form')[0].trigger('submit'); await flushPromises();
    expect(writes[0]).toMatchObject({ path: '/api/admin/hr/settings', method: 'PUT', body: { retention_months: 6, revision: 1 } });
    expect(writes[0].body).not.toHaveProperty('scanner_configured');
    expect(writes[0].body).not.toHaveProperty('email_configured');
    expect(view.text()).toContain('Cloudflare Access');
    expect(view.find('button').exists()).toBe(true);
  });

  it('loads an authenticated application deep link directly', async () => {
    window.history.replaceState(null, '', '/#/opportunities/applications/app-one');
    const wrapper = await open();
    expect(wrapper.get('#hr-applicant-title').text()).toBe('Test Applicant');
    expect(vi.mocked(fetch).mock.calls.some(call => call[0] === '/api/admin/hr/applications/app-one')).toBe(true);
  });

  it('shows the effective intake block when private storage or Turnstile is unavailable', async () => {
    const serve = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (path, options) => path === '/api/admin/hr/settings' && !options?.method
      ? json({ settings: { ...settings(), accepting_applications: true }, capabilities: { private_storage: false, turnstile: false, scanner: false, email: false, accepting_applications: false } })
      : serve(path, options));
    view = mount(HRSettings, { props: { session } }); await flushPromises();
    expect(view.text()).toContain('Public application intake is disabled until private document storage and anti-spam verification are connected');
    expect(view.text()).toContain('documents remain quarantined');
  });
});

describe('HR rich-text preview safety', () => {
  it('preserves bilingual text and basic formatting while removing active content and unsafe attributes', () => {
    const html = safeRichText('<p onclick="alert(1)">فرصة <strong>جديدة</strong><script>alert(1)</script><img src=x onerror=alert(1)><a href="javascript:alert(1)">Unsafe</a><a href="https://rayanfm.net/" style="color:red">Station</a></p>');
    expect(html).toContain('فرصة <strong>جديدة</strong>');
    expect(html).not.toMatch(/script|onclick|onerror|javascript|<img|style=/);
    expect(html).toContain('href="https://rayanfm.net/"');
    expect(html).toContain('rel="noopener noreferrer"');
  });
  it('preserves paragraph breaks produced by the browser content editor', () => {
    expect(safeRichText('<div>الفقرة الأولى</div><div>Second paragraph</div>')).toBe('<p>الفقرة الأولى</p><p>Second paragraph</p>');
  });
});
