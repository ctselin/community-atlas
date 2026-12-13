import { localScale } from './geography.js';

export const GABLE_VERSION = 'gable-v2';
export const roofRise = (width, height) => Math.min(width * 0.41, height * 0.48);

export function gablePlan(rings, intersect) {
  const [lon, lat] = rings[0][0];
  const [sx, sy] = localScale(lat);
  const local = rings.map(ring => ring.map(([x, y]) => [(x - lon) * sx, (y - lat) * sy]));
  let along = [1, 0];
  let longest = 0;
  for (let i = 1; i < local[0].length; i++) {
    const [x, y] = local[0][i];
    const [px, py] = local[0][i - 1];
    const length = Math.hypot(x - px, y - py);
    if (length <= longest) continue;
    longest = length;
    along = [(x - px) / length, (y - py) / length];
  }
  const [a, b] = along;
  const rotated = local.map(ring => ring.map(([x, y]) => [a * x + b * y, -b * x + a * y]));
  const west = Math.min(...rotated[0].map(point => point[0])) - 1;
  const east = Math.max(...rotated[0].map(point => point[0])) + 1;
  const south = Math.min(...rotated[0].map(point => point[1]));
  const north = Math.max(...rotated[0].map(point => point[1]));
  const width = north - south;
  const ridge = (south + north) / 2;
  const rectangle = (low, high) => [[[west, low], [east, low], [east, high], [west, high], [west, low]]];
  const convert = ([u, v]) => [
    lon + (a * u - b * v) / sx,
    lat + (b * u + a * v) / sy,
    Math.max(0, 1 - Math.abs(v - ridge) * 2 / width),
  ];
  const slopes = [rectangle(south - 1, ridge), rectangle(ridge, north + 1)]
    .map(side => intersect(rotated, side).map(part => part.map(ring => ring.map(convert))));
  const walls = rotated.map(ring => {
    const points = [ring[0]];
    for (let i = 1; i < ring.length; i++) {
      const [u0, v0] = ring[i - 1];
      const [u1, v1] = ring[i];
      if ((v0 - ridge) * (v1 - ridge) < 0) {
        points.push([u0 + (u1 - u0) * (ridge - v0) / (v1 - v0), ridge]);
      }
      points.push(ring[i]);
    }
    return points.map(convert);
  });
  return { width, slopes, walls };
}
