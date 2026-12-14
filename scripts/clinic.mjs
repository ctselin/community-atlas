import { mkdir, writeFile } from 'node:fs/promises';

// TN-0001 exterior study. Local metres east, north, up before site rotation.
// All proportions are illustrative. See docs/data_sources.md for references.
const positions = [], colors = [], indices = [];
function face(hex, ...points) {
  const start = positions.length / 3;
  const rgb = hex.match(/../g).map(v => Math.round(255*(parseInt(v,16)/255)**2.2));
  for (const [x,y,z] of points) {
    positions.push(y,z,x); // glTF Y up, Cesium forward axis +Z
    colors.push(...rgb,255);
  }
  for (let i=2; i<points.length; i++) indices.push(start,start+i-1,start+i);
}
function slab(top, depth, color, edge, underside=edge) {
  const bottom = top.map(([x,y,z]) => [x,y,z-depth]);
  face(color,...top);
  face(underside,...bottom);
  top.forEach((p,i) => {
    const j = (i+1)%top.length;
    face(edge,p,top[j],bottom[j],bottom[i]);
  });
}
function box(x,y,z,w,l,h,color,side=color) {
  slab([[x,y,z+h],[x+w,y,z+h],[x+w,y+l,z+h],[x,y+l,z+h]],h,color,side);
}
function front(x,y,z,w,h,color) {
  face(color,[x,y,z],[x,y-w,z],[x,y-w,z+h],[x,y,z+h]);
}
const half = 41.245/2, west = -7.2, porch = -15.6;
const trim = 'ede4d4', red = '772d32', timber = '94512e';
box(west,-half,-1,14.4,2*half,2,red);
box(west,-half,1,14.4,2*half,2.65,'c5a989','b69c83');
front(-7.21,half,1,2*half,2.6,'c9b095');
front(-7.22,half,3.08,2*half,0.5,'9c826b');
for (let z=1; z<3.08; z+=0.17) front(-7.23,half,z,2*half,0.025,'a78b72');
for (const sign of [-1,1]) {
  const y = sign*half;
  face('b69c83',[-7.2,y,3.62],[0,y,5.48],[7.2,y,3.62]);
  const panel = (a,b,z) => [[0,a,5.65+z],[7.85*sign,a,3.65+z],
    [7.85*sign,b,3.65+z],[0,b,5.65+z]];
  slab(panel(-21.2,21.2,0),0.2,sign<0?'bb5147':'913538',red,'764531');
  for (let s=-21; s<21; s+=0.51) face(sign<0?'d37b65':'af514a',...panel(s,s+0.065,0.022));
}
box(-0.12,-21.25,5.63,0.24,42.5,0.07,'de8870',red);

// Recessed glazing and contrasting sash frames on the photographed side.
function windowBay(y,w) {
  front(-7.245,y+w/2+0.06,0.94,w+0.12,1.69,'806956');
  front(-7.26,y+w/2,1,w,1.6,trim);
  front(-7.275,y+w/2-0.065,1.07,w-0.13,1.04,'384c51');
  front(-7.275,y+w/2-0.065,2.18,w-0.13,0.35,'72909a');
  front(-7.28,y+w/2-0.065,1.86,w-0.13,0.25,'526f73');
  box(-7.36,y-w/2,0.97,0.16,w,0.065,trim);
}
for (const y of [-9.4,-6.2,-3.4,-1.1]) windowBay(y,1.14);
windowBay(-17.55,2.7);
front(-7.3,-16.96,1,0.085,1.58,trim);
front(-7.25,-13.97,0,1.24,2.31,'65574d');
front(-7.29,-14.04,0.12,1.1,2.1,'726d68');
front(-7.31,-14.13,0.7,0.92,1.42,'36484c');
front(-7.32,-14.16,1,0.22,0.04,trim);

// Three lines of light lettering beside the entrance, drawn without fonts.
const letters = {T:[7,2,2,2,2],A:[2,5,7,5,5],N:[5,7,7,7,5],H:[5,5,7,5,5],
  E:[7,4,6,4,7],L:[4,4,4,4,7],C:[7,4,4,4,7],R:[6,5,6,5,5]};
