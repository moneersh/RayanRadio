import type { StaffProfileMember } from './staff-profile.mjs';
export interface TeamDirectoryMember extends StaffProfileMember { sortOrder?: number; deleted?: boolean }
export declare const TEAM_DIRECTORY_COPY: Readonly<Record<'ar' | 'en', Readonly<{ heading: string; description: string }>>>;
export declare function teamDirectoryPath(locale?: string): string;
export interface TeamDirectoryMetadata {
  title: string; description: string; ogTitle: string; ogDescription: string; ogType: 'website';
  url: string; image: string; imageAlt: string; imageWidth: number; imageHeight: number;
  noindex: false; alternates: { hreflang: string; href: string }[]; graph: Record<string, unknown>[];
}
export declare function teamDirectoryMeta(members: readonly TeamDirectoryMember[], locale?: string): TeamDirectoryMetadata;
