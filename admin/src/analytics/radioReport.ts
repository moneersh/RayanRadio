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

export type ListenerAvailability = 'available' | 'not_configured' | 'unavailable';
export type ListenerReason =
  | 'api_key_required'
  | 'invalid_api_key'
  | 'provider_unavailable'
  | 'provider_timeout'
  | 'invalid_response'
  | 'incomplete_snapshot'
  | 'capacity_exceeded'
  | 'country_database_unavailable';
export interface ListenerGroup {
  key: string;
  name: string;
  listeners: number;
}
export interface ListenerCountry {
  code: string;
  name: string;
  listeners: number;
}
export interface RadioListenerReport {
  availability: ListenerAvailability;
  reason: ListenerReason | null;
  source: 'mediacp' | 'shoutcast';
  countrySource?: 'dbip-lite';
  countryDatabaseDate?: string;
  updatedAt: string | null;
  stale: boolean;
  totalListeners: number | null;
  countries: ListenerCountry[];
  platforms: ListenerGroup[];
  devices: ListenerGroup[];
  unknownCountryListeners: number | null;
  unknownPlatformListeners: number | null;
  unknownDeviceListeners: number | null;
}

const listenerReasons = new Set([
  'api_key_required',
  'invalid_api_key',
  'provider_unavailable',
  'provider_timeout',
  'invalid_response',
  'incomplete_snapshot',
  'capacity_exceeded',
  'country_database_unavailable',
]);
const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const invalidListeners = (): never => {
  throw new ApiError(502, 'radio_listeners_invalid_response');
};
const connectionCount = (value: unknown): number =>
  Number.isSafeInteger(value) && Number(value) >= 0 && Number(value) <= 1000
    ? Number(value)
    : invalidListeners();
const groupName = (value: unknown): string =>
  typeof value === 'string' &&
  value.trim() &&
  value.length <= 120 &&
  // eslint-disable-next-line no-control-regex -- Reject provider control characters at the response boundary.
  !/[\u0000-\u001f\u007f]/u.test(value)
    ? value.trim()
    : invalidListeners();

