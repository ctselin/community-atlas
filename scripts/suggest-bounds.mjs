import { readFile } from 'node:fs/promises';
import { DOMParser } from '@xmldom/xmldom';
import osmtogeojson from 'osmtogeojson';
import { localScale } from '../src/geography.js';

const slug = process.argv[2] ?? 'tanana';
if (!/^[a-z0-9-]+$/.test(slug)) throw new Error('Invalid community slug');
const config = JSON.parse(await readFile(`public/communities/${slug}/config.json`));
const url = `https://api.openstreetmap.org/api/0.6/map?bbox=${config.discoveryBounds.join(',')}`;
let xml;
if (process.argv[3]) {
  xml = await readFile(process.argv[3], 'utf8');
} else {
  const response = await fetch(url, { signal: AbortSignal.timeout(90_000), headers: {
    'User-Agent': 'CommunityAtlas/1.0 (https://github.com/ctselin/community-atlas)',
  } });
  if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
  xml = await response.text();
}
const doc = new DOMParser().parseFromString(xml, 'text/xml');
if (doc.documentElement.nodeName !== 'osm') throw new Error('Invalid OSM discovery extract');
const features = osmtogeojson(doc, { flatProperties: false }).features.filter(feature => {
  const { tags, tainted } = feature.properties;
  return !tainted && (tags.building && tags.building !== 'no' || tags.aeroway === 'aerodrome') &&
    ['Polygon', 'MultiPolygon'].includes(feature.geometry.type);
});
if (!features.length) throw new Error('No mapped development found; verify the seed area');
const points = features.flatMap(({ geometry }) => geometry.coordinates.flat(geometry.type === 'Polygon' ? 1 : 2));
const observedBounds = points.reduce(([west, south, east, north], [lon, lat]) =>
  [Math.min(west, lon), Math.min(south, lat), Math.max(east, lon), Math.max(north, lat)],
[Infinity, Infinity, -Infinity, -Infinity]);
const scales = localScale(config.focus[1]);
const bounds = observedBounds.map((value, i) => {
  const step = 0.005;
  const expanded = value + (i < 2 ? -1 : 1) * config.boundsPaddingM[i] / scales[i % 2];
  return Number(((i < 2 ? Math.floor : Math.ceil)(expanded / step) * step).toFixed(3));
});
if (bounds.some((value, i) => i < 2 ? value < config.discoveryBounds[i] : value > config.discoveryBounds[i])) {
  throw new Error('Suggested model touches the discovery boundary. Expand the discovery scan.');
}
console.log(JSON.stringify({ url, features: features.length, observedBounds, bounds }, null, 2));
