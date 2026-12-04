import {loadEarthMaps,paintEarth,type EarthLens,type EarthMaps} from './earth-ground.js';

let maps:EarthMaps|undefined,canvas:OffscreenCanvas|undefined,image:ImageData|undefined;
void loadEarthMaps(next=>{maps=next;self.postMessage({ready:true});},()=>self.postMessage({failed:true}));
self.onmessage=({data}:{data:{lens:EarthLens;id:number}})=>{
  if(!maps)return;
  const {lens,id}=data;
  if(!canvas||canvas.width!==lens.width||canvas.height!==lens.height){
    canvas=new OffscreenCanvas(lens.width,lens.height);image=new ImageData(lens.width,lens.height);
  }
  paintEarth(lens,maps,image!);canvas.getContext('2d')!.putImageData(image!,0,0);
  const bitmap=canvas.transferToImageBitmap();
  self.postMessage({id,bitmap},{transfer:[bitmap]});
};
