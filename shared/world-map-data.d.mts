export interface WorldMapAnchor {
  longitude: number;
  latitude: number;
}
export const landPaths: string[];
export const countryAnchors: Record<string, WorldMapAnchor>;
