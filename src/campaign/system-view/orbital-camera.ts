import * as T from 'three';
import type {SiteId} from '../model.js';
import {earthTipFrame, launchCameraDesign, type EarthFrame, type CameraDesign} from '../earth-orbit.js';
import {createEarthTrack} from './earth-track.js';
import {createEarthOptics} from './earth-optics.js';
import {earthExample} from './earth-example.js';
import {boresightElevation,createRotorBank,DEFAULT_ROTOR_TIME_SCALE,opticalFrames} from './rotor-bank.js';
import {configureTransferCamera,createOrbitalTransfer} from './orbital-transfer.js';
import type {TransferView} from './orbital-transfer-pose.js';
import {phobosView} from './phobos-optics.js';
import {createOrbitalSurface} from './orbital-camera-surface.js';
import {createOrbitalHardware} from './orbital-hardware.js';
import {createOrbitalFallback} from './orbital-fallback.js';

export type OrbitalShot={
  site:SiteId;commissioned:boolean;day:number;playing:boolean;rate:number;
  yaw:number;pitch:number;zoom:number;rotorTimeScale?:number;rotorDesign?:CameraDesign;example?:'handling'|'exterior';transfer?:TransferView|null;
};
type Feed={
  render(shot:OrbitalShot,elapsed:number,rotorBank:number,earth?:EarthFrame,basis?:T.Matrix4):void;
  dispose():void;
};

// The dark upper hemisphere, bright planetary bounce and narrow sunlight reflection
// give bare machined surfaces different reflections from painted and insulated parts.
function orbitalReflections(renderer:T.WebGLRenderer){
  const w=128,h=64,pixels=new Float32Array(w*h*4);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const latitude=(y/h-.5)*Math.PI,longitude=(x/w-.5)*Math.PI*2;
    const dy=Math.sin(latitude),dx=Math.cos(latitude)*Math.cos(longitude),dz=Math.cos(latitude)*Math.sin(longitude);
    const bounce=.55*Math.max(0,-dy+.13);
    const softbox=.22*Math.max(0,dx*.38-dy*.31+dz*.86)**10;
    const key=3.4*Math.max(0,-dx*.67+dy*.65+dz*.36)**60;
    const i=4*(y*w+x);
    pixels[i]=.035+bounce*.68+softbox+key;
    pixels[i+1]=.04+bounce*.82+softbox+key*.94;
    pixels[i+2]=.048+bounce+softbox+key*.80;
    pixels[i+3]=1;
  }
  const sky=new T.DataTexture(pixels,w,h,T.RGBAFormat,T.FloatType);
  sky.mapping=T.EquirectangularReflectionMapping;sky.needsUpdate=true;
  const pmrem=new T.PMREMGenerator(renderer);
  try{return pmrem.fromEquirectangular(sky);}finally{sky.dispose();pmrem.dispose();}
}

