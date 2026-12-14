import { chromium } from 'playwright';
import { once } from 'node:events';
import { serve } from './serve.mjs';

const server = serve();
await once(server, 'listening');
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH,
  args: ['--enable-webgl', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.on('pageerror', e => console.error(e.message));
  await page.goto('http://127.0.0.1:' + server.address().port + '/community-atlas/');
  await page.locator('#map-shell[data-ready="true"]').waitFor();
  for (const layer of ['all','trees','roads','buildings','all']) {
    await page.mouse.move(700,420);
    await page.mouse.down();
    const result = await page.evaluate(async layer => {
      const canvas = document.querySelector('#map canvas');
      const toggle = document.querySelector('[data-layer="'+layer+'"]');
      const frame = () => new Promise(requestAnimationFrame);
      if (toggle) toggle.click();
      for (let i=0;i<4;i++) await frame();
      const move = (type,x) => canvas.dispatchEvent(new PointerEvent(type, {
        pointerId: 1, clientX: x, clientY: 420, bubbles: true, buttons: 1,
      }));

      const times=[];
      for (let i=0;i<24;i++) {
        move('pointermove',700+10*(i<12?i+1:23-i));
        times.push(await frame());
      }

      if (toggle) toggle.click();
      return (times[23]-times[3])/20;
    },layer);
    await page.mouse.up();
    console.log(layer === 'all' ? 'All layers' : 'Hidden: ' + layer, result.toFixed(1), 'ms/frame');
  }
} finally { await browser.close(); server.close(); }
