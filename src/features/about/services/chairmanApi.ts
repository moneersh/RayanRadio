import type { PublishedChairmanMessage } from '../types/chairman';
import { resolveStaffApiOrigin, staffImageUrl } from '../../staff/services/staffApi';

type Data = Record<string, unknown>;
const object = (value: unknown): value is Data => value !== null && typeof value === 'object' && !Array.isArray(value);
const text = (value: unknown, limit: number): value is string => typeof value === 'string' && value.trim().length > 0 && value.length <= limit;
const date = (value: unknown): value is string => text(value, 50) && Number.isFinite(Date.parse(value));

/** Only a complete, published document may replace the empty public section. */
export function parseChairmanMessage(value: unknown): PublishedChairmanMessage | null {
  if (object(value) && value.message === null) return null;
  if (!object(value) || !object(value.message)) throw new Error('invalid_chairman_response');
  const message = value.message;
  const firstPublished = message.first_published_at ?? message.published_at;
  const lastPublished = message.last_published_at ?? null;
  const version = message.version ?? 1;
  if (message.status !== 'published'
    || !text(message.name_ar, 120) || !text(message.name_en, 120)
    || !text(message.message_ar, 50000) || !text(message.message_en, 50000)
    || !text(message.photo_url, 2048) || !date(message.published_at) || !date(firstPublished)
    || lastPublished !== null && !date(lastPublished)
    || typeof version !== 'number' || !Number.isSafeInteger(version) || version < 1
    || message.created_at !== undefined && message.created_at !== null && !date(message.created_at)
    || !date(message.updated_at)) throw new Error('invalid_chairman_response');
  const photo = staffImageUrl(message.photo_url);
  if (!photo) throw new Error('invalid_chairman_response');
  return {
    name_ar: message.name_ar, name_en: message.name_en,
    message_ar: message.message_ar, message_en: message.message_en,
    photo_url: photo, published_at: message.published_at, first_published_at: firstPublished,
    last_published_at: lastPublished, created_at: message.created_at,
    version, updated_at: message.updated_at,
  };
}

export async function fetchPublicChairmanMessage(signal?: AbortSignal): Promise<PublishedChairmanMessage | null> {
  const origin = resolveStaffApiOrigin(import.meta.env.VITE_STAFF_API_BASE_URL, import.meta.env.DEV);
  if (origin === null) throw new Error('invalid_chairman_configuration');
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal?.aborted) abort();
  signal?.addEventListener('abort', abort, { once: true });
  const timeout = setTimeout(abort, 10000);
  try {
    const response = await fetch(`${origin}/api/public/chairman-message`, {
      method: 'GET', headers: { Accept: 'application/json' }, credentials: 'omit',
      cache: 'no-store', signal: controller.signal,
    });
    if (!response.ok) throw new Error('chairman_unavailable');
    return parseChairmanMessage(await response.json());
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', abort);
  }
}