function webglFeed(host:HTMLElement,invalidate:()=>void,lost:()=>void):Feed|null{
  const canvas=document.createElement('canvas');
  const context=canvas.getContext('webgl2',{alpha:false,antialias:true,powerPreference:'high-performance'});
  if(!context)return null;
  // Some devices provide WebGL through a CPU rasterizer. Drawing a full HD
  // planetary shader there stalls presentation even when rAF keeps firing.
  const device=context.getExtension('WEBGL_debug_renderer_info');
  if(device&&/swiftshader|llvmpipe|softpipe|software rasterizer|basic render driver/i.test(String(context.getParameter(device.UNMASKED_RENDERER_WEBGL)))){
    context.getExtension('WEBGL_lose_context')?.loseContext();return null;
  }
  let renderer:T.WebGLRenderer;
  try{renderer=new T.WebGLRenderer({canvas,context,alpha:false,antialias:true});}
  catch{context.getExtension('WEBGL_lose_context')?.loseContext();return null;}
  canvas.style.cssText='display:block;width:100%;height:100%';
  renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=1.02;
  renderer.autoClear=false;
  renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate=false;
  const scene=new T.Scene(),view=new T.PerspectiveCamera(54,1,.045,180);
  const surface=createOrbitalSurface(renderer,host,invalidate);
  let environment:T.WebGLRenderTarget|null=null;
  try{environment=orbitalReflections(renderer);}catch{/* Direct sunlight and earthshine remain available. */}
  scene.environment=environment?.texture??null;scene.environmentIntensity=.88;
  const hemi=new T.HemisphereLight('#e5edf5','#a2c6e4',.66);
  const sun=new T.DirectionalLight('#fff0da',3.65);
  sun.target.position.set(.66,-.42,-3.3);
  const sunlightOffset=new T.Vector3(-4.4,4,2.4),sunInMount=new T.Vector3(),spinAxis=new T.Vector3(1,0,0);
  let lastShadowAngle=NaN;
  sun.position.copy(sun.target.position).add(sunlightOffset);
  sun.castShadow=true;sun.shadow.mapSize.set(1024,1024);
  Object.assign(sun.shadow.camera,{left:-3.2,right:3.2,top:3.2,bottom:-3.2,near:.1,far:16});
  sun.shadow.normalBias=.002;sun.shadow.bias=-.00015;
  const transferCamera=new T.PerspectiveCamera(54,1,.045,180);
  let transfer:ReturnType<typeof createOrbitalTransfer>|undefined;
  const stage=new T.Group();
  scene.add(stage,sun,sun.target,hemi);
  host.appendChild(canvas);
  let hardware:ReturnType<typeof createOrbitalHardware>|null=null;
  let previousSite:SiteId|undefined,previousCommissioned=false,width=0,height=0,previousAspect=0,previousZoom=0;
  let disposed=false;
  function onLoss(e:Event){e.preventDefault();if(!disposed)lost();}
  canvas.addEventListener('webglcontextlost',onLoss);
  return {render(shot,seconds,rotorBank,earth,basis){
    const w=host.clientWidth,h=host.clientHeight;if(!w||!h)return;
    const ratio=Math.min(2,window.devicePixelRatio||1,Math.sqrt(4_000_000/(w*h)));
    const pw=Math.round(w*ratio),ph=Math.round(h*ratio);
    if(width!==pw||height!==ph){
      renderer.setSize(pw,ph,false);width=pw;height=ph;
    }
    const aspect=w/h,zoom=T.MathUtils.clamp(shot.zoom,.72,2.15);
    if(aspect!==previousAspect||zoom!==previousZoom){
      view.aspect=aspect;
      view.fov=T.MathUtils.radToDeg(2*Math.atan(Math.tan(T.MathUtils.degToRad(54)*.5)/zoom));
      view.updateProjectionMatrix();previousAspect=aspect;previousZoom=zoom;
      // Retain the mounting plate in the side of a portrait frame.
      stage.position.x=Math.min(0,(aspect-1.6)*.82);
      stage.position.z=Math.min(0,(aspect-1.3)*.65);
      renderer.shadowMap.needsUpdate=true;
    }
    if(previousSite!==shot.site||previousCommissioned!==shot.commissioned){
      if(hardware){stage.remove(hardware.group);hardware.dispose();hardware=null;}
      if(shot.site!=='phobos'||!shot.commissioned){
        hardware=createOrbitalHardware(shot.site,shot.commissioned);stage.add(hardware.group);
      }
      previousSite=shot.site;previousCommissioned=shot.commissioned;
      renderer.shadowMap.needsUpdate=true;
    }
    view.rotation.set(T.MathUtils.clamp(shot.pitch,-.32,.32),T.MathUtils.clamp(shot.yaw,-.55,.55),0,'YXZ');
    view.updateMatrixWorld();
    renderer.clear();
    const phobosMode=shot.site==='phobos'?phobosView(shot):undefined;
    surface.draw(shot.site,view,seconds,rotorBank,phobosMode,earth,basis);
    renderer.clearDepth();
    const showBus=!shot.transfer&&phobosMode!=='anchor';
    if(stage.visible!==showBus){
      // Recenter only the light's shadow volume. Preserve the solar direction
      // when the video switches between the service bus and the tether tip.
      if(showBus)sun.target.position.set(.66,-.42,-3.3);else sun.target.position.set(0,.2,0);
    }
    // The solar direction is inertially fixed as the exterior mount turns.
    // The transfer close-up has its own inspection light on the grapple.
    const lightAngle=showBus?rotorBank:0;
    sunInMount.copy(sunlightOffset).applyAxisAngle(spinAxis,lightAngle);
    sun.position.copy(sun.target.position).add(sunInMount);
    if(!Number.isFinite(lastShadowAngle)||Math.abs(lightAngle-lastShadowAngle)>.012){
      lastShadowAngle=lightAngle;renderer.shadowMap.needsUpdate=true;
    }
    stage.visible=showBus;
    if(shot.transfer){
      if(!transfer){transfer=createOrbitalTransfer();scene.add(transfer.group);}
      transfer.group.visible=true;transfer.update(shot.transfer);
      configureTransferCamera(transferCamera,shot,aspect);
      renderer.shadowMap.needsUpdate=true;
    }else if(transfer?.group.visible){
      transfer.group.visible=false;renderer.shadowMap.needsUpdate=true;
    }
    renderer.render(scene,shot.transfer?transferCamera:view);
  },dispose(){
    disposed=true;canvas.removeEventListener('webglcontextlost',onLoss);
    transfer?.dispose();hardware?.dispose();environment?.dispose();sun.shadow.dispose();surface.dispose();
    renderer.dispose();if(!context.isContextLost())renderer.forceContextLoss();canvas.remove();
  }};
}

