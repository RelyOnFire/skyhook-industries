import * as T from 'three';
import {makeGrapple} from '../capture/Grapple.js';
import {createTipInstruments,createCaptureStop} from './orbital-head.js';
import {createOrbitalFreight} from './orbital-freight.js';
import {transferPose,type TransferView} from './orbital-transfer-pose.js';
import type {OrbitalShot} from './orbital-camera.js';

export function createOrbitalTransfer(){
  const group=new T.Group();
  let grapple:ReturnType<typeof makeGrapple>|undefined;
  let scope:ReturnType<typeof createTipInstruments>|undefined;
  let stop:ReturnType<typeof createCaptureStop>|undefined;
  let cargo:ReturnType<typeof createOrbitalFreight>|undefined,lastCargo='';
  return {group,update(t:TransferView,cargoPresent=true){
    const pose=transferPose(t),hasGrapple=t.mode==='tether';
    if(hasGrapple&&!grapple){
      grapple=makeGrapple();scope=createTipInstruments();
      stop=createCaptureStop();scope.group.add(stop.group);
      grapple.base.add(scope.group);group.add(grapple.base);
    }
    if(grapple){
      grapple.base.visible=hasGrapple;
      if(hasGrapple){
        grapple.pose(pose.head.x,pose.head.z,pose.pin);
        scope!.group.position.set(pose.head.x,0,pose.head.z);
        stop!.pose(pose.shoe,pose.grip);
      }
    }
    if(cargo)cargo.group.visible=cargoPresent;
    if(!cargoPresent){group.updateMatrixWorld(true);return;}
    const key=t.kind+(t.mode==='tug'?'/tug':'');
    if(!cargo||key!==lastCargo){
      if(cargo){group.remove(cargo.group);cargo.dispose();}
      cargo=createOrbitalFreight(t.kind,t.mode==='tug');group.add(cargo.group);
      cargo.group.traverse(o=>{if(o instanceof T.Mesh){o.castShadow=true;o.receiveShadow=true;}});
      lastCargo=key;
    }
    cargo.group.position.set(pose.eye.x,pose.eye.y,pose.eye.z);
    cargo.group.rotation.set(0,pose.yaw,pose.roll,'ZXY');
    group.updateMatrixWorld(true);
  },dispose(){grapple?.dispose();scope?.dispose();stop?.dispose();cargo?.dispose();}};
}

const target=new T.Vector3(),eye=new T.Vector3(),down=new T.Vector3(.08,-.13,0);
/** One independent optics head near the handoff terminus. The full guide bus
 * seen by the normal orbital camera would physically be in a different place.
 * The two renderers share perspective, eye location and cargo coordinates. */
export function configureTransferCamera(view:T.PerspectiveCamera,shot:OrbitalShot,aspect:number){
  const tether=shot.transfer?.mode==='tether';
  const narrow=Math.max(1,.83/aspect);
  eye.set(tether?3.0:2.1,tether?.77:.71,tether?5.25:5.75).multiplyScalar(narrow);
  target.copy(down);
  if(!tether)target.set(.04,-1.03,-.31);
  view.position.copy(eye).add(target);view.up.set(0,1,0);view.lookAt(target);
  view.rotateZ(tether?-.12:.055);
  view.rotateY(T.MathUtils.clamp(shot.yaw,-.55,.55)*.76);
  view.rotateX(T.MathUtils.clamp(shot.pitch,-.32,.32)*.76);
  const zoom=T.MathUtils.clamp(shot.zoom,.72,2.15);
  const fov=T.MathUtils.radToDeg(2*Math.atan(Math.tan(T.MathUtils.degToRad(54)*.5)/zoom));
  if(view.aspect!==aspect||view.fov!==fov){view.aspect=aspect;view.fov=fov;view.updateProjectionMatrix();}
  view.updateMatrixWorld();
}
