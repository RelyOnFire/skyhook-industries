import {test} from 'node:test';
import assert from 'node:assert/strict';
import {initial, presets, annualRate, prepare, scan, query, readScenario, years, flight, departure, arrival,
  tankerParity, outerArm, fields, keys} from '../.lab-test/simulation/transport.js';
import {reference} from '../.lab-test/simulation/material-screen.js';

const close=(v,target,epsilon=1e-8)=>assert.ok(Math.abs(v-target)<epsilon,v+' ≠ '+target);
const study=prepare(initial);
const quotes=(a=initial)=>prepare(a).plans.map(p=>p.quote(a.demand));

test('same net surface delivery and whole partial flights for every architecture',()=>{
  const bills=quotes();
  for (const b of bills) {
    close(b.tonnes,initial.demand*years);
    assert.equal(b.launches,b.ships+b.tankers+b.pickups);
    close(b.kg*b.tonnes*1000,b.total*1e6,.00001);
    close(b.total,b.transport+b.hardware+b.electricity+b.infrastructure);
  }
  assert.deepEqual(bills.map(b=>b.loads),[22,22,263,181]);
  assert.deepEqual(bills.map(b=>b.earthUnits),[0,1,3,2]);
  assert.equal(bills[3].receivers,1);
});
test('pooled tanker demand, transfer loss and fleet scale are distinct from cargo flights',()=>{
  const [base,depot]=quotes({...initial,demand:46,loss:0});
  assert.equal(base.ships,1);
  assert.equal(base.tankers,12);
  assert.equal(depot.ships,1);
  assert.equal(depot.tankers,0);
  assert.equal(depot.pickups,117);
  const [fleet]=quotes(presets['1,000 ships']);
  assert.equal(fleet.ships,1000);
  assert.equal(fleet.tankers,12632);
  assert.equal(quotes({...initial,loss:0,shipLoad:13,demand:6})[0].ships,1);
  assert.equal(quotes({...initial,loss:0,shipLoad:13,demand:7})[0].ships,2);
});
test('mass, tip interval, orbital energy, depot return burn and Phobos arm are independently bounded',()=>{
  const f=flight(initial);
  close(f.mass,reference.size(6,15).mass);
  close(f.period*60,91.85265,.0001);
  close(f.upperSpeed,9.61929,.0001);
  close(departure,2.945,.001);
  close(arrival,2.649,.001);
  close(outerArm,6142,.5);
  close(f.directWork,57.529,.001);
  close(f.burn,.6174,.0001);
  close(f.propellant,10.343,.001);
  const circ=Math.sqrt(398600.4418/6771);
  close(f.pickupEnergy+f.depotWork,(circ+f.burn)**2/2-398600.4418/6771);
  close(study.plans[2].mwh,57.5288956*15/3.6/.7,.00001);
  close(study.plans[2].spacing,3*f.period);
  close(study.plans[3].work,study.plans[2].work);
});
test('infeasible routes receive no price or crossing, individual constraints stay local',()=>{
  for (const a of [presets['Derated Zylon'],{...initial,power:0},{...initial,load:60}]) {
    const s=prepare(a);
    assert.equal(s.plans.filter(p=>p.quote(100)).length,1);
    assert.ok(scan(s).every(c=>!c.first&&!c.through));
  }
  assert.match(flight({...initial,pickup:4.7}).directError,/departure/);
  assert.match(flight({...initial,propShare:10}).depotError,/Circularization/);
  assert.match(flight({...initial,pickup:6}).directError,/swing/);
  assert.equal(quotes({...initial,catches:.1,window:1})[3],null);
  assert.ok(quotes({...initial,catches:.1,window:1})[2]);
});
test('power, availability, station capacity and window length affect independent bottlenecks',()=>{
  const [,,direct,network]=quotes();
  const [,depot2,direct2,network2]=quotes({...initial,window:15});
  assert.equal(depot2.earthUnits,1);
  assert.ok(direct2.earthUnits>direct.earthUnits);
  assert.ok(network2.receivers>network.receivers);
  assert.ok(quotes({...initial,power:300})[2].earthUnits<direct.earthUnits);
  assert.ok(quotes({...initial,availability:40})[3].receivers>network.receivers);
  close(quotes({...initial,energy:.4})[2].electricity,direct.electricity*2);
  close(quotes({...initial,efficiency:35})[2].electricity,direct.electricity*2);
});
test('annual capital recovery works at zero rate and with compound financing',()=>{
  close(annualRate({...initial,life:10,interest:0,upkeep:2}),.12);
  close(annualRate(initial),.08/(1-1.08**-15)+.03);
  close(study.capital,500+study.f.mass*4.5+100);
  close(quotes()[3].build,2*study.capital+4000);
  close(quotes()[0].infrastructure,300*annualRate(initial)*years);
});
test('unbroken crossover skips transient wins and permits cheap chemical launches to win everywhere',()=>{
  const crossings=scan(study);
  assert.deepEqual(crossings.map(c=>[c.first,c.through]),[[0,0],[93,139],[324,370]]);
  for(const [i,{first,through}] of crossings.entries()){
    if(!first) continue;
    const wins=d=>study.plans[i+1].quote(d).total<study.plans[0].quote(d).total;
    assert.ok(wins(first)&&!wins(first-1)&&!wins(through-1)&&wins(through));
  }
  assert.ok(scan(prepare(presets['Cheap rockets'])).every(c=>!c.first));
  const [ship,depot,direct,network]=quotes({...initial,tankCost:0,rocketCost:.1,directCost:100,networkCost:100});
  assert.ok(depot.kg<Math.min(ship.kg,direct.kg,network.kg));
});
test('tanker parity reproduces the competing campaign bill with only the tanker price changed',()=>{
  const [base,...other]=quotes();
  for(const route of other){
    const tankerCost=tankerParity(initial,base,route);
    close(quotes({...initial,tankerCost})[0].total,route.total);
  }
});
test('links round trip all inputs, reject malformed or ambiguous values and retain finite boundary cases',()=>{
  for(const a of Object.values(presets)) assert.deepEqual(readScenario(query(a)),a);
  for(const invalid of ['loss=','loss=NaN','load=Infinity','power=-1','load=20&load=1','demand=2.1','efficiency=0','loss=100'])
    assert.equal(readScenario(invalid),null);
  for (const k of keys) for(const v of fields[k].slice(1,3)){
    for (const b of quotes({...initial,[k]:v})) if(b) assert.ok(b.kg>0&&Number.isFinite(b.kg));
  }
});
