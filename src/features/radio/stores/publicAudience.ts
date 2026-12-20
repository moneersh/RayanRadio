import { readonly, shallowRef } from 'vue';
import type { ListenerCountry } from '../utils/listenerCountries';

export interface PublicAudienceSnapshot {
  countries: readonly ListenerCountry[];
  totalListeners: number;
  stale: boolean;
}

const snapshot = shallowRef<Readonly<PublicAudienceSnapshot> | null>(null);
let snapshotOwner: symbol | null = null;

/** Keep totals aligned with the country rows currently rendered on the Live page. */
export const publicAudience = readonly(snapshot);

export function publishPublicAudience(owner: symbol, audience: PublicAudienceSnapshot): void {
  snapshotOwner = owner;
  snapshot.value = { ...audience, countries: audience.countries.map(country => ({ ...country })) };
}

export function clearPublicAudience(owner: symbol): void {
  if (snapshotOwner !== owner) return;
  snapshotOwner = null;
  snapshot.value = null;
}

/** A displayed country snapshot must never reveal a count hidden by its API. */
export function publicListenerCount(reported: number | null | undefined, stale = false): number | null {
  if (reported === null || reported === undefined || !Number.isSafeInteger(reported) || reported < 0) return null;
  const audience = snapshot.value;
  return stale || audience?.stale ? null : audience?.totalListeners ?? reported;
}
