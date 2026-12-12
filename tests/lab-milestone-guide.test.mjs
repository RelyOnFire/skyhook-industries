import test from 'node:test';
import assert from 'node:assert/strict';
import {createCampaign,addService,networkObjectives,dispatch,advance} from '../.lab-test/campaign/model.js';
import {milestoneGuide} from '../.lab-test/campaign/milestone-guide.js';

test('milestone planner accounts for inbound stock and switches cargo at the processor',()=>{
  let w=createCampaign('guide','Guide');
  const plan=i=>milestoneGuide(w,i,(...args)=>args,id=>id);
  w=dispatch(w,'earth','moon',10,'tug','materials');
  assert.deepEqual(plan(0).action.run(),['earth','moon','materials',20]);
  w.ports.moon.materialsT=10;
  assert.deepEqual(plan(4).action.run(),['earth','moon','equipment',5]);
  w.ports.moon.equipmentT=5;
  assert.match(plan(4).status,/Advance time/);
  w=advance(w,30);
  assert.match(plan(4).status,/Ready to build/);
});

test('one Moon to Phobos construction schedule must meet both counts independently',()=>{
  let w=createCampaign('guide','Guide');
  w.ports.moon.level=w.ports.phobos.level=1;
  const guide=()=>milestoneGuide(w,6,(...args)=>args,()=>{});
  w=addService(w,'moon','phobos',10,'tether','equipment',90);
  assert.deepEqual(guide().action.run(),['moon','phobos','materials',10]);
  for(let i=0;i<2;i++)w=addService(w,'moon','phobos',10,'tether','materials',90+i);
  w.services[1].dispatched=2;w.services[1].deliveredT=10;
  w.services[2].dispatched=1;
  assert.equal(guide().href,'#service-'+w.services[1].id);
  assert.match(guide().status,/2 \/ 3 departures · 1 \/ 1 delivery/);
  assert.equal(networkObjectives(w)[2].done,false);
  w.services[1].dispatched++;
  assert.equal(networkObjectives(w)[2].done,true);
});
