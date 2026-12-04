import type {OrbitalShot} from './orbital-camera.js';

const clamp=(value:number,min:number,max:number)=>Math.max(min,Math.min(max,value));
const baseLens=Math.tan(54*Math.PI/360);
// The offline exterior camera has an 80° vertical field, 2200×1600 gate and
// an off-axis optical centre. This overscan leaves room to pan around the rig.
const rigFocal=800/Math.tan(40*Math.PI/180), rigOrigin={x:700,y:640};

/** Fixed-mount optical playback for devices without WebGL. Each frame only
 * composites two decoded images. Illumination, shadows, UVs and the transparent
 * silhouette were ray traced from the same model the interactive 3D camera uses.
 */
export function createOrbitalFallback(host:HTMLElement,repaint:()=>void){
  const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d',{alpha:false});
  if(!ctx)throw new Error('Canvas 2D unavailable');
  canvas.style.cssText='display:block;width:100%;height:100%';host.appendChild(canvas);
  let alive=true, selected='', surface:HTMLImageElement|null=null, hardware:HTMLImageElement|null=null;
  let surfaceLoaded=false, hardwareLoaded=false;
  function release(img:HTMLImageElement|null){
    if(!img)return;
    img.onload=img.onerror=null;
    img.removeAttribute('src');
  }
  function select(shot:OrbitalShot,key:string){
    release(surface);release(hardware);selected=key;surfaceLoaded=false;hardwareLoaded=false;
    host.dataset.surface='loading';
    function load(file:string,principal:boolean){
      const img=new Image();img.decoding='async';
      function finish(success:boolean){
        if(!alive||selected!==key)return;
        if(principal)surfaceLoaded=success;
        else hardwareLoaded=success;
        if(!success)host.dataset.surface='unavailable';
        else if(surfaceLoaded&&hardwareLoaded)host.dataset.surface='ready';
        repaint();
      }
      img.onload=()=>finish(true);img.onerror=()=>finish(false);
      img.src='/expeditions/orbit/'+file+'.webp';return img;
    }
    surface=load(shot.site,true);hardware=load(key,false);
  }
  return {render(shot:OrbitalShot,elapsed:number){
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
    ctx.fillStyle='#020306';ctx.fillRect(0,0,w,h);
    if(surfaceLoaded&&surface){
      const cover=Math.max(w/surface.naturalWidth,h/surface.naturalHeight);
      const scale=cover*Math.max(1,1.09*zoom),sw=surface.naturalWidth*scale,sh=surface.naturalHeight*scale;
      // A local optical shot stays on its photographed region. Separate the
      // ground drift from the foreground so the fixed mount stays in register.
      const driftX=.10*w*Math.sin(elapsed*.018),driftY=.025*h*Math.sin(elapsed*.023);
      const x=clamp((w-sw)*.48+aimX*.68+driftX,w-sw,0);
      const y=clamp((h-sh)*.32+aimY*.68+driftY,h-sh,0);
      ctx.drawImage(surface,x,y,sw,sh);
    }
    if(hardware&&hardware.complete&&hardware.naturalWidth){
      const aspect=w/h,shiftX=Math.min(0,(aspect-1.6)*.82),shiftZ=Math.min(0,(aspect-1.3)*.65);
      const scaledFocal=focal*2.7/(2.7-shiftZ),scale=scaledFocal/rigFocal;
      const width=hardware.naturalWidth*scale,height=hardware.naturalHeight*scale;
      // Continue the bus out of the frame at the widest lens and pan limits.
      const left=Math.max(w-width,w*.5+aimX+shiftX*scaledFocal/2.7-rigOrigin.x*scale);
      const top=Math.max(h-height,h*.5+aimY-rigOrigin.y*scale);
      ctx.drawImage(hardware,left,top,width,height);
    }
  },dispose(){alive=false;release(surface);release(hardware);canvas.remove();}};
}
