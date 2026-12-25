import { ApiError, request } from './api';
import type { AdminSession } from './types';
import { newsroomSession } from './newsroom';
import { articleMarkdownPlainText } from '../../shared/article-markdown.mjs';

export const PUBLISHING_CHANNELS = ['website', 'facebook', 'instagram'] as const;
export type PublishingChannel = typeof PUBLISHING_CHANNELS[number];
export type PublishingState = 'draft' | 'review' | 'approved' | 'scheduled' | 'cancelled';
export type DeliveryStatus = 'queued' | 'processing' | 'waiting' | 'published' | 'failed' | 'uncertain' | 'cancelled';
export type PublishingCommand = 'submit' | 'return' | 'approve' | 'schedule' | 'cancel' | 'retry' | 'expiry' | 'retry-removal' | 'delete' | 'restore' | 'unpublish' | 'translate' | 'request-edit' | 'approve-edit' | 'request-owner-approval' | 'owner-approve' | 'publish';
export type RemovalStatus = 'none' | 'pending' | 'processing' | 'removed' | 'failed' | 'uncertain' | 'manual_required' | 'cancelled';
export type PublishingLanguage = 'ar' | 'en';
export interface PublishingTranslation {
  language: PublishingLanguage | null;
  title: string;
  summary: string;
  body: string;
  author: string;
  status: 'none' | 'current' | 'failed';
}

export interface PublishingStatus {
  enabled: boolean;
  channels: Record<PublishingChannel, { configured: boolean }>;
  storage?: { ready: boolean; reason: 'migration_required' | 'unavailable' | 'not_configured' | null };
  expiry?: { enabled: boolean; channels: Record<PublishingChannel, { configured: boolean }> };
  translation?: { configured: boolean };
}
export interface PublishingList {
  posts: PublishingPost[];
  nextOffset?: number | null;
  total?: number;
}
export interface PublishingDraft {
  title: string;
  slug: string;
  summary: string;
  body: string;
  imageUrl: string;
  author: string;
  facebookCaption: string;
  instagramCaption: string;
  channels: PublishingChannel[];
  removeAt?: string | null;
  categoryId?: string;
  reviewerEmail?: string | null;
  requireOwnerApproval?: boolean;
}
export interface PublishingDelivery {
  id: string;
  channel: PublishingChannel;
  status: DeliveryStatus;
  attempts: number;
  externalId: string | null;
  publicUrl: string | null;
  error: string | null;
  containerId: string | null;
  publishedAt?: string | null;
  expiresAt?: string | null;
  removalStatus?: RemovalStatus;
  removedAt?: string | null;
  removalAttempts?: number;
  removalError?: string | null;
}
export interface NewsroomPostDetails {
  categoryId: string; authorEmail: string; reviewerEmail: string | null; requireOwnerApproval: boolean; effectiveOwnerApproval: boolean; ownerApprovalPending: boolean;
  editRequestedBy: string | null; editApprovedBy: string | null; editApprovedRevision: number | null; lastFeedback: string; availableActions: string[];
  history: { id: string; revision: number; actor: string; action: string; feedback: string; summary: string[]; at: string }[];
}
export interface PublishingPost extends PublishingDraft {
  newsroom?: NewsroomPostDetails;
  id: string;
  revision: number;
  state: PublishingState;
  scheduledAt: string | null;
  createdAt: string;
  updatedAt: string;
  deliveries: PublishingDelivery[];
  deletedAt?: string | null;
  sourceLanguage?: PublishingLanguage | null;
  translation?: PublishingTranslation | null;
}

const endpoint = '/api/admin/publishing';
const translationDeadlineMs = 210000;
const idPath = (id: string) => encodeURIComponent(id);

export async function publishingSession(signal?: AbortSignal): Promise<AdminSession> {
  return newsroomSession(signal);
}

