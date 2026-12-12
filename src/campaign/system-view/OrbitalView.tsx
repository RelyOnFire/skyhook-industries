import {forecastLocalPickup} from '../orbital-pickups.js';
import {lowerReachKm} from './phobos-optics.js';
import {useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode} from 'react';
import {DEFAULT} from '../../simulation/engine.js';
import {airlessOrbits} from '../airless-orbit.js';
import {exampleCargo} from './rotor-example.js';
import {earthInclination, launchCameraDesign} from '../earth-orbit.js';
import {SITE, tetherCapacity, type Campaign, type SiteId} from '../model.js';
import {activeOrbitalDepartures,type OrbitalEvent} from '../orbital-events.js';
import type {TrafficId,TrafficItem} from '../traffic.js';
import {useOrbitalFeed,viewForTransfer} from './use-orbital-feed.js';
import {createOrbitalCamera, type OrbitalShot} from './orbital-camera.js';
import {DEFAULT_ROTOR_TIME_SCALE} from './rotor-bank.js';
import PickupWatch from './PickupWatch.js';
import CameraPicker from './CameraPicker.js';
import PhobosStationControls from './PhobosStationControls.js';
import type {PhobosLens} from './phobos-optics.js';
import './system-view.css';
import './orbital-view.css';

type Props = {
  world:Campaign|null; site:SiteId; sites:SiteId[]; playing:boolean; rate:number;
  events:readonly OrbitalEvent[]; traffic:readonly TrafficItem[]; clockDisabled:boolean; onToggleCampaign?:()=>void;
  trackedArrival?:OrbitalEvent; startExpanded?:boolean; replayTrackedArrival?:boolean;
  onWatchPickup?:(target:OrbitalEvent)=>Promise<OrbitalEvent|null>; pickupDisabled?:boolean;
  onFollowPayload?:(id:TrafficId,expanded:boolean)=>void; onFollowExample?:(expanded:boolean)=>void;
  exampleReceipt?:boolean; receiptControls?:(expanded:boolean)=>ReactNode;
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
  trackedArrival,startExpanded,replayTrackedArrival,onWatchPickup,pickupDisabled,resumeName,onResume,onFollowPayload,onFollowExample,exampleReceipt,receiptControls}:Props){
  const host=useRef<HTMLDivElement>(null), panel=useRef<HTMLDialogElement>(null), expandButton=useRef<HTMLButtonElement>(null);
  const camera=useRef<ReturnType<typeof createOrbitalCamera>|null>(null);
  const drag=useRef<{x:number;y:number;yaw:number;pitch:number}|null>(null);
  const [pose,setPose]=useState(home), [expanded,setExpanded]=useState(!!startExpanded), [failed,setFailed]=useState(false);
  const [followNetwork,setFollowNetwork]=useState(false);
  const [motionOverride,setMotionOverride]=useState<boolean|null>(null);
  const [rotorTimeScale,setRotorTimeScale]=useState(DEFAULT_ROTOR_TIME_SCALE);
  const [pickerOpen,setPickerOpen]=useState(false),[previewEnded,setPreviewEnded]=useState(false);
  const [phobosLens,setPhobosLens]=useState<PhobosLens>(world?'orbit':'handling');
  const [overview,setOverview]=useState(true);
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
  const feed=useOrbitalFeed({worldId:world?.id??null,events,site,followNetwork,playing:moving&&!pickerOpen,viewport:host,trackedArrival,replayTrackedArrival});
  const lastMount=useRef(site);
  useEffect(()=>{if(feed.event)lastMount.current=feed.event.site;},[feed.event]);
  const mount=followNetwork?(feed.event?.site??lastMount.current):site;
  const commissioned=world?world.ports[mount].level>0:true;
  const example=!world;
  const lens=mount==='phobos'?(phobosLens==='handling'?'handling':'exterior'):exampleLens;
  const design=example?launchCameraDesign:world?.earthDesign?.design??DEFAULT;
  const shot=useRef<()=>OrbitalShot>(()=>({site:mount,commissioned,day:0,playing:moving,rate,...pose}));
  shot.current=()=>({site:mount,commissioned,day:world?.day??0,playing:moving&&(!exampleReceipt||!feed.settled),rate,...pose,
    overview,rotorDesign:world?.earthDesign?.design,rotorTimeScale,preview:example,example:example?lens:undefined,
    phobosStation:phobosLens==='handling'?undefined:phobosLens,
    transfer:feed.event?viewForTransfer(feed.event,feed.progress()):null});
  useEffect(()=>{
    if(!host.current)return;
    try{camera.current=createOrbitalCamera(host.current,()=>shot.current(),setExamplePhase,()=>{setPreviewEnded(true);setMotionOverride(false);},()=>setFailed(true));}
    catch{setFailed(true);}
    return ()=>{camera.current?.dispose();camera.current=null;};
  },[]);
  useLayoutEffect(()=>{camera.current?.setSuspended(pickerOpen);},[pickerOpen]);
  useEffect(()=>camera.current?.invalidate(),[overview,pose,mount,commissioned,moving,world?.earthDesign?.design,expanded,rotorTimeScale,exampleLens,phobosLens,feed.event,feed.phase,feed.settled]);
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
  function changeSite(next:SiteId){if(next===mount&&!followNetwork)return;setOverview(true);if(example){setExampleLens('handling');setPhobosLens('handling');setPreviewEnded(false);setMotionOverride(null);}setFollowNetwork(false);lastMount.current=next;setPose(home);drag.current=null;onSite(next);}
  function changeFollow(enabled:boolean){
    lastMount.current=mount;
    if(!enabled)onSite(mount);
    setFollowNetwork(enabled);
  }
  function changeLens(){
    setOverview(true);setPose(home);setExampleLens(value=>value==='handling'?'exterior':'handling');setPreviewEnded(false);setMotionOverride(true);
  }
  function changePhobosLens(value:PhobosLens){
    if(feed.settled)feed.returnToMount();
    setPhobosLens(value);setPreviewEnded(false);
    if(example){camera.current?.restartPreview();setMotionOverride(value==='handling'||value==='marsward'||value==='orbit');}
  }
  function toggleCamera(){
    if(previewEnded){camera.current?.restartPreview();setPreviewEnded(false);setMotionOverride(true);}
    else setMotionOverride(!moving);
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
  const armKm=mount==='phobos'?0:mount==='earth'?design.spanKm/2:airlessOrbits[mount].armKm;
  const inclination=mount==='phobos'?0:mount==='earth'?earthInclination(design):airlessOrbits[mount].inclinationDeg;
  const cargo=mount==='phobos'?null:exampleCargo[mount];
  const active=feed.event;
  // PickupWatch shares the same per-world cached projection.
  const forecast=world&&!exampleReceipt&&!active&&!followNetwork&&commissioned?forecastLocalPickup(world,mount):null;
  const pickupStatus=forecast?.event?'Pickup · Day '+fmt(forecast.event.day):forecast?'No pickup forecast':null;
  const lastTransfer=useMemo(()=>{
    for(let i=events.length-1;i>=0;i--)if(followNetwork||events[i].site===site)return events[i];
    if(!world)return null;
    // A loaded game preserves in-flight manifests, so players can deliberately
    // replay a known launch before its first newly observed operation.
    const from=followNetwork?traffic.reduce<TrafficItem|null>((last,f)=>!last||f.departed>last.departed?f:last,null)?.from:site;
    return from?activeOrbitalDepartures(world,from)[0]??null:null;
  },[world,events,site,followNetwork,traffic]);
  const inbound=traffic.find(f=>f.to!=='swarm'&&(followNetwork||f.to===mount));
  const followable=traffic.find(f=>f.id===active?.flight.id)
    ??traffic.find(f=>f.from===mount||f.to===mount)??traffic[0];
  const service=followNetwork?world?.services.filter(s=>s.enabled).sort((a,b)=>a.nextDay-b.nextDay)[0]:undefined;
  const nextArrival=inbound&&(!service||inbound.arrival<=service.nextDay);
  const standby=nextArrival&&inbound?`${inbound.label} due at ${inbound.toName} · Day ${fmt(inbound.arrival)}`
    :service?`Next scheduled attempt · ${SITE[service.from].name} → ${SITE[service.to].name} · Day ${fmt(service.nextDay)}`
    :example?(mount==='phobos'?(lens==='handling'?'Watch an equipment pallet arrive at the outward terminal, then a separate departure from the Mars-facing berth.':'The two terminals share a fixed line through Phobos toward the center of Mars.'):lens==='handling'?cargo?.description:'Choose Watch example pickup for a capture, loaded swing and release.')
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
    className={'orbital-panel'+(expanded?' orbital-expanded':'')+(mount==='phobos'&&commissioned&&phobosLens==='orbit'&&!active?' orbit-layout':'')} onCancel={e=>{e.preventDefault();if(expanded)toggleExpanded();}}>
    <div className="orbital-screen">
      <div className="orbital-host" ref={host} role="img" aria-label={name+' orbital camera'} tabIndex={0}
        aria-description="Drag or use the arrow keys to aim the camera. Use plus and minus to zoom."
        onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={()=>{drag.current=null;}}
        onLostPointerCapture={()=>{drag.current=null;}} onKeyDown={keyDown}/>
      <div className="orbital-slate"><span>{example?name+' · '+(lens==='handling'?'Example pass':mount==='phobos'?'Example':overview?'Full tether':'Tip camera'):mount==='phobos'&&commissioned?'Phobos tether camera' :overview&&commissioned&&!active?'Full tether · tip telemetry':'Onboard camera'}</span>
        <strong>{example&&lens==='handling'?examplePhase:mount==='phobos'?'Phobos':name+' orbit'}</strong>
        {cargo&&<small>{example&&lens==='handling'?cargo.label+' · ':''}{fmt(inclination)}° prograde{mount==='ceres'||mount==='mercury'?' · illustrative orbit':''}</small>}
        {world&&!exampleReceipt&&<small>{active?(feed.source==='replay'?'Replay · ':'')+feed.phase:playing?(pickupStatus??'Listening for network traffic'):moving?'Camera only · campaign paused':'Campaign paused'}</small>}
      </div>
      {mount!=='phobos'&&commissioned&&<div className="orbital-arm-scale" aria-label={'Tether layout. From the near tip, '+fmt(armKm)+' km to the hub, then '+fmt(armKm)+' km to the opposite tip.'}>
        <div className="arm-stations" aria-hidden="true"><i/><b/><i/></div>
        <div className="arm-names"><span>Near tip</span><span>Hub</span><span>Far tip</span></div>
        <small>{fmt(armKm)} km per arm</small>
      </div>}
      {mount==='phobos'&&commissioned&&(!active||active.flight.mode==='tether')&&
        <div className="phobos-orientation">{active?'Outward terminal':phobosLens==='orbit'?<><span>Mars orbit · 1,200×</span><span>Phobos enlarged</span></>:phobosLens==='anchor'?<><span>↗ Outward arm · 3,000 km</span><span>↙ Toward Mars · {fmt(Math.round(lowerReachKm))} km</span></>:null}</div>}
      {(failed)&&<div className="system-error">Camera unavailable. <button onClick={onSystem}>Open 3D system</button></div>}
    </div>
    <div className="orbital-deck">
    {world&&!exampleReceipt&&!followNetwork&&(!active||feed.settled||active.flight.mode==='tug')&&
      <PickupWatch world={world} site={mount} events={events} disabled={pickupDisabled??clockDisabled} onWatchPickup={onWatchPickup} onShowPickup={showPickup}/>}
    <section className="orbital-traffic" aria-label="Orbital traffic">
      <div className="orbital-manifest">
        <span className="orbital-feed-state">{active
          ?(exampleReceipt?(feed.settled?'Example delivered':'Example arrival'):feed.source==='replay'?'Replay':feed.settled?(active.phase==='arrival'?'Delivered':'Pickup complete'):'Campaign transfer')+' · Day '+fmt(active.day)
          :world?(playing?'Campaign running':moving?'Camera preview · Campaign paused':'Campaign paused')+' · Day '+fmt(world.day):example?'Example pass · no campaign loaded':'Survey view'}</span>
        {active?<><strong>{active.flight.label} · {fmt(active.flight.mass)} t {active.flight.cargo.toLowerCase()}</strong>
          <span>{active.flight.fromName} → {active.flight.toName} <span className="orbital-separator">/</span> {active.phase==='arrival'?'Arrival':'Departure'} at {name}</span>
          <span className="orbital-phase">{feed.phase}{active.flight.serviceId?' · Service '+active.flight.serviceId:''}{active.flight.customer?' · Customer freight':''}</span></>
          :standby&&<strong className="orbital-standby">{standby}</strong>}
        {feed.skipped>0&&<small>{fmt(feed.skipped)} other transfers passed while the camera was occupied.</small>}
      </div>
      {world&&<div className="orbital-director">
        {onFollowPayload&&followable&&<button type="button" title={followable.fromName+' → '+followable.toName+' · '+fmt(followable.mass)+' t '+followable.cargo} onClick={()=>onFollowPayload(followable.id,expanded)}>Follow {followable.label}</button>}
        {!exampleReceipt&&<label><input type="checkbox" checked={followNetwork} onChange={e=>changeFollow(e.target.checked)}/> Follow network traffic</label>}
        {(lastTransfer||isTrackedReceipt)&&<button type="button" onClick={replay}>{isTrackedReceipt?'Replay this arrival':'Replay last transfer'}</button>}
        {trackedArrival&&!exampleReceipt&&<button type="button" onClick={onSystem}>Back to 3D system</button>}
        {receiptControls?.(expanded)}
      </div>}
      {!world&&<div className="orbital-director">{onFollowExample&&<><button type="button" onClick={()=>onFollowExample(expanded)}>Follow example payload</button><small>Earth → Phobos · 3 t equipment</small></>}{example&&mount!=='phobos'&&<button type="button" onClick={changeLens}>{exampleLens==='handling'?'View tether exterior':'Watch example pickup'}</button>}<button type="button" onClick={showCampaignControls}>{onResume?'Continue '+resumeName:'Open campaign controls'}</button></div>}
    </section>
    {mount==='phobos'&&commissioned&&!exampleReceipt&&(!active||feed.settled)&&<PhobosStationControls lens={phobosLens} example={example} onChange={changePhobosLens}/>}
    <div className="orbital-console">
      <div className="orbital-target"><span>Camera target</span><CameraPicker label="3D camera target" value={mount} onOpenChange={setPickerOpen}
        onChange={value=>{
          if(value.startsWith('cargo-')||value.startsWith('mirror-'))onFollowPayload?.(value as TrafficId,expanded);
          else changeSite(value as SiteId);
        }} options={[...sites.map(id=>({value:id,label:SITE[id].name+' · '+(!world||exampleReceipt||world.ports[id].level>0?mounts[id]:'Survey camera'),group:'Camera mounts'})),
          ...traffic.map(f=>({value:f.id,label:f.label+' · '+f.fromName+' → '+f.toName+' · '+fmt(f.mass)+' t '+f.cargo,group:'Follow payload'}))]}/></div>
      {commissioned&&mount!=='phobos'&&!(example&&lens==='handling')&&<div className="orbital-target orbital-speed"><span>Rotor speed</span>
        <CameraPicker label="Rotor speed" value={String(rotorTimeScale)} onOpenChange={setPickerOpen} onChange={value=>setRotorTimeScale(Number(value))}
          options={[{value:String(DEFAULT_ROTOR_TIME_SCALE),label:'Time-lapse · '+DEFAULT_ROTOR_TIME_SCALE+'×'},{value:'1',label:'Real time · 1×'}]}/></div>}
      <div className="orbital-tools">
        {commissioned&&mount!=='phobos'&&!active&&!(example&&lens==='handling')&&<button type="button" onClick={()=>{setOverview(!overview);setPose(home);}}>{overview?'Tip camera':'Full tether'}</button>}
        {world&&onToggleCampaign&&<button className="orbital-run" type="button" disabled={clockDisabled} onClick={onToggleCampaign}>{playing?'Pause campaign':'Run campaign'}</button>}
        {(!exampleReceipt||!feed.settled)&&<button type="button" onClick={toggleCamera}>{previewEnded&&lens==='handling'?'Replay handoff':previewEnded?'Replay camera':moving?'Pause camera':'Play camera'}</button>}
        <button type="button" aria-label="Zoom out" disabled={pose.zoom<=.7} onClick={()=>zoom(.8)}>−</button>
        <button type="button" aria-label="Zoom in" disabled={pose.zoom>=2.15} onClick={()=>zoom(1.25)}>+</button>
        <button type="button" onClick={()=>setPose(home)}>Reset angle</button>
        <button type="button" ref={expandButton} onClick={toggleExpanded}>{expanded?'Close expanded view':'Expand'}</button>
      </div>
    </div>
    </div>
    <p className="orbital-caption">{overview&&commissioned&&mount!=='phobos'&&'Full tether view enlarges the hardware and tape widths. '}{commissioned
      ?(mount==='earth'?'The four dark tapes seat in separate sockets at the tip and run to the rotating hub. The short amber cable is a service line. Tape width in this close-up illustrates the fitting.':mount==='phobos'?'The lower arm points toward Mars. The upper arm extends into space. Arm lengths are compressed and terminals enlarged in profile.'
          :'Four load tapes run from the tip sockets to the hub. The camera turns with the tip through its local orbit.')
      :'Survey camera · tether awaiting construction.'} {world&&commissioned&&!exampleReceipt?'Campaign payload capacity '+tetherCapacity(world,mount)+' t. ':''}
      {exampleReceipt?'Example shipment · Earth → Phobos. Close-up maneuvers play at viewing speed.':example?(mount==='phobos'?'This example places the Mars-facing berth 150 km above Mars. The outward terminal is 3,000 km from the surface of Phobos.':lens==='handling'?'The example compresses one lower pickup, loaded half-turn and upper release into 14 seconds.':overview?'Both tips rotate around the hub.':'Exterior view at the rotating tip.'): 'Flight times and cargo come from the campaign. Close-up maneuvers play at viewing speed.'} {mount==='earth'&&commissioned&&<><a href="/lab/">Test tether loads in Flight Studio</a> · </>}<a href="/lab/method/#imagery">Imagery credits</a></p>
  </dialog>;
}
