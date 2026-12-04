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
