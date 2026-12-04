import {PerspectiveCamera,type Matrix4} from 'three';
import {createEarthGround} from './earth-ground-camera.js';
import type {EarthFrame} from '../earth-orbit.js';
import {createTransferCompositor} from './orbital-transfer-software.js';
import {configureTransferCamera,createOrbitalTransfer} from './orbital-transfer.js';
import type {OrbitalShot} from './orbital-camera.js';
import {drawSwingPanorama} from './orbital-panorama.js';
import {createPhobosOptics,phobosFraming,phobosView} from './phobos-optics.js';

const clamp=(value:number,min:number,max:number)=>Math.max(min,Math.min(max,value));
const baseLens=Math.tan(54*Math.PI/360);
// The offline exterior camera has an 80° vertical field, 2200×1600 gate and
// an off-axis optical centre. This overscan leaves room to pan around the rig.
const rigFocal=800/Math.tan(40*Math.PI/180), rigOrigin={x:700,y:640};

/** Canvas2D exterior camera. A cylindrical terrain projection covers the full
 * turn; the fixed maintenance bus was ray traced from the live 3D mesh. */
export function createOrbitalFallback(host:HTMLElement,repaint:()=>void){
  const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d',{alpha:false});
  if(!ctx)throw new Error('Canvas 2D unavailable');
  canvas.style.cssText='display:block;width:100%;height:100%';host.appendChild(canvas);
  const lens=new PerspectiveCamera(54,1,.045,180);
  let transfer:ReturnType<typeof createOrbitalTransfer>|undefined;
  let compositor:ReturnType<typeof createTransferCompositor>|undefined;
  let alive=true, selected='', surface:HTMLImageElement|null=null, hardware:HTMLImageElement|null=null;
  let earth:ReturnType<typeof createEarthGround>|undefined;
  let phobos:ReturnType<typeof createPhobosOptics>|undefined;
  let surfaceLoaded=false, hardwareLoaded=false, panorama=false;
  let photoImage:HTMLImageElement|null=null,photograph:HTMLCanvasElement|null=null,earthshine:HTMLCanvasElement|null=null;
  function release(img:HTMLImageElement|null){
    if(!img)return;
    img.onload=img.onerror=null;
    img.removeAttribute('src');
  }
  function select(shot:OrbitalShot,key:string){
    earth?.dispose();earth=undefined;phobos?.dispose();phobos=undefined;release(surface);release(hardware);release(photoImage);photoImage=null;photograph=null;selected=key;surfaceLoaded=false;hardwareLoaded=false;
    earthshine=null;panorama=shot.commissioned&&shot.site!=='phobos';
    host.dataset.surface='loading';
    function load(file:string,principal:boolean){
      function finish(success:boolean){
        if(!alive||selected!==key)return;
        if(principal&&surfaceLoaded&&success)return;
        if(principal)surfaceLoaded=success;
        else hardwareLoaded=success;
        if(!success)host.dataset.surface='unavailable';
        else if(surfaceLoaded&&hardwareLoaded)host.dataset.surface='ready';
        repaint();
      }
      if(principal&&shot.site==='earth'){
        earth=createEarthGround(repaint,finish);return null;
      }
      if(principal&&shot.site==='phobos'){
        phobos=createPhobosOptics(finish);return null;
      }
      const img=new Image();img.decoding='async';
      img.onload=()=>{
        if(!alive||selected!==key)return;
        if(!principal&&panorama){
          // A low-fill-light version of this same opaque bus supplies the
          // body-reflected contribution when the rotor turns away from the Sun.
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
        finish(true);
      };img.onerror=()=>finish(false);
      if(principal&&panorama){
        img.onerror=()=>{
          if(!alive||selected!==key)return;
          panorama=false;img.onerror=()=>finish(false);img.src='/expeditions/orbit/'+file+'.webp';
        };
        img.src='/expeditions/orbit/'+file+'-swing.webp';
      }else img.src='/expeditions/orbit/'+file+'.webp';
      return img;
    }
    if(panorama&&shot.site==='moon'){
      const image=new Image();photoImage=image;image.decoding='async';
      image.onload=()=>{
        if(!alive||selected!==key)return;
        const plate=document.createElement('canvas'),scale=Math.min(1,Math.max(1200,host.clientWidth*1.6)/image.naturalWidth);
        plate.width=Math.round(image.naturalWidth*scale);plate.height=Math.round(image.naturalHeight*scale);
        const optics=plate.getContext('2d');
        if(!optics)return;
        optics.drawImage(image,0,0,plate.width,plate.height);
        optics.globalCompositeOperation='destination-in';
        // Feather the four film edges before projecting this local photograph.
        for(const [x,y] of [[plate.width,0],[0,plate.height]]){
          const gate=optics.createLinearGradient(0,0,x,y);
          gate.addColorStop(0,'transparent');gate.addColorStop(.21,'black');
          gate.addColorStop(.79,'black');gate.addColorStop(1,'transparent');
          optics.fillStyle=gate;optics.fillRect(0,0,plate.width,plate.height);
        }
        photograph=plate;release(photoImage);photoImage=null;repaint();
      };
      image.src='/expeditions/orbit/'+shot.site+'.webp';
    }
    surface=load(shot.site,true);
    if(shot.site==='phobos'&&shot.commissioned){hardware=null;hardwareLoaded=true;}
    else hardware=load(key,false);
  }
  return {render(shot:OrbitalShot,elapsed:number,rotorBank=0,earthFrame?:EarthFrame,basis?:Matrix4){
    if(!alive||!host.clientWidth||!host.clientHeight)return;
    const key=shot.site+'-'+(shot.commissioned?'guide':'survey');
    if(key!==selected)select(shot,key);
    // Native desktop detail and up to 2× on phones. Bound supersampling to four megapixels.
    const cssW=host.clientWidth,cssH=host.clientHeight;
    const ratio=Math.max(1,Math.min(window.devicePixelRatio||1,2,Math.sqrt(4_000_000/(cssW*cssH))));
    const w=Math.round(cssW*ratio),h=Math.round(cssH*ratio);
    if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}
    const zoom=clamp(shot.zoom,.72,2.15),yaw=clamp(shot.yaw,-.55,.55),pitch=clamp(shot.pitch,-.32,.32);
    const focal=h*zoom/(2*baseLens),aimX=focal*Math.tan(yaw),aimY=focal*Math.tan(pitch);
    ctx.fillStyle=shot.site==='phobos'?'#000':'#020306';ctx.fillRect(0,0,w,h);
    if(earth&&earthFrame&&basis){
      earth.draw(ctx,w,h,focal,earthFrame,basis,shot.playing);
    }else if(phobos){
      const mode=phobosView(shot);
      const frame=phobosFraming(w,h,zoom,yaw,pitch,mode);
      for(const layer of phobos.layers(frame,mode)){
        ctx.save();ctx.translate(layer.x,layer.y);ctx.rotate(layer.angle);
        ctx.drawImage(layer.image,-layer.width/2,-layer.height/2,layer.width,layer.height);
        ctx.restore();
      }
    }else if(surfaceLoaded&&surface&&panorama){
      drawSwingPanorama(ctx,surface,w,h,focal,aimX,aimY,rotorBank,photograph);
    }else if(surfaceLoaded&&surface){
      const cover=Math.max(w/surface.naturalWidth,h/surface.naturalHeight);
      const scale=cover*Math.max(1,1.09*zoom),sw=surface.naturalWidth*scale,sh=surface.naturalHeight*scale;
      const driftX=.10*w*Math.sin(elapsed*.018),driftY=.025*h*Math.sin(elapsed*.023);
      const x=clamp((w-sw)*.48+aimX*.68+driftX,w-sw,0);
      const y=clamp((h-sh)*.32+aimY*.68+driftY,h-sh,0);
      ctx.drawImage(surface,x,y,sw,sh);
    }
    if(shot.transfer){
      transfer??=createOrbitalTransfer();
      compositor??=createTransferCompositor();
      transfer.update(shot.transfer);configureTransferCamera(lens,shot,w/h);
      compositor.draw(ctx,transfer.group,lens,w,h);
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
  },dispose(){alive=false;earth?.dispose();phobos?.dispose();transfer?.dispose();compositor?.dispose();release(surface);release(hardware);release(photoImage);photograph=null;canvas.remove();}};
}
