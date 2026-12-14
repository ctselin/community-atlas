const C = window.Cesium;

// Fixed-view illustrations. All trees share three small generated sprites.
function treeImage(index) {
  const image = document.createElement('canvas');
  image.width = 96;
  image.height = 160;
  const ctx = image.getContext('2d');
  function line(x,y,u,v,width,color) {
    ctx.beginPath();
    ctx.moveTo(x,y);
    ctx.lineTo(u,v);
    ctx.lineWidth = width;
    ctx.strokeStyle = color;
    ctx.stroke();
  }
  if (index === 1) {
    // Paper birch: chalk bark, dark lenticels and a broken, airy crown.
    for (const d of [-1,1]) {
      line(48,159,48+d*8,52,5,'#776d57');
      line(49,159,49+d*8,52,3,'#fff9dc');
      for (let i=0;i<8;i++) {
        const y = 144-i*10;
        const x = 48+d*(159-y)*0.075;
        line(x-1,y,x+1,y+1,1.5,'#524b3e');
        if (i>2) line(x,y,x+d*(19-i),y-32,1.8,'#726950');
      }
    }
    for (let j=0;j<210;j++) {
      const angle = j*2.39996;
      const r = Math.sqrt(1-j/210);
      const x = 48 + Math.cos(angle)*38*r;
      const y = 60 + Math.sin(angle)*51*r + 4*Math.sin(j);
      const light = x/96 + 0.23*Math.cos(j*7)-y/320;
      ctx.fillStyle = ['#656b46','#858951','#a9a95e','#c2bf73','#dad48c'][Math.max(0,Math.min(4,Math.floor(light*4+0.6)))];
      ctx.beginPath();
      ctx.ellipse(x,y,4+2*Math.sin(j),7+2*Math.cos(j),angle/3,0,Math.PI*2);
      ctx.fill();
    }
  } else {
    // Narrow spruce spire, layered boughs with hanging branchlets.
    line(48,159,48,4,3,'#6b6049');
    const shades = index ? ['#364f48','#4d675a','#68806a'] : ['#415847','#617555','#84916b'];
    for (let i=0;i<18;i++) {
      const y = 131-7.3*i;
      for (const d of [-1,1]) {
        const w = d*(index ? 0.74 : 1)*(6+(17-i)*1.68)*(1+0.16*Math.sin(i*7+d));
        const drop = 7+Math.abs(w)*0.4;
        const color = shades[d<0 ? 0 : 1];
        line(48,y,48+w,y+drop,3,color);
        for (let j=0;j<12;j++) {
          const t = j/12;
          const x = 48+w*t;
          const v = y+drop*t;
          line(x,v-4,x+d*4,v+(1-t)*10+Math.sin(j)*3,3.5,j%3===0 ? shades[d<0 ? 1 : 2] : color);
        }
      }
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
  const images = [0,1,2].map(treeImage);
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
