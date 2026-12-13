import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const community = process.argv[2] ?? 'tanana';
if (!/^[a-z0-9-]+$/.test(community)) throw new Error('Invalid community slug');
const config = JSON.parse(await readFile(`public/communities/${community}/config.json`));
const bounds = config.bounds.join(',');
const { width, height } = config.terrain;
const service = 'https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer';
const elevationQuery = new URLSearchParams({
  bbox: bounds, bboxSR: 4326, imageSR: 4326, size: `${width},${height}`,
  adjustAspectRatio: false, format: 'tiff', pixelType: 'F32',
  interpolation: 'RSP_BilinearInterpolation', f: 'image',
});
if (config.terrain.usgsRasterIds?.length) elevationQuery.set('mosaicRule', JSON.stringify({
  mosaicMethod: 'esriMosaicLockRaster', lockRasterIds: config.terrain.usgsRasterIds,
}));
const sources = {
  osm: { file: 'osm-map.xml', url: `https://api.openstreetmap.org/api/0.6/map?bbox=${bounds}` },
  dem: { file: 'dem.tif', url: `${service}/exportImage?${elevationQuery}` },
  water: (config.waterRelations ?? []).map(id => ({
    id, file: `water-${id}.xml`, url: `https://api.openstreetmap.org/api/0.6/relation/${id}/full`,
  })),
};
if (process.argv.includes('--without-terrain')) delete sources.dem;
const directory = join('raw', community);
await mkdir(directory, { recursive: true });
for (const source of [sources.osm, ...sources.water, sources.dem].filter(Boolean)) {
  const response = await fetch(source.url, {
    headers: { 'User-Agent': 'CommunityAtlas/1.0 (https://github.com/ctselin/community-atlas)' },
    signal: AbortSignal.timeout(90_000),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status} for ${source.url}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  const header = bytes.subarray(0, 160).toString();
  if (source.file.endsWith('.xml') ? !header.includes('<osm ') : !/^(II|MM)/.test(header)) {
    throw new Error(`Unexpected format from ${source.url}`);
  }
  await writeFile(join(directory, source.file), bytes);
  source.acquiredAt = new Date().toISOString();
}
await writeFile(join(directory, 'acquisition.json'), JSON.stringify(sources, null, 2) + '\n');
