import test from 'node:test';
import assert from 'node:assert/strict';
import {airlessOrbits,airlessTipFrame} from '../.lab-test/campaign/airless-orbit.js';
import {rotorExample} from '../.lab-test/campaign/system-view/rotor-example.js';

for(const [site,kind] of Object.entries({moon:'materials',mercury:'equipment',ceres:'water'})){
  test(site+' captures its own manifest low, releases high, and ends playback',()=>{
    const orbit=airlessOrbits[site];
    const capture=rotorExample(site,4),release=rotorExample(site,11);
    assert.equal(capture.transfer.kind,kind);
    assert.equal(capture.label,'Taking the load');
    assert.equal(release.label,'Payload released');
    assert.ok(Math.abs((orbit.spinRate-orbit.orbitalRate)*release.orbitSeconds-Math.PI)<1e-8);
    for(const [sample,height] of [[capture,orbit.altitudeKm-orbit.armKm],[release,orbit.altitudeKm+orbit.armKm]]){
      const frame=airlessTipFrame(site,sample.orbitSeconds,sample.relativePhase);
      assert.ok(Math.abs(frame.altitude-height)<1e-7);
    }
    assert.equal(rotorExample(site,19).transfer,null);
    assert.deepEqual(rotorExample(site,999),rotorExample(site,19));
  });
}
