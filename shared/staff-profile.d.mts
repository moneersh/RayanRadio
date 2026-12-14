import type { StaffSocialLinks } from './staff-social-links.mjs';
export type StaffProfileLocale = 'ar' | 'en';
export interface StaffProfileMember {
  id: string;
  nameAr: string;
  nameEn: string;
  positionAr: string;
  positionEn: string;
  image: string;
  bio: { ar: string; en: string };
  socialLinks?: Partial<StaffSocialLinks>;
  active?: boolean;
  createdAt?: string;
  updatedAt?: string;
  profileSlug?: string;
  profileAliases?: string[];
}
export declare const STAFF_PROFILE_ORIGIN: 'https://rayanfm.net';
export declare function staffSlugFromName(name: unknown): string;
export interface StaffSlugMember {
  id: string; nameEn: string; profileSlug?: string; profileAliases?: string[];
  active?: boolean | number; deleted?: boolean | number;
}
export declare function allocateStaffProfileSlug(nameEn: string, id: string, occupied: Iterable<string>): string;
export declare function isStaffProfileSlug(value: unknown): value is string;
export declare function staffProfileSlug(member: StaffSlugMember): string;
export declare function assignStaffProfileSlugs<T extends StaffSlugMember>(members: readonly T[]): (T & { profileSlug: string; profileAliases: string[] })[];
export declare function staffProfilePath(memberOrId: StaffSlugMember | string, locale?: string): string;
export declare function staffProfileAliasPaths(member: StaffSlugMember, locale?: string): string[];
export declare function staffProfileMatches(member: StaffSlugMember, identifier: string): boolean;
export declare function staffProfileName(member: StaffProfileMember, locale?: string): string;
export declare function staffProfilePosition(member: StaffProfileMember, locale?: string): string;
export declare function staffProfileBio(member: StaffProfileMember, locale?: string): string;
export declare function staffProfileImage(member: Pick<StaffProfileMember, 'image'>): string;
export declare function staffProfileGraph(member: StaffProfileMember, locale?: string): Record<string, unknown>[];
export interface StaffProfileMetadata {
  title: string; description: string; ogTitle: string; ogDescription: string; ogType: 'profile';
  url: string; image: string; imageAlt: string; imageWidth?: number; imageHeight?: number;
  noindex: boolean; graph: Record<string, unknown>[];
  alternates: { hreflang: string; href: string }[];
}
export declare function staffProfileMeta(member: StaffProfileMember, locale?: string): StaffProfileMetadata;
