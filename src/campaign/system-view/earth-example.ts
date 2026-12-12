import {LAUNCH_RELEASE_TIME} from '../earth-launch-motion.js';
import {earthOrbitRate, launchCameraDesign} from '../earth-orbit.js';
import {transferPhase, type TransferView} from './orbital-transfer-pose.js';

// Wall seconds, handling progress, physical seconds from the lower encounter.
// The pin is seated near the low pass. Only the long loaded swing is heavily
// time-compressed. Separation occurs at the upper pass in this same orbit.
const cues = [[0,0,-15],[2,.32,-4],[3,.40,-1],[4,.48,0],[5,.54,4],
  [9,.72,LAUNCH_RELEASE_TIME-4],[10,.77,LAUNCH_RELEASE_TIME-1],
  [11,.84,LAUNCH_RELEASE_TIME],[14,1,LAUNCH_RELEASE_TIME+18]] as const;
export const exampleDuration = 19;
export function earthExample(seconds:number) {
  const local = Math.max(0, Math.min(exampleDuration, seconds));
  let progress = 1, orbitSeconds = LAUNCH_RELEASE_TIME + 18 + Math.max(0,local-14)*24;
  for (let i=1;i<cues.length;i++) {
    const [end,p1,t1]=cues[i];
    if (local>end) continue;
    const [begin,p0,t0]=cues[i-1], t=(local-begin)/(end-begin);
    // Match the slopes on either side of contact and separation, even
    // when neighbouring shots compress different amounts of viewing time.
    const slope=(j:number)=>{
      const lo=cues[Math.max(0,j-1)],hi=cues[Math.min(cues.length-1,j+1)];
      return (hi[1]-lo[1])/(hi[0]-lo[0]);
    };
    progress=p0+(p1-p0)*t*t*(3-2*t)+(end-begin)*t*(1-t)*((1-t)*slope(i-1)-t*slope(i));
    const ease=i===5?t*t*(3-2*t):t;
    orbitSeconds=t0+(t1-t0)*ease;
    break;
  }
  const transfer:TransferView|null = local<14 ? {kind:'equipment',direction:'departure',mode:'tether',progress} : null;
  const spin=2*launchCameraDesign.tipSpeedKms/launchCameraDesign.spanKm;
  return {transfer,orbitSeconds,relativePhase:orbitSeconds*(spin-earthOrbitRate(launchCameraDesign.altitudeKm)),
    label:transfer?transferPhase(transfer):'Full tether · payload clear'};
}
