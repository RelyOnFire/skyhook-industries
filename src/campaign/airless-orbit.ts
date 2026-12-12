import {MOON_ENV} from '../simulation/environment.js';
import {progradeOrbitAxes,tipFrame} from './earth-orbit.js';
import {LUNAR_GEOGRAPHY,LUNAR_LAUNCH,LUNAR_RAIL,LUNAR_RELEASE_TIME} from './lunar-launch-motion.js';

export type AirlessSite='moon'|'mercury'|'ceres';
const tau=2*Math.PI,rad=Math.PI/180;
function orbit(radiusKm:number,altitudeKm:number,armKm:number,mu:number,rotationRate:number,
  inclinationDeg:number,longitudeDeg:number,spinRate:number,argumentAtPickup=0) {
  return {radiusKm,altitudeKm,armKm,rotationRate,inclinationDeg,longitudeDeg,spinRate,argumentAtPickup,
    orbitalRate:Math.sqrt(mu/(radiusKm+altitudeKm)**3)};
}
const lunarOrbitRate=Math.sqrt(LUNAR_LAUNCH.mu/(LUNAR_LAUNCH.radius+LUNAR_LAUNCH.hubAltitude)**3);
// The lunar launcher points east from the near side at Hadley. Its tip meets
// the coasting pallet farther along that same orbital plane.
const hadleyToPickup=-Math.atan2(LUNAR_RAIL.start.x,LUNAR_RAIL.start.y);
export const airlessOrbits={
  moon:orbit(LUNAR_LAUNCH.radius,LUNAR_LAUNCH.hubAltitude,LUNAR_LAUNCH.arm,LUNAR_LAUNCH.mu,
    MOON_ENV.rotationRate,LUNAR_GEOGRAPHY.latitude,LUNAR_GEOGRAPHY.longitude,lunarOrbitRate+Math.PI/LUNAR_RELEASE_TIME,hadleyToPickup),
  // Mercury and Ceres are representative optical mounts. These arm lengths
  // and inclinations illustrate the campaign terminals. Keplerian mean motion
  // uses GM in km³/s² (JPL SSD astrodynamic parameters and Dawn gravity).
  mercury:orbit(2439.7,320.3,100,22031.86855,tau/(58.6462*86400),7,-41,.4/100),
  ceres:orbit(469.7,95.3,40,62.63,tau/(9.074*3600),4,80,.16/40),
};
export function airlessOrbitAxes(site:AirlessSite,argument:number,seconds=0) {
  const o=airlessOrbits[site];
  return progradeOrbitAxes(argument+o.argumentAtPickup,o.inclinationDeg,o.longitudeDeg*rad-seconds*o.rotationRate);
}
export function airlessTipFrame(site:AirlessSite,seconds:number,relativePhase:number,atHub=false) {
  const o=airlessOrbits[site],axes=airlessOrbitAxes(site,seconds*o.orbitalRate,seconds);
  // A fixed illustrative Sun illuminates the departure region obliquely.
  return tipFrame(axes,o.radiusKm,o.altitudeKm,o.armKm,relativePhase,atHub,
    (o.longitudeDeg-35)*rad-seconds*o.rotationRate,0);
}
