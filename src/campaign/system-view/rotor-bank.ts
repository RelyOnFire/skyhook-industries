import {DEFAULT,LUNAR_DEFAULT,type Design} from '../../simulation/engine.js';
import type {SiteId} from '../model.js';
import {transferBank,type TransferView} from './orbital-transfer-pose.js';

type RotorDesign=Pick<Design,'tipSpeedKms'|'spanKm'>;
type RotorShot={site:SiteId;commissioned:boolean;rotorDesign?:RotorDesign;transfer?:TransferView|null};

/** Inertial spin used to initialise a Flight Studio run (tip speed / half-span).
 * The onboard camera uses this as a representative bank, not a propagated
 * six-degree-of-freedom attitude. Mercury and Ceres use the reference rotor. */
function rotorRate(site:SiteId,earthDesign?:RotorDesign){
  const design=site==='earth'&&earthDesign?earthDesign:site==='moon'?LUNAR_DEFAULT:DEFAULT;
  return 2*design.tipSpeedKms/design.spanKm;
}

/** Keep the camera attached to its mount: only the horizon banks. Integrating
 * the extra sweep during the time-compressed transfer preserves its final
 * attitude on return to idle, on the next handoff and across a graphics reset. */
export function createRotorBank(){
  let site:SiteId|undefined,wasCommissioned=false,previousSeconds=0,previousSweep=0,angle=0;
  return (shot:RotorShot,seconds:number)=>{
    const free=shot.commissioned&&shot.site!=='phobos';
    const sweep=free&&shot.transfer?transferBank(shot.transfer,false):0;
    if(site!==shot.site||wasCommissioned!==shot.commissioned||seconds<previousSeconds)angle=0;
    else if(free&&seconds>previousSeconds){
      angle+=(seconds-previousSeconds)*rotorRate(shot.site,shot.rotorDesign)+Math.max(0,sweep-previousSweep);
    }
    site=shot.site;wasCommissioned=shot.commissioned;previousSeconds=seconds;previousSweep=sweep;
    return angle;
  };
}

/** Extent of the visible screen in the photograph's rotated coordinates. */
export function rotatedViewport(width:number,height:number,bank:number){
  const c=Math.abs(Math.cos(bank)),s=Math.abs(Math.sin(bank));
  return {width:width*c+height*s,height:width*s+height*c};
}
