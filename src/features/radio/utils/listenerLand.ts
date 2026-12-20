import type { FeatureCollection, Polygon, Position } from 'geojson';
import { landPaths } from '../../../../shared/world-map-data.mjs';

function closeAndOrient(ring: Position[], exterior: boolean): Position[] {
  const first = ring[0];
  const last = ring[ring.length - 1];
  if (first[0] !== last[0] || first[1] !== last[1]) ring.push([...first]);
  // GeoJSON uses counterclockwise exterior rings and clockwise holes.
  const area = ring.slice(1).reduce((sum, point, index) =>
    sum + ring[index][0] * point[1] - point[0] * ring[index][1], 0);
  return (area > 0) === exterior ? ring : ring.reverse();
}

function polygon(path: string): Polygon {
  const rings: Position[][] = [];
  for (const match of path.matchAll(/([ML])(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/g)) {
    if (match[1] === 'M') rings.push([]);
    // Undo the source's 960 × 480 equirectangular projection.
    rings[rings.length - 1].push([
      Number(match[2]) * 360 / 960 - 180,
      90 - Number(match[3]) * 180 / 480,
    ]);
  }
  return { type: 'Polygon', coordinates: rings.map((ring, index) => closeAndOrient(ring, index === 0)) };
}

/** Local Natural Earth coastlines, built on demand without tiles or labels. */
export function buildListenerLandGeoJson(): FeatureCollection<Polygon> {
  return {
    type: 'FeatureCollection',
    features: landPaths.map((path, index) => ({
      type: 'Feature', id: index, properties: {}, geometry: polygon(path),
    })),
  };
}
