import { describe, expect, it } from 'vitest';
import { countryAnchors } from '../../shared/world-map-data.mjs';
import { listenerCountryAnchor } from '../../src/features/radio/utils/listenerMap';
import { buildListenerLandGeoJson } from '../../src/features/radio/utils/listenerLand';

const listenerLandGeoJson = buildListenerLandGeoJson();

describe('local listener map geometry', () => {
  it('retains every land shape and interior ring as closed geographic polygons', () => {
    expect(listenerLandGeoJson.features).toHaveLength(127);
    const rings = listenerLandGeoJson.features.flatMap(feature => feature.geometry.coordinates);
    expect(rings).toHaveLength(128);
    for (const feature of listenerLandGeoJson.features) {
      for (const [index, ring] of feature.geometry.coordinates.entries()) {
        expect(ring.length).toBeGreaterThanOrEqual(4);
        expect(ring[0]).toEqual(ring[ring.length - 1]);
        for (const [longitude, latitude] of ring) {
          expect(Number.isFinite(longitude) && longitude >= -180 && longitude <= 180).toBe(true);
          expect(Number.isFinite(latitude) && latitude >= -90 && latitude <= 90).toBe(true);
        }
        const area = ring.slice(1).reduce((sum, point, offset) =>
          sum + ring[offset][0] * point[1] - point[0] * ring[offset][1], 0);
        expect(area === 0 || (area > 0) === (index === 0)).toBe(true);
      }
    }
  });

  it('uses the requested regional anchors while preserving source country data', () => {
    expect(listenerCountryAnchor(' sy ')).toEqual([32.71, 36.57]);
    expect(listenerCountryAnchor('Il')).toEqual([33, 35.75]);
    expect(listenerCountryAnchor('us')).toEqual([countryAnchors.US.latitude, countryAnchors.US.longitude]);
    expect(countryAnchors.SY).toEqual({ longitude: 38.27778, latitude: 35.00664 });
    expect(countryAnchors.IL).toEqual({ longitude: 34.84792, latitude: 30.91115 });
    expect(listenerCountryAnchor('ZZ')).toBeNull();
    expect(listenerCountryAnchor('Syria')).toBeNull();
    const position = listenerCountryAnchor('US')!;
    position[0] = 0;
    expect(listenerCountryAnchor('US')?.[0]).toBe(countryAnchors.US.latitude);
  });
});
