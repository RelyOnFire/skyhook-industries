import {useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent} from 'react';
import {SITE, tetherCapacity, type Campaign, type SiteId} from '../model.js';
import {activeOrbitalDepartures,type OrbitalEvent} from '../orbital-events.js';
import type {TrafficItem} from '../traffic.js';
import {useOrbitalFeed,viewForTransfer} from './use-orbital-feed.js';
import {createOrbitalCamera, type OrbitalShot} from './orbital-camera.js';
import './system-view.css';
import './orbital-view.css';

type Props = {
  world:Campaign|null; site:SiteId; sites:SiteId[]; playing:boolean; rate:number;
  events:readonly OrbitalEvent[]; traffic:readonly TrafficItem[]; clockDisabled:boolean; onToggleCampaign?:()=>void;
  onSite:(site:SiteId)=>void; onSystem:()=>void;
};
const fmt=(n:number)=>n.toLocaleString('en-US',{maximumFractionDigits:1});
const home={yaw:0,pitch:0,zoom:1};
const clamp=(value:number,min:number,max:number)=>Math.min(max,Math.max(min,value));
const mounts:Record<SiteId,string>={
  earth:'Rotovator', moon:'Lunavator', phobos:'Anchor hub', mercury:'Rotovator', ceres:'Rotovator',
};

