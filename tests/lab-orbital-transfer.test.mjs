import test from 'node:test';
import assert from 'node:assert/strict';
import {transferPose,transferPhase} from '../.lab-test/campaign/system-view/orbital-transfer-pose.js';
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
      if(direction==="arrival"||i<=720)assert.equal(p.roll,0);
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

test('the eye meets a yielding stop before pin travel and never waits in free space',()=>{
  for(const direction of ['arrival','departure']){
    const pose=progress=>transferPose({mode:'tether',direction,kind:'equipment',progress});
    const gap=p=>p.shoe-(p.eye.y+EYE.radius+EYE.tube);
    for(let i=0;i<480;i++){
      const p=pose(i/1000),next=pose((i+1)/1000);
      assert.ok(next.eye.x-p.eye.x>.006);
      if(i<340){
        assert.ok(gap(p)>0);
        assert.ok(next.eye.y>p.eye.y);
      }else{
        assert.ok(Math.abs(gap(p))<1e-8);
        assert.equal(p.eye.x,p.head.x);
      }
      if(i>=400)assert.equal(p.grip,1);
    }
    assert.ok(Math.abs(pose(.40).shoe-pose(.34).shoe-.12)<1e-8);
  }
});

test('release inherits velocity and spin, then the rails brake clear of the departing ring',()=>{
  const pose=progress=>transferPose({mode:'tether',direction:'departure',kind:'water',progress});
  const h=1e-6,left=pose(.84-h),at=pose(.84),right=pose(.84+h);
  for(const f of [p=>p.eye.x,p=>p.eye.y,p=>p.eye.z,p=>p.roll]){
    assert.ok(Math.abs((f(right)-2*f(at)+f(left))/h)<.001);
  }
  assert.ok(at.roll<-.15 && pose(1).roll<at.roll-.35);
  for(let i=840;i<=1000;i++){
    const p=pose(i/1000);
    if(p.eye.x-p.head.x<EYE.radius+EYE.tube+.125)assert.ok(fittingClearance(p.eye,p.head).fork>0);
    assert.ok(Math.abs(p.head.x)<2.1 && Math.abs(p.head.z)<2);
  }
  assert.ok(pose(1).eye.z<at.eye.z-1.5);
});
