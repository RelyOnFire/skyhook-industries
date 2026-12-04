import test from 'node:test';
import assert from 'node:assert/strict';
import {Vector3} from 'three';
import {DEFAULT,EDT_PRESET} from '../.lab-test/simulation/engine.js';
import {LAUNCH,LAUNCH_RELEASE_TIME,launchTetherAt} from '../.lab-test/campaign/earth-launch-motion.js';
import {LAUNCH_GEOGRAPHY,armInExteriorCamera,earthInclination,earthOrbitAxes,earthOrbitRate,earthTipFrame,launchCameraDesign} from '../.lab-test/campaign/earth-orbit.js';
import {earthExample,exampleDuration} from '../.lab-test/campaign/system-view/earth-example.js';
import {createEarthOptics} from '../.lab-test/campaign/system-view/earth-optics.js';
import {transferPose} from '../.lab-test/campaign/system-view/orbital-transfer-pose.js';

const near=(a,b,tol=1e-8)=>assert.ok(Math.abs(a-b)<tol,`${a} vs ${b}`);
const vec=v=>new Vector3(...v);

test('the Earth ground track leaves the Atlantic eastbound and never crosses either latitude limit',()=>{
  const {latitude,longitude}=LAUNCH_GEOGRAPHY,period=2*Math.PI/earthOrbitRate();
  const start=earthTipFrame(0,0);
  near(start.latitude,latitude);near(start.longitude,longitude);
  const one=earthTipFrame(1,0);
  assert.ok(one.longitude>start.longitude && one.latitude<start.latitude);
  const axes=earthOrbitAxes(0);
  near(vec(axes.radial).cross(vec(axes.forward)).dot(vec(axes.normal)),1);
  assert.ok(axes.normal[1]>0);
  near(earthTipFrame(period/4,0).latitude,0);
  near(earthTipFrame(period/2,0).latitude,-latitude);
  near(earthTipFrame(period,0).longitude,longitude-360*period/86164.1);
  for(let t=0;t<period*1.1;t+=17){
    assert.ok(Math.abs(earthTipFrame(t,t*.004).latitude)<=latitude+1e-9);
    near(earthTipFrame(t,t*.008,EDT_PRESET).latitude,0);
  }
  assert.equal(earthInclination(EDT_PRESET),0);
});

test('both arms remain in the orbital plane and the physical tapes point from the exterior camera to the hub',()=>{
  const optics=createEarthOptics();
  for(const a of [0,.4,1.3,2.7,Math.PI,4,5.7]){
    const f=earthTipFrame(432.1,a);
    const toHub=vec(f.hub).sub(vec(f.tip));
    near(toHub.length(),DEFAULT.spanKm/2);
    near(vec(f.opposite).distanceTo(vec(f.tip)),DEFAULT.spanKm);
    const world=vec(armInExteriorCamera).transformDirection(optics(f,false,true,0,0));
    const direction=vec(f.right).multiplyScalar(world.x).addScaledVector(vec(f.up),world.y).addScaledVector(vec(f.aft),world.z);
    near(direction.dot(toHub.normalize()),1);
    near(toHub.dot(vec(f.right)),0);
  }
});

test('the example seats the pin at the lower encounter and releases a free pallet at the upper encounter on the existing launch trajectory',()=>{
  const seen=new Set();
  for(let s=0;s<exampleDuration;s+=.02){const cue=earthExample(s);seen.add(cue.label);}
  for(const phase of ['Payload approach','Inserting retention pin','Carrying payload','Payload released'])assert.ok(seen.has(phase));
  const capture=earthExample(4),release=earthExample(11);
  near(capture.orbitSeconds,0);near(release.orbitSeconds,LAUNCH_RELEASE_TIME);
  assert.equal(transferPose(capture.transfer).engaged,true);
  assert.equal(transferPose(release.transfer).pin,0);
  for(const [cue,height] of [[capture,LAUNCH.pickupAltitude],[release,LAUNCH.hubAltitude+LAUNCH.arm]]){
    const f=earthTipFrame(cue.orbitSeconds,cue.relativePhase,launchCameraDesign);
    near(f.altitude,height);
    const old=launchTetherAt(cue.orbitSeconds);
    near(Math.hypot(old.tip.x,old.tip.y),Math.hypot(...f.tip));
  }
  assert.equal(earthExample(15).transfer,null);
  assert.equal(earthExample(exampleDuration).transfer,null);
  assert.deepEqual(earthExample(exampleDuration+10),earthExample(exampleDuration));
});
