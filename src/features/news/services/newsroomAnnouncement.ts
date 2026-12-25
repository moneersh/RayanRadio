import type { NewsroomAnnouncement } from '../../../../shared/newsroom-announcement.mjs';
import { resolveStaffApiOrigin } from '../../staff/services/staffApi';

export function parseNewsroomAnnouncement(value: unknown): NewsroomAnnouncement {
  const data = value as Partial<NewsroomAnnouncement> | null;
  if (!data || typeof data !== 'object' || Array.isArray(data)
    || typeof data.announcementAr !== 'string' || data.announcementAr.length > 1000
    || typeof data.announcementEn !== 'string' || data.announcementEn.length > 1000
    || typeof data.announcementEnabled !== 'boolean' || typeof data.liveNow !== 'boolean') throw Error('newsroom_announcement_unavailable');
  return { announcementAr: data.announcementAr, announcementEn: data.announcementEn,
    announcementEnabled: data.announcementEnabled, liveNow: data.liveNow };
}

export async function fetchNewsroomAnnouncement(signal: AbortSignal): Promise<NewsroomAnnouncement> {
  const origin = resolveStaffApiOrigin(import.meta.env?.VITE_NEWS_API_BASE_URL || import.meta.env?.VITE_STAFF_API_BASE_URL, import.meta.env?.DEV);
  if (origin === null) throw Error('newsroom_announcement_unavailable');
  const response = await fetch(`${origin}/api/public/newsroom`, { signal, credentials: 'omit', cache: 'no-store', headers: { Accept: 'application/json' } });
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
