import {Euler, Matrix4} from 'three';
import {armInExteriorCamera,earthMountPitch, type EarthFrame} from '../earth-orbit.js';

// Camera-space rays look down −Z. Compose the mechanical mounting angle on
// the orbital cross-track axis, then apply the camera operator's pan and tilt.
export function createEarthOptics() {
  const basis = new Matrix4(), cant = new Matrix4(), gimbal = new Matrix4();
  const armYaw=Math.atan2(armInExteriorCamera[0],-armInExteriorCamera[2]);
  const euler = new Euler(0,0,0,'YXZ');
  return (frame:EarthFrame, handling:boolean, commissioned:boolean, yaw:number, pitch:number) => {
    const gain=handling?.76:1;
    basis.makeRotationX(earthMountPitch(frame,handling,commissioned));
    cant.makeRotationFromEuler(euler.set(0,handling?0:commissioned?armYaw:0,handling?-.12:0,'YXZ'));
    gimbal.makeRotationFromEuler(euler.set(pitch*gain,yaw*gain,0,'YXZ'));
    return basis.multiply(cant).multiply(gimbal);
  };
}
