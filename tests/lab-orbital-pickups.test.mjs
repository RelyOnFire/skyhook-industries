import test from 'node:test';
import assert from 'node:assert/strict';
import {addService, advance, createCampaign, dispatch, LIMITS, toggleService} from '../.lab-test/campaign/model.js';
import {advanceCameraClock, advanceToPickup, forecastLocalPickup, lastLocalPickup} from '../.lab-test/campaign/orbital-pickups.js';

function ready() {
  const w=createCampaign('pickups','Tether timetable');
  w.ports.moon.level=1;
  return w;
}
const ignore=()=>{};

test('a blocked early booking yields to the real, funded pickup at that outpost',()=>{
  let w=ready();w.ports.earth.materialsT=0;
  w=addService(w,'earth','moon',10,'tether','materials',30);
  w=addService(w,'earth','moon',5,'tether','equipment',30);
  const frozen=structuredClone(w), next=forecastLocalPickup(w,'earth').event;
  assert.deepEqual(w,frozen);
  assert.equal(next.id,'cargo-1:departure');assert.equal(next.flight.serviceId,2);
  assert.equal(next.flight.mass,5);assert.equal(next.day,1);
  const seen=[];const reached=advanceToPickup(w,next,e=>seen.push(e));
  assert.deepEqual(reached.world,advance(w,1));assert.deepEqual(reached.event,next);
  assert.deepEqual(seen,[next]);
});

test('an inbound service and its cooldown are forecast with no in-flight manifest at opening',()=>{
  let w=ready();w.ports.moon.materialsT=20;w.ports.moon.readyDay=13;
  w=addService(w,'moon','earth',5,'tether','materials',60);
  const next=forecastLocalPickup(w,'earth').event;
  assert.equal(next.phase,'arrival');assert.equal(next.flight.departed,13);assert.ok(next.day>13);
  const seen=[];const reached=advanceToPickup(w,next,e=>seen.push(e));
  assert.equal(reached.world.flights.length,0);assert.deepEqual(seen.map(e=>e.phase),['departure','arrival']);
});

test('the loaded network can replay only its actual tether departure or watch its committed arrival',()=>{
  let w=ready();w=dispatch(w,'earth','moon',3,'tether','equipment');w=dispatch(w,'earth','moon',1,'tug','materials');
  assert.equal(lastLocalPickup(w,'earth',[]).id,'cargo-1:departure');
  assert.equal(lastLocalPickup(w,'moon',[]),null);
  const next=forecastLocalPickup(w,'moon').event;assert.equal(next.id,'cargo-1:arrival');
  const seen=[];const reached=advanceToPickup(w,next,e=>seen.push(e));
  assert.equal(lastLocalPickup(reached.world,'moon',seen).id,next.id);
});

test('bootstrap tugs, permanently blocked bookings and paused services never promise a pickup',()=>{
  let w=ready();w.ports.earth.materialsT=0;w=addService(w,'earth','moon',5,'tug','equipment',180);
  assert.match(forecastLocalPickup(w,'earth').reason,/No tether pickup is booked/);
  w=addService(w,'earth','moon',3,'tether','materials',30);
  const blocked=forecastLocalPickup(w,'earth');assert.equal(blocked.event,null);assert.match(blocked.reason,/Service 2.*Not enough construction material at Earth/);
  assert.match(forecastLocalPickup(toggleService(w,2),'earth').reason,/paused/);
});

test('forecasts follow uninterrupted game time, and actions that change a booking invalidate it',()=>{
  let w=ready();w.ports.earth.readyDay=10;
  w=addService(w,'earth','moon',5,'tether','equipment',45);
  const before=forecastLocalPickup(w,'earth');assert.equal(before.event.day,10);
  const after=advanceCameraClock(w,5,ignore);
  assert.equal(forecastLocalPickup(after,'earth'),before);
  const paused=toggleService(after,1);
  assert.equal(forecastLocalPickup(paused,'earth').event,null);
  assert.throws(()=>advanceToPickup(paused,before.event,ignore),/timetable changed/);
  assert.deepEqual(after,advance(w,5));
});


test('the final campaign day is reachable and later arrivals never offer a watch action',()=>{
  const launched=dispatch(ready(),'earth','moon',3,'tether','equipment');
  const atLimit=structuredClone(launched);
  atLimit.day=LIMITS.days-1;
  atLimit.flights[0].arrival=LIMITS.days;
  assert.equal(forecastLocalPickup(atLimit,'moon').event.day,LIMITS.days);
  const pastLimit=structuredClone(atLimit);
  pastLimit.flights[0].arrival=LIMITS.days+.01;
  assert.equal(forecastLocalPickup(pastLimit,'moon').event,null);
  const scheduled=addService(pastLimit,'earth','moon',1,'tether','equipment',30);
  const blocked=forecastLocalPickup(scheduled,'moon');
  assert.equal(blocked.event,null);assert.match(blocked.reason,/final day/);
});
