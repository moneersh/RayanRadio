import { radioConfig } from '../config/radio';
import { parseRadioStatus } from './radio-status';

export interface PublicRadioMetadata {
  station: 'Rayan FM';
  online: boolean;
  currentSong: string | null;
  coverArt: string;
  bitrateKbps: number | null;
  format: string | null;
  sampleRateHz: number | null;
  currentListeners: number | null;
  trackHistory: readonly string[];
  updatedAt: string;
  stale: boolean;
  historyUpdatedAt: string | null;
  historyStale: boolean;
}

export function parseRadioMetadata(value: unknown, now = Date.now()): PublicRadioMetadata {
  const invalid = (): never => { throw new Error('invalid_radio_metadata'); };
  if (!value || typeof value !== 'object' || Array.isArray(value)) return invalid();
  const data = value as Record<string, unknown>;
  const fields = new Set(['station', 'online', 'currentSong', 'coverArt', 'bitrateKbps', 'format',
    'sampleRateHz', 'currentListeners', 'trackHistory', 'updatedAt', 'stale', 'historyUpdatedAt', 'historyStale']);
  if (Object.keys(data).some(key => !fields.has(key))) return invalid();
  let status;
  try {
    status = parseRadioStatus({ station: data.station, online: data.online, currentSong: data.currentSong,
      currentListeners: data.currentListeners, activeSource: null, updatedAt: data.updatedAt, stale: data.stale }, now);
  } catch { return invalid(); }
  const number = (value: unknown, maximum: number): number | null => {
    if (value === null) return null;
    return Number.isSafeInteger(value) && Number(value) >= 0 && Number(value) <= maximum ? Number(value) : invalid();
  };
  if (!(data.coverArt === null || typeof data.coverArt === 'string') || typeof data.historyStale !== 'boolean'
    || !(data.format === null || typeof data.format === 'string' && data.format.length <= 80)
    || !Array.isArray(data.trackHistory) || data.trackHistory.length > 10
    || data.trackHistory.some(item => typeof item !== 'string' || !item.trim() || item.length > 1000)) return invalid();
  let coverArt = '';
  if (data.coverArt) {
    try {
      const url = new URL(data.coverArt);
      if (url.protocol === 'https:' && url.hostname === 'broadcast.shoutstream.co.uk' && !url.username && !url.password) coverArt = url.href;
    } catch { /* Invalid provider artwork falls back to the station logo. */ }
  }
  let historyStale = data.historyStale;
  if (data.historyUpdatedAt !== null) {
    if (typeof data.historyUpdatedAt !== 'string') return invalid();
    try {
      const history = parseRadioStatus({ ...status, stale: false, updatedAt: data.historyUpdatedAt }, now);
      historyStale ||= now - Date.parse(history.updatedAt) >= 60000;
    } catch { return invalid(); }
  } else if (data.trackHistory.length) return invalid();
  return {
    station: status.station, online: status.online, currentSong: status.currentSong,
    currentListeners: status.currentListeners, updatedAt: status.updatedAt, stale: status.stale,
    coverArt, bitrateKbps: number(data.bitrateKbps, 100000), format: data.format as string | null,
    sampleRateHz: number(data.sampleRateHz, 768000), trackHistory: data.trackHistory.map(item => item.trim()),
    historyUpdatedAt: data.historyUpdatedAt as string | null, historyStale,
  };
}

/** Bounded, credential-free reads from our metadata Worker, never the provider. */
export async function fetchRadioMetadata(signal?: AbortSignal, endpoint = radioConfig.jsonUrl): Promise<PublicRadioMetadata> {
  if (!endpoint) throw new Error('invalid_radio_configuration');
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  const abort = () => controller.abort();
  if (signal?.aborted) abort();
  signal?.addEventListener('abort', abort, { once: true });
  try {
    const response = await fetch(endpoint, {
      method: 'GET', credentials: 'omit', cache: 'no-store', headers: { Accept: 'application/json' }, signal: controller.signal,
    });
    if (!response.ok || !response.body) throw new Error('radio_metadata_unavailable');
    const reader = response.body.getReader();
    const cancel = () => { void reader.cancel().catch(() => {}); };
    controller.signal.addEventListener('abort', cancel, { once: true });
    const decoder = new TextDecoder('utf-8', { fatal: true });
    let body = '', size = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > 65536) { void reader.cancel().catch(() => {}); throw new Error('radio_metadata_too_large'); }
        body += decoder.decode(value, { stream: true });
      }
      if (controller.signal.aborted) throw new Error('radio_metadata_aborted');
      return parseRadioMetadata(JSON.parse(body + decoder.decode()));
    } finally {
      controller.signal.removeEventListener('abort', cancel);
      reader.releaseLock();
    }
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', abort);
  }
}
