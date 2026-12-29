import * as T from 'three';
import {vec,workshop} from '../../visuals/FlightHardware.js';
import type {EarthFrame} from '../earth-orbit.js';

// Unit length = one arm. Fittings and ribbon widths are magnified for readability.
export function createSpanRig(){
  const w=workshop(),load=workshop(),view=new T.PerspectiveCamera(36,1,.1,12);
  const alloy=w.finish('Titanium','#c0d0dc',.38,.36),white=w.finish('Ceramic','#ffffed',.15,.42),
    graphite=w.finish('Backing','#202a37',.36,.44),foil=w.finish('Collars','#f7a44d',.38,.38),
    cells=w.finish('Photovoltaics','#22568b',.4,.32);
  const drum=(a:number,b:number,r:number,m:T.Material,r2=r)=>w.rod(vec(0,a,0),vec(0,b,0),r,m,r2,12);
  drum(-.096,.096,.064,white);
  drum(-.029,.029,.071,graphite);
  for(const s of [-1,1]){
    w.box(.18*s,0,0,.26,.014,.014,alloy);
    for(let i=0;i<4;i++){
      const x=s*(.133+i*.059);
      w.box(x,0,.01,.058,.116,.008,alloy);
      w.box(x,0,.015,.053,.108,.005,cells);
      for(const y of [-.027,0,.027])w.box(x,y,.019,.053,.002,.002,graphite);
    }
    drum(.07*s,.09*s,.067,foil);
    drum(.096*s,.15*s,.055,alloy,.022);
    w.box(0,.535*s,0,.039,.78,.009,graphite);
    for(const x of [-.014,-.005,.005,.014])w.box(x,.535*s,.006,.007,.78,.006,white);
    for(let i=0;i<6;i++)w.box(0,s*(.19+i*.14),.003,.045,.009,.021,foil);
    drum(.92*s,.96*s,.022,alloy,.061);
    drum(.96*s,1*s,.06,s<0?foil:white);
    drum(1*s,1.02*s,.049,graphite);
    for(const x of [-.038,.038])w.box(x,1.039*s,0,.018,.052,.045,alloy);
  }
  const wrap=load.finish('Cargo blanket','#ffac50',.24,.42);
  load.box(0,-1.102,0,.121,.112,.103,wrap);
  for(const y of [-1.06,-1.14])load.box(0,y,0,.13,.012,.11,white);
  w.bake();load.bake();w.group.add(load.group);
  function point(hub:EarthFrame,phase:number,aspect:number,yaw:number,pitch:number,zoom:number,loaded:boolean){
    load.group.visible=loaded;
    w.group.rotation.z=-phase;
    view.position.set(.56+3*yaw,2.52+3*pitch,2.85);
    view.lookAt(0,0,0);view.rotateZ(.24);
    view.aspect=aspect;
    view.fov=T.MathUtils.radToDeg(2*Math.atan(1.48/(view.position.length()*Math.min(1,aspect)*zoom)));
    view.updateProjectionMatrix();view.updateMatrixWorld();
    // Translate the observer from the hub along the orbital triad. Rebuild
    // the local horizon and sunlight for the same eye used to project the rig.
    const axes=new T.Matrix4().makeBasis(vec(...hub.right),vec(...hub.up),vec(...hub.aft));
    const orbit=new T.Matrix4().makeBasis(vec(...hub.aft).negate(),vec(...hub.up),vec(...hub.right));
    const center=vec(...hub.hub),arm=center.distanceTo(vec(...hub.tip));
    const eye=view.position.clone().multiplyScalar(arm).applyMatrix4(orbit).add(center);
    const height=hub.height*eye.length()/center.length(),up=eye.normalize();
    const aft=vec(...hub.right).cross(up).normalize(),right=up.clone().cross(aft);
    const local=new T.Matrix4().makeBasis(right,up,aft).transpose();
    const sun=vec(...hub.sun).applyMatrix4(axes).applyMatrix4(local);
    const frame:EarthFrame={...hub,height,up:up.toArray(),aft:aft.toArray(),right:right.toArray(),sun:sun.toArray()};
    const basis=local.multiply(orbit).multiply(new T.Matrix4().makeRotationFromQuaternion(view.quaternion));
    return {frame,basis};
  }
  return {group:w.group,view,point,dispose(){w.dispose();load.dispose();}};
}
export type SpanRig=ReturnType<typeof createSpanRig>;