async function mutate<T>(path: string, method: string, body: unknown, timeoutMs = 20000): Promise<T> {
  return withDeadline(async signal => {
    const session = await publishingSession(signal);
    return request<T>(endpoint + path, {
      method, signal,
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': session.csrfToken },
      body: JSON.stringify(body),
    });
  }, timeoutMs);
}

async function withDeadline<T>(action: (signal: AbortSignal) => Promise<T>, timeoutMs = 20000): Promise<T> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try { return await action(controller.signal); }
  finally { clearTimeout(timeout); }
}

export const publishingApi = {
  status: (signal?: AbortSignal) => request<PublishingStatus>(`${endpoint}/status`, { signal }),
  list: (signal?: AbortSignal, offset = 0, deleted = false) => {
    const query = [deleted ? 'deleted=1' : '', offset ? `offset=${offset}` : ''].filter(Boolean).join('&');
    return request<PublishingList>(`${endpoint}/posts${query ? `?${query}` : ''}`, { signal });
  },
  get: (id: string, signal?: AbortSignal) => request<PublishingPost>(`${endpoint}/posts/${idPath(id)}`, { signal }),
  create: (draft: PublishingDraft) => mutate<PublishingPost>('/posts', 'POST', draft, translationDeadlineMs),
  update: (id: string, revision: number, draft: PublishingDraft) => mutate<PublishingPost>(`/posts/${idPath(id)}`, 'PUT', { ...draft, revision }, translationDeadlineMs),
  command: (id: string, action: PublishingCommand, revision: number, when?: string | null, editorial?: { feedback?: string; reviewerEmail?: string | null }) =>
    mutate<PublishingPost>(`/posts/${idPath(id)}/${action}`, 'POST', {
      revision, ...(editorial || {}), ...(action === 'schedule' ? { scheduledAt: when ?? null } : action === 'expiry' ? { removeAt: when ?? null } : {}),
    }, action === 'translate' ? translationDeadlineMs : 20000),
  async upload(file: File) {
    return withDeadline(async signal => {
      const session = await publishingSession(signal);
      const body = new FormData();
      body.append('file', file);
      const result = await request<{ image: string }>('/api/admin/media', {
        method: 'POST', signal, headers: { 'X-CSRF-Token': session.csrfToken }, body,
      });
      if (!/^\/media\/[A-Za-z0-9_-]{1,100}\.jpe?g$/.test(result?.image || '')) throw new ApiError(503, 'publishing_invalid_image_response');
      return `https://admin.rayanfm.net${result.image}`;
    });
  },
};

export function emptyPublishingDraft(): PublishingDraft {
  return { title: '', slug: '', summary: '', body: '', imageUrl: '', author: '', facebookCaption: '', instagramCaption: '', channels: ['website'], removeAt: null, categoryId: undefined, reviewerEmail: undefined, requireOwnerApproval: undefined };
}

export function publishingDraft(post: PublishingDraft): PublishingDraft {
  return {
    title: post.title, slug: post.slug, summary: post.summary, body: post.body,
    imageUrl: post.imageUrl, author: post.author, facebookCaption: post.facebookCaption,
    instagramCaption: post.instagramCaption, channels: [...post.channels], removeAt: post.removeAt ?? null,
    ...(post.categoryId !== undefined ? { categoryId: post.categoryId } : 'newsroom' in post && (post as PublishingPost).newsroom ? { categoryId: (post as PublishingPost).newsroom!.categoryId } : {}),
    ...(post.reviewerEmail !== undefined ? { reviewerEmail: post.reviewerEmail } : 'newsroom' in post && (post as PublishingPost).newsroom ? { reviewerEmail: (post as PublishingPost).newsroom!.reviewerEmail } : {}),
    ...(post.requireOwnerApproval !== undefined ? { requireOwnerApproval: post.requireOwnerApproval } : 'newsroom' in post && (post as PublishingPost).newsroom ? { requireOwnerApproval: (post as PublishingPost).newsroom!.requireOwnerApproval } : {}),
  };
}

