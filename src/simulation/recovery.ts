// R1. Planar rigid rotor in a central field. SI internally, positive arm carries cargo.
// No imposed rotation, no prescribed hub path, no instantaneous orbital reset.
import { EARTH_ENV, G0, clearance, invariants, orbit, pointState, reframe, type Body, type State } from './engine.js';
import { ED_DEFAULTS, dipoleField } from './electrodynamic.js';
import { rotor } from './material-screen.js';

export const arm = 2e6;
const {radius:R,mu} = EARTH_ENV;
const depotHeight=400000;
export const horizon=12*3600;
export const verdict={
  recovered:'Within the recovery window',turn:'Swing reverses before release',ground:'A tip reaches the surface',
  short:'Release target missed',timeout:'No recovery within 12 hours',backwards:'No forward swing at pickup',
  low:'Below the 120 km cutoff',fuel:'No propellant left after braking'
};
export type Target='direct'|'depot';
export interface RecoveryInput {
  altitude:number; pickup:number; load:number; strength:number; power:number; efficiency:number;
  force:number; couple:number; impulse:number; propShare:number;
}
export interface Trace {
  time:number; clearance:number; phase:number; spin:number; altitude:number;
  perigee:number; electrical:number; radial:number; tangential:number; loaded:boolean;
}
export type Stop='recovered'|'turn'|'ground'|'short'|'timeout'|'backwards'|'low'|'fuel';
export interface Recovery {
  nextState:State; target:Target; status:Stop; frames:Trace[]; initial:Trace; capture:Trace;
  release:Trace|null; end:Trace; passes:Trace[]; minHeight:number; maxPhase:number;
  work:number; electrical:number; impulse:number; torqueImpulse:number;
  energyResidual:number; angularResidual:number; cargoWork:number; fuel:number;
  energyGap:number; angularGap:number; transferH:number;
  burn:number; mass:number; payloadOrbit:ReturnType<typeof orbit>|null;
}

// Preserve the 512-cell mass integral from the material screen, using fewer
// quadrature points to propagate gravity and inertia. Both arms are tapered.
export function facility(a:RecoveryInput,cells=24) {
  const radius=R+arm+a.altitude*1000;
  const speed=Math.sqrt(mu/radius), spin=(speed-1000*a.pickup)/arm;
  const geometry=rotor(mu/1e9,radius/1000,arm/1000,spin*arm/1000);
  const mass=1000*geometry.size(a.strength,a.load).mass;
  const halfLine=(mass-40000)/2;
  const weights=Array.from({length:cells},(_,i)=>geometry.relativeArea((i+.5)*arm/1000/cells,a.strength));
  const sum=weights.reduce((x,y)=>x+y);
  const points=[{s:0,m:30000,area:0},{s:-arm,m:5000,area:0}];
  weights.forEach((w,i)=>{
    const s=arm*(i+.5)/cells,m=halfLine*w/sum;
    points.push({s,m,area:0},{s:-s,m,area:0});
  });
  function body(payload:number):Body {
    const samples=[...points,{s:arm,m:5000+payload,area:0}];
    const center=arm*payload/(mass+payload);
    const inertia=samples.reduce((v,p)=>v+p.m*(p.s-center)**2,0);
    return {points:samples,center,mass:mass+payload,inertia,half:arm,area:0,structural:2*halfLine,
      conductors:[],conductorMass:0,electricalHardwareMass:0};
  }
  return {radius,speed,spin,dry:body(0),loaded:body(a.load*1000)};
}
type Facility=ReturnType<typeof facility>;
// y[0..7] use Flight Studio's centroid, attitude and unwrapped polar angle.
// 8 bus J, 9 net mechanical J, 10 external angular impulse, 11 impulse,
// 12 absolute spin angular impulse. Independent, external force and couple.
function derivative(y:State,b:Body,a:RecoveryInput,f:Facility,on:boolean) {
  const [x,z,u,v,theta,w]=y,c=Math.cos(theta),s=Math.sin(theta);
  const r=Math.hypot(x,z),ex=x/r,ez=z/r;
  const vt=ex*v-ez*u,vr=ex*u+ez*v;
  let gx=0,gz=0,gravityTorque=0;
  for (const p of b.points) {
    const q=p.s-b.center,px=x+c*q,pz=z+s*q,r2=px*px+pz*pz;
    const k=-mu*p.m/(r2*Math.sqrt(r2));
    gx+=k*px; gz+=k*pz; gravityTorque+=k*q*(c*pz-s*px);
  }
  let fx=0,fz=0,tau=0,bus=0;
  if (on && a.power>0) {
    // Radial second-order tracking and tangential speed damping. The reference
    // is circular but the actual body still feels the full distributed field.
    const ar=(f.radius-r)/500**2-2*vr/500-vt*vt/r;
    const at=(f.speed-vt)/350+vr*vt/r;
    fx=b.mass*(ex*ar-ez*at)-gx; fz=b.mass*(ez*ar+ex*at)-gz;
    const scale=Math.min(1,1000*a.force/Math.max(1e-12,Math.hypot(fx,fz)));
    fx*=scale; fz*=scale;
    const cap=1000*a.couple*arm;
    tau=Math.max(-cap,Math.min(cap,b.inertia*(f.spin-w)/220-gravityTorque));
    // No energy recovered from braking. Opposing work at different actuators
    // cannot subsidize positive demand. Force and couple share one power cap.
    const request=(Math.max(0,fx*u+fz*v)+Math.max(0,tau*w))/(a.efficiency/100);
    const factor=Math.min(1,a.power*1e6/Math.max(1e-12,request));
    fx*=factor; fz*=factor; tau*=factor; bus=request*factor;
  }
  return [u,v,(gx+fx)/b.mass,(gz+fz)/b.mass,w,(gravityTorque+tau)/b.inertia,0,vt/r,
    bus,fx*u+fz*v+tau*w,x*fz-z*fx+tau,Math.hypot(fx,fz),Math.abs(tau)];
}
function advance(y:State,h:number,b:Body,a:RecoveryInput,f:Facility,on:boolean) {
  const d=(v:State)=>derivative(v,b,a,f,on);
  const add=(k:State,h:number)=>y.map((v,i)=>v+h*k[i]);
  const k1=d(y),k2=d(add(k1,h/2)),k3=d(add(k2,h/2)),k4=d(add(k3,h));
  return y.map((v,i)=>v+h*(k1[i]+2*k2[i]+2*k3[i]+k4[i])/6);
}
const phase=(y:State)=>y[4]-Math.PI-y[7];
const rate=(y:State)=>y[5]-(y[0]*y[3]-y[1]*y[2])/(y[0]**2+y[1]**2);
function trace(y:State,b:Body,t:number,loaded:boolean):Trace {
  const [x,z,u,v]=y,r=Math.hypot(x,z);
  return {time:t,clearance:clearance(y,b)/1000,altitude:(r-R)/1000,perigee:orbit(y).perigee/1000,
    phase:phase(y)*180/Math.PI,spin:y[5]*arm/1000,electrical:y[8]/3.6e9,
    radial:(x*u+z*v)/r,tangential:(x*v-z*u)/r,loaded};
}
export function readyPass(t:Trace,f:Facility) {
  return Math.abs(t.altitude*1000+R-f.radius)<EARTH_ENV.radiusTolerance &&
    Math.abs(t.radial)<EARTH_ENV.radialTolerance &&
    Math.abs(t.tangential-f.speed)<EARTH_ENV.tangentialTolerance &&
    Math.abs(t.spin*1000/(arm*f.spin)-1)<.005;
}

