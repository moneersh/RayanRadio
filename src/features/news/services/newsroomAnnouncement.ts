import type { NewsroomAnnouncement } from '../../../../shared/newsroom-announcement.mjs';
import { isLocalPublicApiPage, resolveStaffApiOrigin } from '../../../services/publicApiOrigin';

export function parseNewsroomAnnouncement(value: unknown): NewsroomAnnouncement {
  const data = value as Partial<NewsroomAnnouncement> | null;
  if (!data || typeof data !== 'object' || Array.isArray(data)
    || typeof data.announcementAr !== 'string' || data.announcementAr.length > 1000
    || typeof data.announcementEn !== 'string' || data.announcementEn.length > 1000
    || typeof data.announcementEnabled !== 'boolean' || typeof data.liveNow !== 'boolean'
    || data.expiresAt != null && (typeof data.expiresAt !== 'string' || data.expiresAt.length > 40
      || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(data.expiresAt)
      || !Number.isFinite(Date.parse(data.expiresAt)))) throw Error('newsroom_announcement_unavailable');
  return { announcementAr: data.announcementAr, announcementEn: data.announcementEn,
    announcementEnabled: data.announcementEnabled, liveNow: data.liveNow, expiresAt: data.expiresAt ?? null };
}

export async function fetchNewsroomAnnouncement(signal: AbortSignal, sameOrigin = false): Promise<NewsroomAnnouncement> {
  const origin = sameOrigin ? '' : resolveStaffApiOrigin(import.meta.env?.VITE_NEWS_API_BASE_URL || import.meta.env?.VITE_STAFF_API_BASE_URL, import.meta.env?.DEV || isLocalPublicApiPage());
  if (origin === null) throw Error('newsroom_announcement_unavailable');
  const response = await fetch(`${origin}/api/public/newsroom`, { signal, credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer', headers: { Accept: 'application/json' } });
  if (!response.ok || !/^application\/json\b/i.test(response.headers.get('Content-Type') || '')) { await response.body?.cancel(); throw Error('newsroom_announcement_unavailable'); }
  const reader = response.body?.getReader();
  if (!reader) throw Error('newsroom_announcement_unavailable');
  let size = 0, body = '';
  const decoder = new TextDecoder();
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.byteLength;
      if (size > 12000) throw Error('newsroom_announcement_unavailable');
      body += decoder.decode(part.value, { stream: true });
    }
    body += decoder.decode();
  } finally { await reader.cancel().catch(() => {}); }
  return parseNewsroomAnnouncement(JSON.parse(body));
}
