import type { FeatureCollection, Polygon } from 'geojson';

type Land = FeatureCollection<Polygon>;
let cachedLand: Land | undefined;
const abortError = () => new DOMException('Map preparation cancelled', 'AbortError');

/** Prepare coastlines away from the UI thread and cache successful results. */
export async function loadListenerLand(signal?: AbortSignal): Promise<Land> {
  if (signal?.aborted) throw abortError();
  if (cachedLand) return cachedLand;
  const land = await new Promise<Land>((resolve, reject) => {
    let worker: Worker | undefined;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    let settled = false;
    let fallingBack = false;
    const stopWorker = () => {
      clearTimeout(timeout);
      timeout = undefined;
      if (!worker) return;
      worker.removeEventListener('message', message);
      worker.removeEventListener('error', failed);
      worker.removeEventListener('messageerror', failed);
      worker.terminate();
      worker = undefined;
    };
    const finish = (value?: Land, error?: unknown) => {
      if (settled) return;
      settled = true;
      stopWorker();
      signal?.removeEventListener('abort', abort);
      if (error) reject(error);
      else resolve(value!);
    };
    const abort = () => finish(undefined, abortError());
    const fallback = () => {
      if (settled || fallingBack) return;
      fallingBack = true;
      stopWorker();
      // Load the computation only when workers cannot be used. Navigation can
      // still cancel before this import completes, without starting stale work.
      void import('../utils/listenerLand').then(({ buildListenerLandGeoJson }) => {
        if (!settled) finish(buildListenerLandGeoJson());
      }).catch(error => finish(undefined, error));
    };
    const message = (event: MessageEvent<unknown>) => {
      const packet = event.data as { type?: unknown; land?: Land } | null;
      if (packet?.type !== 'listener-land-ready' || packet.land?.type !== 'FeatureCollection'
        || !Array.isArray(packet.land.features) || !packet.land.features.length
        || packet.land.features.some(feature => !feature || feature.type !== 'Feature' || feature.geometry?.type !== 'Polygon')) {
        fallback();
        return;
      }
      finish(packet.land);
    };
    const failed = (event: Event) => { event.preventDefault(); fallback(); };
    signal?.addEventListener('abort', abort, { once: true });
    if (typeof Worker !== 'function') { fallback(); return; }
    try {
      worker = new Worker(new URL('../workers/listener-map.worker.ts', import.meta.url), {
        type: 'module', name: 'rayan-listener-map',
      });
      worker.addEventListener('message', message);
      worker.addEventListener('error', failed);
      worker.addEventListener('messageerror', failed);
      timeout = setTimeout(fallback, 5000);
      worker.postMessage('prepare-listener-land');
    } catch { fallback(); }
  });
  if (signal?.aborted) throw abortError();
  cachedLand = land;
  return land;
}
