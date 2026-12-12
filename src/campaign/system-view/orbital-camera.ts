import {observeActivity} from '../../visibility.js';
import {createSpanRig,type SpanRig} from './rotor-span.js';
import * as T from 'three';
import type {SiteId} from '../model.js';
import {earthTipFrame, launchCameraDesign, type EarthFrame, type CameraDesign} from '../earth-orbit.js';
import {createEarthTrack} from './earth-track.js';
import {createEarthOptics} from './earth-optics.js';
import {exampleDuration} from './earth-example.js';
import {rotorExample} from './rotor-example.js';
import {airlessTipFrame} from '../airless-orbit.js';
import {createCameraFrameQueue} from './camera-frame-queue.js';
import {boresightElevation,createRotorBank,DEFAULT_ROTOR_TIME_SCALE,opticalFrames} from './rotor-bank.js';
import {configureTransferCamera,createOrbitalTransfer} from './orbital-transfer.js';
import type {TransferView} from './orbital-transfer-pose.js';
import {phobosView,phobosExample,emptyPhobosBerth,PHOBOS_EXAMPLE_DURATION,type PhobosStation} from './phobos-optics.js';
import {createOrbitalSurface} from './orbital-camera-surface.js';
import {createOrbitalHardware} from './orbital-hardware.js';
import {createOrbitalFallback} from './orbital-fallback.js';

