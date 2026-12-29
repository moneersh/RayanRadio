import type { AdminSession } from '../types';
import { CMS_TIME_ZONE } from '../time';

export const HR_PERMISSIONS = [
  'hr.access', 'hr.opportunities.read', 'hr.opportunities.create', 'hr.opportunities.update',
  'hr.opportunities.publish', 'hr.opportunities.close', 'hr.applications.read', 'hr.applications.review',
  'hr.applications.assign', 'hr.applications.hire', 'hr.applications.export', 'hr.applications.delete',
  'hr.files.download', 'hr.settings.manage',
] as const;
export type HrPermission = typeof HR_PERMISSIONS[number];
export const OPPORTUNITY_STATUSES = ['draft', 'published', 'closed', 'archived'] as const;
export const APPLICATION_STATUSES = ['submitted', 'under_review', 'shortlisted', 'interview_scheduled', 'interviewed', 'offer_sent', 'accepted', 'hired', 'rejected', 'withdrawn'] as const;
export type ApplicationStatus = typeof APPLICATION_STATUSES[number];
export type OpportunityStatus = typeof OPPORTUNITY_STATUSES[number];
export interface OpportunityDraft {
  title: string; title_ar: string; description: string; description_ar: string;
  department: string; opportunity_type: string; employment_type: string; work_arrangement: string;
  location: string; location_ar: string; responsibilities: string; responsibilities_ar: string;
  qualifications: string; qualifications_ar: string; vacancies: number | null;
  cover_letter_required: boolean; language: 'ar' | 'en'; slug: string;
  application_deadline: string | null;
}
export interface Opportunity extends OpportunityDraft {
  id: string; revision: number; status: OpportunityStatus;
  published_at?: string | null; created_at?: string; updated_at?: string;
  application_count?: number;
}
export interface Application {
  id: string; revision: number; opportunity_id: string; opportunity_title?: string;
  application_reference: string; first_name: string; last_name: string; email: string;
  phone?: string; cover_letter?: string; status: ApplicationStatus;
  assigned_to?: string | null; rating?: number | null; source?: string;
  submitted_at: string; updated_at?: string; retention_until?: string | null;
  privacy_policy_version?: string; consent_at?: string;
  interview_at?: string | null; interview_details?: string; offer_details?: string;
  allowed_statuses?: ApplicationStatus[];
}
export interface ApplicationFile {
  id: string; original_filename: string; mime_type: string; file_size: number;
  scan_status: 'pending' | 'clean' | 'infected' | 'failed'; uploaded_at?: string;
}
export interface ApplicationNote { id: string; note: string; author_id: string; created_at: string }
export interface ApplicationHistory { id: string; previous_status?: string | null; new_status: string; changed_by?: string; reason?: string; changed_at: string }
export interface ApplicationDelivery {
  event: 'application_received' | 'new_application' | 'applicant_contact';
  status: 'pending' | 'sending' | 'sent' | 'failed'; attempts: number; last_error: string | null; sent_at: string | null;
}
export interface ApplicationDetail { application: Application; opportunity?: Opportunity; files: ApplicationFile[]; notes: ApplicationNote[]; history: ApplicationHistory[]; delivery?: ApplicationDelivery[] }
export interface Reviewer { email: string; role?: string }
export interface HrSettings {
  revision: number; privacy_policy_version: string; privacy_notice_ar: string; privacy_notice_en: string;
  retention_months: number; accepting_applications: boolean; hr_notification_email: string;
  scanner_configured?: boolean; email_configured?: boolean;
  [key: string]: unknown;
}
export interface Dashboard {
  counts: Record<string, number>;
  funnel: { status: string; count: number }[];
  byDepartment: { department: string; count: number }[];
  averageTimeToHire: number | null;
}
export interface Paginated<T> { total: number; page: number; pageSize?: number; page_size?: number; applications?: T[]; opportunities?: T[] }

export const blankOpportunity = (): OpportunityDraft => ({
  title: '', title_ar: '', description: '', description_ar: '', department: '', opportunity_type: 'employment',
  employment_type: '', work_arrangement: '', location: '', location_ar: '', responsibilities: '', responsibilities_ar: '',
  qualifications: '', qualifications_ar: '', vacancies: 1, cover_letter_required: false, language: 'ar', slug: '', application_deadline: null,
});
export const permission = (session: AdminSession | null | undefined, name: HrPermission) => Boolean(session
  && (session.hrPermissions?.includes(name) || session.email.toLowerCase() === 'rayanfm90.2@gmail.com' && !session.hrPermissions));
export const label = (value: string) => value.replace(/_/g, ' ').replace(/\b\w/g, char => char.toUpperCase());
export const dateLabel = (value?: string | null) => value && Number.isFinite(Date.parse(value))
  ? new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short', timeZone: CMS_TIME_ZONE }).format(new Date(value)) : '—';
export const titleOf = (value: Opportunity | OpportunityDraft) => value.language === 'ar' ? value.title_ar || value.title : value.title || value.title_ar;
export const TRANSITIONS: Record<ApplicationStatus, ApplicationStatus[]> = {
  submitted: ['under_review', 'shortlisted', 'rejected', 'withdrawn'],
  under_review: ['shortlisted', 'interview_scheduled', 'rejected', 'withdrawn'],
  shortlisted: ['interview_scheduled', 'rejected', 'withdrawn'],
  interview_scheduled: ['interviewed', 'rejected', 'withdrawn'], interviewed: ['offer_sent', 'rejected', 'withdrawn'],
  offer_sent: ['accepted', 'rejected', 'withdrawn'], accepted: ['hired', 'rejected', 'withdrawn'], hired: [], rejected: [], withdrawn: [],
};
