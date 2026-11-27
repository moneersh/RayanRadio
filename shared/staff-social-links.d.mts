export declare const STAFF_SOCIAL_PLATFORMS: readonly ['facebook', 'instagram', 'linkedin', 'github', 'youtube'];
export type StaffSocialPlatform = typeof STAFF_SOCIAL_PLATFORMS[number];
export type StaffSocialLinks = Record<StaffSocialPlatform, string>;
export declare function emptyStaffSocialLinks(): StaffSocialLinks;
export declare function normalizeStaffSocialLink(platform: StaffSocialPlatform, raw?: unknown): string | null;
