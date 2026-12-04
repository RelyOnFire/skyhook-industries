import test from 'node:test';
import assert from 'node:assert/strict';
import {createRotorBank,DEFAULT_ROTOR_TIME_SCALE,opticalFrames} from '../.lab-test/campaign/system-view/rotor-bank.js';
import {airlessOrbits} from '../.lab-test/campaign/airless-orbit.js';
const earth={site:'earth',commissioned:true};
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-10,`${a} vs ${b}`);
const earthOrbitRate=2*Math.PI/opticalFrames.earth.period;

test('the design sets end-over-end spin relative to the planet, at the selected optical clock speed',()=>{
  const bank=createRotorBank();near(bank(earth,0),0);
  const fiveSeconds=(.004-earthOrbitRate)*5*DEFAULT_ROTOR_TIME_SCALE;
  near(bank(earth,5),fiveSeconds);
  assert.ok(fiveSeconds>15*Math.PI/180,'Earth should sweep noticeably in the first five seconds');
  const larger={...earth,rotorTimeScale:1,rotorDesign:{spanKm:1000,tipSpeedKms:1.5}};
  near(bank(larger,10),fiveSeconds+5*(.003-earthOrbitRate));
  near(bank(larger,10),bank({...larger,pitch:.3},10));
});

test('recorded transfers start and end without resetting or artificially adding spin',()=>{
  const clock=createRotorBank(),steady=createRotorBank();
  for(const [seconds,progress] of [[0,null],[1,0],[6,.55],[10,1],[10,null],[25,null],[117,.6]]){
    const shot=progress===null?earth:{...earth,transfer:{kind:'equipment',mode:'tether',direction:'arrival',progress}};
    near(clock(shot,seconds),steady(earth,seconds));
  }
});

test('watching from the stationary Phobos anchor or an unbuilt site does not turn the optical horizon',()=>{
  const bank=createRotorBank(),survey={...earth,commissioned:false};
  near(bank(earth,0),0);
  assert.ok(bank(earth,15)>1);
  near(bank({...earth,site:'phobos'},0),0);
  near(bank({...earth,site:'phobos'},400),0);
  near(bank(survey,0),0);near(bank(survey,60),0);
  near(bank(earth,60),0);
});

test('Moon, Mercury and Ceres cross both the ground-facing and sky-facing sectors in one optical revolution',()=>{
  for(const site of ['moon','mercury','ceres']){
    const camera=createRotorBank(),shot={site,commissioned:true};
    const speed=(airlessOrbits[site].spinRate-2*Math.PI/opticalFrames[site].period)*DEFAULT_ROTOR_TIME_SCALE;
    near(camera(shot,0),0);
    for(const angle of [Math.PI/2,Math.PI,3*Math.PI/2,2*Math.PI])near(camera(shot,angle/speed),angle);
  }
});

test('the optical axis actually crosses ground and open sky as a tether turns end over end',async()=>{
  const {boresightElevation}=await import('../.lab-test/campaign/system-view/rotor-bank.js');
  const start=boresightElevation('earth',0,0,0);
  assert.ok(start<0);
  assert.ok(boresightElevation('earth',.26,0,0)<start-.2);
  assert.ok(boresightElevation('earth',Math.PI,0,0)>0);
  near(boresightElevation('earth',Math.PI*2,.1,.15),boresightElevation('earth',0,.1,.15));
});
