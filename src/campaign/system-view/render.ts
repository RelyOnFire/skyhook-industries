import {observeActivity} from '../../visibility.js';
import type {Campaign,SiteId} from '../model.js';
import {ROUTES,SITES,siteLocked} from '../model.js';
import {DEFAULT} from '../../simulation/engine.js';
import {earthInclination,earthOrbitAxes,earthOrbitRate,launchCameraDesign} from '../earth-orbit.js';
import {airlessOrbitAxes,airlessOrbits} from '../airless-orbit.js';
import type {TrafficItem} from '../traffic.js';
import {bodies,chaseFraming,corridor,phobosArms,progress,plus,minus,magnitude,times,projector,type Body,type Vec,type Projection} from './geometry.js';
import {globePainter} from './globes.js';
import {drawCraft} from './craft.js';
import {createCameraFrameQueue} from './camera-frame-queue.js';
import {createPlaybackClock} from './playback.js';

export type Target='system'|'flight'|'swarm'|SiteId;
export type Camera={yaw:number;pitch:number;zoom:number};
export const home:Camera={yaw:0,pitch:.60,zoom:1};
export type Scene={
  world:Campaign|null;target:Target;traffic:TrafficItem[];tracked?:TrafficItem;
  route?:{from:SiteId;to:SiteId};camera:Camera;playing:boolean;daysPerSecond:number
};
export type Hit={id:string;x:number;y:number;r:number};
type Label={name:string;x:number;y:number;r:number;color:string;priority:number;id?:string};
type Point=ReturnType<Projection['project']>;
const ink={materials:'#c8d7de',equipment:'#e0a76e',water:'#80d2e9',mirrors:'#f1cd79'};
const tau=Math.PI*2;
const stars=Array.from({length:390},(_,i):Vec=>{
  const az=i*2.399963,el=Math.asin((i+.5)/195-1);
  return [Math.cos(az)*Math.cos(el),Math.sin(el),Math.sin(az)*Math.cos(el)];
});
function visibleBodies(world:Campaign|null):Body[]{
  return !world||world.solar.powerLink?['sun','mercury','earth','moon','mars','phobos','ceres']:['sun','mercury','earth','moon','mars','phobos'];
}
type RotorSite=Exclude<SiteId,'phobos'>;
function tetherAxes(id:RotorSite,angle:number,inclination:number){
  return id==='earth'?earthOrbitAxes(angle,0,inclination):airlessOrbitAxes(id,angle);
}
function tetherTrack(id:RotorSite,angle:number,inclination=earthInclination()):Vec{
  const body=bodies[id];
  return plus(body.at,times(tetherAxes(id,angle,inclination).radial,body.r*1.46));
}

function samples(steps:number,at:(t:number)=>Vec):Vec[]{
  return Array.from({length:steps+1},(_,i)=>at(i/steps));
}
// Keep the network's world-space lines even when tracking a moving cargo camera.
const orbits=([...SITES,'mars'] as const).map(id=>{
  const parent=id==='phobos'?'mars':id==='moon'?'earth':'sun',origin=bodies[parent].at;
  const radius=magnitude(minus(bodies[id].at,origin));
  return {id,orbit:samples(110,t=>plus(origin,[Math.cos(t*tau)*radius,0,Math.sin(t*tau)*radius])),
    track:id==='mars'||id==='phobos'?[]:samples(74,t=>tetherTrack(id,t*tau))};
});
const equatorialTrack=samples(74,t=>tetherTrack('earth',t*tau,0));
const lanes=ROUTES.map(leg=>({...leg,line:samples(60,t=>corridor(leg.a,leg.b,t)),
  tugLine:leg.a==='phobos'||leg.b==='phobos'?samples(45,t=>corridor(leg.a,leg.b,t,'tug')):undefined}));
