import type { ApplicationReceipt, CareersDocument, Opportunity, OpportunityDocument, RecruitmentPublicSettings } from '../types/hr';
import { resolveStaffApiOrigin } from '../../staff/services/staffApi';

const object = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
const text = (value: unknown, maximum = 100000): value is string => typeof value === 'string' && value.length <= maximum;
const date = (value: unknown) => value === null || text(value, 50) && Number.isFinite(Date.parse(value));
const invalid = (): never => { throw new CareersError(503, 'careers_unavailable'); };
const extensionPattern = /^(?:pdf|doc|docx|rtf|txt|odt)$/;
export const MAX_RESUME_BYTES = 10 * 1024 * 1024;
export const RESUME_EXTENSIONS = ['pdf', 'doc', 'docx', 'rtf', 'txt', 'odt'];

export class CareersError extends Error {
  constructor(public status: number, public code: string) { super('Careers request unavailable'); }
}

export function parseOpportunity(value: unknown): Opportunity {
  if (!object(value) || !text(value.id, 100) || !text(value.slug, 120) || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value.slug)
    || !['title', 'title_ar', 'description', 'description_ar', 'department', 'location', 'location_ar', 'responsibilities', 'responsibilities_ar', 'qualifications', 'qualifications_ar'].every(key => text(value[key]))
    || !['employment', 'volunteer', 'internship', 'freelance'].includes(String(value.opportunity_type))
    || !['full_time', 'part_time', 'contract', ''].includes(String(value.employment_type))
    || !['on_site', 'remote', 'hybrid', ''].includes(String(value.work_arrangement))
    || !['published', 'closed'].includes(String(value.status)) || !['ar', 'en'].includes(String(value.language))
    || typeof value.cover_letter_required !== 'boolean' || !Number.isSafeInteger(value.vacancies) || Number(value.vacancies) < 1
    || !date(value.application_deadline) || !date(value.published_at) || !date(value.updated_at)
    || !Number.isSafeInteger(value.revision) || Number(value.revision) < 1) return invalid();
  return Object.fromEntries(['id', 'slug', 'title', 'title_ar', 'description', 'description_ar', 'department', 'opportunity_type',
    'employment_type', 'work_arrangement', 'location', 'location_ar', 'responsibilities', 'responsibilities_ar', 'qualifications',
    'qualifications_ar', 'vacancies', 'cover_letter_required', 'language', 'status', 'application_deadline', 'published_at',
    'updated_at', 'revision'].map(key => [key, value[key]])) as unknown as Opportunity;
}

export function parseRecruitmentSettings(value: unknown): RecruitmentPublicSettings {
  if (!object(value) || !text(value.turnstile_site_key, 200) || !text(value.privacy_policy_version, 100)
    || !['privacy_notice_ar', 'privacy_notice_en'].every(key => text(value[key], 30000))
    || typeof value.accepting_applications !== 'boolean' || !Number.isSafeInteger(value.retention_months)
    || Number(value.retention_months) < 1 || Number(value.retention_months) > 60
    || !Number.isSafeInteger(value.max_resume_bytes) || Number(value.max_resume_bytes) < 1 || Number(value.max_resume_bytes) > MAX_RESUME_BYTES
    || !Array.isArray(value.accepted_resume_extensions) || !value.accepted_resume_extensions.length
    || !value.accepted_resume_extensions.every(item => typeof item === 'string' && extensionPattern.test(item))) return invalid();
  return Object.fromEntries(['turnstile_site_key', 'privacy_policy_version', 'privacy_notice_ar', 'privacy_notice_en', 'retention_months',
    'accepting_applications', 'max_resume_bytes', 'accepted_resume_extensions'].map(key => [key, value[key]])) as unknown as RecruitmentPublicSettings;
}

export function parseCareersDocument(value: unknown): CareersDocument {
  if (!object(value) || !Array.isArray(value.opportunities) || value.opportunities.length > 1000) return invalid();
  const opportunities = value.opportunities.map(parseOpportunity);
  if (new Set(opportunities.map(item => item.slug)).size !== opportunities.length || opportunities.some(item => item.status !== 'published')) return invalid();
  return { opportunities, settings: parseRecruitmentSettings(value.settings) };
}

export function parseOpportunityDocument(value: unknown): OpportunityDocument {
  if (!object(value)) return invalid();
  return { opportunity: parseOpportunity(value.opportunity), settings: parseRecruitmentSettings(value.settings) };
}

const apiOrigin = () => {
  const configured = import.meta.env.VITE_CAREERS_API_BASE_URL;
  if (!configured) return '';
  const origin = resolveStaffApiOrigin(configured, import.meta.env.DEV);
  if (origin === null) throw new CareersError(503, 'careers_unavailable');
  return origin;
};

