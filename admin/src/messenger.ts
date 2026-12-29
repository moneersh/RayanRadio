import { ApiError, request } from './api';
import type { AdminSession } from './types';
import { CMS_TIME_ZONE } from './time';

export const MESSENGER_TOPICS = ['breaking_news', 'episodes', 'live', 'weekly'] as const;
export type MessengerTopic = typeof MESSENGER_TOPICS[number];
export const MESSENGER_TOPIC_LABELS: Record<MessengerTopic, string> = {
  breaking_news: 'الأخبار العاجلة',
  episodes: 'البرامج والحلقات',
  live: 'البث المباشر',
  weekly: 'النشرة الأسبوعية',
};
export type MessengerDate = string | number | null;
export type MessengerSignal = AbortSignal;
export interface MessengerStatus {
  configured: boolean;
  sendEnabled: boolean;
  pageId: string | null;
  graphVersion: string | null;
  dailySendLimit: number | null;
  stats: {
    contacts: number | null; subscribed: number | null; eligible: number | null;
    topics: Record<MessengerTopic, number | null>;
    sentToday: number | null; reviewRequired: number | null;
  } | null;
  limitations: string[];
}
export interface MessengerConnectionCheck {
  pageVerified: boolean;
  appSubscribed: boolean;
  requiredFieldsSubscribed: boolean;
  graphVersion: string | null;
  pageId: string | null;
  appId: string | null;
  checkedAt: MessengerDate;
  testMode?: boolean;
  error?: string;
}
export interface MessengerContact {
  id: string; displayName: string | null; status: 'subscribed' | 'unsubscribed'; topics: MessengerTopic[];
  lastInteractionAt: MessengerDate; confirmedAt: MessengerDate; optedOutAt: MessengerDate;
}
export interface MessengerCampaign {
  id: string; revision: number; name: string; topic: MessengerTopic;
  status: 'draft' | 'scheduled' | 'running' | 'paused' | 'completed' | 'cancelled';
  text: string; url: string; scheduledAt: MessengerDate; createdAt: MessengerDate;
  counts: { pending: number; sent: number; skipped: number; failed: number; reviewRequired: number };
}
export interface MessengerTemplate { id: string; name: string; text: string; updatedAt: MessengerDate; revision: number }
export interface MessengerRules {
  noticeVersion: string; topics: { id: MessengerTopic; label: string }[];
  subscribeKeywords: string[]; unsubscribeKeywords: string[];
}
export interface MessengerAuditEvent { id: string; action: string; createdAt: MessengerDate; subjectId?: string; detail?: string }
export interface MessengerPreview { eligibleCount: number; excludedCount: number; windowHours: 24 }
export interface NewMessengerCampaign { name: string; topic: MessengerTopic; text: string; url: string; scheduledAt?: string }

const endpoint = '/api/admin/messenger';
const idPath = (id: string) => encodeURIComponent(id);
export async function messengerSession(signal?: AbortSignal): Promise<AdminSession> {
  const session = await request<AdminSession>('/api/admin/session', { signal });
  if (session.email !== 'rayanfm90.2@gmail.com' || !session.csrfToken) throw new ApiError(403, 'access_denied');
  return session;
}
async function mutate<T>(path: string, method: string, body: unknown, signal?: AbortSignal): Promise<T> {
  const session = await messengerSession(signal);
  return request<T>(endpoint + path, {
    method, signal, headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': session.csrfToken }, body: JSON.stringify(body),
  });
}
export const messengerApi = {
  status: (signal?: AbortSignal) => request<MessengerStatus>(`${endpoint}/status`, { signal }),
  connection: (signal?: AbortSignal) => request<MessengerConnectionCheck>(`${endpoint}/connection`, { signal }),
  contacts: (cursor = '', signal?: AbortSignal) => request<{ contacts: MessengerContact[]; nextCursor: string | null }>(`${endpoint}/contacts?limit=50${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`, { signal }),
  campaigns: (signal?: AbortSignal) => request<{ campaigns: MessengerCampaign[] }>(`${endpoint}/campaigns`, { signal }),
  templates: (signal?: AbortSignal) => request<{ templates: MessengerTemplate[] }>(`${endpoint}/templates`, { signal }),
  rules: (signal?: AbortSignal) => request<MessengerRules>(`${endpoint}/rules`, { signal }),
  audit: (signal?: AbortSignal) => request<{ events: MessengerAuditEvent[] }>(`${endpoint}/audit`, { signal }),
  create: (body: NewMessengerCampaign, signal?: AbortSignal) => mutate<MessengerCampaign>('/campaigns', 'POST', body, signal),
  preview: (id: string, signal?: AbortSignal) => mutate<MessengerPreview>(`/campaigns/${idPath(id)}/preview`, 'POST', {}, signal),
  approve: (id: string, revision: number, signal?: AbortSignal) => mutate<MessengerCampaign>(`/campaigns/${idPath(id)}/approve`, 'POST', { expectedRevision: revision }, signal),
  control: (id: string, action: 'pause' | 'resume' | 'cancel', signal?: AbortSignal) => mutate<MessengerCampaign>(`/campaigns/${idPath(id)}/${action}`, 'POST', {}, signal),
  saveTemplate: (id: string, text: string, revision: number, signal?: AbortSignal) => mutate<MessengerTemplate>(`/templates/${idPath(id)}`, 'PUT', { text, expectedRevision: revision }, signal),
  deleteContact: (id: string, signal?: AbortSignal) => mutate<unknown>(`/contacts/${idPath(id)}`, 'DELETE', {}, signal),
};

