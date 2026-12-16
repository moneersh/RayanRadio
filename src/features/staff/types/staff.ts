import type { StaffSocialLinks } from '../../../../shared/staff-social-links.mjs';

export type { StaffSocialLinks, StaffSocialPlatform } from '../../../../shared/staff-social-links.mjs';

export interface StaffMember {
  id: string;
  nameAr: string;
  nameEn: string;
  positionAr: string;
  positionEn: string;
  /** Empty when the manager has not published a profile photo. */
  image: string;
  speciality?: string;
  experience?: string;
  programs?: string[];
  /** Both language values are empty when the optional description is omitted. */
  bio: { ar: string; en: string };
  /** Optional for older feeds and saved rosters; blank values show no icon. */
  socialLinks?: StaffSocialLinks;
  sortOrder?: number;
  revision?: number;
  active?: boolean;
  /** Actual saved CMS timestamps; older public snapshots can omit these. */
  createdAt?: string;
  updatedAt?: string;
  profileSlug?: string;
  profileAliases?: string[];
}

export interface StaffDepartment {
  nameAr: string;
  nameEn: string;
  memberIds: string[];
}

export interface StaffData {
  teamInfo: {
    titleAr: string;
    titleEn: string;
    descriptionAr: string;
    descriptionEn: string;
  };
  members: StaffMember[];
  departments: StaffDepartment[];
  metadata: {
    totalMembers: number;
    departments: number;
    lastUpdated: string;
    version: string;
  };
}
