export type OpportunityType = 'employment' | 'volunteer' | 'internship' | 'freelance';
export type EmploymentType = 'full_time' | 'part_time' | 'contract' | '';
export type WorkArrangement = 'on_site' | 'remote' | 'hybrid' | '';
export type OpportunityStatus = 'draft' | 'published' | 'closed' | 'archived';

export interface Opportunity {
  id: string;
  slug: string;
  title: string;
  title_ar: string;
  description: string;
  description_ar: string;
  department: string;
  opportunity_type: OpportunityType;
  employment_type: EmploymentType;
  work_arrangement: WorkArrangement;
  location: string;
  location_ar: string;
  responsibilities: string;
  responsibilities_ar: string;
  qualifications: string;
  qualifications_ar: string;
  vacancies: number;
  cover_letter_required: boolean;
  language: 'ar' | 'en';
  status: OpportunityStatus;
  application_deadline: string | null;
  published_at: string | null;
  updated_at: string;
  revision: number;
}

export interface RecruitmentPublicSettings {
  turnstile_site_key: string;
  privacy_policy_version: string;
  privacy_notice_ar: string;
  privacy_notice_en: string;
  retention_months: number;
  accepting_applications: boolean;
  max_resume_bytes: number;
  accepted_resume_extensions: string[];
}

export interface CareersDocument {
  opportunities: Opportunity[];
  settings: RecruitmentPublicSettings;
}

export interface OpportunityDocument {
  opportunity: Opportunity;
  settings: RecruitmentPublicSettings;
}

export interface ApplicationReceipt {
  success: true;
  application_reference: string;
  position: string;
  status: 'submitted';
}