export function messengerDate(value: MessengerDate): string {
  if (value === null || value === '') return 'Not recorded';
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short', timeZone: CMS_TIME_ZONE }).format(date) : 'Not recorded';
}
export function messengerCount(value: number | null | undefined): string {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? new Intl.NumberFormat('en').format(value) : '—';
}
export function messengerLink(value: string): string | null {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.port
      || !['rayanfm.net', 'www.rayanfm.net', 'youtu.be', 'youtube.com', 'www.youtube.com'].includes(url.hostname)) return null;
    return url.href;
  } catch { return null; }
}
export function messengerFailure(cause: unknown): string {
  if (cause instanceof ApiError) {
    if (['sign_in_required', 'access_denied', 'unauthorized', 'unexpected_response'].includes(cause.code)) return 'Sign in with the approved Google account to continue.';
    if (cause.code === 'messenger_not_configured') return 'The custom Messenger service needs server-side configuration. Your CMS sign-in is still active.';
    if (/revision_conflict|campaign_state/.test(cause.code)) return 'This saved item changed or is no longer in that state. Reload it and preview again before continuing.';
    if (/permission|reconnect|token/.test(cause.code)) return 'The Messenger Page connection needs attention. Your CMS sign-in is still active.';
    if (cause.status === 429) return 'The request limit has been reached. Wait a moment before trying again.';
    if (cause.status === 400 || cause.status === 422) return 'Check the message, topic, website link and schedule, then try again.';
  }
  return 'The request could not be confirmed. Reload saved data before trying again.';
}
export function messengerConnectionIssue(check: MessengerConnectionCheck): string | null {
  const messages: Record<string, string> = {
    messenger_connection_not_configured: 'Complete the custom Messenger app and Page connection on the server, then check again.',
    messenger_connection_page_mismatch: 'Meta returned a different Page. Reconnect the intended Rayan FM Page on the server, then check again.',
    messenger_connection_permission_denied: 'Grant the custom app its required Page permissions, then check again. Your CMS sign-in is still active.',
    messenger_connection_reconnect_required: 'Renew the custom Messenger Page connection, then check again. Your CMS sign-in is still active.',
    messenger_connection_rate_limited: 'Meta is limiting connection checks. Wait a moment, then check again.',
    messenger_connection_unavailable: 'Meta could not complete the connection check. Try again shortly.',
    messenger_connection_invalid_response: 'Meta returned a response that could not be verified. Try again, then review the server connection if this continues.',
    messenger_connection_app_not_subscribed: 'The custom app is not subscribed to the Page. Complete its Page subscription, then check again.',
    messenger_connection_subscription_unverified: 'The custom app’s Page subscription could not be verified. Review its Page connection and subscribe the expected app, then check again.',
    messenger_connection_incomplete_subscriptions: 'Required webhook events are not subscribed. Enable the custom app’s required Messenger events, then check again.',
  };
  if (check.error) return Object.hasOwn(messages, check.error) ? messages[check.error] : 'Meta could not verify the connection. Review the custom app’s Page access and webhook subscriptions, then check again.';
  if (!check.pageVerified) return 'Page identity was not verified. Review the server-side Rayan FM Page connection, then check again.';
  if (!check.appSubscribed) return 'The custom app is not subscribed to the Page. Complete its Page subscription, then check again.';
  if (!check.requiredFieldsSubscribed) return 'Required webhook events are not subscribed. Enable the custom app’s required Messenger events, then check again.';
  return null;
}
