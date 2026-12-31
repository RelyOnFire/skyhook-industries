import test from 'node:test';
import assert from 'node:assert/strict';
import {initial,poweredTrial,departure,prepare,readScenario,query,flight,scan} from '../.lab-test/simulation/transport.js';
import {arm,facility,recover,campaign,horizon,momentumBudget} from '../.lab-test/simulation/recovery.js';
import {pointState,invariants,reframe,orbit} from '../.lab-test/simulation/engine.js';

const close=(actual,expected,tol=1e-6)=>assert.ok(Math.abs(actual-expected)<tol,actual+' vs '+expected);
const run=(a,opts)=>recover(a,'direct',departure,opts);
const trial=campaign(poweredTrial,'direct',departure);

test('taper mass matches v0.4, matched attachment moves the centroid without changing material velocities',()=>{
  const f=facility(initial),dry=f.dry,loaded=f.loaded;
  close(dry.mass/1000,flight(initial).mass);
  close(loaded.mass-dry.mass,15000);
  close(loaded.center,15000*arm/loaded.mass);
  const old=[f.radius,0,0,f.speed,Math.PI,f.spin,0,0];
  const next=reframe(old,dry,loaded);
  close(pointState(next,loaded,arm)[3],4100);
  for(const s of [-arm,0,arm])pointState(next,loaded,s).forEach((v,i)=>close(v,pointState(old,dry,s)[i]));
  const before=invariants(old,dry),after=invariants(next,loaded),p=pointState(old,dry,arm);
  close((after.energy-before.energy)/15000,orbit(p).energy,.001);
  close((after.angular-before.angular)/15000,p[0]*p[3]-p[1]*p[2],.01);
});

test('reference reverses relative to nadir with or without cargo, including a high vacuum control',()=>{
  const loaded=run(initial),empty=run(initial,{empty:true});
  for(const r of [loaded,empty,run({...initial,altitude:150}),run({...initial,altitude:300})]){
    assert.equal(r.status,'turn');
    assert.equal(r.release,null);
    assert.equal(r.electrical,0);
    assert.ok(r.end.spin>0);
    assert.ok(Math.abs(r.energyResidual)<1e-9 && Math.abs(r.angularResidual)<1e-9);
  }
  close(loaded.maxPhase,20.804,.01);
  close(empty.maxPhase,22,.1);
  close(loaded.end.time,988.48,.1);
  assert.ok(run({...initial,altitude:300}).minHeight>120);
  assert.equal(run({...initial,pickup:6}).status,'backwards');
});

test('time and mass refinement preserve turn and powered pass results',()=>{
  for(const a of [initial,poweredTrial]){
    const x=run(a),y=run(a,{step:2,cells:96});
    assert.equal(x.status,y.status);
    close(x.end.time,y.end.time,.6);
    close(x.maxPhase,y.maxPhase,.02);
    close(x.electrical,y.electrical,.1);
  }
});

test('outgoing energy, coast, independent force, torque, power and altitude gates',()=>{
  const powered=trial.cycles[0],coast=run({...poweredTrial,power:0});
  close(powered.payloadOrbit.energy,(departure*1000)**2/2,.1);
  close(coast.release.time,powered.release.time);
  assert.equal(coast.status,'ground');
  assert.equal(coast.electrical,0);
  assert.equal(run({...poweredTrial,force:0}).status,'ground');
  const stalled=run({...poweredTrial,couple:0});
  assert.equal(stalled.status,'timeout');
  assert.equal(stalled.end.time,horizon);
  const low=recover({...poweredTrial,pickup:1.9,altitude:115,power:2500,force:900,couple:600},'depot',departure);
  assert.equal(low.status,'low');
  assert.ok(low.minHeight<120);
});

