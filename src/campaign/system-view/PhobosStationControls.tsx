import "./phobos-stations.css";
import {PHOBOS_DEFAULT} from '../../simulation/phobos.js';
import {MARSWARD_CLEARANCE_KM, type PhobosLens} from './phobos-optics.js';

const stations = [
  ['handling','Handoff sequence'],
  ['orbit','Mars orbit'],
  ['anchor','Anchor profile'],
  ['terminal','Outward berth'],
  ['marsward','Mars-facing berth'],
] as const;

export default function PhobosStationControls({lens,example,onChange}:{
  lens:PhobosLens;example:boolean;onChange:(lens:PhobosLens)=>void;
}){
  return <section className="phobos-stations" aria-label="Phobos station cameras">
    <div role="group" aria-label="Phobos viewpoints">
      {stations.filter(([id])=>example||id!=='handling').map(([id,label])=>
        <button key={id} type="button" aria-pressed={lens===id} onClick={()=>onChange(id)}>{label}</button>)}
    </div>
    <small>{lens==='orbit'?'View from above the north pole. Phobos circles Mars in about 7 h 39 min, keeping the same face toward Mars.':lens==='marsward'?`Ground track over Mars · ${MARSWARD_CLEARANCE_KM} km clearance · 24× terrain time-lapse`:
      lens==='terminal'?`Looking down the radial · ${PHOBOS_DEFAULT.outwardKm.toLocaleString('en-US')} km from the surface of Phobos`:
      lens==='anchor'?'The two fixed arms share the Mars–Phobos radial.':'Outward capture · Mars orbit · Mars-facing release'}</small>
  </section>;
}
