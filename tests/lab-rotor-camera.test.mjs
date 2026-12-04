import test from 'node:test';
import assert from 'node:assert/strict';
import {createRotorBank,rotatedViewport} from '../.lab-test/campaign/system-view/rotor-bank.js';
const earth={site:'earth',commissioned:true};
const handoff=progress=>({...earth,transfer:{kind:'equipment',mode:'tether',direction:'departure',progress}});
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-10,`${a} vs ${b}`);

test('a mounted horizon turns continuously between handoffs at the selected Earth design spin',()=>{
  const bank=createRotorBank();near(bank(earth,0),0);near(bank(earth,5),.02);
  const larger={...earth,rotorDesign:{spanKm:1000,tipSpeedKms:1.5}};
  near(bank(larger,10),.035);
  near(bank({...larger,yaw:.5,pitch:-.3},10),.035);
  near(bank({...larger,playing:false},10),.035);
  near(bank(larger,11),.038);
});

test('the accelerated capture sweep stays accumulated at release, through replay and return to idle',()=>{
  const bank=createRotorBank();bank(earth,0);
  near(bank(handoff(0),2),.008);
  const middle=bank(handoff(.55),6);
  assert.ok(middle>.10&&middle<.46);
  const released=bank(handoff(1),10);
  near(released,.43+.040);
  near(bank(earth,10),released);
  near(bank(handoff(0),10),released);
  near(bank(handoff(0),11),released+.004);
});

test('survey mounts and the Phobos anchor never inherit a rotor sweep or an earlier site attitude',()=>{
  const bank=createRotorBank(),survey={...earth,commissioned:false};
  bank(earth,0);assert.ok(bank(handoff(1),5)>.4);
  near(bank({...handoff(.5),site:'phobos'},0),0);
  near(bank({...handoff(1),site:'phobos'},60),0);
  near(bank(survey,0),0);near(bank({...survey,transfer:handoff(1).transfer},60),0);
  near(bank(earth,60),0);
  near(bank(earth,65),.02);
});

test('rotated photo framing covers all screen corners on portrait and landscape screens through a full turn',()=>{
  for(const [w,h] of [[1440,900],[390,844],[2560,720]]){
    for(let angle=0;angle<7;angle+=.07){
      const gate=rotatedViewport(w,h,angle);
      for(const x of [-w/2,w/2])for(const y of [-h/2,h/2]){
        assert.ok(Math.abs(x*Math.cos(angle)+y*Math.sin(angle))<=gate.width/2+1e-9);
        assert.ok(Math.abs(-x*Math.sin(angle)+y*Math.cos(angle))<=gate.height/2+1e-9);
      }
    }
  }
});
