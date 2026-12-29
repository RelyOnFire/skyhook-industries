import {test} from 'node:test';
import assert from 'node:assert/strict';
import {MARS,PHOBOS,PHOBOS_DEFAULT} from '../.lab-test/simulation/phobos.js';
import {phobosArmPosition,phobosFraming,phobosView} from '../.lab-test/campaign/system-view/phobos-optics.js';

test('Phobos switches from survey to anchored profile and uses the outer terminal for tether handoffs',()=>{
  assert.equal(phobosView({commissioned:false}),'survey');
  assert.equal(phobosView({commissioned:true}),'anchor');
  assert.equal(phobosView({commissioned:true,transfer:{mode:'tether'}}),'terminal');
  assert.equal(phobosView({commissioned:true,transfer:{mode:'tug'}}),'survey');
});

test('both arm roots remain registered on opposite limbs as the camera pans and zooms',()=>{
  for(const [w,h,zoom,yaw,pitch] of [[1440,800,1,0,0],[390,844,1,0,0],[390,844,2.1,-.4,.15]]){
    const frame=phobosFraming(w,h,zoom,yaw,pitch,'anchor');
    for(const mapped of [true,false]){
      const arms=[false,true].map(outward=>phobosArmPosition(frame,outward,mapped));
      const [inward,outward]=arms.map(a=>{
        const x=a.x-Math.sin(a.angle)*a.height/2-frame.x;
        const y=a.y+Math.cos(a.angle)*a.height/2-frame.y;
        const radius=Math.hypot(x,y)/frame.diameter;
        assert.ok(mapped?radius>.37&&radius<.39:radius>.44&&radius<.46);
        return {x,y};
      });
      assert.ok(inward.y>0&&outward.y<0);
      assert.ok(Math.abs(inward.x*outward.y-inward.y*outward.x)<1e-8);
    }
  }
});

test('outer-terminal Mars and Phobos have their apparent angular sizes from the reference arm',()=>{
  const geometry=phobosFraming(1920,1080,1,0,0,'terminal');
  const range=PHOBOS.radius+PHOBOS_DEFAULT.outwardKm*1000;
  const focal=1080/(2*Math.tan(27*Math.PI/180));
  assert.ok(Math.abs(Math.atan(geometry.diameter/(2*focal))-Math.asin(PHOBOS.radius/range))<1e-12);
  assert.ok(Math.abs(Math.atan(geometry.marsDiameter/(2*focal))-Math.asin(MARS.radius/(PHOBOS.separation+range)))<1e-12);
  assert.ok(geometry.diameter<9&&geometry.marsDiameter>500);
});

test('the Phobos example captures at the outward terminal and releases from the Mars-facing berth',async()=>{
  const {phobosExample,PHOBOS_EXAMPLE_DURATION,emptyPhobosBerth,MARSWARD_CLEARANCE_KM}=await import('../.lab-test/campaign/system-view/phobos-optics.js');
  const inwardReachKm=(PHOBOS.separation-PHOBOS.radius-MARS.radius)/1000-MARSWARD_CLEARANCE_KM;
  assert.ok(Math.abs(inwardReachKm-5824.42)<1e-9);
  const approach=phobosExample(0),secured=phobosExample(9),profile=phobosExample(11),loaded=phobosExample(15);
  assert.deepEqual([approach.station,approach.transfer.direction,approach.transfer.progress],['terminal','arrival',0]);
  assert.match(secured.label,/Cargo secured/);
  assert.equal(profile.station,'orbit');assert.equal(profile.transfer,null);
  assert.equal(loaded.station,'marsward');assert.equal(loaded.transfer.direction,'departure');
  const end=phobosExample(PHOBOS_EXAMPLE_DURATION);
  assert.match(end.label,/Payload released/);
  assert.deepEqual(end,phobosExample(100));
  const observing={site:'phobos',commissioned:true,phobosStation:'marsward'};
  assert.equal(phobosView(observing),'marsward');assert.ok(emptyPhobosBerth(observing));
  assert.equal(emptyPhobosBerth({...observing,transfer:approach.transfer}),null);
  assert.equal(phobosView({...observing,transfer:approach.transfer}),'terminal');
  assert.equal(phobosView({...observing,example:'handling',transfer:loaded.transfer}),'marsward');
  assert.equal(emptyPhobosBerth({...observing,site:'mars'}),null);
  assert.equal(emptyPhobosBerth({...observing,commissioned:false}),null);
});

test('both terminal housings fit the home profile, with clearance to spare',()=>{
  for(const [w,h] of [[1440,800],[390,235],[390,844],[800,390],[1000,1000]]){
    const frame=phobosFraming(w,h,1,0,0,'anchor');
    for(const mapped of [true,false])for(const out of [true,false]){
      const arm=phobosArmPosition(frame,out,mapped);
      const x=arm.x+Math.sin(arm.angle)*arm.height/2;
      const y=arm.y-Math.cos(arm.angle)*arm.height/2;
      assert.ok(arm.height>0 && Math.min(x,y,w-x,h-y)>arm.width/2);
    }
  }
});

test('the time-lapse completes a prograde orbit with terminals on the Mars radial',async()=>{
  const {orbitGeometry,orbitSpeed}=await import('../.lab-test/campaign/system-view/phobos-orbit.js');
  const {PERIOD}=await import('../.lab-test/simulation/phobos.js');
  const a=orbitGeometry(0),b=orbitGeometry(PERIOD/4/orbitSpeed),c=orbitGeometry(PERIOD/orbitSpeed);
  assert.ok(Math.abs(a.x+b.y)<1e-10 && Math.abs(a.y-b.x)<1e-10);
  assert.ok(Math.hypot(a.x-c.x,a.y-c.y)<1e-10);
  assert.ok(a.upper>1&&a.lower<1&&a.lower>a.radius);
  assert.ok(Math.abs((a.lower-a.radius)*PHOBOS.separation-MARS.cutoff)<1e-6);
  assert.ok(c.rotation<0 && c.rotation>-Math.PI);
});