// Ideal matched pickup. Track the first outward release that meets the selected
// orbit, then look for an actual radial alignment of either arm after release.
export function recover(a:RecoveryInput,target:Target,excessKms:number,
  {step=8,cells=24,empty=false,from=undefined}:{step?:number;cells?:number;empty?:boolean;from?:State}={}):Recovery {
  if (!(step>=.5 && step<=30 && cells>=2 && cells<=256 && Number.isInteger(cells))) throw Error('Invalid integration resolution');
  const f=facility(a,cells),payload=empty?0:a.load*1000;
  const reference=[f.radius,0,0,f.speed,Math.PI,f.spin,0,0,0,0,0,0,0];
  const y0=from??reference;
  const goal=invariants(reference,f.dry);
  let b=empty?f.dry:f.loaded,y=reframe(y0,f.dry,b),t=0;
  const initial=trace(y0,f.dry,0,false),capture=trace(y,b,0,true);
  const frames=[capture],passes:Trace[]=[];
  const total=invariants(y,b), dryStart=invariants(y0,f.dry), start=orbit(pointState(y,b,arm));
  const pickupH=total.angular-dryStart.angular;
  let release:Trace|null=null, payloadOrbit:ReturnType<typeof orbit>|null=null;
  let cargoWork=0,cargoH=0,cargoE=0,burn=0,fuel=0;
  let minHeight=capture.clearance,maxPhase=0;
  function finish(status:Stop):Recovery {
    const end=trace(y,b,t,!release),final=invariants(y,b);
    if(frames.at(-1)!.time!==t)frames.push(end);
    // Re-label the downward arm if necessary. Only the work meters and
    // unwrapped turn count restart. Position, velocity and spin carry over.
    const nextState=y.slice();
    nextState[4]-=Math.round(phase(y)/Math.PI)*Math.PI;
    nextState.fill(0,8);
    return {nextState,status,target,initial,capture,release,end,frames,passes,minHeight,maxPhase,
      work:y[9]/3.6e9,electrical:end.electrical,impulse:y[11],torqueImpulse:y[12],cargoWork,burn,fuel,
      mass:f.dry.mass/1000,payloadOrbit,transferH:cargoH-pickupH,
      energyGap:release?(goal.energy-final.energy)/3.6e9:0,angularGap:release?goal.angular-final.angular:0,
      energyResidual:(final.energy+cargoE-total.energy-y[9])/Math.abs(total.energy),
      angularResidual:(final.angular+cargoH-total.angular-y[10])/Math.abs(total.angular)};
  }
  const score=(v:State)=>{
    const o=orbit(pointState(v,b,arm));
    return target==='direct'?o.energy-(excessKms*1000)**2/2:o.perigee-depotHeight;
  };
  if (rate(y)<=0) return finish('backwards');
  let next=Math.PI;
  while (t<horizon) {
    const h=Math.min(step,horizon-t);
    let dt=h,after=advance(y,h,b,a,f,!!release);
    // Locate the first event within the step by re-integrating from its start.
    let action='coast';
    function event(kind:string,crossed:(v:State)=>boolean) {
      if (!crossed(after)) return;
      let lo=0,hi=dt;
      for(let j=0;j<24;j++) {
        const mid=(lo+hi)/2,trial=advance(y,mid,b,a,f,!!release);
        if(crossed(trial)) hi=mid; else lo=mid;
      }
      dt=hi; after=advance(y,dt,b,a,f,!!release); action=kind;
    }
    if (!release) {
      event('short',v=>phase(v)>=Math.PI);
      event('turn',v=>rate(v)<=0);
      if(!empty) event('release',v=>score(v)>=0);
    } else event('pass',v=>phase(v)>=next);
    event('ground',v=>clearance(v,b)<=0);
    t+=dt; y=after;
    const current=trace(y,b,t,!release);
    minHeight=Math.min(minHeight,current.clearance);
    if(!release)maxPhase=Math.max(maxPhase,current.phase);
    if(t-frames.at(-1)!.time>=30 || action!=='coast')frames.push(current);
    if(action==='ground'||action==='turn'||action==='short')return finish(action);
    if(action==='release') {
      const p=pointState(y,b,arm);
      payloadOrbit=orbit(p);
      if (p[0]*p[2]+p[1]*p[3]<0 || (target==='depot' && payloadOrbit.energy>=0))return finish('short');
      cargoE=payload*payloadOrbit.energy;
      cargoH=payload*(p[0]*p[3]-p[1]*p[2]);
      cargoWork=(cargoE-payload*start.energy)/3.6e9;
      y=reframe(y,b,f.dry); b=f.dry;
      release=trace(y,b,t,false);
      frames.push(release);
      if(target==='depot'){
        burn=Math.sqrt(2*(payloadOrbit.energy+mu/(R+depotHeight)))-Math.sqrt(mu/(R+depotHeight));
        fuel=a.load*(a.propShare/100+Math.expm1(-burn/(G0*a.impulse)));
        if(fuel<=0)return finish('fuel');
      }
    }
    if(action==='pass') {
      passes.push(current);
      // Small residual errors can dwarf the transfer on a heavy facility.
      const actual=invariants(y,b);
      const budgets=Math.abs(goal.energy-actual.energy)<.01*Math.abs(cargoWork*3.6e9) &&
        Math.abs(goal.angular-actual.angular)<.01*Math.abs(cargoH-pickupH);
      if(readyPass(current,f) && budgets)return finish(minHeight<EARTH_ENV.cutoff/1000?'low':'recovered');
      next+=Math.PI;
    }
  }
  return finish('timeout');
}

