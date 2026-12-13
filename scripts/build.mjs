import { cp, mkdir, readdir, rm, stat, writeFile } from 'node:fs/promises';

await rm('dist', { recursive: true, force: true });
await mkdir('dist/vendor/cesium', { recursive: true });
for (const path of ['index.html', 'src']) await cp(path, `dist/${path}`, { recursive: true });
await cp('public', 'dist', { recursive: true });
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
