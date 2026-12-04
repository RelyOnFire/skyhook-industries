import type {SiteId} from '../model.js';
import type {TrafficItem} from '../traffic.js';

export type Body = SiteId|'sun'|'mars';
export type Vec = [number,number,number];
export const plus=(a:Vec,b:Vec):Vec=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]];
export const minus=(a:Vec,b:Vec):Vec=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
export const times=(a:Vec,k:number):Vec=>[a[0]*k,a[1]*k,a[2]*k];
export const magnitude=(a:Vec)=>Math.hypot(...a);
export const dot=(a:Vec,b:Vec)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
export const unit=(a:Vec)=>times(a,1/(magnitude(a)||1));
// A legible network layout. Separations and body sizes are independently compressed.
export const bodies:Record<Body,{at:Vec;r:number;label:string;color:string}>={
  sun:{at:[-4.72,0,-.35],r:.70,label:'Sol',color:'#ffd58c'},
  mercury:{at:[-2.85,0,2.65],r:.38,label:'Mercury',color:'#ac9e8f'},
  earth:{at:[.18,0,1.16],r:.70,label:'Earth',color:'#6697bc'},
  moon:{at:[1.65,.11,-.65],r:.33,label:'Moon',color:'#bcbab6'},
  mars:{at:[3.97,0,-3.10],r:.61,label:'Mars',color:'#c28261'},
  phobos:{at:[4.92,.1,-1.94],r:.15,label:'Phobos',color:'#a89884'},
  ceres:{at:[2.50,.06,-6.75],r:.36,label:'Ceres',color:'#9aa1aa'}
};
const radial=unit(minus(bodies.phobos.at,bodies.mars.at));
const fromPhobos=(distance:number)=>plus(bodies.phobos.at,times(radial,distance));
export const phobosArms={
  inner:{root:fromPhobos(-bodies.phobos.r),tip:plus(bodies.mars.at,times(radial,bodies.mars.r*1.08))},
  outer:{root:fromPhobos(bodies.phobos.r),tip:fromPhobos(bodies.phobos.r*3.25)}
};

export function progress(f:TrafficItem,day:number){
  return Math.max(0,Math.min(1,(day-f.departed)/Math.max(1e-8,f.arrival-f.departed)));
}
const swarmLane:Vec=[-4.10,.13,-1.63];
export function corridor(from:SiteId,to:SiteId|'swarm',t:number,mode:TrafficItem['mode']='tether'):Vec{
  const origin=bodies[from],goal=to==='swarm'?swarmLane:bodies[to].at;
  const axis=unit(minus(goal,origin.at));
  const gate=(body:typeof origin,sign:number):Vec=>plus(plus(body.at,times(axis,sign*.64*body.r)),[0,body.r*1.15,0]);
  const phobosBerth=mode==='tether'&&(from==='phobos'||to==='phobos');
  const a=phobosBerth&&from==='phobos'?phobosArms.outer.tip:gate(origin,1);
  const b=to==='swarm'?goal:phobosBerth&&to==='phobos'?phobosArms.outer.tip:gate(bodies[to],-1);
  const d=minus(b,a),u=4*t*(1-t),len=magnitude(d);
  // Opposite directions share one corridor. Its arch only separates paths visually.
  // Lift a Phobos approach over the moon and the Mars-facing arm before it
  // reaches the outer berth. Tugs use the ordinary orbital rendezvous gate.
  const atPhobos=from==='phobos'?t:1-t;
  const clearance=phobosBerth?.5*Math.sin(Math.PI*Math.min(1,atPhobos/.24))**2:0;
  return [a[0]+d[0]*t,(1-t)*a[1]+t*b[1]+u*Math.min(1,.10*len)+clearance,a[2]+d[2]*t+.038*len*u];
}
// Flight tracking uses an illustrative chase-camera magnification in deep
// space. Pull back continuously near an outpost so its cargo stays smaller
// than the receiving body, including Phobos. The HUD can mark a small craft.
export function chaseFraming(at:Vec,from:SiteId,to:SiteId|'swarm'){
  const cruiseSize=.16,cruiseSpan=1.35;
  let size=cruiseSize,span=cruiseSpan;
  for(const id of [from,to]){
    if(id==='swarm')continue;
    const body=bodies[id];
    const distance=magnitude(minus(at,body.at));
    // Include Phobos' outward arm in the terminal region.
    const near=body.r*(id==='phobos'?3.4:1.55);
    const t=Math.min(1,Math.max(0,(distance-near)/(1.1+body.r*.4)));
    const blend=t*t*(3-2*t);
    const terminalSize=.0001*body.r,terminalSpan=Math.max(.56,Math.min(cruiseSpan,4.2*body.r));
    size=Math.min(size,terminalSize+(cruiseSize-terminalSize)*blend);
    span=Math.min(span,terminalSpan+(cruiseSpan-terminalSpan)*blend);
  }
  return {size,span};
}

export function projector(w:number,h:number,center:Vec,span:number,yaw:number,pitch:number){
  const cy=Math.cos(yaw),sy=Math.sin(yaw),cp=Math.cos(pitch),sp=Math.sin(pitch);
  const right:Vec=[cy,0,-sy],up:Vec=[-sy*sp,cp,-cy*sp],front:Vec=[sy*cp,sp,cy*cp];
  const lens=Math.min(w/span,h/(span*.57)),distance=span*2.15;
  function project(v:Vec){
    const local=minus(v,center),z=dot(local,front),scale=lens*distance/Math.max(.001,distance-z);
    return {x:w*.5+dot(local,right)*scale,y:h*.52-dot(local,up)*scale,z,scale,visible:distance-z>distance*.035};
  }
  return {right,up,front,project};
}
export type Projection=ReturnType<typeof projector>;
