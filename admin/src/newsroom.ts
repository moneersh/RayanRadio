import { ApiError, request } from './api';
import type { AdminSession } from './types';
import type { NewsroomRoleProfile, NewsroomCapability } from '../../shared/newsroom-roles.mjs';
export type { NewsroomRoleProfile, NewsroomCapability } from '../../shared/newsroom-roles.mjs';

export type NewsroomLocale = 'ar' | 'en';
export type NewsroomRole = string;
export interface NewsroomRoleRecord {
  id: string; nameAr: string; nameEn: string; profile: NewsroomRoleProfile; permissions: string[];
  active: boolean; builtIn: boolean; revision: number; deletedAt?: string | null; updatedAt?: string; assignedCount?: number;
}
export interface NewsroomRoleCatalog { roles: NewsroomRoleRecord[]; capabilities: NewsroomCapability[]; profiles?: NewsroomRoleProfile[] }
export interface NewsroomCategory {
  id: string;
  nameAr: string;
  nameEn: string;
  ownerApproval: boolean;
  active: boolean;
  revision: number;
  updatedAt?: string;
}
export interface NewsroomMember {
  email: string;
  displayName?: string;
  role: NewsroomRole;
  roleNameAr?: string;
  roleNameEn?: string;
  roleProfile?: NewsroomRoleProfile | null;
  permissions?: string[];
  effectivePermissions?: string[];
  active: boolean;
  categoryIds: string[] | null;
  canPublish: boolean;
  canPublishAnnouncements?: boolean;
  canPublishBreakingNews?: boolean;
  revision: number;
  firstName?: string;
  lastName?: string;
  phone?: string;
  socialLinks?: Record<string, string>;
  profileRevision?: number | null;
  contactSync?: StaffContactSync;
}
export interface StaffContactSync {
  status: 'not_ready' | 'pending' | 'syncing' | 'synced' | 'failed' | 'ambiguous';
  lastError: string | null;
  syncedAt: string | null;
}
export interface NewsroomStaffProfile {
  email: string;
  firstName: string;
  lastName: string;
  phone: string;
  socialLinks: Record<string, string>;
  revision: number;
  updatedAt?: string;
  contactSync: StaffContactSync;
}
export interface StaffIntakeSubmission {
  submissionId: string;
  formId: string;
  submittedAt: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  socialLinks: Record<string, string>;
  state: 'pending' | 'accepted' | 'dismissed';
  revision: number;
  currentProfile: NewsroomStaffProfile | null;
  profileRevision: number | null;
}
export interface StaffIntakeList {
  submissions: StaffIntakeSubmission[];
  integration: { formUrl: string | null; responseSheetUrl: string | null; folderUrl: string | null; intakeEnabled?: boolean };
}
export interface NewsroomReviewer {
  email: string;
  displayName?: string;
  role: NewsroomRole;
  roleNameAr?: string;
  roleNameEn?: string;
  roleProfile?: NewsroomRoleProfile | null;
  permissions?: string[];
  effectivePermissions?: string[];
  categoryIds: string[] | null;
  canPublish: boolean;
}
export interface NewsroomSettings {
  announcementAr: string;
  announcementEn: string;
  announcementEnabled: boolean;
  liveNow: boolean;
  durationMinutes?: number | null;
  expiresAt?: string | null;
  revision: number;
}
export interface NewsroomSettingsStatus extends NewsroomSettings {
  emailReady?: boolean;
  notifications?: Record<'pending' | 'sending' | 'sent' | 'failed' | 'ambiguous', number>;
}
export interface NewsroomAnnouncement extends Omit<NewsroomSettings, 'revision'> {
  id: string;
  authorEmail: string;
  state: 'draft' | 'in_review' | 'published' | 'changes_requested' | 'unpublished' | 'expired';
  name?: string;
  kind?: 'general' | 'livestream';
  streamUrl?: string;
  sourceText?: string;
  sourceLanguage?: 'ar' | 'en' | null;
  translationStatus?: 'empty' | 'unknown' | 'current' | 'failed';
  translationError?: string;
  isLive?: boolean;
  availableActions?: string[];
  revision: number;
  liveRevision: number;
  feedback: string;
  createdAt: string;
  updatedAt: string;
  submittedAt: string | null;
  publishedAt: string | null;
  publishedBy: string | null;
}
export interface NewsroomAnnouncementList {
  announcements: NewsroomAnnouncement[];
  live: NewsroomSettings & { updatedAt?: string };
  canPublish: boolean;
}
export interface NewsroomAnnouncementDraft {
  name: string;
  kind: 'general' | 'livestream';
  text?: string;
  announcementEnabled?: boolean;
  liveNow?: boolean;
  streamUrl?: string;
  durationMinutes?: number | null;
}

