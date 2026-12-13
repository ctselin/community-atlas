import { cp, mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

const digest = createHash('sha256');
async function hashFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name, 'en'))) {
    const path = `${directory}/${entry.name}`;
    if (entry.isDirectory()) await hashFiles(path);
    else digest.update(path).update('\0').update(await readFile(path)).update('\0');
  }
}
const html = await readFile('index.html', 'utf8');
digest.update(html).update(await readFile('package-lock.json'));
await hashFiles('src');
await hashFiles('public');
const release = `releases/${digest.digest('hex').slice(0, 16)}`;

await rm('dist', { recursive: true, force: true });
await mkdir('dist/vendor/cesium', { recursive: true });
await cp('src', 'dist/src', { recursive: true });
await cp('public', 'dist', { recursive: true });
await cp('src', `dist/${release}/src`, { recursive: true });
await cp('public', `dist/${release}`, { recursive: true });
await writeFile('dist/index.html', html.replaceAll('./src/', `./${release}/src/`));
const cesium = 'node_modules/cesium/Build/Cesium';
for (const item of ['Cesium.js', 'Assets', 'Widgets', 'ThirdParty', 'Workers']) {
  await cp(`${cesium}/${item}`, `dist/vendor/cesium/${item}`, { recursive: true });
}
await cp('node_modules/cesium/LICENSE.md', 'dist/vendor/cesium/LICENSE.md');
await mkdir('dist/vendor/polygon-clipping', { recursive: true });
for (const name of ['polygon-clipping.umd.min.js', 'polygon-clipping.umd.min.js.map']) {
  await cp(`node_modules/polygon-clipping/dist/${name}`, `dist/vendor/polygon-clipping/${name}`);
}
await cp('node_modules/polygon-clipping/LICENSE.md', 'dist/vendor/polygon-clipping/LICENSE.md');
await writeFile('dist/.nojekyll', '');

async function size(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const bytes = await Promise.all(entries.map(async entry => {
    const path = `${directory}/${entry.name}`;
    return entry.isDirectory() ? size(path) : (await stat(path)).size;
  }));
  return bytes.reduce((total, item) => total + item, 0);
}
console.log(`Production deployment: ${(await size('dist')).toLocaleString('en-US')} bytes`);
