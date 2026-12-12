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

// A sliding crown stop absorbs approach motion. Two rollers clamp the
// front and back faces of the ring during pin travel and open under load.
export function createCaptureStop(){
  const housing=workshop(),slider=workshop();
  const alloy=housing.finish('Damper cylinder','#c3cdd5',.46,.32),
    dark=housing.finish('Contact pads','#303941',.24,.54),
    amber=housing.finish('Moving yoke','#eba94d',.38,.36);
  housing.rod(vec(0,.63,0),vec(0,1,0),.105,alloy);
  for(const y of [.64,.69,.87])housing.rod(vec(0,y,0),vec(0,y+.024,0),.115,dark);
  slider.rod(vec(0,.05,0),vec(0,.70,0),.057,alloy);
  slider.box(0,.016,0,.22,.032,.12,dark);
  slider.box(0,.061,0,.24,.058,.30,amber);
  housing.bake();slider.bake();housing.group.add(slider.group);
  const jaws=[-1,1].map(side=>{
    const jaw=workshop();
    jaw.box(0,.005,0,.08,.113,.044,alloy);
    jaw.rod(vec(-.084,-.070,0),vec(.084,-.070,0),.034,dark);
    jaw.rod(vec(-.091,-.070,0),vec(.091,-.070,0),.018,amber);
    jaw.bake();slider.group.add(jaw.group);
    return {jaw,side};
  });
  return {group:housing.group,pose(height:number,grip:number){
    slider.group.position.y=height;
    for(const {jaw,side} of jaws)jaw.group.position.z=side*(.104+.054*(1-grip));
  },dispose(){for(const {jaw} of jaws)jaw.dispose();slider.dispose();housing.dispose();}};
}
