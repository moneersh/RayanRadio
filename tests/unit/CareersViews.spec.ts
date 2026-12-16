import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { createI18n } from 'vue-i18n';
import { createMemoryHistory, createRouter } from 'vue-router';
import CareersView from '../../src/pages/careers/main.vue';
import ApplicationForm from '../../src/pages/careers/ApplicationForm.vue';
import ApplicationSuccess from '../../src/pages/careers/ApplicationSuccess.vue';
import { MAX_RESUME_BYTES, rememberApplicationReceipt, takeApplicationReceipt } from '../../src/features/careers/services/careersApi';
import { setPublishedOpportunities } from '../../src/seo/site';

vi.mock('../../src/composables/useSeo', () => ({ useSeo() {} }));
const opportunity = { id: 'first', slug: 'radio-presenter', title: 'Radio presenter', title_ar: 'مقدم برامج', description: '<p>Tell stories.</p>', description_ar: '<p>شاركنا القصص.</p>', department: 'Programs', opportunity_type: 'employment', employment_type: 'part_time', work_arrangement: 'on_site', location: 'As-Suwayda', location_ar: 'السويداء', responsibilities: '', responsibilities_ar: '', qualifications: '', qualifications_ar: '', vacancies: 1, cover_letter_required: true, language: 'ar', status: 'published', application_deadline: '2099-01-01T00:00:00.000Z', published_at: '2026-01-01T00:00:00.000Z', updated_at: '2026-01-02T00:00:00.000Z', revision: 1 };
const settings = { turnstile_site_key: 'test-site-key', privacy_policy_version: 'recruitment-v1', privacy_notice_ar: 'إشعار خصوصية الطلب', privacy_notice_en: 'Application privacy notice', retention_months: 12, accepting_applications: true, max_resume_bytes: MAX_RESUME_BYTES, accepted_resume_extensions: ['pdf', 'doc', 'docx', 'rtf', 'txt', 'odt'] };
const reply = (value: unknown, status = 200) => ({ ok: status === 200, status, json: async () => value }) as Response;
const wrappers: VueWrapper[] = [];

async function render(component: typeof CareersView | typeof ApplicationForm | typeof ApplicationSuccess, locale = 'en', path = '/careers/') {
  const router = createRouter({ history: createMemoryHistory(), routes: [
    { path: '/careers/', alias: '/en/careers/', component: CareersView },
    { path: '/careers/success/', alias: '/en/careers/success/', component: ApplicationSuccess },
    { path: '/careers/:slug/apply/', alias: '/en/careers/:slug/apply/', component: ApplicationForm },
    { path: '/careers/:slug/', alias: '/en/careers/:slug/', component: { template: '<div />' } },
  ] });
  await router.push(path); await router.isReady();
  const wrapper = mount(component, { global: {
    plugins: [router, createI18n({ legacy: false, locale, messages: { ar: {}, en: {} } })],
    stubs: { RecruitmentVerification: { props: ['siteKey'], emits: ['token'], template: '<button type="button" class="verify-test" @click="$emit(\'token\',\'verified-token\')">Verify</button>' } },
  } });
  wrappers.push(wrapper); await flushPromises();
  return { wrapper, router };
}

