import type {AirlessSite} from '../airless-orbit.js';
import {atlanticObservation} from './earth-imagery.js';
// The non-WebGL feed casts the same pinhole rays as the orbital shader. Span
// interpolation amortizes the spherical projection, with exact samples at the limb.
export type EarthLens = {
  width:number;height:number;focal:number;radius:number;basis:number[];
  right:number[]; up:number[]; aft:number[]; sun:number[];
};
type Raster = {width:number;height:number;data:Uint8ClampedArray};
export type GroundSite=AirlessSite|'earth';
export type EarthMaps = {world:Raster;airlessLatitudeScale?:number;atlantic?:Raster;observation?:Raster};
type Canvas = OffscreenCanvas | HTMLCanvasElement;
export const earthCanvas=(w:number,h:number):Canvas=>{
  if(typeof OffscreenCanvas==='function')return new OffscreenCanvas(w,h);
  const c=document.createElement('canvas');c.width=w;c.height=h;return c;
};
type Source = ImageBitmap | HTMLImageElement;
async function image(file:string,signal?:AbortSignal):Promise<Source> {
  const url='/textures/'+file+'.webp';
  if(typeof createImageBitmap!=='function'){
    const img=new Image(),cancel=()=>{img.removeAttribute('src');};
    signal?.throwIfAborted();signal?.addEventListener('abort',cancel,{once:true});
    try {img.src=url;await img.decode();signal?.throwIfAborted();return img;}
    finally {signal?.removeEventListener('abort',cancel);}
  }
  const response=await fetch(url,{signal});
  if(!response.ok)throw Error('Missing orbital map');
  const bytes=await response.blob();signal?.throwIfAborted();
  const bitmap=await createImageBitmap(bytes);
  if(signal?.aborted){bitmap.close();signal.throwIfAborted();}
  return bitmap;
}
function pixels(img:Source,w:number,h:number,region=false) {
  const c=earthCanvas(w,h),g=c.getContext('2d',{willReadFrequently:true}) as CanvasRenderingContext2D;
  if(region)g.drawImage(img,img.width*75/360,img.height*35/180,img.width*65/360,img.height*55/180,0,0,w,h);
  else g.drawImage(img,0,0,w,h);
  const data=g.getImageData(0,0,w,h).data;c.width=c.height=1;return data;
}
function combine(surface:Source,clouds:Source|null,width:number,regional=false):Raster {
  const height=Math.round(width*surface.height/surface.width),data=pixels(surface,width,height);
  const mask=clouds?pixels(clouds,width,height,regional):null;
  for(let i=0;i<data.length;i+=4){
    let c=mask?Math.min(1,Math.max(0,(mask[i]/255-.04)/.86)):0;
    c=c*c*(3-2*c)*.95;
    const water=Math.max(0,Math.min(1,(data[i+2]-data[i]-4)/28));
    data[i]=(data[i]+water*3)*(1-c)+242*c;
    data[i+1]=(data[i+1]+water*16)*(1-c)+246*c;
    data[i+2]=(data[i+2]+water*32)*(1-c)+253*c;
  }
  return {width,height,data};
}
export async function loadEarthMaps(onReady:(maps:EarthMaps)=>void,failed:()=>void,
  site:GroundSite='earth',signal?:AbortSignal,lowMemory=false) {
  let world:Source|undefined,clouds:Source|null=null,baseReady=false;
  const close=(img?:Source|null)=>{if(img&&'close' in img)img.close();};
  try{
    if(site!=='earth'){
      if(!lowMemory)world=await image(site+'-orbit',signal).catch(()=>undefined);
      signal?.throwIfAborted();world??=await image(site,signal);signal?.throwIfAborted();
      const width=Math.min(world.width,lowMemory?1536:3072),height=Math.round(width*world.height/world.width);
      onReady({airlessLatitudeScale:world.width/(2*world.height),world:{width,height,data:pixels(world,width,height)}});return;
    }
    world=await image(site,signal);signal?.throwIfAborted();
    clouds=await image('earth-clouds',signal).catch(()=>null);
    signal?.throwIfAborted();
    const maps:EarthMaps={world:combine(world,clouds,lowMemory?1536:3072)};
    close(world);world=undefined;baseReady=true;onReady(maps);
    await Promise.all([
      image(atlanticObservation.file,signal).then(source=>{
        try{
          signal?.throwIfAborted();
          const width=Math.min(source.width,lowMemory?1400:2800),height=Math.round(width*source.height/source.width);
          maps.observation={width,height,data:pixels(source,width,height)};onReady(maps);
        }finally{close(source);}
      }).catch(()=>{}),
      image('earth-launch-atlantic',signal).then(source=>{
        try{signal?.throwIfAborted();maps.atlantic=combine(source,clouds,lowMemory?1000:2000,true);onReady(maps);}
        finally{close(source);}
      }).catch(()=>{})
    ]);
  }catch{if(!baseReady&&!signal?.aborted)failed();}
  finally{close(world);close(clouds);}
}

