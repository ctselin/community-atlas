import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { once } from 'node:events';
import { serve } from './serve.mjs';

const records = JSON.parse(await readFile('public/communities/tanana/buildings.json'));
const example = records.filter(item => item.footprintAreaM2 >= 100 && item.footprintAreaM2 < 200)
  .sort((a, b) => Math.abs(a.coordinates[0] + 152.08) - Math.abs(b.coordinates[0] + 152.08))[0];
const triangle = new Float32Array([-6, 0, 0, 0, 9, 0, 6, 0, 0]);
const testModel = {
  asset: { version: '2.0' },
  scene: 0,
  scenes: [{ nodes: [0] }],
  nodes: [{ mesh: 0 }],
  meshes: [{ primitives: [{ attributes: { POSITION: 0 }, material: 0 }] }],
  materials: [{ doubleSided: true, extensions: { KHR_materials_unlit: {} } }],
  extensionsUsed: ['KHR_materials_unlit'],
  buffers: [{ uri: `data:application/octet-stream;base64,${Buffer.from(triangle.buffer).toString('base64')}`, byteLength: triangle.byteLength }],
  bufferViews: [{ buffer: 0, byteLength: triangle.byteLength, target: 34962 }],
  accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [-6, 0, 0], max: [6, 9, 0] }],
};
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.CHROMIUM_PATH || undefined,
  args: ['--enable-webgl', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox'],
});
const server = process.argv[2] ? null : serve();
if (server) await once(server, 'listening');
const url = process.argv[2] ?? `http://127.0.0.1:${server.address().port}/community-atlas/`;
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on('pageerror', error => errors.push(error.message));
page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
page.on('requestfailed', request => errors.push(`${request.failure()?.errorText}: ${request.url()}`));
page.on('response', response => { if (response.status() >= 400) errors.push(`HTTP ${response.status()}: ${response.url()}`); });
const screenshot = async name => {
  await page.waitForTimeout(650);
  await page.screenshot({ path: `artifacts/${name}.png` });
};
try {
  await mkdir('artifacts', { recursive: true });
  await page.goto(url, { waitUntil: 'networkidle', timeout: 60_000 });
  await page.locator('#map-shell[data-ready="true"]').waitFor({ timeout: 30_000 });
  await page.locator('#scale').waitFor({ timeout: 30_000 });
  assert.match(await page.locator('#summary').innerText(), new RegExp(String(records.length)));
  assert.match(await page.locator('#map-status').innerText(), /USGS 3DEP terrain/);
  assert.equal(await page.locator('#map canvas').count(), 1);
  assert.equal(await page.locator('#view-toggle, #compass').count(), 0);
  const mapOptions = page.locator('#map-options > summary');
  assert.equal(await page.locator('#layers').isVisible(), false);
  assert.equal(await page.locator('#road-legend-items li').count(), 4);
  await screenshot('overview');
  const mapCanvas = page.locator('#map canvas');
  const openingFrame = await mapCanvas.screenshot();
  const readScale = () => {
    const label = document.getElementById('scale-label').textContent;
    const width = document.getElementById('scale-bar').style.width;
    return `${label} ${width}`;
  };
  const townsiteScale = await page.evaluate(readScale);
  const waitForScale = async same => page.waitForFunction(({ scale, equal }) => {
    const label = document.getElementById('scale-label').textContent;
    const width = document.getElementById('scale-bar').style.width;
    return ((`${label} ${width}` === scale) === equal);
  }, { scale: townsiteScale, equal: same });
  const openingBounds = await mapCanvas.boundingBox();
  const dragX = openingBounds.x + openingBounds.width / 2;
  const dragY = openingBounds.y + openingBounds.height / 2;
  await page.mouse.move(dragX, dragY);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(dragX + 120, dragY - 60, { steps: 5 });
  await page.mouse.up({ button: 'right' });
  assert.deepEqual(await mapCanvas.screenshot(), openingFrame, 'Right drag must leave the fixed camera unchanged');
  await page.mouse.move(dragX, dragY);
  await page.mouse.down();
  await page.mouse.move(dragX + 120, dragY - 60, { steps: 5 });
  await page.mouse.up();
  assert.notDeepEqual(await mapCanvas.screenshot(), openingFrame, 'Primary drag must pan the map');
  await page.locator('#home').click();
  await waitForScale(true);
  await page.mouse.move(dragX, dragY);
  await page.mouse.wheel(0, -400);
  await waitForScale(false);
  await page.locator('#home').click();
  await waitForScale(true);
  await page.locator('#extent').click();
  await waitForScale(false);
  await page.locator('#home').click();
  await waitForScale(true);

  const timing = await page.evaluate(() => {
    const entries = [...performance.getEntriesByType('navigation'), ...performance.getEntriesByType('resource')];
    return { requests: entries.length, bytes: entries.reduce((sum, entry) => sum + entry.transferSize, 0),
      encodedBody: entries.reduce((sum, entry) => sum + entry.encodedBodySize, 0) };
  });
  await mapOptions.click();
  await page.locator('[data-layer="contours"]').check();
  await page.locator('#extent').click();
  await screenshot('plan');
  await page.locator('#home').click();
  await page.locator('[data-layer="contours"]').uncheck();
  await mapOptions.click();

  await page.locator('#building-query').fill(example.id);
  await page.locator('#building-search button').click();
  assert.equal(await page.locator('#building-id').innerText(), example.id);
  await page.locator('#technical summary').click();
  assert.match(await page.locator('#building-fields').innerText(), /Footprint[\s\S]*Ground[\s\S]*GIS Derived/);
  assert.match(await page.locator('#building-fields').innerText(), /Model roof\s+Gabled\s+Estimated procedural form/);
  await page.locator('#technical summary').click();
  await screenshot('building');

  await page.locator('#clear-building').click();
  const canvas = await page.locator('#map canvas').boundingBox();
  for (const shift of [0, -12, -22, 10, -30]) {
    await page.mouse.click(canvas.x + canvas.width / 2, canvas.y + canvas.height / 2 + shift);
    if (await page.locator('#inspector').isVisible()) break;
  }
  assert.equal(await page.locator('#building-id').innerText(), example.id, 'Clicking 3D geometry must select the building');

  const centerX = canvas.x + canvas.width / 2;
  const centerY = canvas.y + canvas.height / 2;
  await mapOptions.click();
  await page.locator('[data-measure="height"]').click();
  await page.mouse.click(centerX, centerY);
  assert.match(await page.locator('#measure-status').innerText(), /ft · Estimated/);
  await page.locator('#clear-measure').click();

  await page.locator('[data-measure="separation"]').click();
  await page.mouse.click(centerX, centerY);
  assert.match(await page.locator('#measure-status').innerText(), /Click another building/);
  const second = records.find(item => item.id !== example.id && item.footprintAreaM2 >= 200 && item.footprintAreaM2 < 300);
  await page.locator('#building-query').fill(second.id);
  await page.locator('#building-search button').click();
  await page.mouse.click(centerX, centerY);
  assert.match(await page.locator('#measure-status').innerText(), /Footprint separation · [\d,.]+ ft/);
  await page.locator('#clear-measure').click();
  await page.locator('#building-query').fill(example.id);
  await page.locator('#building-search button').click();

  await page.locator('#editor summary').click();
  await page.locator('#edit-height').fill('26.5');
  await page.locator('#edit-roof').selectOption('gabled');
  await page.locator('#edit-form button[type="submit"]').click();
  await page.locator('#technical summary').click();
  assert.match(await page.locator('#building-fields').innerText(), /26.5 ft[\s\S]*Browser-local estimate[\s\S]*gabled/);
  const downloadReady = page.waitForEvent('download');
  await page.locator('#export-data').click();
  const download = await downloadReady;
  const exported = JSON.parse(await readFile(await download.path()));
  assert.equal(exported.find(item => item.id === example.id).roofType, 'gabled');
  assert.ok(exported.find(item => item.id === example.id).footprint);
  await page.reload({ waitUntil: 'networkidle' });
  await page.locator('#map-shell[data-ready="true"]').waitFor();
  await page.locator('#building-query').fill(example.id);
  await page.locator('#building-search button').click();
  assert.match(await page.locator('#quick-facts').innerText(), /26.5 ft/);
  await page.locator('#editor summary').click();
  await page.locator('#restore-building').click();
  await page.locator('#clear-building').click();
  if (!(await page.locator('#layers').isVisible())) await mapOptions.click();

  for (const name of ['terrain', 'basemap', 'roads', 'buildings', 'trees']) {
    const control = page.locator(`[data-layer="${name}"]`);
    await control.uncheck();
    if (name === 'terrain') assert.equal(await page.locator('#map-status').innerText(), 'Terrain hidden');
    if (name === 'roads') assert.equal(await page.locator('#road-legend').isVisible(), false);
    await control.check();
    if (name === 'roads') assert.equal(await page.locator('#road-legend').isVisible(), true);
  }
  await page.locator('[data-layer="contours"]').check();
  await page.locator('#home').click();

  const origin = [canvas.x + canvas.width / 2, canvas.y + canvas.height / 2];
  await page.locator('[data-measure="distance"]').click();
  await page.mouse.click(...origin);
  await page.mouse.click(origin[0] + 41, origin[1] + 25);
  assert.match(await page.locator('#measure-status').innerText(), /Horizontal distance · [\d,.]+ ft/);

  await page.locator('[data-measure="area"]').click();
  await page.mouse.click(...origin);
  await page.mouse.click(origin[0] + 41, origin[1] + 25);
  await page.mouse.click(origin[0] + 60, origin[1] - 35);
  await page.locator('#finish-measure').click();
  assert.match(await page.locator('#measure-status').innerText(), /Area · [\d,]+ sq ft/);

  await page.locator('[data-measure="elevation"]').click();
  await page.mouse.click(...origin);
  assert.match(await page.locator('#measure-status').innerText(), /ft · NAVD 88/);
  await page.locator('#clear-measure').click();

  await page.locator('#zoom-in').click();
  await page.locator('#zoom-out').click();
  await page.locator('#home').click();
  await page.locator('#panel-toggle').click();
  assert.equal(await page.locator('#sidebar').isVisible(), false);
  await page.locator('#panel-toggle').click();

  const clinic = new URL(url);
  clinic.searchParams.set('building', 'TN-0001');
  await page.goto(clinic.href, { waitUntil: 'networkidle' });
  await page.locator('#map-shell[data-ready="true"]').waitFor();
  assert.equal(await page.locator('#building-title').innerText(), 'Tanana Health Center');
  assert.match(await page.locator('#building-fields').textContent(), /Approximate/);
  await page.locator('#map canvas[data-detail="TN-0001"]').waitFor();
  await page.locator('#selection').waitFor();
  await page.mouse.move(centerX,centerY);
  await page.locator('#hover-label').waitFor({timeout:5000});
  assert.equal(await page.locator('#hover-label').innerText(),'Tanana Health Center');
  await page.mouse.move(15,20);
  await screenshot('clinic');
  await page.locator('#drawings').click();
  const sheet = page.locator('#records img');
  await sheet.evaluate(img => img.decode());
  await screenshot('drawings');
  await page.getByText('A201 · Exterior elevations').click();
  await sheet.evaluate(img => img.decode());
  await page.keyboard.press('Escape');
  await page.locator('#facilities').click();
  await page.locator('#records details').nth(1).locator('summary').click();
  await screenshot('facilities');
  await page.keyboard.press('Escape');
  await page.locator('#model-stage[data-detail="TN-0001"]').waitFor();
  await page.locator('#model-expand').click();
  await screenshot('model');
  const stage = page.locator('#model-stage');
  const before = await stage.screenshot();
  const box = await stage.boundingBox();
  await page.mouse.move(box.x + 300, box.y + 200);
  await page.mouse.down();
  await page.mouse.move(box.x + 590, box.y + 260, {steps:6});
  await page.mouse.up();
  await page.waitForTimeout(500);
  assert.ok(!before.equals(await stage.screenshot()), 'Model must rotate');
  await page.locator('#model-reset').click();
  await page.keyboard.press('Escape');
  await page.locator('#clear-building').click();
  const fine = page.locator('#map canvas[data-detail="TN-0001"]');
  await fine.waitFor();
  for (let i=0; i<7; i++) await page.locator('#zoom-out').click();
  await fine.waitFor({state:'detached'});
  for (let i=0; i<7; i++) await page.locator('#zoom-in').click();
  await fine.waitFor();
  await page.locator('#building-query').fill('School');
  await page.locator('#building-search button').click();
  assert.equal(await page.locator('#building-title').innerText(),'Maudrey J. Sommer School');
  await page.locator('#map-options > summary').click();
  await page.locator('[data-layer="colors"]').uncheck();
  await page.locator('[data-layer="colors"]').check();
  await page.locator('#selection').waitFor();
  const mobile = await browser.newPage({ viewport: { width: 390, height: 780 }, isMobile: true, hasTouch: true });
  mobile.on('pageerror', error => errors.push(error.message));
  await mobile.goto(url, { waitUntil: 'networkidle', timeout: 60_000 });
  await mobile.locator('#map-shell[data-ready="true"]').waitFor();
  assert.equal(await mobile.locator('#sidebar').isVisible(), false);
  await mobile.locator('#scale').waitFor();
  const mobileScale = await mobile.locator('#scale-label').innerText();
  const touch = await mobile.context().newCDPSession(mobile);
  await touch.send('Input.dispatchTouchEvent', {
    type: 'touchStart', touchPoints: [{ x: 155, y: 420, id: 1 }, { x: 230, y: 420, id: 2 }],
  });
  await touch.send('Input.dispatchTouchEvent', {
    type: 'touchMove', touchPoints: [{ x: 80, y: 420, id: 1 }, { x: 315, y: 420, id: 2 }],
  });
  await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await mobile.waitForFunction(scale => document.getElementById('scale-label').textContent !== scale, mobileScale);
  await mobile.locator('#panel-toggle').click();
  assert.equal(await mobile.locator('#sidebar').isVisible(), true);
  await mobile.close();

  const fixture = await browser.newPage({ viewport: { width: 1100, height: 760 } });
  let modelRequests = 0;
  fixture.on('pageerror', error => errors.push(error.message));
  fixture.on('console', message => {
    if (message.type() === 'error' || /Detailed model.*could not/.test(message.text())) errors.push(message.text());
  });
  await fixture.route('**/communities/tanana/buildings.json', async route => {
    const upstream = await route.fetch();
    const metadata = await upstream.json();
    metadata.find(item => item.id === example.id).model = { uri: 'models/smoke.gltf' };
    await route.fulfill({ json: metadata });
  });
  await fixture.route('**/models/smoke.gltf', route => {
    modelRequests++;
    return route.fulfill({ json: testModel });
  });
  await fixture.goto(url, { waitUntil: 'networkidle', timeout: 60_000 });
  await fixture.locator('#map-shell[data-ready="true"]').waitFor();
  assert.equal(modelRequests, 0, 'Detailed geometry should stay unloaded in the overview');
  const modelResponse = fixture.waitForResponse(response => response.url().endsWith('/models/smoke.gltf'));
  await fixture.locator('#building-query').fill(example.id);
  await fixture.locator('#building-search button').click();
  assert.ok((await modelResponse).ok(), 'Selecting the building must load its replacement geometry');
  await fixture.waitForTimeout(1200);
  assert.equal(await fixture.locator('#building-id').innerText(), example.id);
  await fixture.close();

  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ url, buildings: records.length, firstLoad: timing, screenshots: ['overview', 'building', 'plan', 'clinic', 'drawings', 'facilities', 'model'] }, null, 2));
} finally {
  if (errors.length) console.error(errors);
  await browser.close();
  server?.close();
}
