import type { Geometry } from 'geojson';
export function pointWithinGeometry(
  geometry: Geometry | null,
  position: [number, number],
): boolean | null;
