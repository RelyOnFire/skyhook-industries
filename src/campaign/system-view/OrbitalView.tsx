import {useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent} from 'react';
import {DEFAULT} from '../../simulation/engine.js';
import {earthInclination, launchCameraDesign} from '../earth-orbit.js';
import {SITE, tetherCapacity, type Campaign, type SiteId} from '../model.js';
import {activeOrbitalDepartures,type OrbitalEvent} from '../orbital-events.js';
import type {TrafficItem} from '../traffic.js';
import {useOrbitalFeed,viewForTransfer} from './use-orbital-feed.js';
import {createOrbitalCamera, type OrbitalShot} from './orbital-camera.js';
import {DEFAULT_ROTOR_TIME_SCALE} from './rotor-bank.js';
import PickupWatch from './PickupWatch.js';
import './system-view.css';
import './orbital-view.css';

type Props = {
  world:Campaign|null; site:SiteId; sites:SiteId[]; playing:boolean; rate:number;
  events:readonly OrbitalEvent[]; traffic:readonly TrafficItem[]; clockDisabled:boolean; onToggleCampaign?:()=>void;
  trackedArrival?:OrbitalEvent; startExpanded?:boolean; replayTrackedArrival?:boolean;
  onWatchPickup?:(target:OrbitalEvent)=>Promise<OrbitalEvent|null>; pickupDisabled?:boolean;
  resumeName?:string; onResume?:()=>void;
  onSite:(site:SiteId)=>void; onSystem:()=>void;
};
const fmt=(n:number)=>n.toLocaleString('en-US',{maximumFractionDigits:1});
const home={yaw:0,pitch:0,zoom:1};
const clamp=(value:number,min:number,max:number)=>Math.min(max,Math.max(min,value));
const mounts:Record<SiteId,string>={
  earth:'Rotovator', moon:'Lunavator', phobos:'Anchor hub', mercury:'Rotovator', ceres:'Rotovator',
};

