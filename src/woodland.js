const C = window.Cesium;

// Shared cut-paper spruce silhouettes. All variation is deterministic.
function spruce(index) {
  const image = document.createElement('canvas');
  image.width = 96;
  image.height = 160;
  const ctx = image.getContext('2d');
  ctx.fillStyle = '#836b4d';
  ctx.fillRect(46, 65, 4, 95);
  const colors = [['#636a51','#909471'], ['#777652','#b0ad7c'], ['#535e50','#80896e']][index];
  if (index === 1) {
    for (let j=0; j<55; j++) {
      const angle = j * 2.4;
      const r = 1 - j/55;
      const x = 48 + Math.cos(angle)*32*r;
      const y = 68 + Math.sin(angle)*48*r;
      ctx.fillStyle = ['#858361','#a19e74','#bdb688'][Math.min(2,Math.floor(x/32))];
      ctx.beginPath();
      ctx.arc(x,y,9+4*Math.sin(j),0,Math.PI*2);
      ctx.fill();
    }
    return image;
  }
  for (let i=0; i<10; i++) {
    const y = 134 - 11*i;
    for (const d of [-1,1]) {
      const w = d*(37-3*i)*(0.85+0.16*Math.sin(i*13+index+d));
      ctx.beginPath();
      ctx.moveTo(48, Math.max(1,y-55+3*i));
      ctx.lineTo(48+w,y);
      ctx.lineTo(48+w*0.53,y-5);
      ctx.lineTo(48+w*0.67,y+3);
      ctx.lineTo(48,y-2);
      ctx.fillStyle = colors[d === 1 ? 1 : 0];
      ctx.fill();
    }
  }
  return image;
}

export function woodland(scene, terrain, features, footprints, bits) {
  const { width, height, origin, step } = terrain.config.treeCover;
  const mask = document.createElement('canvas');
  mask.width = 3072;
  mask.height = 1536;
  const ctx = mask.getContext('2d');
  ctx.lineJoin = ctx.lineCap = 'round';
  for (const { geometry, properties } of [...features, ...footprints]) {
    if (properties.kind === 'aerodrome') continue;
    const lines = geometry.type === 'MultiPolygon' ? geometry.coordinates.flat()
      : geometry.type === 'LineString' ? [geometry.coordinates] : geometry.coordinates;
    ctx.lineWidth = properties.kind === 'runway' ? 90 : properties.layer === 'road' ? 16 : 12;
    for (const line of lines) {
      ctx.beginPath();
      line.forEach((p,i) => ctx[i ? 'lineTo' : 'moveTo'](...terrain.project(p)));
      if (geometry.type.endsWith('Polygon')) ctx.fill();
      ctx.stroke();
    }
  }
  const blocked = ctx.getImageData(0,0,mask.width,mask.height).data;
  let seed = 71;
  const random = () => (seed = Math.imul(1664525,seed)+1013904223 >>> 0) / 4294967296;
  const trees = terrain.trees = [];
  for (let i=0; i<width*height; i++) {
    if (!(bits[i>>3] & (1 << (i%8))) || random() > 0.13) continue;
    const point = [origin[0]+(i%width+random())*step, origin[1]-(Math.floor(i/width)+random())*step];
    const [x,y] = terrain.project(point).map(Math.floor);
    if (x<10 || x>=3062 || y<10 || y>=1526 || blocked[4*(y*3072+x)+3]) continue;
    trees.push({point, tile: Math.floor(x/384) + 8*Math.floor(y/384), height: 5+random()*7, variant: Math.floor(random()*3)});
  }
  // Separate bounds allow Cesium to reject distant stands before drawing sprites.
  const forest = scene.primitives.add(new C.PrimitiveCollection());
  const batches = new Map();
  const images = [0,1,2].map(spruce);
  const rebuild = () => {
    for (const batch of batches.values()) batch.removeAll();
    for (const {point, tile, height, variant} of trees) {
      if (!batches.has(tile)) {
        batches.set(tile, forest.add(new C.BillboardCollection({ scene, blendOption: C.BlendOption.TRANSLUCENT })));
      }
      const batch = batches.get(tile);
      batch.add({position: C.Cartesian3.fromDegrees(...point,terrain.sceneHeight(...point)-0.2),
        imageId: 'tree-' + variant, image: images[variant], width: height*0.62, height: height*0.85, sizeInMeters: true,
        verticalOrigin: C.VerticalOrigin.BOTTOM });
    }
  };
  rebuild();
  terrain.updateShadows();
  return { rebuild, toggle(value) {
    forest.show = value;
    terrain.material.uniforms.showTrees = Number(value);
  } };
}