// Orbital camera seconds are real viewing seconds. Advancing a 30-day logistics
// tick must never spin a planetary horizon through a month's worth of rotations.
export function createOrbitalCamera(host:HTMLElement,read:()=>OrbitalShot,onExamplePhase?:(label:string)=>void){
  let active=true,visible=true,pending=0,previous:number|null=null,feed:Feed;
  let site:SiteId|undefined, example:OrbitalShot['example'];
  let seconds=0,orbitSeconds=0,examplePhase='';
  const optics=createEarthOptics();
  const bank=createRotorBank();
  const attitude=document.createElement('span');
  attitude.className='orbital-attitude';attitude.hidden=true;
  attitude.title='Camera telemetry';
  host.appendChild(attitude);
  let lastReadout=-Infinity,lastAttitude='';
  let track:ReturnType<typeof createEarthTrack>|undefined;
  function updateAttitude(shot:OrbitalShot,angle:number,now:number,changedMount:boolean,earth?:EarthFrame,basis?:T.Matrix4){
    const show=shot.commissioned&&shot.site!=='phobos'&&(!shot.transfer||!!earth);
    if(!show||shot.site==='phobos'){attitude.hidden=true;return;}
    if(!attitude.hidden&&!changedMount&&shot.playing&&now-lastReadout<160)return;
    const elevation=(basis?Math.asin(Math.max(-1,Math.min(1,-basis.elements[9]))):boresightElevation(shot.site,angle,shot.yaw,shot.pitch))*180/Math.PI;
    const body=opticalFrames[shot.site],limb=-Math.acos(earth?1/earth.height:body.radius/body.distance)*180/Math.PI;
    const direction=Math.abs(elevation-limb)<3?'Limb':elevation>limb?'Spaceward':'Groundward';
    const degrees=Math.round(elevation);
    const coordinates=earth?Math.abs(earth.latitude).toFixed(1)+'°'+(earth.latitude<0?'S':'N')+'  '+Math.abs(earth.longitude).toFixed(1)+'°'+(earth.longitude<0?'W':'E'):'';
    const label=earth?coordinates+'\n'+Math.round(earth.altitude).toLocaleString('en-US')+' km altitude':direction+' · '+(degrees<0?'−':'+')+Math.abs(degrees)+'°';
    if(lastAttitude!==label){attitude.textContent=label;lastAttitude=label;}
    attitude.hidden=false;lastReadout=now;
  }
  function schedule(){if(active&&visible&&!document.hidden&&!pending)pending=requestAnimationFrame(frame);}
  function frame(now:number){
    pending=0;
    if(!active||document.hidden||!visible){previous=null;return;}
    const requested=read(),moving=requested.playing;
    const changedMount=site!==requested.site||example!==requested.example;
    if(changedMount){
      seconds=0;orbitSeconds=0;previous=null;site=requested.site;example=requested.example;
      examplePhase='';
    }
    const delta=moving&&previous!==null?Math.max(0,(now-previous)/1000):0;
    seconds+=delta;orbitSeconds+=delta*(requested.rotorTimeScale??DEFAULT_ROTOR_TIME_SCALE);
    previous=moving?now:null;
    const sample=requested.example==='handling'?earthExample(seconds):null;
    const current=sample?{...requested,transfer:sample.transfer}:requested;
    if(sample&&examplePhase!==sample.label){examplePhase=sample.label;onExamplePhase?.(sample.label);}
    const design=requested.example?launchCameraDesign:requested.rotorDesign;
    const rotorBank=bank(requested.example?{...current,rotorDesign:design}:current,seconds);
    const t=sample?.orbitSeconds??orbitSeconds,phase=sample?.relativePhase??(2.15+rotorBank);
    const earth=current.site==='earth'?earthTipFrame(t,phase,design,!current.commissioned):undefined;
    if(earth&&host.clientWidth>=660){
      track??=createEarthTrack(host);track.box.hidden=false;
      track.update(now,t,phase,earth,design,current.commissioned);
    }else if(track)track.box.hidden=true;
    const basis=earth?optics(earth,!!current.transfer,current.commissioned,current.yaw,current.pitch):undefined;
    updateAttitude(current,rotorBank,now,changedMount,earth,basis);
    try{feed.render(current,seconds,rotorBank,earth,basis);}
    catch(e){
      if(host.dataset.renderer!=='webgl')throw e;
      software();feed.render(current,seconds,rotorBank,earth,basis);
    }
    if(moving&&(current.site!=='phobos'||current.transfer))schedule();
  }
  function software(){
    feed?.dispose();host.dataset.renderer='software';host.dataset.surface='loading';
    feed=createOrbitalFallback(host,schedule);schedule();
  }
  let gpu:Feed|null=null;
  try{gpu=webglFeed(host,schedule,software);}catch{/* Obtain a fresh 2D canvas when the GPU is unavailable. */}
  if(gpu){feed=gpu;host.dataset.renderer='webgl';}else software();
  const resize=new ResizeObserver(schedule);resize.observe(host);
  const observer=typeof IntersectionObserver==='undefined'?null:new IntersectionObserver(entries=>{
    visible=entries.some(e=>e.isIntersecting);
    if(!visible){previous=null;cancelAnimationFrame(pending);pending=0;}else schedule();
  });
  observer?.observe(host);
  function restart(){previous=null;cancelAnimationFrame(pending);pending=0;schedule();}
  document.addEventListener('visibilitychange',restart);
  schedule();
  return {invalidate:schedule,dispose(){
    active=false;cancelAnimationFrame(pending);resize.disconnect();observer?.disconnect();
    document.removeEventListener('visibilitychange',restart);
    attitude.remove();track?.box.remove();feed.dispose();delete host.dataset.surface;delete host.dataset.renderer;
  }};
}
