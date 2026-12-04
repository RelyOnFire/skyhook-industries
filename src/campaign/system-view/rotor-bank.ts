import {DEFAULT,LUNAR_DEFAULT} from '../../simulation/engine.js';
import {earthOrbitRate, LAUNCH_GEOGRAPHY, type CameraDesign} from '../earth-orbit.js';
import type {SiteId} from '../model.js';

export const DEFAULT_ROTOR_TIME_SCALE=24;

type RotorDesign=CameraDesign;
type RotorShot={site:SiteId;commissioned:boolean;rotorDesign?:RotorDesign;rotorTimeScale?:number};

export const opticalFrames={
  earth:   {body:'earth', radius:6371, distance:6371+DEFAULT.altitudeKm, latitude:LAUNCH_GEOGRAPHY.latitude, longitude:LAUNCH_GEOGRAPHY.longitude, period:2*Math.PI/earthOrbitRate()},
  moon:    {body:'moon', radius:1737.4, distance:1937.4, latitude:4, longitude:148.36, period:7650},
  mercury: {body:'mercury', radius:2439.7, distance:2760, latitude:7, longitude:-41, period:6140},
  ceres:   {body:'ceres', radius:469.7, distance:565, latitude:4, longitude:80, period:10750},
} as const;

const photoHalf=Math.tan(27*Math.PI/180)*1.07;
export function mountingPitch(site:Exclude<SiteId,'phobos'>){
  const frame=opticalFrames[site];
  return -Math.acos(frame.radius/frame.distance)-(site==='earth'||site==='moon'?Math.atan(.376*photoHalf):.15);
}
export function mountingRoll(site:Exclude<SiteId,'phobos'>){
  return site==='earth'?-.16:site==='moon'?.20:-.115;
}

/** Elevation of the optical axis relative to the local horizontal. Apply the
 * same gimbal, transverse spin, mechanical cant and mount pitch as the GPU. */
export function boresightElevation(site:Exclude<SiteId,'phobos'>,phase:number,yaw:number,pitch:number){
  const x=-Math.cos(pitch)*Math.sin(yaw), y=Math.sin(pitch), z=-Math.cos(pitch)*Math.cos(yaw);
  const c=Math.cos(phase),s=Math.sin(phase),roll=mountingRoll(site),mount=mountingPitch(site);
  const afterSpinY=y*c+z*s,afterSpinZ=z*c-y*s;
  const afterRollY=x*Math.sin(roll)+afterSpinY*Math.cos(roll);
  return Math.asin(Math.max(-1,Math.min(1,Math.cos(mount)*afterRollY-Math.sin(mount)*afterSpinZ)));
}

/** The mount is bolted to a freely turning tether. The limb is measured in
 * the rotating local orbital frame, so subtract the orbit's angular rate
 * from the tether's inertial angular rate (tip speed divided by half-span).
 * These are representative camera orbits, separate from the freight clock. */
export function createRotorBank(){
  let site:SiteId|undefined,wasCommissioned=false,previousSeconds=0,angle=0;
  return (shot:RotorShot,seconds:number)=>{
    if(site!==shot.site||wasCommissioned!==shot.commissioned||seconds<previousSeconds)angle=0;
    else if(shot.commissioned&&shot.site!=='phobos'){
      const design=shot.site==='earth'&&shot.rotorDesign?shot.rotorDesign:shot.site==='moon'?LUNAR_DEFAULT:DEFAULT;
      const orbitRate=shot.site==='earth'?earthOrbitRate(design.altitudeKm):2*Math.PI/opticalFrames[shot.site].period;
      const rate=2*design.tipSpeedKms/design.spanKm-orbitRate;
      angle+=(seconds-previousSeconds)*rate*(shot.rotorTimeScale??DEFAULT_ROTOR_TIME_SCALE);
    }
    site=shot.site;wasCommissioned=shot.commissioned;previousSeconds=seconds;
    return angle;
  };
}