export default function OrbitalView({world,site,sites,playing,rate,events,traffic,clockDisabled,onToggleCampaign,onSite,onSystem,
  trackedArrival,startExpanded,replayTrackedArrival,onWatchPickup,pickupDisabled,resumeName,onResume}:Props){
  const host=useRef<HTMLDivElement>(null), panel=useRef<HTMLDialogElement>(null), expandButton=useRef<HTMLButtonElement>(null);
  const camera=useRef<ReturnType<typeof createOrbitalCamera>|null>(null);
  const drag=useRef<{x:number;y:number;yaw:number;pitch:number}|null>(null);
  const [pose,setPose]=useState(home), [expanded,setExpanded]=useState(!!startExpanded), [failed,setFailed]=useState(false);
  const [followNetwork,setFollowNetwork]=useState(false);
  const [motionOverride,setMotionOverride]=useState<boolean|null>(null);
  const [rotorTimeScale,setRotorTimeScale]=useState(DEFAULT_ROTOR_TIME_SCALE);
  const [exampleLens,setExampleLens]=useState<'handling'|'exterior'>('handling');
  const [examplePhase,setExamplePhase]=useState('Payload approach');
  const [reduced,setReduced]=useState(true);
  useEffect(()=>{
    const query=matchMedia('(prefers-reduced-motion: reduce)');
    const update=()=>setReduced(query.matches);
    update();query.addEventListener('change',update);
    return ()=>query.removeEventListener('change',update);
  },[]);
  useEffect(()=>setMotionOverride(null),[playing,world?.id]);
  const moving=motionOverride??(!reduced&&(!world||playing||!!trackedArrival));
  const feed=useOrbitalFeed({worldId:world?.id??null,events,site,followNetwork,playing:moving,viewport:host,trackedArrival,replayTrackedArrival});
  const lastMount=useRef(site);
  useEffect(()=>{if(feed.event)lastMount.current=feed.event.site;},[feed.event]);
  const mount=followNetwork?(feed.event?.site??lastMount.current):site;
  const commissioned=world?world.ports[mount].level>0:mount==='earth';
  const example=!world&&mount==='earth';
  const design=example?launchCameraDesign:world?.earthDesign?.design??DEFAULT;
  const shot=useRef<()=>OrbitalShot>(()=>({site:mount,commissioned,day:0,playing:moving,rate,...pose}));
  shot.current=()=>({site:mount,commissioned,day:world?.day??0,playing:moving,rate,...pose,
    rotorDesign:world?.earthDesign?.design,rotorTimeScale,example:example?exampleLens:undefined,
    transfer:feed.event?viewForTransfer(feed.event,feed.progress()):null});
  useEffect(()=>{
    if(!host.current)return;
    try{camera.current=createOrbitalCamera(host.current,()=>shot.current(),setExamplePhase);}
    catch{setFailed(true);}
    return ()=>{camera.current?.dispose();camera.current=null;};
  },[]);
  useEffect(()=>camera.current?.invalidate(),[pose,mount,commissioned,moving,world?.day,rate,expanded,rotorTimeScale,exampleLens,feed.event,feed.phase,feed.settled]);
  useLayoutEffect(()=>{if(startExpanded)setExpanded(true);},[startExpanded]);
  // Apply the full-screen layout before native dialog focus can scroll
  // toward a control at its old inline position.
  useLayoutEffect(()=>{
    const node=panel.current;if(!node)return;
    if(expanded&&!node.matches(':modal')){node.close();node.showModal();}
    else if(!expanded&&node.matches(':modal')){
      node.close();node.show();expandButton.current?.focus({preventScroll:true});
    }
  },[expanded]);
  function toggleExpanded(){setExpanded(value=>!value);}
  function changeSite(next:SiteId){setFollowNetwork(false);lastMount.current=next;setPose(home);drag.current=null;onSite(next);}
  function changeFollow(enabled:boolean){
    lastMount.current=mount;
    if(!enabled)onSite(mount);
    setFollowNetwork(enabled);
  }
  function zoom(factor:number){setPose(p=>({...p,zoom:clamp(p.zoom*factor,.7,2.15)}));}
  function pointerDown(e:PointerEvent<HTMLDivElement>){
    if(!e.isPrimary||e.button!==0)return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current={x:e.clientX,y:e.clientY,yaw:pose.yaw,pitch:pose.pitch};
  }
  function pointerMove(e:PointerEvent<HTMLDivElement>){
    const d=drag.current;if(!d||!e.currentTarget.hasPointerCapture(e.pointerId))return;
    setPose(p=>({...p,yaw:clamp(d.yaw-(e.clientX-d.x)*.002,-.55,.55),pitch:clamp(d.pitch+(e.clientY-d.y)*.0018,-.32,.32)}));
  }
  function keyDown(e:KeyboardEvent<HTMLDivElement>){
    const {key}=e;
    if(key.startsWith('Arrow')){
      e.preventDefault();
      setPose(p=>({...p,yaw:clamp(p.yaw+(key==='ArrowLeft'?-.06:key==='ArrowRight'?.06:0),-.55,.55),
        pitch:clamp(p.pitch+(key==='ArrowDown'?-.05:key==='ArrowUp'?.05:0),-.32,.32)}));
    }else if(key==='+'||key==='='||key==='-'){e.preventDefault();zoom(key==='-'?.83:1.2);}
  }
  const name=SITE[mount].name;
  const active=feed.event;
  const lastTransfer=useMemo(()=>{
    for(let i=events.length-1;i>=0;i--)if(followNetwork||events[i].site===site)return events[i];
    if(!world)return null;
    // A loaded game preserves in-flight manifests, so players can deliberately
    // replay a known launch before its first newly observed operation.
    const from=followNetwork?traffic.reduce<TrafficItem|null>((last,f)=>!last||f.departed>last.departed?f:last,null)?.from:site;
    return from?activeOrbitalDepartures(world,from)[0]??null:null;
  },[world,events,site,followNetwork,traffic]);
  const inbound=traffic.find(f=>f.to!=='swarm'&&(followNetwork||f.to===mount));
  const service=followNetwork?world?.services.filter(s=>s.enabled).sort((a,b)=>a.nextDay-b.nextDay)[0]:undefined;
  const nextArrival=inbound&&(!service||inbound.arrival<=service.nextDay);
  const standby=nextArrival&&inbound?`${inbound.label} due at ${inbound.toName} · Day ${fmt(inbound.arrival)}`
    :service?`Next scheduled attempt · ${SITE[service.from].name} → ${SITE[service.to].name} · Day ${fmt(service.nextDay)}`
    :example?'Eastbound over the Atlantic. The lower tip receives the equipment pallet and carries it to the upper release.':!world?'Continue a saved network or start one above to watch its freight.'
    :followNetwork?'Dispatch cargo or schedule a service to see its transfer.':null;
  function showPickup(event:OrbitalEvent,source:'live'|'replay'){
    setMotionOverride(true);feed.focus(event,source);
  }
  const isTrackedReceipt=trackedArrival&&active?.id===trackedArrival.id;
  function replay(){
    if(isTrackedReceipt){showPickup(trackedArrival,'replay');return;}
    if(lastTransfer){setMotionOverride(true);feed.replay(lastTransfer);}
  }
  function showCampaignControls(){
    if(onResume){onResume();return;}
    if(expanded)toggleExpanded();
    requestAnimationFrame(()=>{
      const control=document.querySelector<HTMLElement>('.campaign-start button:not(:disabled)');
      control?.focus({preventScroll:true});control?.scrollIntoView({block:'center'});
    });
  }

  return <dialog open ref={panel} role={expanded?'dialog':'region'} aria-label={expanded?'Expanded orbital camera':'Onboard camera controls'}
    className={'orbital-panel'+(expanded?' orbital-expanded':'')} onCancel={e=>{e.preventDefault();if(expanded)toggleExpanded();}}>
    <div className="orbital-screen">
      <div className="orbital-host" ref={host} role="img" aria-label={name+' orbital camera'} tabIndex={0}
        aria-description="Drag or use the arrow keys to aim the camera. Use plus and minus to zoom."
        onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={()=>{drag.current=null;}}
        onLostPointerCapture={()=>{drag.current=null;}} onKeyDown={keyDown}/>
      <div className="orbital-slate"><span>{example?'Earth · Example pass':mount==='phobos'&&commissioned?'Phobos tether camera':'Onboard camera'}</span>
        <strong>{example&&exampleLens==='handling'?examplePhase:mount==='phobos'?'Phobos':name+' orbit'}</strong>
        {mount==='earth'&&<small>{example&&exampleLens==='handling'?'3 t equipment · ':''}{earthInclination(design)}° prograde</small>}
        {world&&mount==='earth'&&<small>{active?(feed.source==='replay'?'Replay · ':'')+feed.phase:playing?'Listening for local traffic':'Campaign paused'}</small>}
      </div>
      {mount==='earth'&&commissioned&&<div className="orbital-arm-scale" aria-label={'Tether layout. Camera at one tip, '+fmt(design.spanKm/2)+' km to the hub, then '+fmt(design.spanKm/2)+' km to the opposite tip.'}>
        <div className="arm-stations" aria-hidden="true"><i/><b/><i/></div>
        <div className="arm-names"><span>Tip camera</span><span>Hub</span><span>Far tip</span></div>
        <small>{fmt(design.spanKm/2)} km per arm</small>
      </div>}
      {mount==='phobos'&&commissioned&&(!active||active.flight.mode==='tether')&&
        <div className="phobos-orientation">{active?'Outward terminal':<><span>↗ Outward arm</span><span>↙ Toward Mars</span></>}</div>}
      {(failed)&&<div className="system-error">Camera unavailable. <button onClick={onSystem}>Open 3D system</button></div>}
    </div>
    <div className="orbital-deck">
    {world&&!followNetwork&&(!active||feed.settled||active.flight.mode==='tug')&&
      <PickupWatch world={world} site={mount} events={events} disabled={pickupDisabled??clockDisabled} onWatchPickup={onWatchPickup} onShowPickup={showPickup}/>}
    <section className="orbital-traffic" aria-label="Orbital traffic">
      <div className="orbital-manifest">
        <span className="orbital-feed-state">{active
          ?(feed.source==='replay'?'Replay':feed.settled?(active.phase==='arrival'?'Delivered':'Pickup complete'):'Campaign transfer')+' · Day '+fmt(active.day)
          :world?(playing?'Campaign running':moving?'Camera preview · Campaign paused':'Campaign paused')+' · Day '+fmt(world.day):example?'Example pass · no campaign loaded':'Survey view'}</span>
        {active?<><strong>{active.flight.label} · {fmt(active.flight.mass)} t {active.flight.cargo.toLowerCase()}</strong>
          <span>{active.flight.fromName} → {active.flight.toName} <span className="orbital-separator">/</span> {active.phase==='arrival'?'Arrival':'Departure'} at {name}</span>
          <span className="orbital-phase">{feed.phase}{active.flight.serviceId?' · Service '+active.flight.serviceId:''}{active.flight.customer?' · Customer freight':''}</span></>
          :standby&&<strong className="orbital-standby">{standby}</strong>}
        {feed.skipped>0&&<small>{fmt(feed.skipped)} other transfers passed while the camera was occupied.</small>}
      </div>
      {world&&<div className="orbital-director">
        <label><input type="checkbox" checked={followNetwork} onChange={e=>changeFollow(e.target.checked)}/> Follow network traffic</label>
        {(lastTransfer||isTrackedReceipt)&&<button type="button" onClick={replay}>{isTrackedReceipt?'Replay this arrival':'Replay last transfer'}</button>}
        {trackedArrival&&<button type="button" onClick={onSystem}>Back to 3D system</button>}
      </div>}
      {!world&&<div className="orbital-director">{example&&<button type="button" onClick={()=>{setExampleLens(exampleLens==='handling'?'exterior':'handling');setMotionOverride(true);}}>{exampleLens==='handling'?'View tether exterior':'Watch example pickup'}</button>}<button type="button" onClick={showCampaignControls}>{onResume?'Continue '+resumeName:'Open campaign controls'}</button></div>}
    </section>
    <div className="orbital-console">
      <label className="orbital-target">Camera mount<select aria-label="3D camera target" value={mount} onChange={e=>changeSite(e.target.value as SiteId)}>
        {sites.map(id=><option key={id} value={id}>{SITE[id].name} · {(world?world.ports[id].level>0:id==='earth')?mounts[id]:'Survey camera'}</option>)}
      </select></label>
      {commissioned&&mount!=='phobos'&&!(example&&exampleLens==='handling')&&<label className="orbital-target orbital-speed">Rotor speed<select aria-label="Rotor speed"
        value={rotorTimeScale} onChange={event=>setRotorTimeScale(Number(event.target.value))}>
        <option value={DEFAULT_ROTOR_TIME_SCALE}>Time-lapse · {DEFAULT_ROTOR_TIME_SCALE}×</option><option value={1}>Real time · 1×</option>
      </select></label>}
      <div className="orbital-tools">
        {world&&onToggleCampaign&&<button className="orbital-run" type="button" disabled={clockDisabled} onClick={onToggleCampaign}>{playing?'Pause campaign':'Run campaign'}</button>}
        <button type="button" onClick={()=>setMotionOverride(!moving)}>{moving?'Pause camera':'Play camera'}</button>
        <button type="button" aria-label="Zoom out" disabled={pose.zoom<=.7} onClick={()=>zoom(.8)}>−</button>
        <button type="button" aria-label="Zoom in" disabled={pose.zoom>=2.15} onClick={()=>zoom(1.25)}>+</button>
        <button type="button" onClick={()=>setPose(home)}>Reset angle</button>
        <button type="button" ref={expandButton} onClick={toggleExpanded}>{expanded?'Close expanded view':'Expand'}</button>
      </div>
    </div>
    </div>
    <p className="orbital-caption">{commissioned
      ?(mount==='earth'?'The four dark tapes seat in separate sockets at the tip and run to the rotating hub. The short amber cable is a service line. Tape width in this close-up illustrates the fitting.':mount==='phobos'?'The lower arm points toward Mars. The upper arm extends from the opposite side of Phobos into space.'
          :'The camera rides the rotating tip. Rotor speed controls how fast the horizon moves past the hardware.')
      :'Survey camera · tether awaiting construction.'} {world&&commissioned?'Campaign payload capacity '+tetherCapacity(world,mount)+' t. ':''}
      {example?'The example compresses one lower pickup, loaded half-turn and upper release into 14 seconds.': 'Flight times and cargo come from the campaign. Close-up maneuvers play at viewing speed.'} {mount==='earth'&&commissioned&&<><a href="/lab/">Test tether loads in Flight Studio</a> · </>}<a href="/lab/method/#imagery">Imagery credits</a></p>
  </dialog>;
}