beforeEach(() => { vi.stubEnv('VITE_CAREERS_API_BASE_URL', ''); setPublishedOpportunities([]); });
afterEach(() => { wrappers.splice(0).forEach(wrapper => wrapper.unmount()); takeApplicationReceipt(); setPublishedOpportunities([]); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe('Careers public screens', () => {
  it.each(['ar', 'en'])('shows actual CMS opportunities and filters by search, type and work arrangement (%s)', async locale => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(reply({ opportunities: [opportunity, { ...opportunity, id: 'second', slug: 'volunteer-editor', title: 'Volunteer editor', title_ar: 'محرر متطوع', opportunity_type: 'volunteer', work_arrangement: 'remote' }], settings })));
    const { wrapper } = await render(CareersView, locale);
    expect(wrapper.get('.hr-careers').attributes('dir')).toBe(locale === 'ar' ? 'rtl' : 'ltr');
    expect(wrapper.findAll('.careers-card')).toHaveLength(2);
    expect(wrapper.findAll('.careers-card h2')[0].text()).toBe(locale === 'ar' ? 'مقدم برامج' : 'Radio presenter');
    await wrapper.get('#careers-type').setValue('volunteer');
    expect(wrapper.findAll('.careers-card')).toHaveLength(1);
    await wrapper.get('#careers-arrangement').setValue('on_site');
    expect(wrapper.findAll('.careers-card')).toHaveLength(0);
    await wrapper.get('.careers-state button').trigger('click');
    await wrapper.get('#careers-search').setValue(locale === 'ar' ? 'مقدم' : 'presenter');
    expect(wrapper.findAll('.careers-card')).toHaveLength(1);
    expect(wrapper.get('.careers-card h2').text()).toBe(locale === 'ar' ? 'مقدم برامج' : 'Radio presenter');
  });

  it('shows a genuine empty directory and a retryable failure without fictional openings', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValueOnce(Error('offline')).mockResolvedValueOnce(reply({ opportunities: [], settings })));
    const { wrapper } = await render(CareersView);
    expect(wrapper.get('[role="alert"]').text()).toContain('could not load');
    expect(wrapper.findAll('.careers-card')).toHaveLength(0);
    await wrapper.get('[role="alert"] button').trigger('click'); await flushPromises();
    expect(wrapper.text()).toContain('There are no open opportunities');
    expect(wrapper.findAll('.careers-card')).toHaveLength(0);
  });

  it('does not collect applicant details when recruitment or secure verification is unavailable', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(reply({ opportunity, settings: { ...settings, turnstile_site_key: '' } })));
    const { wrapper } = await render(ApplicationForm, 'en', '/careers/radio-presenter/apply/');
    expect(wrapper.find('form').exists()).toBe(false);
    expect(wrapper.text()).toContain('Applications are temporarily unavailable');
  });

  it('validates required fields before transmission, including resume, notice consent and anti-spam', async () => {
    const fetch = vi.fn().mockResolvedValue(reply({ opportunity, settings })); vi.stubGlobal('fetch', fetch);
    const { wrapper } = await render(ApplicationForm, 'en', '/careers/radio-presenter/apply/');
    await wrapper.get('form').trigger('submit'); await flushPromises();
    expect(fetch).toHaveBeenCalledOnce();
    expect(wrapper.text()).toContain('Please choose your resume');
    expect(wrapper.text()).toContain('Please read and accept');
    expect(wrapper.text()).toContain('complete the anti-spam');
    expect(wrapper.get('#hr-first-name').attributes('aria-invalid')).toBe('true');
    expect(wrapper.get('form').attributes('data-private')).toBe('true');
  });

  it('sends a private multipart application and reuses its submission key across an uncertain network retry', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(reply({ opportunity, settings })).mockRejectedValueOnce(Error('network failed')).mockResolvedValueOnce(reply({ success: true, application_reference: 'RFM-2026-000007', position: 'Radio presenter', status: 'submitted' }));
    vi.stubGlobal('fetch', fetch);
    const local = vi.spyOn(Storage.prototype, 'setItem');
    const { wrapper, router } = await render(ApplicationForm, 'en', '/careers/radio-presenter/apply/');
    await wrapper.get('#hr-first-name').setValue('Applicant'); await wrapper.get('#hr-last-name').setValue('Example');
    await wrapper.get('#hr-email').setValue('applicant@example.org'); await wrapper.get('#hr-cover-letter').setValue('My private cover letter');
    const file = new File(['%PDF-1.7 private CV'], 'cv.pdf', { type: 'application/pdf' });
    Object.defineProperty(wrapper.get('#hr-resume').element, 'files', { value: [file], configurable: true });
    await wrapper.get('#hr-resume').trigger('change'); await wrapper.get('#hr-privacy').setValue(true);
    await wrapper.get('.verify-test').trigger('click'); await wrapper.get('form').trigger('submit'); await flushPromises();
    expect(wrapper.text()).toContain('could not be confirmed');
    await wrapper.get('.verify-test').trigger('click'); await wrapper.get('form').trigger('submit'); await flushPromises();
    const first = fetch.mock.calls[1][1].body as FormData, second = fetch.mock.calls[2][1].body as FormData;
    expect(first.get('submission_key')).toBe(second.get('submission_key'));
    expect(first.get('first_name')).toBe('Applicant'); expect(first.get('resume')).toBeInstanceOf(File);
    expect(first.get('privacy_policy_version')).toBe('recruitment-v1'); expect(first.get('turnstile_token')).toBe('verified-token');
    expect(router.currentRoute.value.path).toBe('/en/careers/success/');
    expect(router.currentRoute.value.query).toEqual({});
    expect(local).not.toHaveBeenCalled(); local.mockRestore();
  });

  it('shows a real in-memory confirmation and never invents a submission on a direct success-page visit', async () => {
    rememberApplicationReceipt({ success: true, application_reference: 'RFM-2026-000008', position: 'Radio presenter', status: 'submitted' });
    const { wrapper } = await render(ApplicationSuccess, 'en', '/careers/success/');
    expect(wrapper.text()).toContain('RFM-2026-000008'); expect(wrapper.text()).toContain('held privately for security screening');
    wrapper.unmount(); wrappers.splice(wrappers.indexOf(wrapper), 1);
    const { wrapper: direct } = await render(ApplicationSuccess, 'en', '/careers/success/');
    expect(direct.find('.careers-reference').exists()).toBe(false);
    expect(direct.text()).toContain('If you have submitted an application');
  });
});
