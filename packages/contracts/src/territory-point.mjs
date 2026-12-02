function ringContains(ring, point) {
  const [x, y] = point;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i],
      [xj, yj] = ring[j];
    const cross = (x - xi) * (yj - yi) - (y - yi) * (xj - xi);
    if (
      Math.abs(cross) < 1e-12 &&
      x >= Math.min(xi, xj) &&
      x <= Math.max(xi, xj) &&
      y >= Math.min(yi, yj) &&
      y <= Math.max(yi, yj)
    )
      return true;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

// GeoJSON uses longitude/latitude; application points use latitude/longitude.
export function pointWithinGeometry(geometry, position) {
  if (
    !geometry ||
    !['Polygon', 'MultiPolygon'].includes(geometry.type) ||
    position?.length !== 2 ||
    !position.every(Number.isFinite)
  )
    return null;
  const polygons = geometry.type === 'MultiPolygon' ? geometry.coordinates : [geometry.coordinates];
  const point = [position[1], position[0]];
  return polygons.some(
    (rings) =>
      ringContains(rings[0], point) && !rings.slice(1).some((ring) => ringContains(ring, point)),
  );
}
