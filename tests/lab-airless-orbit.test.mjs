import test from 'node:test';
import assert from 'node:assert/strict';
import {Vector3} from 'three';
import {airlessOrbits,airlessTipFrame} from '../.lab-test/campaign/airless-orbit.js';
import {armInExteriorCamera} from '../.lab-test/campaign/earth-orbit.js';
import {lunarTetherAt,LUNAR_LAUNCH,LUNAR_RELEASE_TIME} from '../.lab-test/campaign/lunar-launch-motion.js';
import {createEarthOptics} from '../.lab-test/campaign/system-view/earth-optics.js';

const near=(actual,expected,tol=1e-8)=>assert.ok(Math.abs(actual-expected)<tol,`${actual} vs ${expected}`);
const optics=createEarthOptics();
for(const [site,orbit] of Object.entries(airlessOrbits)){
  test(`${site}: prograde track, camera altitude and load tape point to the same hardware`,()=>{
    const period=2*Math.PI/orbit.orbitalRate;
    const initial=airlessTipFrame(site,0,0),one=airlessTipFrame(site,1,0);
    assert.ok(one.longitude>initial.longitude);
    const farthestHorizon=Math.acos(orbit.radiusKm/(orbit.radiusKm+orbit.altitudeKm+orbit.armKm))*180/Math.PI;
    assert.ok(orbit.inclinationDeg+farthestHorizon<61.875,'4K orbital strip covers even the highest tip horizon');
    near(initial.altitude,orbit.altitudeKm-orbit.armKm);
    near(airlessTipFrame(site,0,Math.PI).altitude,orbit.altitudeKm+orbit.armKm);
    near(airlessTipFrame(site,0,0,true).altitude,orbit.altitudeKm);
    for(let i=0;i<600;i++){
      const t=period*i/600,phase=t*(orbit.spinRate-orbit.orbitalRate),f=airlessTipFrame(site,t,phase);
      assert.ok(Math.abs(f.latitude)<=orbit.inclinationDeg+1e-9);
      assert.ok(f.altitude>=orbit.altitudeKm-orbit.armKm-1e-8);
      const hubward=new Vector3(...f.hub).sub(new Vector3(...f.tip)).normalize();
      const direction=new Vector3(...armInExteriorCamera).transformDirection(optics(f,false,true,0,0));
      const fixed=new Vector3(...f.right).multiplyScalar(direction.x)
        .addScaledVector(new Vector3(...f.up),direction.y).addScaledVector(new Vector3(...f.aft),direction.z);
      near(fixed.dot(hubward),1);
    }
  });
}
test('lunar capture and release match the launcher model radii through the loaded swing',()=>{
  const o=airlessOrbits.moon;
  for(let i=0;i<=40;i++){
    const t=LUNAR_RELEASE_TIME*i/40,sample=lunarTetherAt(t);
    const f=airlessTipFrame('moon',t,(o.spinRate-o.orbitalRate)*t);
    near(f.altitude,Math.hypot(sample.tip.x,sample.tip.y)-LUNAR_LAUNCH.radius);
  }
});