test('three recoveries carry the orbital state forward, respect actuator limits and close both budgets',()=>{
  assert.equal(trial.error,'');
  assert.equal(trial.cycles.length,3);
  assert.equal(trial.cycles[0].passes.length,2);
  for(const [i,r] of trial.cycles.entries()){
    if(i>0){
      const end=trial.cycles[i-1].end;
      for(const k of ['altitude','perigee','clearance','radial','tangential','spin'])close(r.initial[k],end[k]);
      assert.notEqual(r.initial.altitude,trial.cycles[0].initial.altitude);
    }
    const dt=r.end.time-r.release.time;
    assert.ok(r.electrical<=poweredTrial.power*dt/3600);
    assert.ok(r.impulse<=1000*poweredTrial.force*dt);
    assert.ok(r.torqueImpulse<=1000*poweredTrial.couple*arm*dt);
    assert.ok(Math.abs(r.energyGap)<.01*r.cargoWork);
    assert.ok(Math.abs(r.angularGap)<.01*Math.abs(r.transferH));
    assert.ok(Math.abs(r.energyResidual)<1e-7 && Math.abs(r.angularResidual)<1e-7);
    assert.equal(r.release.electrical,0);
    assert.ok(r.minHeight>=120);
  }
});

test('a later failure prevents pricing even when the first cycle passes',()=>{
  const a={...poweredTrial,power:160};
  const p=prepare(a).plans[2];
  assert.equal(p.test.cycles[0].status,'recovered');
  assert.match(p.error,/Cycle 2/);
  assert.equal(p.quote(1000),null);
});

test('checked freight uses the longest interval, measured bus energy and minimum net depot delivery',()=>{
  const s=prepare(poweredTrial),[ship,depot,direct,network]=s.plans;
  assert.equal(depot.test.cycles.length,3);
  for(const c of depot.test.cycles) {
    close(c.payloadOrbit.perigee,400000,.01);
    assert.ok(c.burn>0 && c.fuel>0 && c.fuel<poweredTrial.load*poweredTrial.propShare/100);
  }
  const b=depot.quote(1000);
  const net=Math.min(...depot.test.cycles.map(r=>r.fuel))*(1-poweredTrial.loss/100);
  assert.equal(b.pickups,Math.ceil(b.ships*poweredTrial.topUp/net));
  close(direct.spacing,Math.max(...trial.cycles.map(c=>c.end.time))/3600);
  close(direct.mwh,trial.cycles.reduce((v,r)=>v+r.electrical,0)/3);
  assert.equal(direct.test,network.test);
  assert.equal(ship.quote(1000).total,prepare(initial).plans[0].quote(1000).total);
  const reference=prepare({...initial,checked:1});
  assert.ok(reference.plans.slice(1).every(p=>p.quote(1000)===null));
  assert.ok(scan(reference).every(c=>!c.first));
  assert.ok(prepare(initial).plans[2].quote(1000));
  assert.equal(readScenario('checked=0.1'),null);
  assert.deepEqual(readScenario(query(poweredTrial)),poweredTrial);
});

test('E0 angular impulse bound is independent of the ideal actuator and uses orbital plus spin transfer',()=>{
  const r=trial.cycles[0], b=momentumBudget(r);
  const radius=6491000;
  close(b.torque,2*20*50000*radius*30e-6*(6371000/radius)**3,.01);
  close(b.seconds*b.torque/r.transferH,1);
  close(b.amps*(r.end.time-r.release.time)/b.seconds,20);
  assert.ok(b.seconds>86400 && b.amps>1000);
  assert.equal(momentumBudget(run(initial)),null);
});

test('depot ledger uses the same delivered fuel as the flight count',()=>{
  for (const scenario of [initial,poweredTrial]) {
    const study=prepare(scenario);
    const depot=study.plans.find(p=>p.id==='depot');
    const bill=depot.quote(1000);
    const delivered=scenario.checked?depot.test.fuel:study.f.propellant;
    close(bill.propellantAfterLoss,bill.pickups*delivered*(1-scenario.loss/100));
    assert.ok(bill.propellantAfterLoss>=bill.ships*scenario.topUp);
    assert.ok(bill.propellantAfterLoss-delivered*(1-scenario.loss/100)<bill.ships*scenario.topUp);
  }
});
