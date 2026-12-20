import { buildListenerLandGeoJson } from '../utils/listenerLand';

// A dedicated browser worker has no DOM or playback responsibilities.
self.addEventListener('message', (event: MessageEvent<unknown>) => {
  if (event.data !== 'prepare-listener-land') return;
  self.postMessage({ type: 'listener-land-ready', land: buildListenerLandGeoJson() });
});