/** Accept complete connection aggregates only; unknown values must never become zero. */
export function parseRadioListeners(value: unknown): RadioListenerReport {
  if (
    !record(value) ||
    !['mediacp', 'shoutcast'].includes(String(value.source)) ||
    !['available', 'not_configured', 'unavailable'].includes(String(value.availability)) ||
    typeof value.stale !== 'boolean' ||
    (value.reason !== null && !listenerReasons.has(String(value.reason)))
  )
    return invalidListeners();
  if (
    !Array.isArray(value.countries) ||
    !Array.isArray(value.platforms) ||
    !Array.isArray(value.devices)
  )
    return invalidListeners();
  const availability = value.availability as ListenerAvailability;
  const source = value.source as 'mediacp' | 'shoutcast';
  const date = value.countryDatabaseDate;
  const validDate =
    typeof date === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(date) &&
    Number.isFinite(Date.parse(`${date}T00:00:00Z`)) &&
    new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) === date;
  const provenance =
    source === 'shoutcast' && value.countrySource === 'dbip-lite' && validDate
      ? { countrySource: 'dbip-lite' as const, countryDatabaseDate: date }
      : {};
  if (source === 'shoutcast' && availability === 'available' && !provenance.countrySource)
    return invalidListeners();
  const reason = value.reason as ListenerReason | null;
  if (availability !== 'available') {
    if (
      value.updatedAt !== null ||
      value.stale ||
      value.totalListeners !== null ||
      value.unknownCountryListeners !== null ||
      value.unknownPlatformListeners !== null ||
      value.unknownDeviceListeners !== null ||
      value.countries.length ||
      value.platforms.length ||
      value.devices.length ||
      reason === null
    )
      return invalidListeners();
    return {
      availability,
      reason,
      source,
      ...provenance,
      updatedAt: null,
      stale: false,
      totalListeners: null,
      countries: [],
      platforms: [],
      devices: [],
      unknownCountryListeners: null,
      unknownPlatformListeners: null,
      unknownDeviceListeners: null,
    };
  }
  if (
    typeof value.updatedAt !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}T/.test(value.updatedAt) ||
    !Number.isFinite(Date.parse(value.updatedAt)) ||
    Date.parse(value.updatedAt) > Date.now() + 300000 ||
    (!value.stale && reason !== null)
  )
    return invalidListeners();
  const totalListeners = connectionCount(value.totalListeners);
  const unknownCountryListeners = connectionCount(value.unknownCountryListeners);
  const unknownPlatformListeners = connectionCount(value.unknownPlatformListeners);
  const unknownDeviceListeners = connectionCount(value.unknownDeviceListeners);
  if (value.countries.length > 256 || value.platforms.length > 64 || value.devices.length > 64)
    return invalidListeners();
  const seenCountries = new Set<string>();
  const countries = value.countries.map((row) => {
    if (
      !record(row) ||
      typeof row.code !== 'string' ||
      !/^[A-Z]{2}$/.test(row.code) ||
      seenCountries.has(row.code)
    )
      return invalidListeners();
    seenCountries.add(row.code);
    return { code: row.code, name: groupName(row.name), listeners: connectionCount(row.listeners) };
  });
  const groups = (rows: unknown[]): ListenerGroup[] => {
    const seen = new Set<string>();
    return rows.map((row) => {
      if (
        !record(row) ||
        typeof row.key !== 'string' ||
        !/^[a-z][a-z0-9-]{0,63}$/.test(row.key) ||
        seen.has(row.key)
      )
        return invalidListeners();
      seen.add(row.key);
      return { key: row.key, name: groupName(row.name), listeners: connectionCount(row.listeners) };
    });
  };
  const platforms = groups(value.platforms);
  const devices = groups(value.devices);
  if (
    countries.reduce((sum, row) => sum + row.listeners, unknownCountryListeners) !==
      totalListeners ||
    platforms.reduce((sum, row) => sum + row.listeners, unknownPlatformListeners) !==
      totalListeners ||
    devices.reduce((sum, row) => sum + row.listeners, unknownDeviceListeners) !== totalListeners
  )
    return invalidListeners();
  return {
    availability,
    reason,
    source,
    ...provenance,
    updatedAt: value.updatedAt,
    stale: value.stale,
    totalListeners,
    countries,
    platforms,
    devices,
    unknownCountryListeners,
    unknownPlatformListeners,
    unknownDeviceListeners,
  };
}

export interface RadioListenerConnectionStatus {
  canConnect: boolean;
  connected: boolean;
  source: 'mediacp' | 'shoutcast' | null;
  connectedAt: string | null;
  managedBy: 'environment' | 'cms' | null;
}

export function parseRadioListenerConnection(value: unknown): RadioListenerConnectionStatus {
  if (
    !record(value) ||
    typeof value.canConnect !== 'boolean' ||
    typeof value.connected !== 'boolean' ||
    !['mediacp', 'shoutcast', null].includes(value.source as 'mediacp' | 'shoutcast' | null) ||
    !['environment', 'cms', null].includes(value.managedBy as 'environment' | 'cms' | null) ||
    (value.connectedAt !== null &&
      (typeof value.connectedAt !== 'string' ||
        !/^\d{4}-\d{2}-\d{2}T/.test(value.connectedAt) ||
        !Number.isFinite(Date.parse(value.connectedAt))))
  )
    throw new ApiError(502, 'radio_connection_invalid_response');
  return {
    canConnect: value.canConnect,
    connected: value.connected,
    source: value.source as RadioListenerConnectionStatus['source'],
    connectedAt: value.connectedAt as string | null,
    managedBy: value.managedBy as RadioListenerConnectionStatus['managedBy'],
  };
}

export function isRadioManagerSessionError(value: unknown): boolean {
  return (
    value instanceof ApiError &&
    [401, 403].includes(value.status) &&
    ['sign_in_required', 'access_denied', 'unauthorized', 'unexpected_response'].includes(
      value.code,
    )
  );
}