export default function OrbitalView({world,site,sites,playing,rate,events,traffic,clockDisabled,onToggleCampaign,onSite,onSystem}:Props){
  const host=useRef<HTMLDivElement>(null), panel=useRef<HTMLDialogElement>(null), expandButton=useRef<HTMLButtonElement>(null);
  const camera=useRef<ReturnType<typeof createOrbitalCamera>|null>(null);
  const drag=useRef<{x:number;y:number;yaw:number;pitch:number}|null>(null);
  const [pose,setPose]=useState(home), [expanded,setExpanded]=useState(false), [failed,setFailed]=useState(false);
  const [followNetwork,setFollowNetwork]=useState(false);
  const [motionOverride,setMotionOverride]=useState<boolean|null>(null);
  const [reduced,setReduced]=useState(true);
  useEffect(()=>{
    const query=matchMedia('(prefers-reduced-motion: reduce)');
    const update=()=>setReduced(query.matches);
    update();query.addEventListener('change',update);
    return ()=>query.removeEventListener('change',update);
  },[]);
  useEffect(()=>setMotionOverride(null),[playing,world?.id]);
  const moving=motionOverride??(!reduced&&(!world||playing));
  const feed=useOrbitalFeed({worldId:world?.id??null,events,site,followNetwork,playing:moving,viewport:host});
  const lastMount=useRef(site);
  useEffect(()=>{if(feed.event)lastMount.current=feed.event.site;},[feed.event]);
  const mount=followNetwork?(feed.event?.site??lastMount.current):site;
  const commissioned=world?world.ports[mount].level>0:mount==='earth';
  const shot=useRef<()=>OrbitalShot>(()=>({site:mount,commissioned,day:0,playing:moving,rate,...pose}));
  shot.current=()=>({site:mount,commissioned,day:world?.day??0,playing:moving,rate,...pose,
    rotorDesign:world?.earthDesign?.design,
    transfer:feed.event?viewForTransfer(feed.event,feed.progress()):null});
  useEffect(()=>{
    if(!host.current)return;
    try{camera.current=createOrbitalCamera(host.current,()=>shot.current());}
    catch{setFailed(true);}
    return ()=>{camera.current?.dispose();camera.current=null;};
  },[]);
  useEffect(()=>camera.current?.invalidate(),[pose,mount,commissioned,moving,world?.day,rate,expanded,feed.event,feed.phase]);
  function toggleExpanded(){
    const node=panel.current;if(!node)return;
    node.close();
    if(expanded){node.show();setExpanded(false);expandButton.current?.focus({preventScroll:true});}
    else{node.showModal();setExpanded(true);}
  }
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
  const service=world?.services.filter(s=>s.enabled&&(followNetwork||s.from===mount)).sort((a,b)=>a.nextDay-b.nextDay)[0];
  const nextArrival=inbound&&(!service||inbound.arrival<=service.nextDay);
  const standby=nextArrival&&inbound?`${inbound.label} due at ${inbound.toName} · Day ${fmt(inbound.arrival)}`
    :service?`Next scheduled attempt · ${SITE[service.from].name} → ${SITE[service.to].name} · Day ${fmt(service.nextDay)}`
    :!world?'Open a campaign to watch its shipments here.'
    :followNetwork?'Dispatch cargo or schedule a service to see its transfer.':'Waiting for a departure or arrival at '+name+'.';
  function replay(){if(lastTransfer){setMotionOverride(true);feed.replay(lastTransfer);}}

  return <dialog open ref={panel} role={expanded?'dialog':'region'} aria-label={expanded?'Expanded orbital camera':'Onboard camera controls'}
    className={'orbital-panel'+(expanded?' orbital-expanded':'')} onCancel={e=>{e.preventDefault();if(expanded)toggleExpanded();}}>
    <div className="orbital-screen">
      <div className="orbital-host" ref={host} role="img" aria-label={name+' orbital camera'} tabIndex={0}
        aria-description="Drag or use the arrow keys to aim the camera. Use plus and minus to zoom."
        onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={()=>{drag.current=null;}}
        onLostPointerCapture={()=>{drag.current=null;}} onKeyDown={keyDown}/>
      <div className="orbital-slate"><span>Onboard camera</span><strong>{mount==='phobos'?'Phobos':name+' orbit'}</strong></div>
      {(failed)&&<div className="system-error">Camera unavailable. <button onClick={onSystem}>Open 3D system</button></div>}
    </div>
    <div className="orbital-deck">
    <section className="orbital-traffic" aria-label="Orbital traffic">
      <div className="orbital-manifest">
        <span className="orbital-feed-state">{active
          ?(feed.source==='replay'?'Replay':'Campaign transfer')+' · Day '+fmt(active.day)
          :world?(playing?'Campaign running':'Campaign paused')+' · Day '+fmt(world.day):'Survey view'}</span>
        {active?<><strong>{active.flight.label} · {fmt(active.flight.mass)} t {active.flight.cargo.toLowerCase()}</strong>
          <span>{active.flight.fromName} → {active.flight.toName} <span className="orbital-separator">/</span> {active.phase==='arrival'?'Arrival':'Departure'} at {name}</span>
          <span className="orbital-phase">{feed.phase}{active.flight.serviceId?' · Service '+active.flight.serviceId:''}{active.flight.customer?' · Customer freight':''}</span></>
          :<strong className="orbital-standby">{standby}</strong>}
        {feed.skipped>0&&<small>{fmt(feed.skipped)} other transfers passed while the camera was occupied.</small>}
      </div>
      {world&&<div className="orbital-director">
        <label><input type="checkbox" checked={followNetwork} onChange={e=>changeFollow(e.target.checked)}/> Follow network traffic</label>
        {lastTransfer&&<button type="button" onClick={replay}>Replay last transfer</button>}
      </div>}
    </section>
    <div className="orbital-console">
      <label className="orbital-target">Camera mount<select aria-label="3D camera target" value={mount} onChange={e=>changeSite(e.target.value as SiteId)}>
        {sites.map(id=><option key={id} value={id}>{SITE[id].name} · {(world?world.ports[id].level>0:id==='earth')?mounts[id]:'Survey camera'}</option>)}
      </select></label>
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
      ?(mount==='phobos'?'View from the Phobos tether toward its anchor.':'The transfer camera looks along the tether.')
      :'Survey camera · tether awaiting construction.'} {world&&commissioned?'Campaign payload capacity '+tetherCapacity(world,mount)+' t. ':''}
      Flight times and cargo come from the campaign. Close-up maneuvers play at viewing speed and illustrate the handling sequence. <a href="/lab/method/#imagery">Imagery credits</a></p>
  </dialog>;
}
