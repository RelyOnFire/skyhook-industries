import type {Matrix4} from 'three';
import type {EarthFrame} from '../earth-orbit.js';
import {earthCanvas,loadEarthMaps,paintEarth,type EarthLens,type EarthMaps} from './earth-ground.js';

export function createEarthGround(repaint:()=>void,surface:(ready:boolean)=>void) {
  let worker:Worker|undefined,alive=true,ready=false,busy=false,revision=0;
  let issued='',latest:{key:string;lens:EarthLens}|undefined,current:ImageBitmap|null=null;
  let localMaps:EarthMaps|undefined,local:OffscreenCanvas|HTMLCanvasElement|undefined,pixels:ImageData|undefined;
  function refresh(){ready=true;revision++;issued='';repaint();}
  function startLocal(){
    worker?.terminate();worker=undefined;busy=false;ready=false;issued='';
    current?.close();current=null;
    void loadEarthMaps(maps=>{if(alive){localMaps=maps;refresh();}},()=>{if(alive)surface(false);});
  }
  function submit(){
    if(!ready||busy||!latest||issued===latest.key)return;
    issued=latest.key;
    if(worker){busy=true;worker.postMessage({id:revision,lens:latest.lens});}
    else if(localMaps){
      const {lens}=latest;
      if(!local||local.width!==lens.width||local.height!==lens.height){
        local=earthCanvas(lens.width,lens.height);pixels=new ImageData(lens.width,lens.height);
      }
      paintEarth(lens,localMaps,pixels!);local.getContext('2d')!.putImageData(pixels!,0,0);surface(true);
    }
  }
  try{
    if(typeof OffscreenCanvas==='undefined')throw Error();
    worker=new Worker(new URL('./earth-ground-worker.ts',import.meta.url),{type:'module'});
    worker.onmessage=({data})=>{
      if(!alive){data.bitmap?.close();return;}
      if(data.failed){startLocal();return;}
      if(data.ready){refresh();return;}
      current?.close();current=data.bitmap;busy=false;surface(true);repaint();
    };
    worker.onerror=startLocal;
  }catch{startLocal();}
  return {draw(ctx:CanvasRenderingContext2D,w:number,h:number,focal:number,frame:EarthFrame,basis:Matrix4,playing:boolean){
    // Full-resolution fixed hardware overlays the asynchronously sampled globe.
    // Zooming or pausing requests a fresh still at the larger pixel budget.
    const scale=Math.min(1,Math.sqrt((playing?680_000:1_850_000)/(w*h)));
    const width=Math.max(1,Math.round(w*scale)),height=Math.max(1,Math.round(h*scale));
    const lens:EarthLens={width,height,focal:focal*height/h,radius:frame.height,basis:basis.toArray(),
      right:frame.right,up:frame.up,aft:frame.aft,sun:frame.sun};
    const key=[revision,width,height,lens.focal,frame.height,...frame.up,...frame.right,...lens.basis].join(',');
    latest={key,lens};submit();
    const image=current??local;if(image)ctx.drawImage(image,0,0,w,h);
  },dispose(){alive=false;worker?.terminate();current?.close();local=undefined;localMaps=undefined;}};
}
