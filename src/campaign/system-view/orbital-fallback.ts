import type {SpanRig} from './rotor-span.js';
import {PerspectiveCamera,type Matrix4} from 'three';
import {createEarthGround} from './earth-ground-camera.js';
import type {EarthFrame} from '../earth-orbit.js';
import {createTransferCompositor} from './orbital-transfer-software.js';
import {configureTransferCamera,createOrbitalTransfer} from './orbital-transfer.js';
import type {OrbitalShot} from './orbital-camera.js';
import {createPhobosOptics,emptyPhobosBerth,phobosFraming,phobosView} from './phobos-optics.js';

const clamp=(value:number,min:number,max:number)=>Math.max(min,Math.min(max,value));
const baseLens=Math.tan(54*Math.PI/360);
// The offline exterior camera has an 80° vertical field, 2200×1600 gate and
// an off-axis optical centre. This overscan leaves room to pan around the rig.
const rigFocal=800/Math.tan(40*Math.PI/180), rigOrigin={x:700,y:640};

/** Software optics share the ground projection and mount attitude of the GPU camera. */
export function createOrbitalFallback(host:HTMLElement,repaint:()=>void,cpuAdapter=false){
  // When the GL adapter itself is software, keep the compositor CPU-backed
  // instead of uploading each worker bitmap through a second software GPU.
  const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d',{alpha:false,willReadFrequently:cpuAdapter});
  if(!ctx)throw new Error('Canvas 2D unavailable');
  canvas.style.cssText='display:block;width:100%;height:100%';host.appendChild(canvas);
  const lens=new PerspectiveCamera(54,1,.045,180);
  let transfer:ReturnType<typeof createOrbitalTransfer>|undefined;
  let compositor:ReturnType<typeof createTransferCompositor>|undefined;
  let alive=true, selected='', hardware:HTMLImageElement|null=null;
  let earth:ReturnType<typeof createEarthGround>|undefined;
  let phobos:ReturnType<typeof createPhobosOptics>|undefined;
  let surfaceLoaded=false, hardwareLoaded=false;
  let earthshine:HTMLCanvasElement|null=null;
  function release(img:HTMLImageElement|null){
    if(!img)return;
    img.onload=img.onerror=null;
    img.removeAttribute('src');
  }
  function select(shot:OrbitalShot,key:string){
    earth?.dispose();earth=undefined;phobos?.dispose();phobos=undefined;release(hardware);hardware=null;
    selected=key;surfaceLoaded=false;hardwareLoaded=false;earthshine=null;
    host.dataset.surface='loading';
    function finish(isSurface:boolean,success:boolean){
      if(!alive||selected!==key)return;
      if(isSurface)surfaceLoaded=success;else hardwareLoaded=success;
      if(!success)host.dataset.surface='unavailable';
      else if(surfaceLoaded&&hardwareLoaded)host.dataset.surface='ready';
      repaint();
    }
    if(shot.site==='phobos')phobos=createPhobosOptics(ready=>finish(true,ready));
    else earth=createEarthGround(repaint,ready=>finish(true,ready),shot.site);
    if(shot.site==='phobos'&&shot.commissioned){hardwareLoaded=true;return;}
    const img=new Image();hardware=img;img.decoding='async';
    img.onload=()=>{
      if(!alive||selected!==key)return;
      if(shot.commissioned){
        const shade=document.createElement('canvas'),scale=Math.min(1,1440/img.naturalWidth);
        shade.width=Math.round(img.naturalWidth*scale);shade.height=Math.round(img.naturalHeight*scale);
        const light=shade.getContext('2d');
        if(light){
          light.drawImage(img,0,0,shade.width,shade.height);
          light.globalCompositeOperation='source-atop';
          light.fillStyle='rgba(8,19,32,.58)';light.fillRect(0,0,shade.width,shade.height);
          earthshine=shade;
        }
      }
      finish(false,true);
    };
    img.onerror=()=>finish(false,false);img.src='/expeditions/orbit/'+key+'.webp?v=2';
  }
  return {render(shot:OrbitalShot,elapsed:number,rotorBank=0,earthFrame?:EarthFrame,basis?:Matrix4,span?:SpanRig){
    if(!alive||!host.clientWidth||!host.clientHeight)return;
    const key=shot.site+'-'+(shot.commissioned?'guide':'survey');
    if(key!==selected)select(shot,key);
    // Native desktop detail and up to 2× on phones. Bound supersampling to 1.6 megapixels.
    const cssW=host.clientWidth,cssH=host.clientHeight;
    const ratio=Math.min(window.devicePixelRatio||1,2,Math.sqrt(1_600_000/(cssW*cssH)));
    const w=Math.round(cssW*ratio),h=Math.round(cssH*ratio);
    if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}
    const zoom=clamp(shot.zoom,.72,2.15),yaw=clamp(shot.yaw,-.55,.55),pitch=clamp(shot.pitch,-.32,.32);
    const focal=h*zoom/(2*baseLens),aimX=focal*Math.tan(yaw),aimY=focal*Math.tan(pitch);
    ctx.fillStyle=shot.site==='phobos'?'#000':'#020306';ctx.fillRect(0,0,w,h);
    if(earth&&earthFrame&&basis){
      earth.draw(ctx,w,h,span?h/(2*Math.tan(span.view.fov*Math.PI/360)):focal,earthFrame,basis,shot.playing);
    }else if(phobos){
      const mode=phobosView(shot);
      const frame=phobosFraming(w,h,zoom,yaw,pitch,mode);
      for(const layer of phobos.layers(frame,mode,elapsed)){
        ctx.save();ctx.globalAlpha=layer.opacity??1;ctx.translate(layer.x,layer.y);ctx.rotate(layer.angle);
        ctx.drawImage(layer.image,-layer.width/2,-layer.height/2,layer.width,layer.height);
        ctx.restore();
      }
    }
    const near=shot.transfer??emptyPhobosBerth(shot);
    if(span){
      compositor??=createTransferCompositor();
      compositor.draw(ctx,span.group,span.view,w,h,shot.playing);
    }else if(near){
      transfer??=createOrbitalTransfer();
      compositor??=createTransferCompositor();
      transfer.update(near,!!shot.transfer);configureTransferCamera(lens,{...shot,transfer:near},w/h);
      compositor.draw(ctx,transfer.group,lens,w,h,shot.playing);
    }else if(hardware&&hardware.complete&&hardware.naturalWidth){
      const aspect=w/h,shiftX=Math.min(0,(aspect-1.6)*.82),shiftZ=Math.min(0,(aspect-1.3)*.65);
      const scaledFocal=focal*2.7/(2.7-shiftZ),scale=scaledFocal/rigFocal;
      const width=hardware.naturalWidth*scale,height=hardware.naturalHeight*scale;
      // Continue the bus out of the frame at the widest lens and pan limits.
      const left=Math.max(w-width,w*.5+aimX+shiftX*scaledFocal/2.7-rigOrigin.x*scale);
      const top=Math.max(h-height,h*.5+aimY-rigOrigin.y*scale);
      if(earthshine){
        const shade=.5*(1-Math.cos(rotorBank));
        if(shade>.005){ctx.drawImage(earthshine,left,top,width,height);ctx.globalAlpha=1-shade;}
      }
      ctx.drawImage(hardware,left,top,width,height);ctx.globalAlpha=1;
    }
  },dispose(){alive=false;earth?.dispose();phobos?.dispose();transfer?.dispose();compositor?.dispose();release(hardware);earthshine=null;canvas.remove();}};
}