export const PRIMARY_OWNER = 'rayanfm90.2@gmail.com';
export function platformOwner(session?: AdminSession | null): boolean {
  return typeof session?.email === 'string' && session.email.toLowerCase() === PRIMARY_OWNER;
}
export function newsroomPermission(session: AdminSession | null | undefined, capability: string): boolean {
  return platformOwner(session) || Boolean(session && session.newsroomAccess !== false && typeof session.newsroomRole === 'string'
    && session.newsroomRole && session.newsroomRole !== 'owner' && Array.isArray(session.newsroomPermissions)
    && session.newsroomPermissions.every(value => typeof value === 'string')
    && session.newsroomPermissions.includes('newsroom.access') && session.newsroomPermissions.includes(capability));
}
export function newsroomAccess(session?: AdminSession | null): boolean {
  return newsroomPermission(session, 'newsroom.access');
}
export function newsroomOwner(session?: AdminSession | null): boolean { return platformOwner(session); }
export function announcementAccess(session?: AdminSession | null): boolean {
  return newsroomPermission(session, 'newsroom.announcements.read');
}
export function announcementPublish(session?: AdminSession | null): boolean {
  return newsroomOwner(session) || Boolean(session?.newsroomCanPublishAnnouncements === true
    && (newsroomPermission(session, 'newsroom.announcements.publish') || newsroomPermission(session, 'newsroom.announcements.live')));
}
export function newsroomRoleName(value: { role: string; roleNameAr?: string; roleNameEn?: string }, locale: NewsroomLocale): string {
  return (locale === 'ar' ? value.roleNameAr : value.roleNameEn) || value.role;
}
export const translate = (locale: NewsroomLocale, english: string, arabic: string) => locale === 'ar' ? arabic : english;
export function staffContactSyncLabel(sync: StaffContactSync | undefined, locale: NewsroomLocale): string {
  const t = (en: string, ar: string) => translate(locale, en, ar);
  return ({ not_ready: t('Add contact details to sync', 'أضف بيانات الاتصال للمزامنة'), pending: t('Google Contacts · Queued', 'جهات اتصال Google · في قائمة الانتظار'), syncing: t('Google Contacts · Syncing', 'جهات اتصال Google · جارٍ المزامنة'), synced: t('Google Contacts · Saved as Staff', 'جهات اتصال Google · محفوظ ضمن Staff'), failed: t('Google Contacts · Needs attention', 'جهات اتصال Google · تحتاج متابعة'), ambiguous: t('Google Contacts · Review required', 'جهات اتصال Google · تتطلب المراجعة') })[sync?.status || 'not_ready'];
}
export function newsroomFailure(error: unknown, locale: NewsroomLocale): string {
  const t = (en: string, ar: string) => translate(locale, en, ar);
  if (error instanceof ApiError) {
    if (error.code === 'newsroom_announcement_live_slot_restricted') return t('Another author’s announcement is currently live. Wait for it to end or ask an authorized manager to clear it before publishing your livestream.', 'يوجد إعلان مباشر حالياً لكاتب آخر. انتظر انتهاءه أو اطلب من مسؤول مخوّل إزالته قبل نشر إعلان بثك.');
    if (error.code === 'newsroom_announcement_stream_url_invalid') return t('Enter a valid http:// or https:// stream link, up to 400 characters.', 'أدخل رابط بث صالحاً يبدأ بـ http:// أو https:// وبحد أقصى 400 حرف.');
    if (error.code === 'newsroom_category_in_use') return t('This category is linked to articles or staff access. Reassign those articles and staff before deleting, or make the category inactive instead.', 'هذا القسم مرتبط بأخبار أو بصلاحيات موظفين. أعد تعيين الأخبار والموظفين إلى قسم آخر قبل الحذف، أو اجعل القسم غير مفعّل بدلاً من ذلك.');
    if (error.code === 'newsroom_general_category_required') return t('The default category cannot be deleted.', 'لا يمكن حذف القسم الافتراضي.');
    if (error.code === 'newsroom_category_not_found') return t('This category no longer exists. Reload the saved categories.', 'لم يعد هذا القسم موجوداً. أعد تحميل الأقسام المحفوظة.');
    if (error.code === 'newsroom_announcement_translation_required') return t('Save the announcement to prepare both language versions before sending or publishing. If translation failed, save again to retry.', 'احفظ الإعلان لإعداد النسختين قبل الإرسال أو النشر. إذا تعذّرت الترجمة، احفظ مجدداً لإعادة المحاولة.');
    if (error.status === 401 || error.code === 'access_denied') return t('Sign in with your authorized Google account to continue.', 'سجّل الدخول بحساب Google المصرّح له للمتابعة.');
    if (error.status === 403) return t('Your role does not allow this action.', 'صلاحيات حسابك لا تسمح بهذا الإجراء.');
    if (error.status === 409) return t('This record changed. Reload the saved version before trying again.', 'تغيّر هذا السجل. أعد تحميل النسخة المحفوظة قبل المحاولة مجدداً.');
    if (error.status === 400 || error.status === 422) return t('Check the required fields, category access and email address.', 'تحقّق من الحقول المطلوبة وصلاحيات الأقسام والبريد الإلكتروني.');
    if (error.status === 503) return t('Newsroom setup or delivery is unavailable. Reload to check the saved result.', 'إعداد غرفة الأخبار أو الإرسال غير متاح. أعد التحميل للتحقق من النتيجة المحفوظة.');
  }
  return t('The request could not be confirmed. Reload before trying again.', 'تعذّر تأكيد الطلب. أعد التحميل قبل المحاولة مجدداً.');
}

