import {Texture} from 'three';

// Three's ordinary image loader keeps pending downloads alive when a camera
// mount is discarded. Give each texture ownership of its download and decode.
export function createCameraTextureLoader(){
  return {load(url:string,onLoad:(map:Texture)=>void,_progress:undefined,onError:()=>void){
    const map=new Texture(),controller=new AbortController(),image=new Image();
    let objectURL='';
    function releaseURL(){
      if(objectURL){URL.revokeObjectURL(objectURL);objectURL='';}
    }
    function dispose(){
      controller.abort();
      image.onload=image.onerror=null;image.removeAttribute('src');releaseURL();
      map.image=null;map.removeEventListener('dispose',dispose);
    }
    map.addEventListener('dispose',dispose);
    image.decoding='async';
    image.onload=()=>{
      if(controller.signal.aborted)return;
      releaseURL();map.image=image;map.needsUpdate=true;onLoad(map);
    };
    image.onerror=()=>{releaseURL();if(!controller.signal.aborted)onError();};
    void fetch(url,{signal:controller.signal})
      .then(response=>{if(!response.ok)throw Error(String(response.status));return response.blob();})
      .then(blob=>{if(!controller.signal.aborted){objectURL=URL.createObjectURL(blob);image.src=objectURL;}})
      .catch(()=>{if(!controller.signal.aborted)onError();});
    return map;
  }};
}