const mirrorLane=samples(40,t=>corridor('mercury','swarm',t));
const beamStart=plus(bodies.sun.at,[.7,.12,.75]);
const powerBeam=samples(32,t=>plus(beamStart,times(minus(bodies.mercury.at,beamStart),t)));
const anchorArms=Object.values(phobosArms).map(({root,tip})=>({
  tip,line:samples(16,t=>plus(root,times(minus(tip,root),t)))
}));

export function createSystemCamera(canvas:HTMLCanvasElement,read:()=>Scene){
  const g=canvas.getContext('2d',{alpha:false});
  const base=document.createElement('canvas'),plate=base.getContext('2d',{alpha:false});
  if(!g||!plate)throw Error('Canvas unavailable');
  const clock=createPlaybackClock(),motion=window.matchMedia('(prefers-reduced-motion: reduce)');
  let hits:Hit[]=[],suspended=false,inViewport=true,baseKey='',surfaceRevision=0;
  let baseHits:Hit[]=[],baseLabels:Label[]=[];
  const hull=document.createElement('canvas');
  let hullKey='';
  const frames=createCameraFrameQueue(now=>{
    const scene=read();
    draw(scene,now);
    if(scene.playing&&scene.world&&!motion.matches)frames.request();
  },()=>false);
  const invalidate=frames.request;
  const spheres=globePainter(()=>{surfaceRevision++;invalidate();});
  function draw(scene:Scene,now:number){
    const w=canvas.clientWidth,h=canvas.clientHeight;if(!w||!h||!g||!plate)return;
    const dpr=Math.min(2,window.devicePixelRatio||1);
    const rw=Math.round(w*dpr),rh=Math.round(h*dpr);
    if(canvas.width!==rw||canvas.height!==rh){canvas.width=rw;canvas.height=rh;}
    const {world,target,traffic,tracked,route,camera,playing,daysPerSecond}=scene;
    const day=clock.sample(world?.id??null,world?.day??0,playing&&!motion.matches,daysPerSecond,now);
    const follow=target==='flight'?tracked:undefined,swarm=target==='swarm';
    const site=target==='system'||target==='flight'||target==='swarm'?null:target,wide=!follow&&!site&&!swarm;
    const center:Vec=follow?corridor(follow.from,follow.to,progress(follow,day),follow.mode):swarm?bodies.sun.at:site?bodies[site].at:[.05,0,-.65];
    const framing=follow?chaseFraming(center,follow.from,follow.to):undefined;
    const span=(framing?framing.span:swarm?3.8:site?Math.max(1.5,bodies[site].r*5.6):12.0)/camera.zoom;
    const view=projector(w,h,center,span,camera.yaw,camera.pitch),p=view.project;
    const shown=visibleBodies(world);
    const earthDesign=world?(world.earthDesign?.design??DEFAULT):launchCameraDesign;
    const inclination=earthInclination(earthDesign);
    const surfaces=shown.map(id=>({point:p(bodies[id].at),r:bodies[id].r,aspect:id==='phobos'?.83:1}));
    const commissioned=(id:SiteId)=>!world||world.ports[id].level>0;
    const inFrame=(x:number,y:number,r:number)=>x+r>=0&&x-r<=w&&y+r>=0&&y-r<=h;
    function blocked(q:Point){
      for(const {point,r,aspect} of surfaces){
        if(!point.visible||q.z>point.z+r)continue;
        const radius=r*point.scale,dx=(q.x-point.x)/radius,dy=(q.y-point.y)/(radius*aspect);
        const limb=1-dx*dx-dy*dy;
        if(limb>0&&q.z<point.z+r*Math.sqrt(limb))return true;
      }
      return false;
    }
    function appendLine(ctx:CanvasRenderingContext2D,l:Point,r:Point){
      ctx.moveTo(l.x,l.y);ctx.lineTo(r.x,r.y);
    }
    // Ordinary lines are short segments. Clip a partially hidden segment back
    // to the limb, so a moving tether tip disappears continuously around a body.
    function visibleLine(ctx:CanvasRenderingContext2D,l:Point,r:Point){
      if(!l.visible||!r.visible||Math.max(l.x,r.x)<0||Math.min(l.x,r.x)>w||Math.max(l.y,r.y)<0||Math.min(l.y,r.y)>h)return;
      const leftHidden=blocked(l),rightHidden=blocked(r);
      if(leftHidden&&rightHidden)return;
      if(leftHidden===rightHidden){appendLine(ctx,l,r);return;}
      let lo=l,hi=r;
      for(let i=0;i<6;i++){
        const mid={x:(lo.x+hi.x)/2,y:(lo.y+hi.y)/2,z:(lo.z+hi.z)/2,scale:0,visible:true};
        if(blocked(mid)===leftHidden)lo=mid;else hi=mid;
      }
      if(leftHidden)appendLine(ctx,hi,r);else appendLine(ctx,l,lo);
    }
    function path(ctx:CanvasRenderingContext2D,points:Vec[],color:string,width:number){
      ctx.beginPath();ctx.strokeStyle=color;ctx.lineWidth=width;
      let a=p(points[0]);for(let j=1;j<points.length;j++){const b=p(points[j]);visibleLine(ctx,a,b);a=b;}
      ctx.stroke();
    }

    // The full-resolution matte, projected planets, occluded orbits and fixed
    // corridors can be shared by every animation frame at this camera position.
    // Changes to inventories alone do not evict this layer.
    const key=[rw,rh,dpr,...center,span,camera.yaw,camera.pitch,surfaceRevision,target,
      inclination,world?.solar.unlocked,world?.solar.launchArray,world?.solar.powerLink,world?.belt.unlocked,
      ...SITES.map(commissioned),route?.from,route?.to,tracked?.from,tracked?.to,tracked?.kind,tracked?.mode].join('/');
    if(baseKey!==key){
      baseKey=key;baseHits=[];baseLabels=[];
      if(base.width!==rw||base.height!==rh){base.width=rw;base.height=rh;}
      plate.setTransform(dpr,0,0,dpr,0,0);
      const grad=plate.createLinearGradient(0,0,w*.85,h);
      grad.addColorStop(0,'#141b26');grad.addColorStop(.39,'#09111e');grad.addColorStop(1,'#030710');
      plate.fillStyle=grad;plate.fillRect(0,0,w,h);
      for(let i=0;i<stars.length;i++){
        const v=stars[i],side=v[0]*view.right[0]+v[2]*view.right[2];
        const up=v[0]*view.up[0]+v[1]*view.up[1]+v[2]*view.up[2];
        const depth=-(v[0]*view.front[0]+v[1]*view.front[1]+v[2]*view.front[2]);
        if(depth<.35)continue;
        plate.fillStyle=i%7===0?'#a9bbd0':'#5b687d';
        plate.fillRect(w*.5+side*w*.63/depth,h*.5-up*w*.63/depth,i%7===0?1.45:1,i%7===0?1.45:1);
      }
      const ordered=shown.map(id=>({id,point:p(bodies[id].at)})).sort((a,b)=>a.point.z-b.point.z);
      for(const {id,point} of ordered){
        const body=bodies[id],r=body.r*point.scale;
        if(!point.visible||!inFrame(point.x,point.y,r*2.5))continue;
        const {x,y}=point;
        if(id==='sun'||id==='earth'){
          const outer=id==='sun'?r*2.5:r*1.10,glow=plate.createRadialGradient(x,y,r*.90,x,y,outer);
          glow.addColorStop(0,id==='sun'?'#ffc379ab':'#56aeef70');glow.addColorStop(.3,id==='sun'?'#e9954b35':'#548bc422');glow.addColorStop(1,'#00000000');
          plate.fillStyle=glow;plate.fillRect(x-outer,y-outer,outer*2,outer*2);
        }
        const disc=spheres.get(id,2*r*dpr,view),ell=id==='phobos'?.83:1;
        plate.drawImage(disc,x-r,y-r*ell,2*r,2*r*ell);
        if(!follow&&(wide||id===site||id==='mars'&&site==='phobos')){
          const selectable=id==='sun'||id==='mars'?undefined:id;
          if(selectable)baseHits.push({id:selectable,x,y,r:Math.max(12,Math.min(90,r))});
          baseLabels.push({name:body.label,x,y,r,color:id===site?'#ffcf9b':'#d0d9e3',priority:id===site?4:id==='phobos'?3:1,id:selectable});
        }
      }
      for(const {id,orbit,track} of orbits){
        if(!shown.includes(id))continue;
        path(plate,orbit,id===site?'#69798a88':'#52627a4a',1);
        if(id!=='mars'&&id!=='phobos'&&commissioned(id))path(plate,id==='earth'&&inclination===0?equatorialTrack:track,'#91b4c05a',.8);
      }
      const sameLeg=(a:SiteId,b:SiteId,from?:SiteId,to?:string)=>(a===from&&b===to)||(a===to&&b===from);
      for(const leg of lanes){
        if(world&&[leg.a,leg.b].some(id=>siteLocked(world,id)))continue;
        const followed=tracked&&sameLeg(leg.a,leg.b,tracked.from,tracked.to);
        const planned=sameLeg(leg.a,leg.b,route?.from,route?.to);
        const useTugLane=followed?tracked.mode==='tug':!commissioned('phobos');
        path(plate,useTugLane&&leg.tugLine?leg.tugLine:leg.line,followed?ink[tracked.kind]:planned?'#dca878':'#749fa67a',followed||planned?1.65:.8);
      }
      if(world?.solar.launchArray)path(plate,mirrorLane,'#e2bc728c',1);
      if(world?.solar.powerLink)path(plate,powerBeam,'#79c8b28a',1.4);
      if(commissioned('phobos'))for(const arm of anchorArms){
        path(plate,arm.line,'#f6c597',wide?1.35:1.9);
        const tip=p(arm.tip);
        if(tip.visible&&!blocked(tip)){
          plate.fillStyle='#ffddb7';plate.beginPath();plate.arc(tip.x,tip.y,wide?1.65:2.4,0,tau);plate.fill();
        }
      }
    }
    g.setTransform(1,0,0,1,0,0);g.drawImage(base,0,0);
    g.setTransform(dpr,0,0,dpr,0,0);
    hits=baseHits.slice();
    const labels=baseLabels.slice();
    for(const id of shown){
      if(id==='phobos'||id==='mars'||id==='sun'||!commissioned(id))continue;
      const body=bodies[id],o=p(body.at);
      if(!o.visible||!inFrame(o.x,o.y,body.r*2.1*o.scale))continue;
      const argument=-.88+day*.045,hub=tetherTrack(id,argument,inclination);
      const axes=tetherAxes(id,argument,inclination);
      const spinRate=id==='earth'?2*earthDesign.tipSpeedKms/earthDesign.spanKm:airlessOrbits[id].spinRate;
      const orbitRate=id==='earth'?earthOrbitRate(earthDesign.altitudeKm):airlessOrbits[id].orbitalRate;
      const spin=argument*(spinRate/orbitRate-1)+.55;
      // The map exaggerates clearance and arm length by the same factor.
      const armRatio=id==='earth'?earthDesign.spanKm/(2*(earthDesign.altitudeKm??DEFAULT.altitudeKm))
        :airlessOrbits[id].armKm/airlessOrbits[id].altitudeKm;
      const arm=times(plus(times(axes.radial,Math.cos(spin)),times(axes.forward,Math.sin(spin))),body.r*.46*armRatio);
      path(g,samples(8,t=>plus(hub,times(arm,2*t-1))),'#e5c59d',wide?1.2:2);
      for(const at of [hub,minus(hub,arm),plus(hub,arm)]){
        const tip=p(at);if(!tip.visible||blocked(tip))continue;
        g.fillStyle='#d7e2e7';const n=wide?2:3.4;g.fillRect(tip.x-n/2,tip.y-n/2,n,n);
      }
    }
    const mass=world?.solar.deployedT??0;
    if(mass>0){
      const count=Math.min(100,Math.ceil(mass/10)),shells=mass>=50000?5:mass>=10000?4:mass>=2000?3:2;
      for(let i=0;i<count;i++){
        const a=i*2.39996+day*.017,ring=i%shells,rr=1.02+ring*.18;
        const sin=Math.sin(a),cos=Math.cos(a),tilt=.2+ring*.23;
        const at=plus(bodies.sun.at,[rr*cos,rr*sin*Math.sin(tilt),rr*sin*Math.cos(tilt)]);
        const pos=p(at);
        if(!pos.visible||!inFrame(pos.x,pos.y,pos.scale*.06)||blocked(pos))continue;
        const along:Vec=[-.045*sin,.045*cos*Math.sin(tilt),.045*cos*Math.cos(tilt)];
        const across:Vec=[0,.025*Math.cos(tilt),-.025*Math.sin(tilt)];
        const corners=[minus(minus(at,along),across),minus(plus(at,along),across),plus(plus(at,along),across),plus(minus(at,along),across)].map(p);
        g.fillStyle=i%4===0?'#e3dfb5':'#bc9a68';g.strokeStyle='#ffe3a8';g.lineWidth=.65;
        g.beginPath();corners.forEach((v,j)=>j?g.lineTo(v.x,v.y):g.moveTo(v.x,v.y));g.closePath();g.fill();g.stroke();
      }
    }
    // Keep the terminal image until the receiving camera is ready to cut.
    const visibleTraffic=follow&&!traffic.some(f=>f.id===follow.id)?[...traffic,follow]:traffic;
    const flights=visibleTraffic.map(f=>{
      const t=progress(f,day),at=corridor(f.from,f.to,t,f.mode);
      return {f,t,at,q:p(at)};
    }).filter(({q})=>q.visible&&inFrame(q.x,q.y,60)).sort((a,b)=>a.q.z-b.q.z);
    for(const {f,t,at,q} of flights){
      const chosen=f.id===tracked?.id,occluded=blocked(q);
      if(occluded&&!(follow&&chosen))continue;
      if(follow&&chosen&&framing){
        const dir=minus(corridor(f.from,f.to,Math.min(1,t+.01),f.mode),corridor(f.from,f.to,Math.max(0,t-.01),f.mode));
        // The tracking camera is centred on the rigid vehicle. Changing the
        // origin along the route doesn't change the projection of its mesh.
        const heading=Math.atan2(dir[2],dir[0]),size=framing.size,bound=size*2.25;
        const radius=bound*q.scale/(1-bound/(span*2.15));
        const left=Math.max(0,Math.floor((q.x-radius-1)*dpr)),top=Math.max(0,Math.floor((q.y-radius-1)*dpr));
        const right=Math.min(rw,Math.ceil((q.x+radius+1)*dpr)),bottom=Math.min(rh,Math.ceil((q.y+radius+1)*dpr));
        // Repaint before the outermost detail turns by a quarter of a device pixel.
        const key=[rw,rh,dpr,span,camera.yaw,camera.pitch,Math.round(heading*radius*dpr*4),Math.round(radius*dpr*4),f.kind,f.mode].join('/');
        const projectedSize=size*q.scale;
        const ctx=hull.getContext('2d');
        if(!occluded&&projectedSize>=.5&&ctx){
          if(hullKey!==key){
            hullKey=key;
            hull.width=right-left;hull.height=bottom-top;
            ctx.setTransform(dpr,0,0,dpr,-left,-top);
            drawCraft(ctx,view,at,size,heading,f);
          }
          g.drawImage(hull,left/dpr,top/dpr,hull.width/dpr,hull.height/dpr);
        }else if(!occluded&&projectedSize>=.5)drawCraft(g,view,at,size,heading,f);
        if(projectedSize<12||occluded){
          // Track its position through a limb occultation without painting
          // a foreground vehicle over the planet.
          const gap=13,tip=4;
          g.save();g.globalAlpha=occluded?.5:Math.min(1,(12-projectedSize)/6);
          g.strokeStyle='#c1d9e7b5';g.lineWidth=.85;g.beginPath();
          for(const sx of [-1,1])for(const sy of [-1,1]){
            const x=q.x+sx*gap,y=q.y+sy*gap;
            g.moveTo(x-sx*tip,y);g.lineTo(x,y);g.lineTo(x,y-sy*tip);
          }
          g.stroke();g.restore();
        }
      }else{
        g.save();g.translate(q.x,q.y);g.rotate(Math.PI/4);g.fillStyle=ink[f.kind];const n=chosen?7:4;
        g.fillRect(-n/2,-n/2,n,n);
        if(chosen){g.strokeStyle=ink[f.kind];g.lineWidth=1;g.strokeRect(-7,-7,14,14);}
        g.restore();hits.push({id:f.id,x:q.x,y:q.y,r:chosen?14:9});
        if(chosen)labels.push({name:f.label,x:q.x,y:q.y,r:8,color:ink[f.kind],priority:5,id:f.id});
      }
    }
    const occupied:{x:number;y:number;w:number}[]=[];
    labels.sort((a,b)=>b.priority-a.priority);
    g.textAlign='left';g.font='500 '+(w<430?'10':'11')+'px system-ui,sans-serif';
    for(const label of labels){
      const {name,x,y,r,color}=label,tw=g.measureText(name).width;
      const tx=Math.max(5,Math.min(w-tw-6,x-tw/2));
      const rows=[y+r+14,y-r-7,y+r+28,y-r-22];
      const ty=rows.find(v=>v>14&&v<h-9&&occupied.every(b=>Math.abs(b.y-v)>13||tx+tw<b.x-4||tx>b.x+b.w+4));
      if(ty===undefined||!inFrame(x,y,4))continue;
      occupied.push({x:tx,y:ty,w:tw});g.lineWidth=3;g.strokeStyle='#060c14';g.strokeText(name,tx,ty);g.fillStyle=color;g.fillText(name,tx,ty);
      if(label.id)hits.push({id:label.id,x:tx+tw/2,y:ty-4,r:Math.max(10,tw*.52)});
    }
  }
  let foreground=false;
  function resume(){
    const blocked=!foreground||suspended||document.hidden||!inViewport;
    clock.reset();frames.block(blocked);spheres.suspend(blocked);
    invalidate();
  }
  const resize=new ResizeObserver(invalidate);resize.observe(canvas);
  const visibility=typeof IntersectionObserver==='undefined'?null:new IntersectionObserver(entries=>{
    const visible=entries.some(e=>e.isIntersecting);
    if(inViewport!==visible){inViewport=visible;resume();}
  });
  visibility?.observe(canvas);
  motion.addEventListener('change',resume);
  const disconnect=observeActivity(canvas,active=>{foreground=active;resume();});
  resume();
  return {invalidate,setSuspended(next:boolean){if(suspended!==next){suspended=next;resume();}},pick(x:number,y:number){return hits.filter(s=>Math.hypot(x-s.x,y-s.y)<=s.r).sort((a,b)=>Math.hypot(x-a.x,y-a.y)/a.r-Math.hypot(x-b.x,y-b.y)/b.r)[0]?.id;},
    dispose(){
      frames.dispose();resize.disconnect();visibility?.disconnect();
      motion.removeEventListener('change',resume);disconnect();spheres.dispose();
    }};
}