// A cycle that works once can miss the following pass. Carry the actual state
// into the next ideal matched attachment, stopping on the first failure.
export function campaign(a:RecoveryInput,target:Target,excessKms:number) {
  const cycles:Recovery[]=[];
  for(let i=0;i<3;i++){
    const result=recover(a,target,excessKms,{from:cycles.at(-1)?.nextState});
    cycles.push(result);
    if(result.status!=='recovered')break;
  }
  const last=cycles.at(-1)!;
  return {cycles,error:last.status==='recovered'?'':'Cycle '+cycles.length+' · '+verdict[last.status],
    spacing:Math.max(...cycles.map(c=>c.end.time))/3600,
    work:cycles.reduce((v,c)=>v+c.cargoWork,0)/cycles.length,
    electrical:cycles.reduce((v,c)=>v+c.electrical,0)/cycles.length,
    fuel:Math.min(...cycles.map(c=>c.fuel))};
}

// Independent angular impulse bound, not a trajectory or a controller. In E0's
// equatorial dipole r*|B| decreases as 1/r². Even with perfect alignment and
// both circuits always at their current ceiling, |dH/dt| cannot exceed this.
export function momentumBudget(r:Recovery) {
  if(!r.release)return null;
  const radius=R+EARTH_ENV.cutoff;
  const {edLengthKm,edCurrentA}=ED_DEFAULTS;
  const torque=2*edCurrentA*edLengthKm*1000*radius*Math.abs(dipoleField(radius,0));
  const seconds=Math.abs(r.transferH)/torque;
  const available=r.end.time-r.release.time;
  return {torque,seconds,edLengthKm,edCurrentA,amps:available>0?edCurrentA*seconds/available:null};
}
