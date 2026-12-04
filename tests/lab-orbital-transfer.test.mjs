import test from 'node:test';
import assert from 'node:assert/strict';
import {transferPose,transferPhase,transferBank} from '../.lab-test/campaign/system-view/orbital-transfer-pose.js';
import {EYE,PIN,bearingHeight,fittingClearance,pinTip} from '../.lab-test/visuals/capture-fitting.js';

test('the grapple inserts and retracts through a centered eye; the pin bears the load while carrying',()=>{
  for(const direction of ['departure','arrival']){
    const pose=progress=>transferPose({mode:'tether',direction,kind:'equipment',progress});
    assert.ok(pose(0).eye.x<pose(0).head.x-2);
    for(let i=0;i<=1000;i++){
      const p=pose(i/1000);
      if(p.pin<=0)continue;
      const clearance=fittingClearance(p.eye,p.head);
      assert.ok(clearance.fork>=0 && clearance.bore>=-1e-8,'pin cannot penetrate the ring or fork cheeks');
      assert.equal(p.roll,0);
      assert.equal(p.yaw,0);
      if(p.pin<.99999){
        assert.ok(clearance.bore>PIN.guard,'unload and center the eye before pin travel');
        assert.equal(p.engaged,false);
      }
    }
    const a=pose(.55),b=pose(.69);
    assert.ok(b.head.x>a.head.x,'grapple head must visibly transport the load');
    for(const p of [a,b]){
      assert.equal(p.engaged,true);
      assert.equal(p.eye.y,bearingHeight(0));
      assert.ok(Math.abs(fittingClearance(p.eye,p.head).bore)<1e-8);
      assert.ok(pinTip(p.pin)>EYE.tube);
    }
    const end=pose(1);
    if(direction==='arrival'){
      assert.ok(end.engaged);
      assert.equal(end.eye.x,end.head.x);
    }else{
      assert.equal(end.pin,0);
      assert.ok(end.eye.x>end.head.x+3);
      assert.ok(pinTip(end.pin)<-EYE.tube);
    }
  }
});

test('tug visits and array launches never acquire a grapple',()=>{
  for(const mode of ['array','tug']){
    for(const direction of ['departure','arrival']){
      for(const progress of [0,.45,.65,.95]){
        const view={mode,direction,kind:mode==='array'?'mirrors':'materials',progress};
        const pose=transferPose(view);
        assert.equal(pose.engaged,false);
        assert.equal(pose.pin,0);
        assert.doesNotMatch(transferPhase(view),/grapple|pin|capture|secured/i);
      }
    }
  }
});

test('the rotating tip sweeps the horizon while an anchored Phobos transfer holds its reference frame',()=>{
  const transfer={mode:'tether',direction:'departure',kind:'water',progress:0};
  const start=transferBank(transfer,false), end=transferBank({...transfer,progress:.96},false);
  assert.ok(Math.abs(end-start)>.1);
  for(const progress of [0,.45,.96])assert.equal(transferBank({...transfer,progress},true),0);
});
