import type {Matrix4} from 'three';
import type {SiteId} from '../model.js';
import type {EarthFrame} from '../earth-orbit.js';
import {earthCanvas,loadEarthMaps,paintEarth,type EarthLens,type EarthMaps} from './earth-ground.js';

export function createEarthGround(repaint:()=>void,surface:(ready:boolean)=>void,site:Exclude<SiteId,'phobos'>='earth') {
  let worker:Worker|undefined,alive=true,ready=false,busy=false,hasSurface=false,revision=0;
  let issued='',current:ImageBitmap|null=null;
  let localMaps:EarthMaps|undefined,local:OffscreenCanvas|HTMLCanvasElement|undefined,pixels:ImageData|undefined;
  const abort=new AbortController();
  // Rendering cost feedback lets slower devices preserve the camera motion
  // without keeping a processor core continuously occupied by terrain rays.
  let pixelBudget=300_000,nextTerrainAt=0,lastSentAt=0;
  function refresh(){ready=true;revision++;issued='';nextTerrainAt=0;repaint();}
  function startLocal(){
    if(!alive)return;
    worker?.terminate();worker=undefined;busy=false;ready=false;issued='';
    current?.close();current=null;
    pixelBudget=145_000;
    void loadEarthMaps(maps=>{if(alive){localMaps=maps;refresh();}},()=>{if(alive)surface(false);},site,abort.signal,true);
  }
  function didPaint(paintMs:number,playing:boolean,pixelCount:number) {
    if(!hasSurface){hasSurface=true;surface(true);}
    if(!playing)return;
    const duration=Math.max(1,paintMs);
    const interval=worker?1000/20:1000/15;
    nextTerrainAt=lastSentAt+Math.max(interval,duration*(worker?3.5:5));
    const maxPixels=worker?520_000:200_000,minPixels=worker?90_000:50_000;
    const target=Math.min(maxPixels,Math.max(minPixels,pixelCount*(worker?12:8)/duration));
    // Hysteresis keeps dimensions stable on neighboring frames. Avoid
    // continually reallocating the worker's canvas and ImageData by one pixel.
    if(target<pixelBudget*.64||target>pixelBudget*1.65)pixelBudget=Math.round(target/20_000)*20_000;
  }
  let sentMoving=false,sentPixels=0;
  try{
    if(typeof OffscreenCanvas==='undefined')throw Error();
    worker=new Worker(new URL('./earth-ground-worker.ts',import.meta.url),{type:'module'});
    worker.onmessage=({data})=>{
      if(!alive){data.bitmap?.close();return;}
      if(data.failed){startLocal();return;}
      if(data.ready){refresh();return;}
      current?.close();current=data.bitmap;busy=false;
      didPaint(data.paintMs??performance.now()-lastSentAt,sentMoving,sentPixels);repaint();
    };
    worker.onerror=startLocal;
    worker.postMessage({site});
  }catch{startLocal();}
  return {draw(ctx:CanvasRenderingContext2D,w:number,h:number,focal:number,frame:EarthFrame,basis:Matrix4,playing:boolean){
    if(ready&&!busy&&(!playing||performance.now()>=nextTerrainAt)){
      const budget=playing?pixelBudget:worker?1_500_000:500_000;
      const scale=Math.min(1,Math.sqrt(budget/(w*h)));
      const width=Math.max(1,Math.round(w*scale)),height=Math.max(1,Math.round(h*scale));
      const lens:EarthLens={width,height,focal:focal*height/h,radius:frame.height,basis:basis.toArray(),
        right:frame.right,up:frame.up,aft:frame.aft,sun:frame.sun};
      const key=[revision,width,height,lens.focal,frame.height,...frame.up,...frame.right,...lens.basis].join(',');
      if(key!==issued){
        issued=key;lastSentAt=performance.now();sentPixels=width*height;sentMoving=playing;
        if(worker){busy=true;worker.postMessage({id:revision,lens});}
        else if(localMaps){
          if(!local||local.width!==width||local.height!==height){
            local=earthCanvas(width,height);pixels=new ImageData(width,height);
          }
          paintEarth(lens,localMaps,pixels!);local.getContext('2d')!.putImageData(pixels!,0,0);
          didPaint(performance.now()-lastSentAt,playing,sentPixels);
        }
      }
    }
    const image=current??local;if(image)ctx.drawImage(image,0,0,w,h);
  },dispose(){alive=false;abort.abort();worker?.terminate();current?.close();local=undefined;localMaps=undefined;}};
}
