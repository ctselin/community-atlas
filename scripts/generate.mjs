import { createHash } from 'node:crypto';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { DOMParser } from '@xmldom/xmldom';
import osmtogeojson from 'osmtogeojson';
import clipping from 'polygon-clipping';
import bboxClip from '@turf/bbox-clip';
import { fromFile } from 'geotiff';
import { GABLE_VERSION } from '../src/gable.js';
import { localScale, polygonArea, sampleElevation } from '../src/geography.js';

const community = process.argv[2] ?? 'tanana';
if (!/^[a-z0-9-]+$/.test(community)) throw new Error('Invalid community slug');
const root = `public/communities/${community}`;
const raw = `raw/${community}`;
const parse = text => JSON.parse(text);
const readJson = async file => parse(await readFile(file, 'utf8'));
const config = await readJson(`${root}/config.json`);
const acquisition = await readJson(`${raw}/acquisition.json`);
const registry = await readJson(`${root}/building-id-overrides.json`).catch(error => {
  if (error.code !== 'ENOENT') throw error;
  return {};
});
const updates = await readJson(`${root}/building-refinements.json`).catch(error => {
  if (error.code !== 'ENOENT') throw error;
  return {};
});

const writeJson = (file, content) => writeFile(`${root}/${file}`, JSON.stringify(content) + '\n');
const collection = features => ({ type: 'FeatureCollection', features });
async function osmFeatures(file) {
  const xml = await readFile(`${raw}/${file}`, 'utf8');
  const doc = new DOMParser().parseFromString(xml, 'text/xml');
  if (doc.documentElement.nodeName !== 'osm') throw new Error('Invalid OSM document');
  return osmtogeojson(doc, { flatProperties: false }).features;
}

await mkdir(`${root}/terrain`, { recursive: true });
let grid = null;
if (acquisition.dem) {
  const tiff = await fromFile(`${raw}/${acquisition.dem.file}`);
  try {
    const image = await tiff.getImage();
    const width = image.getWidth();
    const height = image.getHeight();
    const bounds = image.getBoundingBox();
    if (image.getGeoKeys().GeographicTypeGeoKey !== 4326 || bounds.some((value, i) => Math.abs(value - config.bounds[i]) > 1e-7)) {
      throw new Error('Expected the configured EPSG:4326 GeoTIFF bounds');
    }
    const unitsPerMeter = 10;
    const values = (await image.readRasters())[0];
    const bytes = Buffer.alloc(values.length * 2);
    const noData = image.getGDALNoData();
    for (let i = 0; i < values.length; i++) {
      const value = values[i];
      if (!Number.isFinite(value) || value === noData) throw new Error('DEM contains missing elevations');
      bytes.writeInt16LE(Math.round(value * unitsPerMeter), i * 2);
    }
    const scale = localScale(config.focus[1]);
    const info = {
      width, height, bounds, unitsPerMeter,
      spacingM: [(bounds[2] - bounds[0]) * scale[0] / width, (bounds[3] - bounds[1]) * scale[1] / height],
      source: 'USGS 3DEP Bare Earth DEM Dynamic service', verticalDatum: config.terrain.verticalDatum,
    };
    grid = { ...info, values: Int16Array.from(values, value => Math.round(value * unitsPerMeter)) };
    await writeFile(`${root}/terrain/elevation.bin`, bytes);
    await writeJson('terrain/grid.json', info);
  } finally {
    await tiff.close();
  }
}