export type OrbitalShot={
  site:SiteId;commissioned:boolean;day:number;playing:boolean;rate:number;
  overview?:boolean;yaw:number;pitch:number;zoom:number;preview?:boolean;phobosStation?:PhobosStation;rotorTimeScale?:number;rotorDesign?:CameraDesign;example?:'handling'|'exterior';transfer?:TransferView|null;
};
type Feed={
  render(shot:OrbitalShot,elapsed:number,rotorBank:number,earth?:EarthFrame,basis?:T.Matrix4,span?:SpanRig):void;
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

function webglFeed(host:HTMLElement,invalidate:()=>void,lost:()=>void):Feed|'cpu-adapter'|null{
  const canvas=document.createElement('canvas');
  const context=canvas.getContext('webgl2',{alpha:false,antialias:true,failIfMajorPerformanceCaveat:true,powerPreference:'default'});
  if(!context)return null;
  // Some devices provide WebGL through a CPU rasterizer. Drawing a full HD
  // planetary shader there stalls presentation even when rAF keeps firing.
  const device=context.getExtension('WEBGL_debug_renderer_info');
  if(device&&/swiftshader|llvmpipe|softpipe|software rasterizer|basic render driver/i.test(String(context.getParameter(device.UNMASKED_RENDERER_WEBGL)))){
    context.getExtension('WEBGL_lose_context')?.loseContext();return 'cpu-adapter';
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
  const wide=new T.Scene(),key=new T.DirectionalLight('#fff1dd',3.3);
  key.position.set(-3,4,3);
  wide.environment=scene.environment;
  wide.add(key,new T.HemisphereLight('#edf4ff','#92bcde',1.25));
  return {render(shot,seconds,rotorBank,earth,basis,span){
    const w=host.clientWidth,h=host.clientHeight;if(!w||!h)return;
    const pixels=shot.playing?2_500_000:4_000_000;
    const ratio=Math.min(2,window.devicePixelRatio||1,Math.sqrt(pixels/(w*h)));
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
    surface.draw(shot.site,span?.view??view,seconds,rotorBank,phobosMode,earth,basis);
    renderer.clearDepth();
    if(span){
      if(span.group.parent!==wide)wide.add(span.group);
      renderer.render(wide,span.view);return;
    }
    const closeup=shot.transfer??emptyPhobosBerth(shot);
    const showBus=!closeup&&phobosMode!=='anchor'&&phobosMode!=='orbit';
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
    if(closeup){
      if(!transfer){transfer=createOrbitalTransfer();scene.add(transfer.group);}
      transfer.group.visible=true;transfer.update(closeup,!!shot.transfer);
      configureTransferCamera(transferCamera,{...shot,transfer:closeup},aspect);
      renderer.shadowMap.needsUpdate=true;
    }else if(transfer?.group.visible){
      transfer.group.visible=false;renderer.shadowMap.needsUpdate=true;
    }
    renderer.render(scene,closeup?transferCamera:view);
  },dispose(){
    disposed=true;canvas.removeEventListener('webglcontextlost',onLoss);
    transfer?.dispose();hardware?.dispose();environment?.dispose();sun.shadow.dispose();surface.dispose();
    renderer.dispose();if(!context.isContextLost())renderer.forceContextLoss();canvas.remove();
  }};
}

// Orbital camera seconds are real viewing seconds. Advancing a 30-day logistics
// tick must never spin a planetary horizon through a month's worth of rotations.
export function createOrbitalCamera(host:HTMLElement,read:()=>OrbitalShot,onExamplePhase?:(label:string)=>void,onPreviewEnd?:()=>void,onUnavailable?:()=>void){
  let visible=typeof IntersectionObserver==='undefined',suspended=false,finished=false;
  let previous:number|null=null,feed:Feed|undefined,idleTimer=0;
  let previewClock=false,selectedStation:PhobosStation|undefined;
  let site:SiteId|undefined, example:OrbitalShot['example'];
  let seconds=0,orbitSeconds=0,examplePhase='';
  let rig:SpanRig|undefined;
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
  const queue=createCameraFrameQueue(frame,()=>host.dataset.renderer==='software');
  const schedule=queue.request;
  function stopIdleClock(){
    if(!idleTimer)return;
    window.clearTimeout(idleTimer);idleTimer=0;
    // A stationary preview sleeps until its end. Count time already spent
    // viewing it if the tab hides or the player opens a camera picker.
    if(previous!==null)seconds=Math.min(25,seconds+Math.max(0,(performance.now()-previous)/1000));
    previous=null;
  }
  function resetClock(){stopIdleClock();seconds=0;orbitSeconds=0;previous=null;finished=false;examplePhase='';}
  function startup(){
    let gpu:Feed|'cpu-adapter'|null=null;
    try{gpu=webglFeed(host,schedule,software);}catch{/* Continue on the software camera. */}
    if(gpu&&gpu!=='cpu-adapter'){feed=gpu;host.dataset.renderer='webgl';}
    else software(gpu==='cpu-adapter');
  }
  function frame(now:number){
    stopIdleClock();
    const requested=read(),preview=!!requested.preview;
    const changedMount=site!==requested.site||example!==requested.example||
      selectedStation!==requested.phobosStation||previewClock!==preview;
    if(changedMount){
      resetClock();site=requested.site;example=requested.example;
      selectedStation=requested.phobosStation;previewClock=preview;
    }
    const duration=!preview?Infinity:requested.example==='handling'?
      (site==='phobos'?PHOBOS_EXAMPLE_DURATION:exampleDuration):25;
    // Give a newly selected mount its full presentation after the first
    // terrain and hardware have arrived. Asset completion wakes this queue.
    const waitingForSurface=preview&&(!feed||host.dataset.surface==='loading');
    const moving=requested.playing&&!finished&&!waitingForSurface;
    const delta=moving&&previous!==null?Math.min(duration-seconds,Math.max(0,(now-previous)/1000)):0;
    seconds+=delta;orbitSeconds+=delta*(requested.rotorTimeScale??DEFAULT_ROTOR_TIME_SCALE);
    const ended=moving&&seconds>=duration;
    if(ended)finished=true;
    previous=moving&&!ended?now:null;
    const clock=seconds,handling=requested.example==='handling';
    const rotorSample=handling&&requested.site!=='phobos'?rotorExample(requested.site,clock):undefined;
    const phobosSample=handling&&requested.site==='phobos'?phobosExample(clock):undefined;
    const sample=rotorSample??phobosSample;
    const current={...requested,playing:requested.playing&&!finished,transfer:sample?sample.transfer:requested.transfer,
      phobosStation:phobosSample?.station??requested.phobosStation};
    if(sample&&examplePhase!==sample.label){examplePhase=sample.label;onExamplePhase?.(sample.label);}
    const design=requested.site==='earth'&&requested.example?launchCameraDesign:requested.rotorDesign;
    const rotorBank=bank({...current,rotorDesign:design},seconds);
    const t=rotorSample?.orbitSeconds??orbitSeconds,phase=rotorSample?.relativePhase??(2.15+rotorBank);
    const earth=current.site==='earth'?earthTipFrame(t,phase,design,!current.commissioned):
      current.site==='phobos'?undefined:airlessTipFrame(current.site,t,phase,!current.commissioned);
    if(earth&&current.site!=='phobos'&&host.clientWidth>=660){
      track??=createEarthTrack(host);track.box.hidden=false;
      track.update(now,t,phase,earth,design,current.commissioned,current.site);
    }else if(track)track.box.hidden=true;
    const basis=earth?optics(earth,!!current.transfer,current.commissioned,current.yaw,current.pitch):undefined;
    updateAttitude(current,rotorBank,now,changedMount,earth,basis);
    const carrying=!!rotorSample&&clock>=5&&clock<9;
    let surface=earth,projection=basis,span:SpanRig|undefined;
    if(earth&&current.site!=='phobos'&&current.commissioned&&current.overview&&(!current.transfer||carrying)){
      const hub=current.site==='earth'?earthTipFrame(t,phase,design,true):airlessTipFrame(current.site,t,phase,true);
      span=rig??=createSpanRig();
      const shot=span.point(hub,phase,host.clientWidth/Math.max(1,host.clientHeight),current.yaw,current.pitch,current.zoom,carrying);
      surface=shot.frame;projection=shot.basis;
    }
    const framing=span?'span':current.transfer?'grapple':'mount';
    if(host.dataset.framing!==framing)host.dataset.framing=framing;
    if(!feed)startup();
    try{feed?.render(current,seconds,rotorBank,surface,projection,span);}
    catch{
      if(host.dataset.renderer!=='webgl'){unavailable();return;}
      software();
      try{feed?.render(current,seconds,rotorBank,surface,projection,span);}catch{unavailable();return;}
    }
    if(!feed)return;
    if(ended){onPreviewEnd?.();return;}
    if(!moving)return;
    const animation=current.site!=='phobos'||current.transfer||handling||current.phobosStation==='marsward'||current.phobosStation==='orbit';
    if(animation)schedule();
    else if(preview)idleTimer=window.setTimeout(schedule,(duration-seconds)*1000);
  }
  function unavailable(){
    queue.dispose();window.clearTimeout(idleTimer);feed?.dispose();feed=undefined;
    host.dataset.surface='unavailable';onUnavailable?.();
  }
  function software(cpuAdapter=false){
    feed?.dispose();feed=undefined;host.dataset.renderer='software';host.dataset.surface='loading';
    try{feed=createOrbitalFallback(host,schedule,cpuAdapter);schedule();}
    catch{unavailable();}
  }
  let foreground=false;
  function visibility(){
    stopIdleClock();previous=null;
    queue.block(!foreground||suspended||document.hidden||!visible);
  }
  visibility();
  const resize=new ResizeObserver(schedule);resize.observe(host);
  const observer=typeof IntersectionObserver==='undefined'?null:new IntersectionObserver(entries=>{
    const next=entries[entries.length-1]?.isIntersecting??false;
    if(next!==visible){visible=next;visibility();}
  });
  observer?.observe(host);
  const disconnect=observeActivity(host,active=>{foreground=active;visibility();});
  schedule();
  return {invalidate:schedule,setSuspended(value:boolean){
    if(suspended!==value){suspended=value;visibility();}
  },restartPreview(){resetClock();schedule();},dispose(){
    window.clearTimeout(idleTimer);queue.dispose();resize.disconnect();observer?.disconnect();
    disconnect();
    rig?.dispose();delete host.dataset.framing;attitude.remove();track?.box.remove();feed?.dispose();delete host.dataset.surface;delete host.dataset.renderer;
  }};
}
