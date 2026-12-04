import * as T from 'three';
import {workshop,vec} from '../../visuals/FlightHardware.js';

/** Inspection optics and their wiring travel with the capture head. The
 * camera sleeve looks down beside the open fork, outside the payload envelope. */
export function createTipInstruments(){
  const w=workshop(),alloy=w.finish('Inspection bracket','#9ba7ac',.67,.35),
    seal=w.finish('Harness jackets','#222c31',.24,.49),china=w.finish('Optical enclosure','#d9d8c9',.23,.52),
    gold=w.finish('Cable connectors','#ac895d',.61,.39),glass=w.finish('Inspection lens','#1e3944',.51,.19);
  w.box(.30,1.47,.31,.41,.42,.14,alloy);
  w.box(.36,1.47,.424,.31,.34,.12,seal);
  w.box(.364,1.47,.489,.29,.30,.055,china);
  for(const x of [.24,.485])for(const y of [1.35,1.59]){
    w.rod(vec(x,y,.514),vec(x,y,.527),.021,alloy,.021,6);
  }
  w.rod(vec(.36,1.40,.43),vec(.423,1.12,.54),.105,seal,.104,24);
  w.rod(vec(.423,1.12,.54),vec(.439,1.05,.566),.113,alloy,.126,24);
  w.rod(vec(.439,1.05,.566),vec(.442,1.036,.572),.099,glass,.092,24);
  // One insulated power harness and a thinner signal cable run to plugs just
  // above the bearing assembly. Keep both behind the open receiving sleeve.
  const path=[vec(.43,1.58,.40),vec(.48,1.69,.39),vec(.45,1.88,.27),vec(.30,1.98,.25),vec(.105,2.035,.25)];
  for(const [side,r,mat] of [[0,.026,seal],[.053,.014,gold]] as const){
    const points=path.map(p=>vec(p.x+side,p.y,p.z+.011*side));
    w.part(new T.TubeGeometry(new T.CatmullRomCurve3(points),18,r,7,false),mat);
  }
  for(const y of [1.76,1.81,1.86]){
    w.box(.455,y,.315,.108,.023,.089,alloy);
  }
  w.rod(vec(.33,1.7,-.21),vec(.42,1.67,-.16),.063,gold,.058,8);
  w.bake();w.group.traverse(o=>{if(o instanceof T.Mesh){o.castShadow=true;o.receiveShadow=true;}});
  return w;
}
