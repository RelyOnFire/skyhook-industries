import {MARS,RATE} from '../../simulation/phobos.js';

export const MARSWARD_GATE_HEIGHT=486;
const mapWidth=8192, mask=mapWidth-1;
const marsSpin=2*Math.PI/(24*3600+37*60+22.66);
// Looking south from the equator, over the Valles Marineris longitude band.
const initialColumn=Math.round((180-68)/360*mapWidth);
const columnsPerSecond=24*(RATE-marsSpin)*mapWidth/(2*Math.PI);

function surface(width:number,height:number){
  const c=document.createElement('canvas');
  c.width=width;c.height=height;
  return c;
}
function pixels(image:HTMLImageElement){
  const c=surface(image.naturalWidth,image.naturalHeight);
  const g=c.getContext('2d',{willReadFrequently:true})!;
  g.drawImage(image,0,0);
  const result=g.getImageData(0,0,c.width,c.height);
  c.width=c.height=1;
  return result;
}

/** Cache the inverse camera projection. Motion is a longitude offset into an
 * equatorial texture. No fresh ray casts, allocations or readbacks on a frame. */
export function createMarswardGround(changed:(ready:boolean)=>void){
  const lookup=new Image(),terrain=new Image();
  let active=true,loaded=0,prepared=false;
  const samples:{image:HTMLCanvasElement;column:number;revision:number}[]=[];
  let draw:((image:HTMLCanvasElement,column:number)=>void)|undefined;
  function prepare(){
    prepared=true;
    try{
      const rays=pixels(lookup),map=pixels(terrain);
      const atlas=new Uint32Array(map.data.buffer);
      const width=rays.width,height=rays.height,count=width*height;
      const addresses=new Int32Array(count);
      const overlay=surface(width,height),og=overlay.getContext('2d')!;
      const mist=og.createImageData(width,height);
      const eye=1+MARS.cutoff/MARS.radius;
      const cosLon=Float64Array.from({length:mapWidth},(_,i)=>Math.cos(i/mapWidth*Math.PI*2));
      const cosLat=Float64Array.from({length:terrain.naturalHeight},(_,i)=>Math.cos(i/mapWidth*Math.PI*2));
      for(let i=0;i<count;i++){
        const j=i*4,val=rays.data[j]*65536+rays.data[j+1]*256+rays.data[j+2];
        const sky=val>=0x800000;
        addresses[i]=sky?-1:val;
        mist.data[j]=194;mist.data[j+1]=133;mist.data[j+2]=98;
        if(sky)mist.data[j+3]=val&255;
        else{
          const cosine=cosLon[val&mask]*cosLat[val>>>13];
          const incidence=(eye*cosine-1)/Math.sqrt(1+eye*eye-2*eye*cosine);
          mist.data[j+3]=Math.round(211*Math.max(0,1-incidence)**4);
        }
      }
      og.putImageData(mist,0,0);
      for(let i=0;i<2;i++)samples.push({image:surface(width,height),column:-1,revision:0});
      const frame=og.createImageData(width,height);
      const rgba=new Uint32Array(frame.data.buffer);
      rgba.fill(0xff030100);
      draw=(image,column)=>{
        for(let i=0;i<count;i++){
          const address=addresses[i];
          if(address>=0)rgba[i]=atlas[(address&~mask)|((address+column)&mask)];
        }
        const g=image.getContext('2d',{alpha:false})!;
        g.putImageData(frame,0,0);g.drawImage(overlay,0,0);
      };
    }catch{changed(false);}
  }
  for(const image of [lookup,terrain]){
    image.decoding='async';
    image.onload=()=>{if(active&&++loaded===2)changed(true);};
    image.onerror=()=>{if(active)changed(false);};
  }
  lookup.src='/expeditions/orbit/marsward-optics.png';
  terrain.src='/expeditions/orbit/mars-equatorial.webp';
  return {frame(seconds:number){
    if(active&&loaded===2&&!prepared)prepare();
    if(!draw)return [];
    const position=initialColumn+seconds*columnsPerSecond;
    const floor=Math.floor(position);
    return [0,1].map(offset=>{
      const column=(floor+offset)&mask,sample=samples[column&1];
      if(column!==sample.column){draw!(sample.image,column);sample.column=column;sample.revision++;}
      return {...sample,opacity:offset?position-floor:1};
    });
  },dispose(){
    active=false;
    for(const image of [lookup,terrain]){image.onload=image.onerror=null;image.removeAttribute('src');}
    draw=undefined;
    for(const sample of samples)sample.image.width=sample.image.height=1;
  }};
}