const features = await osmFeatures(acquisition.osm.file);
const extraWater = await Promise.all((acquisition.water ?? []).map(async source => {
  const result = (await osmFeatures(source.file)).find(feature => feature.id === `relation/${source.id}`);
  if (!result || result.properties.tainted) throw new Error(`Incomplete water relation ${source.id}`);
  return result;
}));
const [west, south, east, north] = config.bounds;
const mask = [[[west, south], [east, south], [east, north], [west, north], [west, south]]];
const inside = ([lon, lat]) => lon >= west && lon <= east && lat >= south && lat <= north;
const polygon = geometry => ['Polygon', 'MultiPolygon'].includes(geometry.type);
const eachPolygon = geometry => geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
const round = (value, places = 2) => Number(value.toFixed(places));
const centerOf = (geometry) => {
  const points = eachPolygon(geometry).flatMap(rings => rings[0].slice(0, -1));
  return [0, 1].map(i => round(points.reduce((sum, point) => sum + point[i], 0) / points.length, 7));
};
function orientation(geometry, latitude) {
  const [sx, sy] = localScale(latitude);
  let length = 0;
  let bearing = null;
  for (const [ring] of eachPolygon(geometry)) {
    for (let i = 1; i < ring.length; i++) {
      const east = (ring[i][0] - ring[i - 1][0]) * sx;
      const north = (ring[i][1] - ring[i - 1][1]) * sy;
      const squared = east ** 2 + north ** 2;
      if (squared <= length) continue;
      length = squared;
      bearing = (Math.atan2(east, north) * 180 / Math.PI + 180) % 180;
    }
  }
  return bearing === null ? null : round(bearing, 1) % 180;
}
const metricHeight = value => {
  const match = /^(\d+(?:\.\d+)?)\s*(m|ft|')?$/i.exec(value ?? '');
  if (!match) return null;
  const number = Number(match[1]) * (match[2] === 'ft' || match[2] === "'" ? 0.3048 : 1);
  return number > 0 && number <= 150 ? round(number) : null;
};

const colors = await readJson(root+'/roof-estimates.json').catch(error => {
  if (error.code !== 'ENOENT') throw error;
  return {};
});
const buildings = [];
const footprints = [];
// Local massing estimates use WGS84 anchors and dimensions in metres.
const estimates = (config.estimatedBuildings ?? []).map(({ id, center, bearing, widthM, lengthM }) => {
  const [lon, lat] = center;
  const [sx, sy] = localScale(lat);
  const angle = bearing * Math.PI / 180;
  const c = Math.cos(angle), s = Math.sin(angle);
  if (!updates[id]?.sourceUrl || updates[id]?.verification?.footprint !== 'Estimated')
    throw new Error('Missing provenance for ' + id);
  const ring = [[-1,-1],[1,-1],[1,1],[-1,1],[-1,-1]].map(([i,j]) => [
    round(lon + (i * widthM * c + j * lengthM * s) / (2 * sx), 8),
    round(lat + (j * lengthM * c - i * widthM * s) / (2 * sy), 8),
  ]);
  return { id: 'atlas/' + id, atlasId: id, properties: { tags: { building: 'yes' }, meta: {} },
    geometry: { type: 'Polygon', coordinates: [ring] } };
});
for (const feature of [...features, ...estimates]) {
  const { tags, meta, tainted } = feature.properties;
  if (!tags.building || tags.building === 'no' || tainted || !polygon(feature.geometry)) continue;
  const coordinates = centerOf(feature.geometry);
  if (!inside(coordinates)) continue;
  const geometry = feature.geometry;
  const footprintAreaM2 = round(eachPolygon(geometry).reduce((sum, rings) => sum + polygonArea(rings), 0));
  if (!(footprintAreaM2 > 0)) continue;
  const sourceKey = feature.id;
  const id = feature.atlasId ?? registry[sourceKey] ?? `${config.idPrefix}-${sourceKey[0].toUpperCase()}${sourceKey.split('/')[1]}`;
  const taggedHeight = metricHeight(tags.height);
  const levels = Number(tags['building:levels']);
  const heightM = taggedHeight ?? (levels >= 1 && levels <= 20 ? levels * 3.2 : 4.5);
  const groundElevationM = sampleElevation(grid, ...coordinates);
  const refinement = updates[id] ?? {};
  const { verification, ...refinedFields } = refinement;
  const estimate = colors[id];
  const color = refinement.roofColor ?? estimate?.color ?? null;
  const version = createHash('sha256').update(JSON.stringify([GABLE_VERSION, geometry, refinement.heightM ?? heightM,
    refinement.groundElevationM ?? groundElevationM, refinement.model ?? null])).digest('hex').slice(0, 12);
  footprints.push({ type: 'Feature', id, properties: { id }, geometry });
  buildings.push({
    name: tags.name ?? null, heightM,
    roofColor: color,
    roofColorBasis: refinement.roofColor ? 'Public photos' : estimate ? 'Sentinel-2 · 2021 · ' + estimate.samples + ' pixels' : null,
    groundElevationM: groundElevationM === null ? null : round(groundElevationM, 1),
    roofType: tags['roof:shape'] ?? null, model: null,
    source: 'OpenStreetMap contributors', sourceKey, sourceUrl: `https://www.openstreetmap.org/${sourceKey}`,
    sourceCollectionDate: tags['source:date'] ?? null, sourceLastEdited: meta.timestamp ?? null,
    lastUpdated: acquisition.osm.acquiredAt.slice(0, 10), notes: null,
    verification: { roofColor: color ? 'Estimated' : null, wallColor: refinement.wallColor ? 'Estimated' : null, name: tags.name ? 'GIS Derived' : null, coordinates: 'GIS Derived', footprint: 'GIS Derived',
      area: 'GIS Derived', height: taggedHeight ? 'GIS Derived' : 'Estimated',
      ground: groundElevationM === null ? null : 'GIS Derived', roof: tags['roof:shape'] ? 'GIS Derived' : null, ...verification },
    heightBasis: taggedHeight ? 'OSM height tag' : levels >= 1 && levels <= 20 ? '3.2 m per mapped storey' : 'Default 4.5 m massing',
    ...refinedFields,
    id, coordinates, footprintAreaM2, orientationDegrees: orientation(geometry, coordinates[1]), geometryVersion: version,
    renderedRoof: 'gabled', renderedRoofVerification: 'Estimated',
  });
}
buildings.sort((a, b) => a.id.localeCompare(b.id, 'en'));
footprints.sort((a, b) => a.id.localeCompare(b.id, 'en'));
if (new Set(buildings.map(building => building.id)).size !== buildings.length) throw new Error('Duplicate building IDs');

const baseFeatures = [];
const water = [...features, ...extraWater].filter(({ geometry, properties }) =>
  properties.tags.natural === 'water' && !properties.tainted && polygon(geometry));
for (const feature of water) {
  const clipped = clipping.intersection(eachPolygon(feature.geometry), mask);
  if (!clipped.length) continue;
  baseFeatures.push({ type: 'Feature', id: feature.id, properties: { layer: 'water', name: feature.properties.tags.name ?? null },
    geometry: { type: 'MultiPolygon', coordinates: clipped } });
}
for (const feature of features) {
  const { geometry, properties: { tags, tainted } } = feature;
  if (tainted) continue;
  const layer = tags.highway ? 'road' : ['runway', 'taxiway', 'apron', 'aerodrome'].includes(tags.aeroway) ? 'airport' : null;
  if (!layer || !['LineString', 'MultiLineString', 'Polygon', 'MultiPolygon'].includes(geometry.type)) continue;
  const runway = tags.aeroway === 'runway' ? config.runways?.[feature.id] : null;
  if (runway) {
    const [a, b] = runway.endpoints;
    const [sx, sy] = localScale((a[1] + b[1]) / 2);
    const dx = (b[0] - a[0]) * sx;
    const dy = (b[1] - a[1]) * sy;
    const factor = runway.widthM / (2 * Math.hypot(dx, dy));
    const offset = [-dy * factor / sx, dx * factor / sy];
    const edge = (p, side) => p.map((value, i) => value + offset[i] * side);
    const ring = [edge(a, 1), edge(a, -1), edge(b, -1), edge(b, 1), edge(a, 1)];
    const coordinates = clipping.intersection([ring], mask);
    if (coordinates.length) {
      baseFeatures.push({ type: 'Feature', id: feature.id, geometry: { type: 'MultiPolygon', coordinates },
        properties: { layer, kind: 'runway', ref: tags.ref, widthM: runway.widthM, sourceUrl: runway.sourceUrl,
          endpointSourceUrl: runway.endpointSourceUrl, labelPoint: a.map((value, i) => (value + b[i]) / 2) } });
    }
    continue;
  }
  let clipped;
  if (polygon(geometry)) {
    const coordinates = clipping.intersection(eachPolygon(geometry), mask);
    if (!coordinates.length) continue;
    clipped = { type: 'MultiPolygon', coordinates };
  } else {
    clipped = bboxClip(geometry, config.bounds).geometry;
    if (!clipped.coordinates.length) continue;
  }
  baseFeatures.push({ type: 'Feature', id: feature.id, geometry: clipped,
    properties: { layer, name: tags.name ?? null, kind: tags.highway ?? tags.aeroway, ref: tags.ref ?? null } });
}

await Promise.all([
  writeJson('buildings.geojson', collection(footprints)),
  writeJson('buildings.json', buildings),
  writeJson('basemap.geojson', collection(baseFeatures)),
  writeJson('provenance.json', { ...acquisition, terrainAvailable: Boolean(grid) }),
]);
console.log(`Generated ${buildings.length} buildings and ${baseFeatures.length} basemap features; ${grid ? `DEM spacing ${grid.spacingM.map(x => x.toFixed(2)).join(' × ')} m` : 'temporary terrain'}`);
