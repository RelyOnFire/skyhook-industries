import {EYE,bearingHeight, type Point3} from '../../visuals/capture-fitting.js';

export type TransferView={
  kind:'materials'|'equipment'|'water'|'mirrors';
  mode:'tether'|'tug'|'array';
  direction:'departure'|'arrival';
  progress:number;
};
const between=(t:number,a:number,b:number)=>Math.max(0,Math.min(1,(t-a)/(b-a)));
const ease=(t:number)=>t*t*(3-2*t);
const blend=(t:number,a:number,b:number)=>ease(between(t,a,b));

const outbound=[
  [0,'Payload approach'],[.32,'Aligning the capture eye'],[.40,'Inserting retention pin'],
  [.48,'Taking the load'],[.54,'Carrying payload'],[.72,'Unloading the pin'],
  [.77,'Retracting retention pin'],[.84,'Payload released'],
] as const;
const inbound=[
  [0,'Payload approach'],[.32,'Aligning the capture eye'],[.40,'Inserting retention pin'],
  [.48,'Taking the load'],[.54,'Bringing cargo inboard'],[.86,'Cargo secured'],
] as const;
const tugOut=[[0,'Tug departure'],[.58,'Clearing the outpost']] as const;
const tugIn=[[0,'Tug approach'],[.64,'Arrival at the outpost']] as const;
const array=[[0,'Mirror batch departure'],[.58,'Clearing the launch array']] as const;
function stages(t:TransferView){
  if(t.mode==='array')return array;
  if(t.mode==='tug')return t.direction==='arrival'?tugIn:tugOut;
  return t.direction==='arrival'?inbound:outbound;
}
export function transferPhase(t:TransferView){
  let label:string=stages(t)[0][1];
  for(const [at,value] of stages(t)){if(t.progress<at)break;label=value;}
  return label;
}
export function nextTransferPhaseAt(t:TransferView){
  return stages(t).find(([at])=>at>t.progress)?.[0]??1;
}

/** Local metres in the tip camera. Rates are per unit of shot progress.
 * A tracking carriage, compliant stop and opposed rollers illustrate one
 * possible successful transfer, independent of the campaign orbit solver. */
export function transferPose(t:TransferView){
  const u=Math.min(1,Math.max(0,t.progress)), departing=t.direction==='departure';
  const open={shoe:EYE.radius+EYE.tube-.10,grip:0};
  const head:Point3={x:0,y:0,z:0}, eye:Point3={x:0,y:0,z:0};
  if(t.mode!=='tether'){
    // The fly-by camera stays at the outpost. The unpowered mirror batch has
    // left the array, and tugs carry their own bus and propulsion equipment.
    const s=departing?u:1-u;
    eye.x=-.14+(departing?1:-1)*s*2.7;
    eye.y=.68+.45*s;eye.z=-.20-10*s*s;
    return {...open,head,eye,pin:0,engaged:false,yaw:-.32+.14*s,roll:.09+.05*s};
  }
  // The carrier matches the X velocity before contact. Only the stop
  // removes the remaining normal velocity, over a 120 mm compression.
  const touch=.34,seat=.40,v=7,track=-.76+v*(u-seat);
  const approach=Math.max(0,1-u/touch);
  head.x=track+3.08*approach**2;
  const zTime=Math.min(u,.54);
  eye.z=.18+1.6*(zTime-.54);
  head.z=eye.z+.46*approach**2;
  eye.x=track;
  const compression=between(u,touch,seat);
  eye.y=u<touch?-.10+4*(u-touch):.02-.12*(1-compression)**2;
  const pin=blend(u,.40,.48)*(departing?1-blend(u,.77,.84):1);
  const load=blend(u,.48,.54),unload=departing?blend(u,.72,.77):0;
  if(u>=seat)eye.y=.02*(1-load)+bearingHeight(0)*load*(1-unload);
  const grip=blend(u,.34,.39)*(1-blend(u,.54,.58))+
    (departing?blend(u,.68,.72)*(1-blend(u,.80,.84)):0);
  const shoe=EYE.radius+EYE.tube+Math.max(bearingHeight(0),u<touch?-.10:eye.y);
  // Brake after seating, keeping the load moving with the bearing.
  if(u>.54){
    const duration=departing?.12:.30,dt=Math.min(duration,u-.54);
    head.x=eye.x=.22+v*dt*(1-dt/(2*duration));
    const dz=Math.min(u-.54,.08);
    head.z=eye.z=.18+1.6*dz*(1-dz/.16)-.464*blend(u,.54,departing?.72:.90);
  }
  let roll=.18*approach**2;
  const yaw=approach?-.24*approach**2:0;
  if(departing&&u>.72){
    // Pivot about the bearing axis as the carriage runs out. The circular
    // eye can roll between the pads without changing pin clearance.
    const run=.09,speed=22,omega=-2.6,dt=Math.max(0,u-.75);
    const stroke=Math.min(dt,run),free=Math.max(0,u-.84);
    const x=.64+speed*stroke**2/(2*run);
    const brake=Math.min(free,.035);
    head.x=x+speed*brake*(1-brake/.07);
    eye.x=x;
    // Keep tracking in depth until the ring is clear of the rear cheek.
    // The Z bridge brakes later than the X bridge.
    const vz=-12,depth=-.22+vz*stroke**2/(2*run);
    const follow=Math.min(free,.034),zBrake=Math.min(free-follow,.045);
    head.z=depth+vz*(follow+zBrake*(1-zBrake/.09));
    eye.z=depth+vz*free;
    const spin=Math.min(u-.72,.06);
    roll=omega*(spin*spin/.12+Math.max(0,u-.78));
    if(free>0){
      // Coast the centre of mass, not the eye. Carry both translation and
      // angular velocity through separation. The accelerating tip curves
      // away from the free body in this frame. Nominal COM below fitting.
      const offset=1.5,a=omega*.09;
      eye.x+=speed*free+offset*(Math.sin(a)+omega*Math.cos(a)*free-Math.sin(roll));
      eye.y=offset*(Math.cos(roll)-Math.cos(a)+omega*Math.sin(a)*free)-44*free**2;
    }
  }
  return {head,eye,pin,shoe,grip,engaged:pin>=1-1e-8,yaw,roll};
}
