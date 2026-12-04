import {DEFAULT, EARTH, MU, type Design} from '../simulation/engine.js';
import {LAUNCH, LAUNCH_RELEASE_TIME} from './earth-launch-motion.js';
import {dot, magnitude, minus, plus, times, unit, type Vec} from './system-view/geometry.js';

export const LAUNCH_GEOGRAPHY = {latitude:28.5, longitude:-72} as const;
export const armInExteriorCamera:Vec = [-.59,.70,-.47];
export const earthRadiusKm = EARTH / 1000;
const radians = Math.PI / 180;
const siderealRate = 2 * Math.PI / 86164.1;
export type CameraDesign = Pick<Design,'spanKm'|'tipSpeedKms'> & Partial<Pick<Design,'altitudeKm'|'recovery'>>;
export const earthOrbitRate = (altitude = DEFAULT.altitudeKm) => Math.sqrt((MU / 1e9) / (earthRadiusKm + altitude) ** 3);
export const earthInclination = (design?:CameraDesign) => design?.recovery === 'electrodynamic' ? 0 : LAUNCH_GEOGRAPHY.latitude;
export const launchCameraDesign:CameraDesign = {
  spanKm:2 * LAUNCH.arm, altitudeKm:LAUNCH.hubAltitude,
  tipSpeedKms:LAUNCH.arm * (Math.PI / LAUNCH_RELEASE_TIME + earthOrbitRate(LAUNCH.hubAltitude)),
};

// Earth-fixed coordinates, with north along +Y and east at Greenwich along −Z.
// At the northern turning point the velocity is due east. Earth's rotation
// changes the subpoint longitude, while the orbital plane stays inertially fixed.
export function earthOrbitAxes(argument:number, seconds = 0, inclination:number = LAUNCH_GEOGRAPHY.latitude) {
  return progradeOrbitAxes(argument,inclination,LAUNCH_GEOGRAPHY.longitude*radians-siderealRate*seconds);
}

export function progradeOrbitAxes(argument:number,inclinationDegrees:number,lon:number) {
  const phi=inclinationDegrees*radians;
  const cl = Math.cos(lon), sl = Math.sin(lon), cp = Math.cos(phi), sp = Math.sin(phi);
  const crest:Vec = [cp*cl, sp, -cp*sl], east:Vec = [-sl, 0, -cl];
  const normal:Vec = [-sp*cl, cp, sp*sl];
  const c = Math.cos(argument), s = Math.sin(argument);
  return {radial:plus(times(crest,c),times(east,s)), forward:plus(times(crest,-s),times(east,c)), normal};
}

export function earthTipFrame(seconds:number, relativePhase:number, design:CameraDesign = DEFAULT, atHub = false) {
  const altitude = design.altitudeKm ?? DEFAULT.altitudeKm;
  const axes = earthOrbitAxes(seconds * earthOrbitRate(altitude), seconds, earthInclination(design));
  // Approximate subsolar point of the Atlantic observation on 10 September 2026.
  return tipFrame(axes,earthRadiusKm,altitude,design.spanKm/2,relativePhase,atHub,
    -83.2*radians-siderealRate*seconds,5.2*radians);
}

export function tipFrame(axes:ReturnType<typeof progradeOrbitAxes>,bodyRadius:number,altitude:number,
  armKm:number,relativePhase:number,atHub:boolean,sunLon:number,sunLat:number) {
  const arm = plus(times(axes.radial,Math.cos(relativePhase)),times(axes.forward,Math.sin(relativePhase)));
  const hub = times(axes.radial,bodyRadius + altitude);
  const offset = times(arm,armKm);
  const tip = minus(hub, offset), opposite = plus(hub, offset);
  const eye = atHub ? hub : tip, up = unit(eye);
  const right = times(axes.normal, -1);
  // +Z points aft. Local X × Y = Z in both camera renderers.
  const forward = unit([axes.normal[1]*up[2]-axes.normal[2]*up[1],
    axes.normal[2]*up[0]-axes.normal[0]*up[2],axes.normal[0]*up[1]-axes.normal[1]*up[0]]);
  const armPitch = Math.atan2(dot(arm,forward),dot(arm,up));
  const radius = magnitude(eye);
  const latitude = Math.asin(up[1]) / radians, longitude = Math.atan2(-up[2],up[0]) / radians;
  const sun:Vec = [Math.cos(sunLat)*Math.cos(sunLon),Math.sin(sunLat),-Math.cos(sunLat)*Math.sin(sunLon)];
  const aft = times(forward,-1);
  return {hub,tip,opposite,up,right,aft,latitude,longitude,height:radius / bodyRadius,
    altitude:radius-bodyRadius,armPitch,sun:[dot(sun,right),dot(sun,up),dot(sun,aft)] as Vec};
}
export type EarthFrame = ReturnType<typeof earthTipFrame>;

// The exterior lens looks along the load tapes, canted below their axis.
// The handling lens is mounted across the capture head and looks down on the eye.
export function earthMountPitch(frame:EarthFrame, handling:boolean, commissioned:boolean) {
  if (!commissioned) return -Math.acos(1/frame.height) - .08;
  const [x,y,z]=armInExteriorCamera;
  const fixedPitch=handling?-.21:Math.atan2(Math.hypot(x,z),y);
  return fixedPitch-frame.armPitch;
}
