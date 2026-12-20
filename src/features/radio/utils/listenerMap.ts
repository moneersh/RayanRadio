import { countryAnchors } from '../../../../shared/world-map-data.mjs';

/** Aggregate display locations, never individual listener coordinates. */
export function listenerCountryAnchor(code: string): [number, number] | null {
  const normalized = code.trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(normalized)) return null;
  if (normalized === 'SY') return [32.71, 36.57];
  if (normalized === 'IL') return [33, 35.75];
  const anchor = countryAnchors[normalized];
  return anchor ? [anchor.latitude, anchor.longitude] : null;
}
