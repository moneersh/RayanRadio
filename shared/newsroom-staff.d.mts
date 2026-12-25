export type StaffProfileSocialPlatform='facebook'|'instagram'|'youtube'|'tiktok'|'whatsapp'|'linkedin'|'x'|'telegram'|'snapchat'|'threads'|'github'|'website';
export type StaffProfileSocialLinks=Record<StaffProfileSocialPlatform,string>;
export interface StaffProfileInput {email:string;firstName:string;lastName:string;phone:string;socialLinks:StaffProfileSocialLinks}
export const STAFF_PROFILE_SOCIAL_PLATFORMS: readonly StaffProfileSocialPlatform[];
export const STAFF_PROFILE_SOCIAL_LABELS: Readonly<Record<StaffProfileSocialPlatform,Readonly<{en:string;ar:string}>>>;
export function emptyStaffProfileSocialLinks():StaffProfileSocialLinks;
export function normalizeStaffProfileSocialLinks(value?:unknown):StaffProfileSocialLinks|null;
export function normalizeStaffProfile(value:unknown,options?:{requirePhone?:boolean}):StaffProfileInput|null;
