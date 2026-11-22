import { ApiError } from '../api';

export interface RadioAnalyticsReport {
  station: 'Rayan FM';
  online: boolean;
  directoryListed: boolean | null;
  currentListeners: number | null;
  uniqueListeners: number | null;
  peakListeners: number | null;
  maxListeners: number | null;
  currentSong: string | null;
  reportedStation: string | null;
  bitrateKbps: number | null;
  uptimeSeconds: number | null;
  updatedAt: string;
  stale: boolean;
}

const measurement = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
const optionalText = (value: unknown) => typeof value === 'string' && value.trim() ? value.trim() : null;

/** Unknown stream measurements stay unknown, including when the stream is offline. */
export function parseRadioReport(value: unknown): RadioAnalyticsReport {
  const source = value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
  if (source.station !== 'Rayan FM' || typeof source.online !== 'boolean' || typeof source.stale !== 'boolean'
    || typeof source.updatedAt !== 'string' || !/^\d{4}-\d{2}-\d{2}T/.test(source.updatedAt) || !Number.isFinite(Date.parse(source.updatedAt))
    || Date.parse(source.updatedAt) > Date.now() + 300000) {
    throw new ApiError(502, 'radio_invalid_response');
  }
  return {
    station: 'Rayan FM',
    online: source.online,
    directoryListed: typeof source.directoryListed === 'boolean' ? source.directoryListed : null,
    currentListeners: measurement(source.currentListeners),
    uniqueListeners: measurement(source.uniqueListeners),
    peakListeners: measurement(source.peakListeners),
    maxListeners: measurement(source.maxListeners),
    currentSong: optionalText(source.currentSong),
    reportedStation: optionalText(source.reportedStation),
    bitrateKbps: measurement(source.bitrateKbps),
    uptimeSeconds: measurement(source.uptimeSeconds),
    updatedAt: source.updatedAt,
    stale: source.stale,
  };
}

export function hasStationMismatch(name: string | null): boolean {
  if (!name) return false;
  const normalized = name.toLocaleLowerCase('en').replace(/[^a-z0-9]/g, '');
  return normalized !== 'rayanfm' && normalized !== 'rayanfm902';
}

export function formatUptime(value: number | null | undefined): string {
  if (value === null || value === undefined) return '—';
  const seconds = Math.floor(value);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${seconds % 60}s`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${hours}h ${minutes % 60}m` : `${Math.floor(hours / 24)}d ${hours % 24}h ${minutes % 60}m`;
}