export async function newsroomSession(signal?: AbortSignal): Promise<AdminSession> {
  const session = await request<AdminSession>('/api/admin/session', { signal });
  if (!newsroomAccess(session) || typeof session.csrfToken !== 'string' || !session.csrfToken.trim()) throw new ApiError(403, 'access_denied');
  return session;
}
async function withDeadline<T>(action: (signal: AbortSignal) => Promise<T>, signal?: AbortSignal): Promise<T> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal?.aborted) controller.abort();
  signal?.addEventListener('abort', abort, { once: true });
  const timeout = setTimeout(abort, 20000);
  try { return await action(controller.signal); }
  finally { clearTimeout(timeout); signal?.removeEventListener('abort', abort); }
}
const read = <T>(path: string, signal?: AbortSignal) => withDeadline(inner => request<T>(path, { signal: inner }), signal);
async function mutate<T>(path: string, method: string, body: unknown): Promise<T> {
  return withDeadline(async signal => {
    const session = await newsroomSession(signal);
    return request<T>(`/api/admin/newsroom/${path}`, { method, signal,
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': session.csrfToken }, body: JSON.stringify(body) });
  });
}
export const newsroomApi = {
  staffProfiles: (signal?: AbortSignal) => read<{ profiles: NewsroomStaffProfile[] }>('/api/admin/newsroom/staff/profiles', signal),
  saveStaffProfile: (profile: Pick<NewsroomStaffProfile, 'email' | 'firstName' | 'lastName' | 'phone' | 'socialLinks'> & { revision: number | null }) => mutate<{ profile: NewsroomStaffProfile }>('staff/profiles', 'PUT', profile),
  retryStaffContact: (email: string, revision: number) => mutate(`staff/profiles/${encodeURIComponent(email)}/retry`, 'POST', { revision }),
  staffIntake: (signal?: AbortSignal) => read<StaffIntakeList>('/api/admin/newsroom/staff/intake', signal),
  acceptStaffIntake: (submissionId: string, revision: number, profileRevision: number | null) => mutate(`staff/intake/${encodeURIComponent(submissionId)}/accept`, 'POST', { revision, profileRevision }),
  dismissStaffIntake: (submissionId: string, revision: number) => mutate(`staff/intake/${encodeURIComponent(submissionId)}/dismiss`, 'POST', { revision }),
  roles: (signal?: AbortSignal) => read<NewsroomRoleCatalog>('/api/admin/newsroom/roles', signal),
  saveRole: (role: Pick<NewsroomRoleRecord, 'id' | 'nameAr' | 'nameEn' | 'profile' | 'permissions' | 'active'> & { revision?: number }) => mutate('roles', 'PUT', role),
  deleteRole: (id: string, revision: number) => mutate<{ deleted: boolean; id: string; assignedCount: number }>(`roles/${encodeURIComponent(id)}`, 'DELETE', { revision }),
  writerCategories: (signal?: AbortSignal) => read<{ members: NewsroomMember[]; categories: NewsroomCategory[]; categoryIds: string[] | null }>('/api/admin/newsroom/writer-categories', signal),
  saveWriterCategories: (email: string, categoryIds: string[] | null, revision: number) => mutate('writer-categories', 'PUT', { email, categoryIds, revision }),
  members: (signal?: AbortSignal) => read<{ members: NewsroomMember[]; platformOwner: string }>('/api/admin/newsroom/members', signal),
  saveMember: (member: Omit<NewsroomMember, 'revision'> & { revision?: number }) => mutate('members', 'PUT', member),
  revokeMember: (email: string, revision: number) => mutate('members', 'DELETE', { email, revision }),
  deleteMember: (email: string, revision: number) => mutate(`members/${encodeURIComponent(email)}`, 'DELETE', { revision }),
  categories: (signal?: AbortSignal) => read<{ categories: NewsroomCategory[] }>('/api/admin/newsroom/categories', signal),
  saveCategory: (category: Omit<NewsroomCategory, 'revision' | 'updatedAt'> & { revision?: number }) => mutate('categories', 'PUT', category),
  deleteCategory: (id: string, revision: number) => mutate<{ deleted: boolean; id: string }>(`categories/${encodeURIComponent(id)}`, 'DELETE', { revision }),
  settings: (signal?: AbortSignal) => read<NewsroomSettingsStatus>('/api/admin/newsroom/settings', signal),
  saveSettings: (settings: NewsroomSettings) => mutate('settings', 'PUT', settings),
  announcements: (signal?: AbortSignal) => read<NewsroomAnnouncementList>('/api/admin/newsroom/announcements', signal),
  createAnnouncement: (draft: NewsroomAnnouncementDraft & { liveRevision: number }) => mutate<{ announcement: NewsroomAnnouncement }>('announcements', 'POST', draft),
  saveAnnouncement: (id: string, draft: NewsroomAnnouncementDraft & { liveRevision: number; revision: number }) => mutate<{ announcement: NewsroomAnnouncement }>(`announcements/${encodeURIComponent(id)}`, 'PUT', draft),
  submitAnnouncement: (id: string, revision: number) => mutate<{ announcement: NewsroomAnnouncement }>(`announcements/${encodeURIComponent(id)}/submit`, 'POST', { revision }),
  publishAnnouncement: (id: string, revision: number, liveRevision: number) => mutate<{ announcement: NewsroomAnnouncement; live: NewsroomAnnouncementList['live'] }>(`announcements/${encodeURIComponent(id)}/publish`, 'POST', { revision, liveRevision }),
  returnAnnouncement: (id: string, revision: number, feedback: string) => mutate<{ announcement: NewsroomAnnouncement }>(`announcements/${encodeURIComponent(id)}/return`, 'POST', { revision, feedback }),
  unpublishAnnouncement: (id: string, revision: number, liveRevision: number) => mutate<{ announcement: NewsroomAnnouncement; live: NewsroomAnnouncementList['live'] }>(`announcements/${encodeURIComponent(id)}/unpublish`, 'POST', { revision, liveRevision }),
  deleteAnnouncement: (id: string, revision: number) => mutate<{ deleted: boolean; id: string }>(`announcements/${encodeURIComponent(id)}`, 'DELETE', { revision }),
  reviewers: (categoryId: string, signal?: AbortSignal) => read<{ reviewers: NewsroomReviewer[] }>(`/api/admin/newsroom/reviewers?categoryId=${encodeURIComponent(categoryId)}`, signal),
};
