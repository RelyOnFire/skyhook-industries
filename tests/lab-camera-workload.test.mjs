import test from 'node:test';
import assert from 'node:assert/strict';
import {createCameraFrameQueue} from '../.lab-test/campaign/system-view/camera-frame-queue.js';

test('camera work coalesces, leaves input time after expensive paints and cannot restart in the background',t=>{
  let now=0,id=0,paints=0;
  const timers=new Map(),frames=new Map();
  const clock={setTimeout(fn,delay){timers.set(++id,{fn,delay});return id;},clearTimeout(i){timers.delete(i);}};
  t.mock.method(performance,'now',()=>now);
  const oldWindow=globalThis.window,oldRaf=globalThis.requestAnimationFrame,oldCancel=globalThis.cancelAnimationFrame;
  globalThis.window=clock;
  globalThis.requestAnimationFrame=callback=>{frames.set(++id,callback);return id;};
  globalThis.cancelAnimationFrame=i=>frames.delete(i);
  t.after(()=>{
    globalThis.window=oldWindow;
    globalThis.requestAnimationFrame=oldRaf;
    globalThis.cancelAnimationFrame=oldCancel;
  });
  const queue=createCameraFrameQueue(()=>{
    paints++;now+=31;
    // Completion of other work and the animation itself both ask to render.
    queue.request();queue.request();
  },()=>true);
  queue.request();queue.request();
  assert.equal(frames.size,1);
  const first=frames.get(id);frames.clear();first(now);
  assert.equal(paints,1);
  assert.equal(frames.size,0);
  assert.equal(timers.size,1);
  assert.ok(timers.get(id).delay>=55,'a slow software paint must leave the main thread idle');
  queue.block(true);queue.request();
  assert.equal(timers.size+frames.size,0);
  queue.block(false);queue.request();
  assert.equal(frames.size,1);
  queue.dispose();queue.block(false);queue.request();
  assert.equal(timers.size+frames.size,0);
});
