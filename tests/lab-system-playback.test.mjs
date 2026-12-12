import assert from 'node:assert/strict';
import test from 'node:test';
import {createPlaybackClock} from '../.lab-test/campaign/system-view/playback.js';

test('3D playback moves between saved days and preserves its fractional pose through a late commit',()=>{
  const clock=createPlaybackClock(),sample=(day,ms)=>clock.sample('network',day,true,1,ms);
  assert.equal(sample(53201,0),53201);
  const a=sample(53201,200),b=sample(53201,600),before=sample(53201,1150);
  assert.ok(a>53201&&b>a&&before>b&&before<53202);
  assert.equal(sample(53202,1150),before);
  assert.ok(sample(53202,1250)>before);
  assert.ok(sample(53202,18200)<=53203);
});

test('3D playback reconciles pause, explicit jumps, rates and visibility with the saved campaign',()=>{
  const clock=createPlaybackClock();
  assert.equal(clock.sample('A',100,true,30,0),100);
  assert.ok(clock.sample('A',100,true,30,500)>110);
  assert.equal(clock.sample('A',100,false,30,700),100);
  assert.equal(clock.sample('A',130,false,30,900),130);
  assert.equal(clock.sample('A',130,true,30,1000),130);
  assert.equal(clock.sample('A',130,true,1,1500),130);
  clock.reset();
  assert.equal(clock.sample('A',4000,true,1,80000),4000);
  assert.equal(clock.sample('B',20,true,1,81000),20);
  assert.equal(clock.sample('B',70,true,1,82000),70);
  assert.equal(clock.sample('B',40,true,1,83000),40);
  assert.equal(clock.sample(null,0,true,1,84000),0);
  assert.equal(clock.sample('A',99999.5,true,30,90000),99999.5);
  assert.ok(clock.sample('A',99999.5,true,30,99000)<=100000);
});
