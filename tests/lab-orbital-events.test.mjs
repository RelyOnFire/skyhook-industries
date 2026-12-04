import test from 'node:test';
import assert from 'node:assert/strict';
import {acceptContract,addContractService,addService,advance,createCampaign,dispatch,dispatchContract,
  exportCampaign,importCampaign,launchMirrors,toggleMirrorLaunches} from '../.lab-test/campaign/model.js';
import {activeOrbitalDepartures,advanceWithOrbitalEvents,manualOrbitalDepartures} from '../.lab-test/campaign/orbital-events.js';

const fresh=()=>createCampaign('orbital-events','Camera test');

test('an accelerated step reports both ends of a flight absent from both final manifests',()=>{
  let w=fresh();w.ports.moon.level=1;
  w=addService(w,'earth','moon',4,'tether','equipment',365);
  const events=[];
  const observed=advanceWithOrbitalEvents(w,30,e=>events.push(e));
  assert.deepEqual(observed,advance(w,30));
  assert.equal(w.flights.length,0);assert.equal(observed.flights.length,0);
  assert.deepEqual(events.map(e=>[e.id,e.site,e.flight.mode,e.flight.kind,e.flight.mass,e.flight.serviceId]),[
    ['cargo-1:departure','earth','tether','equipment',4,1],['cargo-1:arrival','moon','tether','equipment',4,1],
  ]);
  assert.equal(events[0].day,1);assert.equal(events[1].day,events[0].flight.arrival);
  assert.deepEqual(events[0].flight,events[1].flight);
  const split=[];
  let stepped=w;for(let i=0;i<30;i++)stepped=advanceWithOrbitalEvents(stepped,1,e=>split.push(e));
  assert.deepEqual(split,events);
});

test('same-day dispatch and saved transit have real manifests, no fictional arrivals or replay on a save',()=>{
  const w=fresh(),sent=dispatch(w,'earth','moon',5,'tug','materials');
  const [event]=manualOrbitalDepartures(w,sent);
  assert.equal(event.flight.mode,'tug');assert.equal(event.flight.mass,5);assert.equal(event.site,'earth');
  assert.deepEqual(manualOrbitalDepartures(sent,sent),[]);
  assert.deepEqual(manualOrbitalDepartures(sent,advance(sent,1)),[]);
  const loaded=importCampaign(exportCampaign(sent),'saved-camera');
  assert.deepEqual(manualOrbitalDepartures(w,loaded),[]);
  assert.deepEqual(activeOrbitalDepartures(loaded,'earth'),[event]);
  assert.deepEqual(activeOrbitalDepartures(loaded,'moon'),[]);
  const events=[];advanceWithOrbitalEvents(loaded,30,e=>events.push(e));
  assert.deepEqual(events.map(e=>[e.phase,e.site,e.flight.id]),[['arrival','moon','cargo-1']]);
});

test('customer freight retains its exact manifest through settlement and a blocked service emits no footage',()=>{
  let w=fresh();
  Object.assign(w.ports.moon,{level:1,industry:true,materialsT:100,equipmentT:100});
  w=acceptContract(w,'lunar-return','standard');
  const sent=dispatchContract(w,1,10,'tug');
  assert.equal(manualOrbitalDepartures(w,sent)[0].flight.customer,true);
  w=addContractService(sent,1,10,'tug',1);
  w=addService(w,'moon','phobos',10,'tether','materials',1);
  const events=[];
  const end=advanceWithOrbitalEvents(w,30,e=>events.push(e));
  assert.equal(end.commerce.contracts[0].status,'completed');
  assert.equal(events.filter(e=>e.phase==='arrival').length,3);
  assert.equal(events.filter(e=>e.phase==='departure').length,2);
  assert.ok(events.every(e=>e.flight.customer&&e.flight.contractId===1&&e.flight.serviceId!==2));
  assert.deepEqual(end,advance(w,30));
});

test('Mercury launches use their own manifest namespace and do not invent a tether arrival at an outpost',()=>{
  let w=fresh();w.solar.unlocked=true;w.solar.launchArray=true;w.ports.mercury.level=1;w.solar.mirrorsT=50;
  let sent=launchMirrors(w,10);
  const [manual]=manualOrbitalDepartures(w,sent);
  assert.deepEqual([manual.id,manual.site,manual.flight.kind,manual.flight.to,manual.flight.mass],
    ['mirror-1:departure','mercury','mirrors','swarm',10]);
  assert.equal(manual.flight.mode,undefined);
  assert.deepEqual(activeOrbitalDepartures(sent,'mercury'),[manual]);
  sent=toggleMirrorLaunches(sent);
  const events=[];const end=advanceWithOrbitalEvents(sent,90,e=>events.push(e));
  assert.ok(end.solar.deployedT>=10);assert.ok(events.length>0);
  assert.ok(events.every(e=>e.phase==='departure'&&e.site==='mercury'&&e.flight.to==='swarm'));
  assert.deepEqual(end,advance(sent,90));
});

test('water from Ceres arrives at Phobos as water and fuel consumption never becomes a separate payload',()=>{
  const w=fresh();w.belt.unlocked=true;w.solar.unlocked=true;
  w.ports.ceres.level=w.ports.phobos.level=1;w.ports.ceres.waterT=12;
  const sent=dispatch(w,'ceres','phobos',10,'tether','water');
  const [departure]=manualOrbitalDepartures(w,sent),events=[];
  const arrived=advanceWithOrbitalEvents(sent,sent.flights[0].arrival,e=>events.push(e));
  assert.deepEqual([departure.flight.kind,departure.flight.mass,departure.site],['water',10,'ceres']);
  assert.deepEqual(events.map(e=>[e.phase,e.site,e.flight.kind,e.flight.mass]),[['arrival','phobos','water',10]]);
  assert.ok(sent.fuelT<w.fuelT);assert.equal(arrived.belt.returnedWaterT,10);
});

test('editing a camera manifest cannot edit saved or queued engine state',()=>{
  let w=addService(fresh(),'earth','moon',5,'tug','materials',365);
  const observed=advance(w,1,undefined,e=>{if('shipment' in e)e.shipment.cargoT=999;});
  assert.equal(observed.flights[0].cargoT,5);
  assert.deepEqual(observed,advance(w,1));
});
