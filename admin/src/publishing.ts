import { ApiError, request } from './api';
import type { AdminSession } from './types';

export const PUBLISHING_CHANNELS = ['website', 'facebook', 'instagram'] as const;
export type PublishingChannel = typeof PUBLISHING_CHANNELS[number];
export type PublishingState = 'draft' | 'review' | 'approved' | 'scheduled' | 'cancelled';
export type DeliveryStatus = 'queued' | 'processing' | 'waiting' | 'published' | 'failed' | 'uncertain' | 'cancelled';
export type PublishingCommand = 'submit' | 'return' | 'approve' | 'schedule' | 'cancel' | 'retry';

export interface PublishingStatus {
  enabled: boolean;
  channels: Record<PublishingChannel, { configured: boolean }>;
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
}
export interface PublishingPost extends PublishingDraft {
  id: string;
  revision: number;
  state: PublishingState;
  scheduledAt: string | null;
  createdAt: string;
  updatedAt: string;
  deliveries: PublishingDelivery[];
}

const endpoint = '/api/admin/publishing';
const idPath = (id: string) => encodeURIComponent(id);

export async function publishingSession(signal?: AbortSignal): Promise<AdminSession> {
  const session = await request<AdminSession>('/api/admin/session', { signal });
  if (session?.email?.toLowerCase() !== 'rayanfm90.2@gmail.com'
    || typeof session.csrfToken !== 'string' || !session.csrfToken.trim()) throw new ApiError(403, 'access_denied');
  return session;
}

async function mutate<T>(path: string, method: string, body: unknown): Promise<T> {
  return withDeadline(async signal => {
    const session = await publishingSession(signal);
    return request<T>(endpoint + path, {
      method, signal,
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': session.csrfToken },
      body: JSON.stringify(body),
    });
  });
}

async function withDeadline<T>(action: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20000);
  try { return await action(controller.signal); }
  finally { clearTimeout(timeout); }
}

export const publishingApi = {
  status: (signal?: AbortSignal) => request<PublishingStatus>(`${endpoint}/status`, { signal }),
  list: (signal?: AbortSignal, offset = 0) => request<PublishingList>(`${endpoint}/posts${offset ? `?offset=${offset}` : ''}`, { signal }),
  get: (id: string, signal?: AbortSignal) => request<PublishingPost>(`${endpoint}/posts/${idPath(id)}`, { signal }),
  create: (draft: PublishingDraft) => mutate<PublishingPost>('/posts', 'POST', draft),
  update: (id: string, revision: number, draft: PublishingDraft) => mutate<PublishingPost>(`/posts/${idPath(id)}`, 'PUT', { ...draft, revision }),
  command: (id: string, action: PublishingCommand, revision: number, scheduledAt?: string | null) =>
    mutate<PublishingPost>(`/posts/${idPath(id)}/${action}`, 'POST', { revision, ...(action === 'schedule' ? { scheduledAt: scheduledAt ?? null } : {}) }),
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
  return { title: '', slug: '', summary: '', body: '', imageUrl: '', author: '', facebookCaption: '', instagramCaption: '', channels: ['website'] };
}

export function publishingDraft(post: PublishingDraft): PublishingDraft {
  return {
    title: post.title, slug: post.slug, summary: post.summary, body: post.body,
    imageUrl: post.imageUrl, author: post.author, facebookCaption: post.facebookCaption,
    instagramCaption: post.instagramCaption, channels: [...post.channels],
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
    || [draft.title, draft.summary || draft.body].filter(Boolean).join('\n\n');
}

export function publishingStateLabel(post: PublishingPost): string {
  if (post.deliveries.length && post.deliveries.every(delivery => delivery.status === 'published')) return 'Published';
  return { draft: 'Draft', review: 'In review', approved: 'Approved', scheduled: 'Scheduled', cancelled: 'Cancelled' }[post.state];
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
