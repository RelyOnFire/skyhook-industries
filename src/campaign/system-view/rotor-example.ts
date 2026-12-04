import {airlessOrbits,type AirlessSite} from '../airless-orbit.js';
import {earthExample} from './earth-example.js';
import type {TransferView} from './orbital-transfer-pose.js';

export const exampleCargo={
  earth:{kind:'equipment',label:'3 t equipment',description:'Eastbound over the Atlantic. The lower tip receives the equipment pallet and carries it to the upper release.'},
  moon:{kind:'materials',label:'Construction material',description:'The lunar launcher sends a pallet east from Hadley. Watch the lunavator take the load and release it at the upper pass.'},
  mercury:{kind:'equipment',label:'Equipment pallet',description:'An equipment pallet aligns with the rotating tip for dispatch. Mercury’s mirror batches use a separate launch array.'},
  ceres:{kind:'water',label:'Water tank',description:'A tank of water from the belt outpost meets the lower tip. The pin takes its load for the swing to release.'},
} satisfies Record<AirlessSite|'earth',{kind:TransferView['kind'];label:string;description:string}>;

export function rotorExample(site:AirlessSite|'earth',seconds:number){
  const cue=earthExample(seconds);
  if(site==='earth')return cue;
  const orbit=airlessOrbits[site];
  // Retain the screen time for the grapple operation at each body. A half
  // turn of its own rotor determines the physical interval between encounters.
  return {...cue,orbitSeconds:cue.relativePhase/(orbit.spinRate-orbit.orbitalRate),
    transfer:cue.transfer?{...cue.transfer,kind:exampleCargo[site].kind}:null};
}
