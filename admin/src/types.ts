import type { StaffSocialLinks } from '../../shared/staff-social-links.mjs';

export interface StaffMember {
  id: string;
  nameEn: string;
  nameAr: string;
  positionEn: string;
  positionAr: string;
  image: string;
  bio: { en: string; ar: string };
  sortOrder: number;
  revision: number;
  active?: boolean;
  createdAt?: string;
  updatedAt?: string;
  profileSlug?: string;
  profileAliases?: string[];
  socialLinks?: StaffSocialLinks;
}

export interface AdminSession {
  email: string;
  csrfToken: string;
  hrRole?: 'super_admin' | 'hr_manager' | 'hr_reviewer';
  hrPermissions?: string[];
  cmsAccess?: boolean;
  newsroomAccess?: boolean;
  newsroomRole?: string | null;
  newsroomRoleNameAr?: string;
  newsroomRoleNameEn?: string;
  newsroomRoleProfile?: 'writer' | 'publisher' | 'broadcaster' | 'manager' | null;
  newsroomRoleRevision?: number;
  newsroomPermissions?: string[];
  newsroomCategories?: string[] | null;
  newsroomCanPublish?: boolean;
  newsroomCanPublishAnnouncements?: boolean;
  newsroomCanPublishBreakingNews?: boolean;
  platformOwner?: boolean;
}

export interface StaffDraft {
  nameEn: string;
  nameAr: string;
  positionAr: string;
  bioAr: string;
  image: string;
  sortOrder: number;
  socialLinks: StaffSocialLinks;
}

export interface ChairmanMessage {
  name_ar: string;
  name_en: string;
  message_ar: string;
  message_en: string;
  photo_url: string;
  status: 'draft' | 'published';
  published_at: string | null;
  first_published_at: string | null;
  last_published_at: string | null;
  created_at: string | null;
  published_by: string | null;
  version: number;
  updated_at: string;
  revision: number;
  published_revision: number | null;
  translation_status: 'current' | 'needed' | 'unavailable';
}

export type ChairmanDraft = Pick<ChairmanMessage, 'name_ar' | 'name_en' | 'message_ar' | 'message_en' | 'photo_url'>;
