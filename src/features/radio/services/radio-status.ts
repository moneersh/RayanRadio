import { isLocalPublicApiPage, isPublicApiPreview } from '../../../services/publicApiOrigin';

export interface PublicRadioStatus {
  station: 'Rayan FM';
  online: boolean;
  currentListeners: number | null;
  currentSong: string | null;
  activeSource: "autodj" | "live-dj" | null;
  updatedAt: string;
  stale: boolean;
}

export const RADIO_STATUS_ORIGIN = 'https://admin.rayanfm.net';
const POLL_INTERVAL = 30000;
const REQUEST_TIMEOUT = 5000;
const MAX_STATUS_AGE = 120000;

/** Public radio data has a separate, credential-free endpoint from the CMS. */
export function resolveRadioStatusOrigin(baseUrl: string | undefined, development = false): string | null {
  const configured = baseUrl?.trim();
  if (!configured) return development || isPublicApiPreview() ? '' : RADIO_STATUS_ORIGIN;
  if (!/^https?:\/\/[^/]+\/?$/i.test(configured) || /[\s\\@?#]/.test(configured)
    || [...configured].some(character => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127)) return null;
  try {
    const url = new URL(configured);
    const loopback = url.hostname === 'localhost' || url.hostname === '[::1]' || /^127\.\d+\.\d+\.\d+$/.test(url.hostname);
    if (url.username || url.password || url.pathname !== '/' || url.search || url.hash
      || url.protocol !== 'https:' && !(development && url.protocol === 'http:' && loopback)) return null;
    return url.origin === RADIO_STATUS_ORIGIN && isPublicApiPreview() ? '' : url.origin;
  } catch { return null; }
}

/** Do not turn missing counts into zero or expose unexpected provider fields. */
export function parseRadioStatus(value: unknown, now = Date.now()): PublicRadioStatus {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('invalid_radio_status');
  const data = value as Record<string, unknown>;
  const fields = new Set(['station', 'online', 'currentListeners', 'currentSong', 'activeSource', 'updatedAt', 'stale']);
  if (Object.keys(data).some(key => !fields.has(key)) || data.station !== 'Rayan FM'
    || typeof data.online !== 'boolean' || typeof data.stale !== 'boolean'
    || !(data.currentListeners === null || Number.isSafeInteger(data.currentListeners) && Number(data.currentListeners) >= 0)
    || !(data.currentSong === null || typeof data.currentSong === 'string' && data.currentSong.length <= 1000)
    || typeof data.updatedAt !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(data.updatedAt)) {
    throw new Error('invalid_radio_status');
  }
  const at = Date.parse(data.updatedAt);
  const normalized = data.updatedAt.replace(/(?:\.(\d{1,3}))?Z$/, (_match, fraction: string | undefined) => `.${(fraction || '').padEnd(3, '0')}Z`);
  if (!Number.isFinite(at) || new Date(at).toISOString() !== normalized || at > now + 30000) throw new Error('invalid_radio_status');
  return {
    station: 'Rayan FM', online: data.online,
    currentListeners: data.currentListeners as number | null,
    currentSong: typeof data.currentSong === 'string' ? data.currentSong.trim() || null : null,
    activeSource: data.activeSource === 'autodj' || data.activeSource === 'live-dj' ? data.activeSource : null,
    updatedAt: data.updatedAt,
    stale: data.stale || now - at > MAX_STATUS_AGE,
  };
}

export async function fetchRadioStatus(signal?: AbortSignal, options: { baseUrl?: string; development?: boolean } = {}): Promise<PublicRadioStatus> {
  const origin = resolveRadioStatusOrigin(options.baseUrl ?? import.meta.env.VITE_RADIO_API_BASE_URL,
    options.development ?? (import.meta.env.DEV || isLocalPublicApiPage()));
  if (origin === null) throw new Error('invalid_radio_configuration');
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT);
  const abort = () => { clearTimeout(timeout); controller.abort(); };
  if (signal?.aborted) abort();
  signal?.addEventListener('abort', abort, { once: true });
  try {
    const response = await fetch(`${origin}/api/radio/status`, {
      method: 'GET', headers: { Accept: 'application/json' }, credentials: 'omit', cache: 'no-store', signal: controller.signal,
    });
    if (!response.ok) throw new Error('radio_status_unavailable');
    const data: unknown = await response.json();
    if (controller.signal.aborted) throw new Error('radio_status_aborted');
    return parseRadioStatus(data);
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', abort);
  }
}

/** Poll while visible, without overlapping requests or applying late responses. */
export function installRadioStatusPolling(
  onStatus: (status: PublicRadioStatus | null) => void,
  request: (signal: AbortSignal) => Promise<PublicRadioStatus> = fetchRadioStatus,
) {
  let stopped = false;
  let generation = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let controller: AbortController | null = null;
  const visible = () => document.visibilityState === 'visible';
  const cancel = () => {
    generation++;
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    controller?.abort();
    controller = null;
  };
  const poll = async () => {
    if (stopped || !visible()) return;
    const current = ++generation;
    controller = new AbortController();
    try {
      const status = await request(controller.signal);
      if (!stopped && current === generation && visible()) onStatus(status);
    } catch {
      if (!stopped && current === generation && visible()) onStatus(null);
    } finally {
      if (!stopped && current === generation && visible()) {
        controller = null;
        timer = setTimeout(() => { void poll(); }, POLL_INTERVAL);
      }
    }
  };
  const onVisibility = () => {
    cancel();
    if (stopped) return;
    onStatus(null);
    if (visible()) void poll();
  };
  document.addEventListener('visibilitychange', onVisibility);
  if (visible()) void poll();
  return () => {
    stopped = true;
    cancel();
    document.removeEventListener('visibilitychange', onVisibility);
  };
}
