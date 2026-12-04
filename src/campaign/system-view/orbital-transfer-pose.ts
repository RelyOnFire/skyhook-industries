import {bearingHeight, type Point3} from '../../visuals/capture-fitting.js';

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

/** Positions in the tip assembly's metre frame. The load eye approaches the
 * gap edge-on, stops before pin travel and unloads the bearing before release.
 * This shot illustrates a successful handoff recorded by the campaign. */
export function transferPose(t:TransferView){
  const u=Math.min(1,Math.max(0,t.progress)), departing=t.direction==='departure';
  const head:Point3={x:0,y:0,z:0}, eye:Point3={x:0,y:0,z:0};
  if(t.mode!=='tether'){
    // The fly-by camera stays at the outpost. The unpowered mirror batch has
    // left the array, and tugs carry their own bus and propulsion equipment.
    const s=departing?u:1-u;
    eye.x=-.14+(departing?1:-1)*s*2.7;
    eye.y=.68+.45*s;eye.z=-.20-10*s*s;
    return {head,eye,pin:0,engaged:false,yaw:-.32+.14*s,roll:.09+.05*s};
  }
  const catchUp=blend(u,0,.32), carry=blend(u,.49,departing?.72:.90);
  head.x=-.48+.33*catchUp+1.00*carry;
  head.z=.05+.13*catchUp-.40*carry;
  const toEye=1-blend(u,0,.38);
  // Stay between the fork cheeks at the end of approach. Offset in Z has
  // already gone to zero by the time the ring reaches the open mouth.
  eye.x=head.x-3.05*toEye;
  eye.y=-1.52*toEye;
  eye.z=head.z-.82*(1-blend(u,0,.26));
  const pin=blend(u,.40,.48)*(departing?1-blend(u,.77,.84):1);
  const loaded=blend(u,.48,.54)*(departing?1-blend(u,.72,.77):1);
  eye.y+=bearingHeight(0)*loaded;
  const free=departing?between(u,.84,1):0;
  eye.x+=free*4.2;eye.y-=free*.86;eye.z-=free*free*2.4;
  return {head,eye,pin,engaged:pin>=1-1e-8,yaw:-.24*toEye+.16*free,roll:.11*toEye-.12*free};
}

/** Counterrotation of the horizon as the freely rotating tip carries the
 * load past the camera. Phobos' fixed anchor has no rotovator sweep. */
export function transferBank(t:TransferView,anchored:boolean){
  return t.mode==='tether'&&!anchored?.43*blend(t.progress,.10,.95):0;
}
