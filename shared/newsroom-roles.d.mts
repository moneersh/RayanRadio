export type NewsroomRoleProfile = 'writer' | 'publisher' | 'broadcaster' | 'manager';
export interface NewsroomCapability {id:string;nameEn:string;nameAr:string}
export interface NewsroomRoleDefinition {id:string;nameEn:string;nameAr:string;profile:NewsroomRoleProfile;permissions:readonly string[]}
export const NEWSROOM_CAPABILITIES: readonly NewsroomCapability[];
export const NEWSROOM_CAPABILITY_IDS: readonly string[];
export const NEWSROOM_ROLE_PROFILES: readonly NewsroomRoleProfile[];
export const RESERVED_NEWSROOM_ROLE_IDS: readonly string[];
export const DEFAULT_NEWSROOM_ROLES: readonly NewsroomRoleDefinition[];
export function rolePermissions(raw:unknown):string[];
export function validRolePermissions(raw:unknown):boolean;
export function defaultMemberGrants(profile:string):{canPublish:boolean;canPublishAnnouncements:boolean;canPublishBreakingNews:boolean};
export function effectiveNewsroomPermissions(role:unknown,flags?:{canPublish?:boolean;canPublishAnnouncements?:boolean;canPublishBreakingNews?:boolean}):Set<string>;
export function isWriterOnlyRole(role:unknown):boolean;
