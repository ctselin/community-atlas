export const FEET_PER_METER = 1 / 0.3048;
export const metersToFeet = meters => meters * FEET_PER_METER;
export const degreesToRadians = degrees => degrees * Math.PI / 180;

export function localScale(latitude) {
  const rad = degreesToRadians(latitude);
  const eccentricitySquared = 0.00669437999014;
  const factor = Math.sqrt(1 - eccentricitySquared * Math.sin(rad) ** 2);
  return [
    degreesToRadians(6378137 * Math.cos(rad) / factor),
    degreesToRadians(6378137 * (1 - eccentricitySquared) / factor ** 3),
  ];
}

function ringArea(ring, scale, origin) {
  let area = 0;
  for (let i = 0; i < ring.length; i++) {
    const [x, y] = ring[i];
    const [nextX, nextY] = ring[(i + 1) % ring.length];
    area += (x - origin[0]) * (nextY - origin[1]) - (nextX - origin[0]) * (y - origin[1]);
  }
  return Math.abs(area * scale[0] * scale[1] / 2);
}

export function polygonArea(rings, referenceLatitude = rings[0][0][1]) {
  const origin = rings[0][0];
  const scale = localScale(referenceLatitude);
  return ringArea(rings[0], scale, origin) -
    rings.slice(1).reduce((sum, ring) => sum + ringArea(ring, scale, origin), 0);
}

export function sampleElevation(grid, lon, lat) {
  if (!grid) return null;
  const [west, south, east, north] = grid.bounds;
  if (lon < west || lon > east || lat < south || lat > north) return null;
  const x = Math.min(grid.width - 1, Math.max(0, (lon - west) / (east - west) * grid.width - 0.5));
  const y = Math.min(grid.height - 1, Math.max(0, (north - lat) / (north - south) * grid.height - 0.5));
  const col = Math.min(grid.width - 2, Math.floor(x));
  const row = Math.min(grid.height - 2, Math.floor(y));
  const dx = x - col;
  const dy = y - row;
  const i = row * grid.width + col;
  const z = grid.values;
  return ((z[i] * (1 - dx) + z[i + 1] * dx) * (1 - dy) +
    (z[i + grid.width] * (1 - dx) + z[i + grid.width + 1] * dx) * dy) / grid.unitsPerMeter;
}