['TANANA','HEALTH','CENTER'].forEach((word,row) => {
  [...word].forEach((letter,i) => letters[letter].forEach((bits,j) => {
    for (let k=0;k<3;k++) if (bits & (4>>k)) {
      front(-7.3,-12.13-i*0.232-k*0.058,2.5-row*0.41-j*0.056,0.059,0.057,'fffbee');
    }
  }));
});

// Entry canopy, timber king post, paired braces and concrete piers.
box(-11.7,porch-4.45,-0.6,4.5,8.9,0.74,'c5b9a5','998c7a');
function beam(a,b,h,k,depth=0.16) {
  slab([[-11.1,porch+a,h],[-10.89,porch+a,h],[-10.89,porch+b,k],[-11.1,porch+b,k]],
    depth,'c3844b',timber);
}
for (const d of [-1,1]) {
  const y = porch+d*3.85;
  box(-11.24,y-0.23,0.14,0.46,0.46,0.74,'b4a995','918b83');
  box(-11.13,y-0.12,0.88,0.24,0.24,2.75,timber);
  box(-11.18,y-0.12,3.32,4.1,0.24,0.24,timber);
  beam(0,4.48*d,4.94,3.52,0.21);
  beam(0,3.85*d,3.98,3.41);
  beam(1.6*d,2.75*d,3.72,4.03,0.12);
  const sheet = (x1,x2,z) => [[x1,porch,5.15+z],[x2,porch,5.15+z],
    [x2,porch+4.55*d,3.72+z],[x1,porch+4.55*d,3.72+z]];
  slab(sheet(-11.68,-1.95,0),0.18,d<0?'be564c':'9a363b',red,'774629');
  for (let x=-11.5; x<-2; x+=0.5) face('d77964',...sheet(x,x+0.06,0.02));
}
box(-11.13,porch-0.09,3.89,0.23,0.18,1.1,timber);
box(-11.68,porch-0.1,5.11,9.73,0.2,0.09,'db7662',red);

// Store the model as a single indexed, texture-free draw call.
const count = positions.length/3;
const chunks = [new Float32Array(positions),new Uint8Array(colors),new Uint16Array(indices)];
const binary = Buffer.concat(chunks.map(array=>Buffer.from(array.buffer)));
const range = op => [0,1,2].map(i=>op(...positions.filter((_,j)=>j%3===i)));
const model = {
  asset:{version:'2.0',generator:'Community Atlas | estimated clinic exterior'},
  scene:0, scenes:[{nodes:[0]}], nodes:[{mesh:0,name:'TN-0001'}],
  meshes:[{primitives:[{attributes:{POSITION:0,COLOR_0:1},indices:2,material:0}]}],
  extensionsUsed:['KHR_materials_unlit'],
  materials:[{doubleSided:true,extensions:{KHR_materials_unlit:{}}}],
  buffers:[{byteLength:binary.length}],
  bufferViews:chunks.map((c,i)=>({buffer:0,byteLength:c.byteLength,
    byteOffset:chunks.slice(0,i).reduce((sum,a)=>sum+a.byteLength,0),target:i===2?34963:34962})),
  accessors:[
    {bufferView:0,componentType:5126,count,type:'VEC3',min:range(Math.min),max:range(Math.max)},
    {bufferView:1,componentType:5121,count,type:'VEC4',normalized:true},
    {bufferView:2,componentType:5123,count:indices.length,type:'SCALAR'},
  ],
};
function chunk(type,bytes,pad) {
  const out=Buffer.alloc(8+Math.ceil(bytes.length/4)*4,pad);
  out.writeUInt32LE(out.length-8);
  out.writeUInt32LE(type,4);
  bytes.copy(out,8);
  return out;
}
const glb=Buffer.concat([Buffer.alloc(12),chunk(0x4e4f534a,Buffer.from(JSON.stringify(model)),32),
  chunk(0x004e4942,binary,0)]);
glb.write('glTF');
glb.writeUInt32LE(2,4);
glb.writeUInt32LE(glb.length,8);
const dir='public/communities/tanana/models';
await mkdir(dir,{recursive:true});
await writeFile(dir+'/clinic-v1.glb',glb);
console.log(glb.length,'bytes',indices.length/3,'triangles');
