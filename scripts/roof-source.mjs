import { fromUrl } from 'geotiff';
import { writeFile } from 'node:fs/promises';
for (const tile of ['W153','W152']) {
const url='https://esa-worldcover-s2.s3.eu-central-1.amazonaws.com/rgbnir/2021/N65/ESA_WorldCover_10m_2021_v200_N65'+tile+'_S2RGBNIR.tif';
const image=await (await fromUrl(url)).getImage();
const [x,y]=image.getOrigin();
const [dx,dy]=image.getResolution();
const window=[Math.max(0,Math.floor((-152.195-x)/dx)),Math.floor((65.205-y)/dy),Math.min(image.getWidth(),Math.ceil((-151.97-x)/dx)),Math.ceil((65.155-y)/dy)];
const pixels=await image.readRasters({window,interleave:true});
await writeFile('raw/tanana/visible-'+tile+'.bin',Buffer.from(pixels.buffer));
await writeFile('raw/tanana/visible-'+tile+'.json',JSON.stringify({x,y,dx,dy,window,width:pixels.width,height:pixels.height}));
console.log({x,y,dx,dy,window,width:pixels.width,height:pixels.height});
}
