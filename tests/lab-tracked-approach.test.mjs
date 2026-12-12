import assert from 'node:assert/strict';
import test from 'node:test';
import {bodies,chaseFraming,corridor,dot,magnitude,minus,phobosArms,projector,unit} from '../.lab-test/campaign/system-view/geometry.js';

test('Phobos receiving routes approach its outward terminal without entering Phobos or Mars',()=>{
  const radial=unit(minus(bodies.phobos.at,bodies.mars.at));
  const arm=phobosArms;
  for(const [name,sign] of [['inner',-1],['outer',1]]){
    const towardTip=unit(minus(arm[name].tip,arm[name].root));
    assert.ok(Math.abs(dot(towardTip,radial)-sign)<1e-10);
  }
  assert.ok(magnitude(minus(arm.inner.tip,bodies.mars.at))>bodies.mars.r);
  for(const site of ['earth','moon','ceres']){
    assert.ok(magnitude(minus(corridor(site,'phobos',1),arm.outer.tip))<1e-10);
    assert.deepEqual(corridor('phobos',site,0),arm.outer.tip);
    assert.ok(magnitude(minus(corridor(site,'phobos',1,'tug'),arm.outer.tip))>bodies.phobos.r);
    for(let i=0;i<=200;i++){
      const t=i/200,at=corridor(site,'phobos',t);
      assert.ok(magnitude(minus(at,bodies.phobos.at))>bodies.phobos.r);
      assert.ok(magnitude(minus(at,bodies.mars.at))>bodies.mars.r);
      assert.ok(magnitude(minus(at,corridor('phobos',site,1-t)))<1e-8);
    }
  }
});

test('the flight chassis resolves to less than one pixel at the Phobos terminal while cruise keeps a legible chase shot',()=>{
  const from='earth',to='phobos',terminal=corridor(from,to,1);
  const close=chaseFraming(terminal,from,to);
  const projection=projector(1920,1080,terminal,close.span/2.15,0,.6);
  assert.ok(close.size*3.2*projection.project(terminal).scale<1);
  const cruise=corridor(from,to,.5),far=chaseFraming(cruise,from,to);
  assert.ok(far.size>.1);
  const p=projector(390,300,cruise,far.span,0,.6);
  assert.ok(2*far.size*p.project(cruise).scale>40);
  let prev=far.size;
  for(let i=501;i<=1000;i++){
    const current=chaseFraming(corridor(from,to,i/1000),from,to).size;
    assert.ok(Math.abs(current-prev)<.004,'Smooth framing changes during approach');
    prev=current;
  }
});
