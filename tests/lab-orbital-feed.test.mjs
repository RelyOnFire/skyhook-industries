import test from 'node:test';
import assert from 'node:assert/strict';
import {OrbitalFeedDirector,TRANSFER_SHOT_MS,viewForTransfer} from '../.lab-test/campaign/system-view/orbital-feed.js';

function event(id,site='earth',phase='departure'){
  return {id:`cargo-${id}:${phase}`,site,phase,day:id,flight:{
    id:`cargo-${id}`,kind:'equipment',mode:'tether',mass:6,
    from:'earth',to:'moon',departed:id,arrival:id+4,
  }};
}

test('mount and campaign changes begin watching at the current history cursor',()=>{
  const director=new OrbitalFeedDirector(),initial=[event(1)];
  const observe=(history,site='earth',world='one')=>director.observe(world,history,site,false,0);
  observe(initial);
  assert.equal(director.snapshot(0).event,null);
  const local=event(2),away=event(3,'moon','arrival');
  observe([...initial,local,away]);
  assert.equal(director.snapshot(0).event,local);
  assert.equal(director.snapshot(0).waiting,0);
  observe([...initial,local,away],'moon');
  assert.equal(director.snapshot(0).event,null);
  observe([...initial,local,away],'earth','two');
  assert.equal(director.snapshot(0).event,null);
  director.replay(away,100);
  assert.equal(director.snapshot(100).source,'replay');
  assert.equal(director.snapshot(100).event,away);
});

test('one campaign step can show both ends of a flight at a readable pace; pause holds its exact phase',()=>{
  const director=new OrbitalFeedDirector(),dep=event(1),arr=event(1,'moon','arrival');
  director.observe('one',[],'earth',true,0);
  director.setPlaying(true,0);
  director.observe('one',[dep,arr],'earth',true,10);
  assert.equal(director.snapshot(10).source,'live');
  assert.equal(director.snapshot(10).event,dep);
  const atPin=10+.43*TRANSFER_SHOT_MS;
  director.setPlaying(false,atPin);
  assert.equal(director.snapshot(atPin+90000).phase,'Inserting retention pin');
  assert.equal(director.progress(atPin+90000),.43);
  assert.equal(director.nextUpdateIn(atPin+90000),null);
  const resumed=atPin+91000;
  director.setPlaying(true,resumed);
  // A missed frame cannot swallow the second operation.
  assert.equal(director.snapshot(resumed+10000).event,arr);
  assert.equal(director.progress(resumed+10000),0);
  assert.equal(director.snapshot(resumed+10000+TRANSFER_SHOT_MS).event,null);
});

test('fast play reserves limited slots for different mounts and reports skipped transfers',()=>{
  const director=new OrbitalFeedDirector();
  director.observe('one',[],'earth',true,0);
  director.setPlaying(true,0);
  const sparse=event(2,'phobos');
  const batch=[event(1),sparse,...Array.from({length:50},(_,i)=>event(i+3))];
  director.observe('one',batch,'earth',true,0);
  const first=director.snapshot(0);
  assert.equal(first.event,batch[0]);
  assert.equal(first.waiting,5);
  assert.equal(first.skipped,46);
  assert.equal(director.snapshot(TRANSFER_SHOT_MS).event,sparse);
  assert.equal(director.snapshot(2*TRANSFER_SHOT_MS).event,batch.at(-4));
  director.observe('one',batch.slice(-2),'earth',true,2*TRANSFER_SHOT_MS);
  assert.equal(director.snapshot(2*TRANSFER_SHOT_MS).waiting,3);
});

test('a tracked delivery retains its final pose until the next local operation',()=>{
  const director=new OrbitalFeedDirector();
  const earlier=event(6,'phobos'),arrival=event(7,'phobos','arrival'),later=event(8,'phobos');
  director.observe('one',[],'phobos',false,0);
  director.setPlaying(true,0);
  director.focus(arrival,'live',0);
  director.observe('one',[earlier,arrival],'phobos',false,1);
  assert.equal(director.snapshot(1).waiting,0);
  const receipt=director.snapshot(TRANSFER_SHOT_MS);
  assert.equal(receipt.event,arrival);
  assert.equal(receipt.phase,'Cargo secured');
  assert.equal(receipt.settled,true);
  assert.equal(director.nextUpdateIn(TRANSFER_SHOT_MS),null);
  director.observe('one',[earlier,arrival,later],'phobos',false,30000);
  assert.equal(director.snapshot(30000).event,later);
  assert.equal(director.progress(30000),0);
});

test('returning to a Phobos station after receipt keeps the next real handoff available',()=>{
  const director=new OrbitalFeedDirector();
  const receipt=event(7,'phobos','arrival'),next=event(8,'phobos');
  director.observe('one',[receipt],'phobos',false,0);
  director.setPlaying(true,0);
  director.focus(receipt,'live',0);
  director.returnToMount(TRANSFER_SHOT_MS);
  assert.equal(director.snapshot(TRANSFER_SHOT_MS).event,null);
  director.observe('one',[receipt,next],'phobos',false,TRANSFER_SHOT_MS+1);
  assert.equal(director.snapshot(TRANSFER_SHOT_MS+1).event,next);
});

test('tug and mirror phases never show a simulated tether grapple',()=>{
  const director=new OrbitalFeedDirector(),cargo=event(1);
  const tug={...cargo,flight:{...cargo.flight,mode:'tug'}};
  const mirrored={...cargo,flight:{...cargo.flight,kind:'mirrors',mode:undefined}};
  assert.equal(viewForTransfer(tug,.5).mode,'tug');
  assert.equal(viewForTransfer(mirrored,.5).mode,'array');
  director.setPlaying(true,0);director.replay(mirrored,0);
  assert.match(director.snapshot(0).phase,/mirror/i);
  assert.equal(director.nextUpdateIn(0),Math.ceil(.58*TRANSFER_SHOT_MS));
});

test('a pinned Earth camera keeps a real pickup during a burst of tug flights',()=>{
  const director=new OrbitalFeedDirector();
  director.observe('one',[],'earth',false,0);
  director.setPlaying(true,0);
  const pickup=event(2);
  const tugs=Array.from({length:18},(_,i)=>{
    const e=event(3+i);
    return {...e,flight:{...e.flight,mode:'tug'}};
  });
  director.observe('one',[event(1),pickup,...tugs],'earth',false,1);
  assert.equal(director.snapshot(TRANSFER_SHOT_MS+1).event,pickup);
});

test('reloading the same save clears queued live shots and a replay reconstructed before any new event',()=>{
  const director=new OrbitalFeedDirector();
  const known=event(7);
  const empty=[];
  director.observe('one',empty,'earth',false,0);
  director.replay(known,0);
  director.observe('one',empty,'earth',false,100);
  assert.equal(director.snapshot(100).source,'replay');
  director.observe('one',[],'earth',false,100);
  assert.equal(director.snapshot(100).event,null);
  director.observe('one',[event(8),event(9)],'earth',false,200);
  assert.equal(director.snapshot(200).waiting,1);
  director.observe('one',[],'earth',false,250);
  const fresh=director.snapshot(250);
  assert.equal(fresh.event,null);assert.equal(fresh.waiting,0);
});
