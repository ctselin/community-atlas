import { fromFile } from 'geotiff';
import { writeFile } from 'node:fs/promises';

// Download URL and attribution in docs/data_sources.md. Crop class 10 only.
const file = await fromFile('raw/tanana/worldcover.tif');
const tile = await file.getImage();
const [west, north] = tile.getOrigin();
const [dx, dy] = tile.getResolution();
const bounds = [-152.122, 65.162, -152.042, 65.18];
const window = [Math.floor((bounds[0]-west)/dx), Math.floor((bounds[3]-north)/dy),
  Math.ceil((bounds[2]-west)/dx), Math.ceil((bounds[1]-north)/dy)];
const { width, height, 0: cover } = await tile.readRasters({ window });
const bits = new Uint8Array(Math.ceil(cover.length/8));
cover.forEach((value, i) => { if (value === 10) bits[i>>3] |= 1 << (i%8); });
await writeFile('public/communities/tanana/tree-cover.bin', bits);
console.log({width,height,origin:[west+dx*window[0],north+dy*window[1]],dx,dy,trees:cover.filter(v=>v===10).length});
await file.close();
