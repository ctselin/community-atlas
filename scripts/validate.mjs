import assert from 'node:assert/strict';
import { access, readFile, readdir } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import { localScale, polygonArea, sampleElevation } from '../src/geography.js';
import { gablePlan } from '../src/gable.js';
import clipping from 'polygon-clipping';

const communities = await readdir('public/communities', { withFileTypes: true });
assert.ok(communities.some(entry => entry.isDirectory()), 'At least one community is required');
const statuses = [null, 'Estimated', 'GIS Derived', 'Documented', 'Field Verified', 'Survey Verified'];

for (const entry of communities.filter(item => item.isDirectory())) {
  const root = resolve('public/communities', entry.name);
  const read = async file => JSON.parse(await readFile(resolve(root, file)));
  const [config, footprints, buildings, base, provenance] = await Promise.all([
    read('config.json'), read('buildings.geojson'), read('buildings.json'), read('basemap.geojson'), read('provenance.json'),
  ]);
  const [west, south, east, north] = config.bounds;
  const inside = ([lon, lat]) => lon >= west && lon <= east && lat >= south && lat <= north;
  if (config.treeCover) {
    const { width, height } = config.treeCover;
    const mask = await readFile(resolve(root, 'tree-cover.bin'));
    assert.equal(mask.length, Math.ceil(width * height / 8));
    assert.ok(mask.some(v => v !== 0));
  }
  assert.ok(inside(config.focus));
  assert.equal(config.id, entry.name);
  assert.ok(config.terrain.contourIntervalM > 0);
  assert.equal(footprints.type, 'FeatureCollection');
  assert.equal(base.type, 'FeatureCollection');
  for (const [id, runway] of Object.entries(config.runways ?? {})) {
    const feature = base.features.find(item => item.id === id);
    assert.equal(feature?.geometry.type, 'MultiPolygon', id);
    assert.equal(feature.properties.widthM, runway.widthM, id);
    assert.equal(feature.properties.sourceUrl, runway.sourceUrl, id);
    const [start, end] = runway.endpoints;
    const scale = localScale((start[1] + end[1]) / 2);
    const length = Math.hypot(...start.map((value, i) => (value - end[i]) * scale[i]));
    const area = feature.geometry.coordinates.reduce((total, rings) => total + polygonArea(rings), 0);
    assert.ok(area <= length * runway.widthM * 1.001 && area > 0, id);
  }
  assert.ok(buildings.length > 0);
  assert.equal(buildings.length, footprints.features.length);
  const geometryById = new Map(footprints.features.map(feature => [feature.id, feature.geometry]));
  const ids = new Set(buildings.map(building => building.id));
  assert.equal(ids.size, buildings.length);
  let grid;
  if (provenance.terrainAvailable) {
    const info = await read('terrain/grid.json');
    const bytes = await readFile(resolve(root, 'terrain/elevation.bin'));
    assert.equal(info.width * info.height * 2, bytes.byteLength);
    assert.ok(info.width > 1 && info.height > 1);
    assert.ok(info.spacingM.every(value => value > 0));
    assert.deepEqual(info.bounds, config.bounds);
    const values = Int16Array.from({ length: bytes.length / 2 }, (_, i) => bytes.readInt16LE(i * 2));
    assert.ok(values.some((value, i) => i > 0 && value !== values[0]), 'Elevation grid must contain relief');
    grid = { ...info, values };
  }
  for (const item of buildings) {
    const geometry = geometryById.get(item.id);
    assert.ok(geometry, item.id);
    assert.ok(inside(item.coordinates), item.id);
    assert.ok(Number.isFinite(item.heightM) && item.heightM > 0 && item.heightM <= 150, item.id);
    assert.ok(item.geometryVersion, item.id);
    assert.ok(item.source && /^https:\/\//.test(item.sourceUrl), item.id);
    assert.ok(Object.values(item.verification).every(status => statuses.includes(status)), item.id);
    const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
    assert.ok(polygons.length > 0);
    for (const rings of polygons) {
      assert.ok(polygonArea(rings) > 0, item.id);
      for (const ring of rings) {
        assert.ok(ring.length >= 4 && ring.every(point => point.length === 2 && point.every(Number.isFinite)), item.id);
        assert.deepEqual(ring[0], ring.at(-1), item.id);
      }
      const plan = gablePlan(rings, clipping.intersection);
      assert.ok(plan.width > 0 && plan.slopes.every(side => side.length > 0), item.id);
      const roofArea = plan.slopes.flat().reduce((sum, part) => sum + polygonArea(part, rings[0][0][1]), 0);
      assert.ok(Math.abs(roofArea - polygonArea(rings)) < 0.001, item.id);
    }
    if (item.model) {
      const model = resolve(root, item.model.uri);
      assert.ok(model.startsWith(resolve(root, 'models') + sep));
      assert.match(item.model.uri, /\.(glb|gltf)$/i);
      await access(model);
    }
    if (grid && item.verification.ground === 'GIS Derived') {
      assert.ok(Math.abs(sampleElevation(grid, ...item.coordinates) - item.groundElevationM) <= 0.051, item.id);
    }
  }
  console.log(`${config.name}: ${buildings.length} unique buildings, ${base.features.length} vector features, ${grid ? 'DEM validated' : 'temporary terrain'}.`);
}