export function publishingImage(value: string, jpegOnly = false): boolean {
  if (!value || value.length > 300) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password && !url.port && !url.search && !url.hash
      && ['rayanfm.net', 'www.rayanfm.net', 'admin.rayanfm.net'].includes(url.hostname)
      && (jpegOnly ? /^\/media\/[A-Za-z0-9_-]{1,100}\.jpe?g$/ : /^\/media\/[A-Za-z0-9_-]{1,100}\.(?:jpe?g|png|webp)$/).test(url.pathname);
  } catch { return false; }
}

/** Match the server's exact fallback before the editor approves a channel. */
export function publishingCaption(draft: PublishingDraft, channel: 'facebook' | 'instagram'): string {
  return (channel === 'facebook' ? draft.facebookCaption : draft.instagramCaption).trim()
    || [draft.title, draft.summary || articleMarkdownPlainText(draft.body)].filter(Boolean).join('\n\n');
}

export function publishingHasExpired(post: PublishingPost, now = Date.now()): boolean {
  return post.state === 'scheduled' && Boolean(post.removeAt && Number.isFinite(Date.parse(post.removeAt)) && Date.parse(post.removeAt) <= now);
}

export function publishingStateLabel(post: PublishingPost, now = Date.now()): string {
  if (post.deletedAt) return 'Deleted';
  const published = post.deliveries.filter(delivery => delivery.status === 'published');
  if (published.length && published.every(delivery => publishedReceipt(delivery) && publishingRemovalConfirmed(delivery))) return 'Removed';
  if (publishingHasExpired(post, now) && published.some(delivery => ['pending', 'processing'].includes(delivery.removalStatus || ''))) return 'Unpublishing';
  if (publishingHasExpired(post, now)) return 'Expired';
  if (post.deliveries.length && post.deliveries.every(delivery => delivery.status === 'published')) return 'Published';
  return { draft: 'Draft', review: 'In review', approved: 'Approved', scheduled: 'Scheduled', cancelled: 'Cancelled' }[post.state];
}

export function publishingCanView(delivery: PublishingDelivery, post: PublishingPost, now = Date.now()): boolean {
  if (post.deletedAt) return false;
  if (delivery.removalStatus === 'removed') return false;
  return delivery.channel !== 'website' || !(publishingHasExpired(post, now)
    || delivery.expiresAt && Number.isFinite(Date.parse(delivery.expiresAt)) && Date.parse(delivery.expiresAt) <= now);
}

export function publishingRemovalConfirmed(delivery: PublishingDelivery): boolean {
  return delivery.removalStatus === 'removed' && Boolean(delivery.removedAt);
}

function publishedReceipt(delivery: PublishingDelivery): boolean {
  return Boolean(delivery.publishedAt && delivery.externalId);
}

export function publishingCanUnpublish(post: PublishingPost): boolean {
  return !post.deletedAt && post.state === 'scheduled' && post.deliveries.some(delivery => delivery.status === 'published' && !publishingRemovalConfirmed(delivery))
    && post.deliveries.every(delivery => (delivery.status !== 'published' || publishedReceipt(delivery))
      && !['processing', 'uncertain'].includes(delivery.status) && !['processing', 'uncertain'].includes(delivery.removalStatus || ''));
}

/** A former publication can reopen only after every external removal is confirmed. */
export function publishingCanReopen(post: PublishingPost): boolean {
  return !post.deletedAt && (post.state === 'cancelled' || post.state === 'scheduled' && post.deliveries.length > 0)
    && post.deliveries.every(delivery => delivery.status === 'published' ? publishedReceipt(delivery) && publishingRemovalConfirmed(delivery)
      : delivery.status === 'cancelled' && !delivery.externalId && !delivery.publishedAt && (delivery.removalStatus || 'none') === 'none');
}

