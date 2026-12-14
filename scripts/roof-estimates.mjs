import { readFile, writeFile } from 'node:fs/promises';

const root = 'public/communities/tanana/';
const footprints = JSON.parse(await readFile(root+'buildings.geojson'));
const roofs = {};
for (const tile of ['W153', 'W152']) {
  const prefix = 'raw/tanana/visible-' + tile;
  const {x,y,dx,dy,window,width,height} = JSON.parse(await readFile(prefix+'.json'));
  const raw = await readFile(prefix+'.bin');
  const pixels = new Uint16Array(raw.buffer, raw.byteOffset, raw.byteLength/2);
  for (const {id,geometry} of footprints.features) {
    if (id === 'TN-0001' || geometry.type !== 'Polygon') continue;
    const ring = geometry.coordinates[0].map(([lon,lat]) =>
      [(lon-x)/dx-window[0], (lat-y)/dy-window[1]]);
    const xs = ring.map(p=>p[0]), ys = ring.map(p=>p[1]);
    const samples = [];
    for (let row=Math.floor(Math.min(...ys)); row<=Math.max(...ys); row++) {
      for (let col=Math.floor(Math.min(...xs)); col<=Math.max(...xs); col++) {
        if (col<0 || col>=width || row<0 || row>=height) continue;
        let inside = false;
        for (let i=1;i<ring.length;i++) {
          const [a,b]=ring[i-1], [c,d]=ring[i];
          if ((b>row+0.5)!==(d>row+0.5) && col+0.5<a+(c-a)*(row+0.5-b)/(d-b)) inside=!inside;
        }
        if (!inside) continue;
        const j=4*(row*width+col);
        const [r,g,b,nir]=pixels.slice(j,j+4);
        // Reject dark, invalid and strongly vegetated mixed pixels.
        if (Math.min(r,g,b)>0 && r+g+b>1900 && nir<2.75*r) samples.push([r,g,b]);
      }
    }
    if (!samples.length) continue;
    const [r,g,b] = [0,1,2].map(i=>samples.map(p=>p[i]).sort((a,b)=>a-b)[Math.floor(samples.length/2)]);
    const color = r>1.28*g && r>1.35*b ? 'brick' : g>1.15*r && g>1.06*b ? 'sage'
      : b>1.04*r && b>g ? 'blue' : r+g+b>5300 ? 'silver'
      : r>1.10*b && r>1.07*g ? 'taupe' : 'slate';
    roofs[id]={color,samples:samples.length};
  }
}
await writeFile(root+'roof-estimates.json',JSON.stringify(roofs)+'\n');
console.log(Object.values(roofs).reduce((n,{color})=>({...n,[color]:(n[color]??0)+1}),{}));
