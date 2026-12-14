import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { gzipSync } from 'node:zlib';
import { pathToFileURL } from 'node:url';

const root = resolve('dist');
const mime = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml', '.glb': 'model/gltf-binary', '.json': 'application/json', '.geojson': 'application/geo+json', '.bin': 'application/octet-stream',
  '.wasm': 'application/wasm', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml',
};
export function serve(port = 0) {
  const cache = new Map();
  return createServer(async (request, response) => {
  try {
    const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname).replace(/^\/community-atlas(?=\/)/, '');
    const path = resolve(root, `.${pathname.endsWith('/') ? pathname + 'index.html' : pathname}`);
    if (!path.startsWith(root + sep)) throw new Error('Invalid path');
    const data = await readFile(path);
    const type = mime[extname(path)] ?? 'application/octet-stream';
    const acceptsGzip = request.headers['accept-encoding']?.includes('gzip');
    response.setHeader('Content-Type', type);
    if (acceptsGzip && /text|json|octet-stream/.test(type) && data.length > 512) {
      const cached = cache.get(path) ?? gzipSync(data);
      cache.set(path, cached);
      response.setHeader('Content-Encoding', 'gzip');
      response.setHeader('Content-Length', cached.length);
      response.end(cached);
    } else {
      response.setHeader('Content-Length', data.length);
      response.end(data);
    }
  } catch {
    response.writeHead(404).end('File unavailable');
  }
  }).listen(port, '127.0.0.1');
}

if (import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const server = serve(Number(process.env.PORT ?? 8080));
  server.on('listening', () => console.log(`Community Atlas at http://127.0.0.1:${server.address().port}/community-atlas/`));
}