async function request(path: string, options: RequestInit = {}) {
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (options.signal?.aborted) abort();
  options.signal?.addEventListener('abort', abort, { once: true });
  const timer = setTimeout(abort, options.method === 'POST' ? 60000 : 15000);
  try {
    const response = await fetch(`${apiOrigin()}/api/careers${path}`, {
      ...options, signal: controller.signal, credentials: 'omit', cache: 'no-store', redirect: 'manual',
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) {
      let code = 'careers_unavailable';
      try {
        const body: unknown = await response.json();
        if (object(body) && typeof body.error === 'string' && /^[a-z_]{1,80}$/.test(body.error)) code = body.error;
      } catch { /* Do not expose a provider body or applicant input. */ }
      throw new CareersError(response.status, code);
    }
    try { return await response.json() as unknown; }
    catch { return invalid(); }
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener('abort', abort);
  }
}

export const fetchCareers = async (signal?: AbortSignal) => parseCareersDocument(await request('', { signal, method: 'GET' }));
export const fetchOpportunity = async (slug: string, signal?: AbortSignal) => {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) throw new CareersError(404, 'not_found');
  return parseOpportunityDocument(await request(`/${encodeURIComponent(slug)}`, { signal, method: 'GET' }));
};
export async function submitApplication(slug: string, form: FormData, signal?: AbortSignal): Promise<ApplicationReceipt> {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) throw new CareersError(404, 'not_found');
  const value = await request(`/${encodeURIComponent(slug)}/apply`, { method: 'POST', body: form, signal });
  if (!object(value) || value.success !== true || value.status !== 'submitted'
    || !text(value.application_reference, 100) || !/^[A-Za-z0-9-]{4,100}$/.test(value.application_reference) || !text(value.position, 500)) return invalid();
  return { success: true, application_reference: value.application_reference, position: value.position, status: 'submitted' };
}

export const opportunityText = (opportunity: Opportunity, key: 'title' | 'description' | 'responsibilities' | 'qualifications' | 'location', locale: string): string =>
  (locale === 'ar' ? opportunity[`${key}_ar`] || opportunity[key] : opportunity[key] || opportunity[`${key}_ar`]);
export const isOpportunityOpen = (opportunity: Opportunity, settings: RecruitmentPublicSettings, now = Date.now()) =>
  settings.accepting_applications && opportunity.status === 'published'
    && (!opportunity.application_deadline || Date.parse(opportunity.application_deadline) > now);

/** Display only editorial formatting, even if a malformed public response reaches the UI. */
export function opportunityHtml(value: string): string {
  if (typeof DOMParser === 'undefined') {
    // Static SSR has no browser parser. Keep safe basic formatting; public
    // Worker pages and the mounted browser retain validated editorial links.
    const allowed = /^<\/?(?:p|br|strong|b|em|i|u|ul|ol|li|h2|h3|blockquote)\s*>$/i;
    return value.split(/(<[^>]*>)/g).map(part => allowed.test(part) ? part.toLowerCase()
      : part.startsWith('<') && part.endsWith('>') ? ''
        : part.replace(/&(?!(?:amp|lt|gt|quot|#39|#x[0-9a-f]+|#[0-9]+);)/gi, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')).join('');
  }
  const document = new DOMParser().parseFromString(value, 'text/html');
  const allowed = new Set(['P', 'BR', 'STRONG', 'B', 'EM', 'I', 'UL', 'OL', 'LI', 'H2', 'H3', 'BLOCKQUOTE', 'A']);
  const walk = (node: Element) => {
    for (const child of [...node.children]) {
      if (['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'SVG', 'MATH', 'TEMPLATE', 'FORM'].includes(child.tagName)) { child.remove(); continue; }
      walk(child);
      if (!allowed.has(child.tagName)) { child.replaceWith(...child.childNodes); continue; }
      const href = child.getAttribute('href');
      for (const attribute of [...child.attributes]) child.removeAttribute(attribute.name);
      if (child.tagName === 'A' && href) {
        try {
          const url = new URL(href, 'https://rayanfm.net');
          if (url.protocol === 'https:' && !url.username && !url.password) {
            child.setAttribute('href', url.href);
            child.setAttribute('rel', 'noopener noreferrer');
          }
        } catch { /* Invalid links remain ordinary text. */ }
      }
    }
  };
  walk(document.body);
  return document.body.innerHTML;
}

export function resumeError(file: File | null, settings?: RecruitmentPublicSettings): 'required' | 'format' | 'size' | null {
  if (!file) return 'required';
  const extensions = settings?.accepted_resume_extensions || RESUME_EXTENSIONS;
  if (!extensions.includes(file.name.toLowerCase().split('.').at(-1) || '')) return 'format';
  if (!file.size || file.size > (settings?.max_resume_bytes || MAX_RESUME_BYTES)) return 'size';
  return null;
}

export function createSubmissionKey() {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = bytes[6] & 15 | 64;
  bytes[8] = bytes[8] & 63 | 128;
  const value = [...bytes].map(byte => byte.toString(16).padStart(2, '0')).join('');
  return `${value.slice(0, 8)}-${value.slice(8, 12)}-${value.slice(12, 16)}-${value.slice(16, 20)}-${value.slice(20)}`;
}

// A reference and public position title live only in this tab's memory. Applicant
// identity, files and answers never enter browser storage, URLs or analytics.
let receipt: ApplicationReceipt | null = null;
export const rememberApplicationReceipt = (value: ApplicationReceipt) => { receipt = { ...value }; };
export const takeApplicationReceipt = () => { const value = receipt; receipt = null; return value; };