export function publishingDateInput(value: string | null | undefined): string {
  if (!value) return '';
  if (/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(value)) return value;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}T${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

/** Reject invalid calendar dates and daylight-saving gaps instead of shifting them. */
export function publishingLocalIso(value: string): string | null {
  const match = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)$/.exec(value);
  if (!match) return null;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime()) || date.getFullYear() !== Number(match[1]) || date.getMonth() + 1 !== Number(match[2])
    || date.getDate() !== Number(match[3]) || date.getHours() !== Number(match[4]) || date.getMinutes() !== Number(match[5])) return null;
  return date.toISOString();
}

export function publishingPublicLink(value: string | null | undefined, channel: PublishingChannel): string | null {
  if (!value || value.length > 2048) return null;
  try {
    const url = new URL(value);
    const hosts = channel === 'website' ? ['rayanfm.net', 'www.rayanfm.net']
      : channel === 'facebook' ? ['facebook.com', 'www.facebook.com', 'm.facebook.com', 'fb.watch'] : ['instagram.com', 'www.instagram.com'];
    return url.protocol === 'https:' && !url.username && !url.password && !url.port && hosts.includes(url.hostname) ? url.href : null;
  } catch { return null; }
}

export function publishingFailure(cause: unknown): string {
  if (cause instanceof ApiError) {
    if (cause.code === 'newsroom_feedback_required') return 'Add feedback before requesting revisions or an edit.';
    if (cause.code === 'newsroom_owner_approval_required') return 'This category or article requires owner approval before publication.';
    if (['newsroom_edit_approval_required', 'newsroom_editor_approval_required'].includes(cause.code)) return 'Ask the original author to approve your edit of this saved version.';
    if (cause.code.startsWith('newsroom_') && cause.status === 403) return 'Your role or category scope does not allow this action. Reload your permissions.';
    if (cause.code === 'publishing_translation_required') return 'Save or regenerate the other language, then review both versions before continuing. Your source text is kept.';
    if (cause.code === 'publishing_language_required') return 'The writing language could not be identified as Arabic or English. Review the source text before translation and publication.';
    if (cause.code === 'publishing_expiry_locked') return 'The removal deadline has passed or removal has already started. This removal date can no longer be changed. Reload the channel results.';
    if (/expiry.*(?:not_configured|permission|unavailable)|removal.*(?:not_configured|permission)/.test(cause.code)) return 'Automatic removal is not ready for every selected channel. Complete removal setup or keep the post without automatic removal.';
    if (cause.code === 'publishing_setup_required') return 'Publishing database setup is incomplete. The station administrator must apply the pending CMS migration. Your draft is still here; nothing has been published.';
    if (cause.code === 'publishing_storage_unavailable') return 'Saved publications are temporarily unavailable. Your draft is still here. Reload the saved list when the connection returns.';
    if (['sign_in_required', 'access_denied', 'unauthorized', 'unexpected_response'].includes(cause.code)) return 'Sign in with the authorized Google account to continue.';
    if (cause.code === 'csrf_token_invalid') return 'Your CMS session changed. Reload the saved list, then choose the action again. Nothing will be repeated automatically.';
    if (cause.status === 409) return 'This saved post changed or is no longer in that state. Your draft is still here. Reload the list and review the latest saved version before continuing.';
    if (/not_configured|permission|reconnect|disabled/.test(cause.code)) return 'Publishing is not ready for one or more selected channels. Check the channel setup; your Google CMS sign-in is still active.';
    if (/uncertain/.test(cause.code)) return 'A platform may already have received this post. Check the platform directly; automatic retry is blocked to prevent duplicates.';
    if (cause.status === 429) return 'Too many requests or another publication is running. Wait a moment, then reload the saved results.';
    if (cause.status === 400 || cause.status === 422) return 'Check the required fields, image URL, selected channels and publication time, then try again.';
    if (cause.status === 0) return 'The request could not be confirmed. Your draft is still here. Reload the saved results before trying again.';
  }
  return 'The request could not be confirmed. Your draft is still here. Reload the saved results before trying again.';
}
