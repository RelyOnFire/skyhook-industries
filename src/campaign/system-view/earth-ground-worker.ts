import {loadEarthMaps,paintEarth,type EarthLens,type EarthMaps,type GroundSite} from './earth-ground.js';

let maps:EarthMaps|undefined,canvas:OffscreenCanvas|undefined,image:ImageData|undefined;
type Request={site:GroundSite}|{lens:EarthLens;id:number};
self.onmessage=({data}:{data:Request})=>{
  if('site' in data){
    void loadEarthMaps(next=>{maps=next;self.postMessage({ready:true});},()=>self.postMessage({failed:true}),data.site);
    return;
  }
  if(!maps)return;
  const {lens,id}=data,started=performance.now();
  if(!canvas||canvas.width!==lens.width||canvas.height!==lens.height){
    canvas=new OffscreenCanvas(lens.width,lens.height);image=new ImageData(lens.width,lens.height);
  }
  paintEarth(lens,maps,image!);canvas.getContext('2d')!.putImageData(image!,0,0);
  const bitmap=canvas.transferToImageBitmap();
  self.postMessage({id,bitmap,paintMs:performance.now()-started},{transfer:[bitmap]});
};