const pi=Math.PI;
type Sample={ground:boolean;u:number;v:number;light:number;haze:number;air:number};
const sample=():Sample=>({ground:false,u:0,v:0,light:0,haze:0,air:0});
function ray(l:EarthLens,x:number,y:number,p:Sample,airless:boolean) {
  const u=(x+.5-l.width/2)/l.focal,v=(l.height/2-y-.5)/l.focal,m=l.basis;
  const inv=1/Math.sqrt(1+u*u+v*v);
  const dx=(m[0]*u+m[4]*v-m[8])*inv,dy=(m[1]*u+m[5]*v-m[9])*inv,dz=(m[2]*u+m[6]*v-m[10])*inv;
  const h=l.radius,disc=1-h*h*(1-dy*dy);
  p.ground=dy<0&&disc>0;
  if(!p.ground){
    p.air=!airless&&dy<0&&disc>-.035?Math.exp(-(Math.sqrt(1-disc)-1)*6371/14):0;
    return;
  }
  const incidence=Math.sqrt(disc),range=-h*dy-incidence;
  const px=range*dx,py=h+range*dy,pz=range*dz;
  const gx=l.right[0]*px+l.up[0]*py+l.aft[0]*pz;
  const gy=l.right[1]*px+l.up[1]*py+l.aft[1]*pz;
  const gz=l.right[2]*px+l.up[2]*py+l.aft[2]*pz;
  p.u=.5+Math.atan2(-gz,gx)/(2*pi);
  p.v=.5-Math.asin(Math.max(-1,Math.min(1,gy)))/pi;
  const sun=Math.max(0,px*l.sun[0]+py*l.sun[1]+pz*l.sun[2]);
  p.light=airless?.13+.98*Math.sqrt(sun):.23+.83*Math.sqrt(sun);
  p.haze=airless?0:(1-incidence)**3*(.24+.32*sun);
}
const space=0xff0a0503;
function airColor(air:number){
  return (255<<24)|((10+210*air)<<16)|((5+115*air)<<8)|(3+56*air);
}
function textureColor(map:Raster,u:number,v:number,light:number,haze:number) {
  const x=u*(map.width-1),y=Math.max(0,Math.min(map.height-1.001,v*(map.height-1)));
  const ix=Math.floor(x),iy=Math.floor(y),fx=x-ix,fy=y-iy;
  const i=4*(iy*map.width+ix),j=i+4*map.width,d=map.data;
  const a=(1-fx)*(1-fy),b=fx*(1-fy),c=(1-fx)*fy,e=fx*fy,gain=(1-haze)*light;
  const r=Math.min(255,(a*d[i]+b*d[i+4]+c*d[j]+e*d[j+4])*gain+110*haze);
  const g=Math.min(255,(a*d[i+1]+b*d[i+5]+c*d[j+1]+e*d[j+5])*gain+168*haze);
  const blue=Math.min(255,(a*d[i+2]+b*d[i+6]+c*d[j+2]+e*d[j+6])*gain+222*haze);
  return (255<<24)|(blue<<16)|(g<<8)|r;
}
const {west,east,north,south,feather}=atlanticObservation;
const lonScale=360/(east-west),latScale=180/(north-south),blendWidth=feather/(east-west);
function surfaceColor(m:EarthMaps,u:number,v:number,light:number,haze:number) {
  u-=Math.floor(u);
  if(m.airlessLatitudeScale)return textureColor(m.world,u,.5+(v-.5)*m.airlessLatitudeScale,light,0);
  const x=(u-(west+180)/360)*lonScale,y=(v-(90-north)/180)*latScale;
  const edge=Math.min(x,1-x,y,1-y);
  if(m.observation&&edge>=blendWidth)return textureColor(m.observation,x,y,light,haze);
  let map=m.world;
  if(m.atlantic&&u>75/360&&u<140/360&&v>35/180&&v<.5){
    map=m.atlantic;u=(u*360-75)/65;v=(v*180-35)/55;
  }
  const base=textureColor(map,u,v,light,haze);
  if(!m.observation||edge<=0)return base;
  const observed=textureColor(m.observation,x,y,light,haze);
  const f=edge/blendWidth,t=f*f*(3-2*f);
  const r=(base&255)*(1-t)+(observed&255)*t, g=((base>>>8)&255)*(1-t)+((observed>>>8)&255)*t;
  const b=((base>>>16)&255)*(1-t)+((observed>>>16)&255)*t;
  return (255<<24)|(b<<16)|(g<<8)|r;
}
export function paintEarth(lens:EarthLens,maps:EarthMaps,image:ImageData) {
  const dst=new Uint32Array(image.data.buffer),w=lens.width;
  const airless=Boolean(maps.airlessLatitudeScale);
  let left=sample(),right=sample();const exact=sample(),stride=12;
  for(let y=0;y<lens.height;y++){
    ray(lens,0,y,left,airless);
    for(let x=0;x<w;x+=stride){
      const size=Math.min(stride,w-x),offset=y*w+x;
      ray(lens,x+size,y,right,airless);
      if(left.ground&&right.ground){
        let du=right.u-left.u;if(du>.5)du-=1;else if(du<-.5)du+=1;
        du/=size;const dv=(right.v-left.v)/size,dl=(right.light-left.light)/size,dh=(right.haze-left.haze)/size;
        for(let i=0;i<size;i++)dst[offset+i]=surfaceColor(maps,left.u+i*du,left.v+i*dv,left.light+i*dl,left.haze+i*dh);
      }else if(!left.ground&&!right.ground&&left.air<.001&&right.air<.001){
        dst.fill(space,offset,offset+size);
      }else{
        for(let i=0;i<size;i++){
          ray(lens,x+i,y,exact,airless);
          dst[offset+i]=exact.ground?surfaceColor(maps,exact.u,exact.v,exact.light,exact.haze):airColor(exact.air);
        }
      }
      const swap=left;left=right;right=swap;
    }
  }
}
