import { lazy, startTransition, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import {useMapTrafficPlayback} from './use-map-traffic-playback.js';
import PlanetDisc from '../visuals/PlanetDisc.js';
import type { Campaign, SiteId } from './model.js';
import { ROUTES, SITE, SITES, swarmPower } from './model.js';
import type {OrbitalEvent} from './orbital-events.js';
import { trafficItems, type TrafficId, type TrafficItem } from './traffic.js';

const noEvents:readonly OrbitalEvent[]=[];
const ExampleShipment=lazy(()=>import('./system-view/ExampleShipment.js'));
const SystemView=lazy(()=>import('./system-view/SystemView.js'));

const loadOrbitalView=()=>import('./system-view/OrbitalView.js');
const OrbitalView=lazy(loadOrbitalView);
type ArrivalShot={worldId:string;event:OrbitalEvent;expanded:boolean;replay:boolean};
type View='map'|'3d'|'orbital';
function isView(value:string|null):value is View{return value==='map'||value==='3d'||value==='orbital';}

const POINTS = { earth:[460,290], moon:[595,130], phobos:[840,320], mercury:[180,420], ceres:[840,110] } as const;
const SWARM = [52,285] as const;
// Schematic deployment lanes keep dense mirror traffic separate from returned power.
// Stable IDs assign the lane; arrivals never reshuffle the remaining flights.
const mirrorLane = (id:TrafficId) => Number(id.slice(7))%3-1;
const mirrorControl = (lane:number) => [12+lane*16,417-lane*9];
const mirrorPath = (lane:number) => `M${POINTS.mercury.join(' ')}Q${mirrorControl(lane).join(' ')} ${SWARM.join(' ')}`;
function flightPosition(f:TrafficItem,day:number) {
  const t=Math.min(1,Math.max(0,(day-f.departed)/(f.arrival-f.departed))),a=POINTS[f.from],b=f.to==='swarm'?SWARM:POINTS[f.to];
  if(f.to==='swarm'){
    const c=mirrorControl(mirrorLane(f.id)),u=1-t;
    return {x:u*u*a[0]+2*u*t*c[0]+t*t*b[0],y:u*u*a[1]+2*u*t*c[1]+t*t*b[1],angle:Math.atan2(u*(c[1]-a[1])+t*(b[1]-c[1]),u*(c[0]-a[0])+t*(b[0]-c[0]))*180/Math.PI};
  }
  return {x:a[0]+(b[0]-a[0])*t,y:a[1]+(b[1]-a[1])*t,angle:Math.atan2(b[1]-a[1],b[0]-a[0])*180/Math.PI};
}
const number = (value:number) => value.toLocaleString('en-US',{maximumFractionDigits:1});
function OrbitalTether({site,cx,cy,radius,seconds,phase,commissioned=true,loadImage=true}:{site:SiteId;cx:number;cy:number;radius:number;seconds:number;phase:number;commissioned?:boolean;loadImage?:boolean}) {
  return <g transform={`translate(${cx} ${cy})`} className="map-tether" data-site={site} aria-label={site==='phobos'?(commissioned?'Phobos and its anchored tethers orbit Mars':'Phobos orbits Mars'):SITE[site].facility+' in free orbit'}>
    <circle r={radius} className="map-tether-track"/>
    <g transform={`rotate(${phase})`}><g className="map-orbital-motion" style={{animationDuration:seconds+'s'}}>
      <g transform={`translate(0 ${-radius})`}>
        {site==='phobos'?<>
          {commissioned&&<path d="M0 -31V29" stroke={SITE.phobos.color} strokeWidth="2"/>}
          <PlanetDisc body="phobos" cx={0} cy={0} r={13} loadImage={loadImage}/>
          <circle r="3" fill="#ffe0b7"/>
          {commissioned&&<><circle cy="-31" r="2.5" fill="#f1c08e"/><circle cy="29" r="2.5" fill="#f1c08e"/></>}
        </>:<g className="map-rotor-motion">
          <path d="M-22 0H22" stroke={SITE[site].color} strokeWidth="2"/>
          <circle r="3.5" fill={SITE[site].color}/>
          <circle cx="-22" r="2.5" fill="#f4d6ae"/><circle cx="22" r="2.5" fill="#f4d6ae"/>
        </g>}
      </g>
    </g></g>
  </g>;
}
export default function NetworkMap({world,selected,onSelect,tracked,onTrack,onChooseFlight,onWatch,playing,daysPerSecond=1,events=noEvents,clockDisabled=false,onToggleCampaign,onWatchPickup,pickupDisabled,route,resumeName,onResume}:{world:Campaign|null;selected:SiteId;onSelect:(id:SiteId)=>void;tracked:TrafficId|null;onTrack?:(id:TrafficId|null)=>void;onChooseFlight?:(id:TrafficId|null)=>void;onWatch?:(origin:'earth'|'moon')=>void;playing:boolean;daysPerSecond?:number;events?:readonly OrbitalEvent[];clockDisabled?:boolean;onToggleCampaign?:()=>void;onWatchPickup?:(target:OrbitalEvent)=>Promise<OrbitalEvent|null>;pickupDisabled?:boolean;resumeName?:string;onResume?:()=>void;route?:{from:SiteId;to:SiteId}}) {
  const visual=useRef<HTMLDivElement>(null),[previewVisible,setPreviewVisible]=useState(false);
  const [view,setView]=useState<View>('map'),[viewReady,setViewReady]=useState(false);
  const [cameraSite,setCameraSite]=useState<SiteId>('earth');
  const [arrivalShot,setArrivalShot]=useState<ArrivalShot>();
  const [chase,setChase]=useState<{flight:TrafficItem;expanded:boolean}>(),[exampleFlight,setExampleFlight]=useState<{expanded:boolean}|null>(null);
  useEffect(()=>{
    const params=new URLSearchParams(location.search);
    const requested=params.get('view'),site=params.get('site') as SiteId;
    let stored:string|null=null;
    try{stored=sessionStorage.getItem('expeditions-map-view');}catch{}
    setView(isView(requested)?requested:isView(stored)?stored:'map');
    if(SITES.includes(site))setCameraSite(site);
    setViewReady(true);
  },[]);
  const changeView=(next:View,site:SiteId=cameraSite,arrival?:ArrivalShot)=>{
    setExampleFlight(null);setChase(undefined);setArrivalShot(arrival);setView(next);setCameraSite(site);
    try{sessionStorage.setItem('expeditions-map-view',next);}catch{}
    const url=new URL(location.href);
    url.searchParams.set('view',next);
    if(next==='orbital')url.searchParams.set('site',site);else url.searchParams.delete('site');
    history.replaceState(history.state,'',url);
  };
  // The tabs can be visible while the lazy canvas below them is entirely
  // offscreen. Reveal the chosen view on explicit input only. Observers
  // still suspend rendering when the visitor scrolls away.
  function openCamera(button:HTMLButtonElement){
    changeView('orbital');
    if(button.getBoundingClientRect().bottom>window.innerHeight-300){
      button.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
    }
  }
  // Have the receiving camera ready before the target drops out of transit.
  useEffect(()=>{
    if(view==='3d'&&tracked?.startsWith('cargo-'))void loadOrbitalView().catch(()=>{});
  },[view,tracked]);
  function receiveTrackedFlight(event:OrbitalEvent,expanded:boolean,replay=false){
    if(!world||event.flight.id!==tracked)return;
    const shot={event,worldId:world.id,expanded,replay};
    startTransition(()=>changeView('orbital',event.site,shot));
  }
  const activeShot=arrivalShot&&arrivalShot.worldId===world?.id&&arrivalShot.event.flight.id===tracked?arrivalShot:undefined;
  const lastSite=useRef(selected),lastTracked=useRef(tracked);
  useEffect(()=>{
    if(view==='orbital'){
      if(tracked&&tracked!==lastTracked.current)changeView('3d');
      else if(selected!==lastSite.current&&selected!==cameraSite)changeView('orbital',selected);
    }
    lastSite.current=selected;lastTracked.current=tracked;
  },[selected,tracked,view,cameraSite]);
  const loadImages=!!world||previewVisible;
  useEffect(()=>{
    // SVG images do not support native lazy loading. Keep the welcome map's
    // geometry in the initial HTML, but fetch surfaces only when it is visible.
    if(loadImages||!visual.current)return;
    if(typeof IntersectionObserver==='undefined'){setPreviewVisible(true);return;}
    const observer=new IntersectionObserver(entries=>{
      if(entries.some(entry=>entry.isIntersecting)){setPreviewVisible(true);observer.disconnect();}
    });
    observer.observe(visual.current);
    return()=>observer.disconnect();
  },[loadImages,view]);
  const swarmMass=world?.solar.deployedT||0,swarmCount=Math.min(80,Math.ceil(swarmMass/10));
  const shells=[0,1,...(swarmMass>=2000?[2]:[]),...(swarmMass>=10000?[3]:[]),...(swarmMass>=50000?[4]:[])];
  const visibleSites=SITES.filter(id=>id!=='ceres'||world?.solar.powerLink);
  const traffic=useMemo(()=>world?trafficItems(world):[],[world]),followed=traffic.find(f=>f.id===tracked),power=world?swarmPower(world):null;
  const cameraSites=world?visibleSites:[...SITES];
  const chooseFlight=onChooseFlight??onTrack;
  function followPayload(id:TrafficId,expanded=false){
    const flight=traffic.find(f=>f.id===id);
    if(!flight)return;
    chooseFlight?.(id);changeView('3d');setChase({flight,expanded});
  }
  const destination=followed&&(followed.to==='swarm'?SWARM:POINTS[followed.to]);
  const trafficLayer=useMapTrafficPlayback(view==='map',{
    id:world?.id??null,day:world?.day??0,playing,rate:daysPerSecond,traffic
  },flightPosition);
  const complete=tracked!==null&&!followed;
  const trackedArrival=complete?events.find(e=>e.phase==='arrival'&&e.flight.id===tracked):undefined;
  const detail=followed?`${followed.label} · ${followed.mass} t ${followed.cargo.toLowerCase()}${followed.customer?' · customer freight':''} · Day ${number(followed.arrival)}`:trackedArrival?`${trackedArrival.flight.label} · ${number(trackedArrival.flight.mass)} t ${trackedArrival.flight.cargo.toLowerCase()} delivered to ${trackedArrival.flight.toName} · Day ${number(trackedArrival.day)}`:complete?(tracked.startsWith('mirror-')?'Mirrors are now part of the solar swarm.':'Cargo has reached its destination.'):route?'Planned corridor · prepare a shipment below':'Select an outpost to explore';
  return <div id={!world?'network':undefined} className={'network-map'+(playing?' running':'')+(followed?' following':'')}>
    <div className="map-heading"><div><p className="campaign-eyebrow">TRANSPORT NETWORK</p><h2>{world?.belt.unlocked?'Inner system & belt':'The inner system'}</h2></div><div className="map-readouts">{world?.solar.unlocked&&power&&<a className="map-power-readout" href="#swarm-power" aria-label={world.solar.powerLink?`${number(power.returnedGW)} GW returned to Mercury, ${number(power.multiplier)} times production capacity. View power loop.`:'Connect swarm power to Mercury'}><span>POWER TO MERCURY</span><strong data-testid="map-power">{number(power.returnedGW)} <small>GW</small></strong><span>{world.solar.powerLink?number(power.multiplier)+'× capacity':'Connect power'} <b>↗</b></span></a>}<span className="map-live"><i/>{exampleFlight?'EXAMPLE FLIGHT':!world&&view==='orbital'?'EXAMPLE PASS':playing?'LIVE':'STANDBY'}</span></div></div>
    <div className="map-view-switch" role="group" aria-label="Network display">
      <button disabled={!viewReady} aria-pressed={!exampleFlight&&view==='map'} onClick={()=>changeView('map')}>Route map</button>
      <button disabled={!viewReady} aria-pressed={!exampleFlight&&view==='3d'} onClick={()=>changeView('3d')}>3D system</button>
      <button disabled={!viewReady} aria-pressed={!exampleFlight&&view==='orbital'} onClick={e=>openCamera(e.currentTarget)}>Orbital camera</button>
    </div>
    {world&&onWatch&&<div className="map-actions"><a className="map-capture-link" href="/lab/campaign/capture/">Fly Capture station ↗</a><button type="button" onClick={()=>onWatch('earth')} aria-haspopup="dialog"><span aria-hidden="true">▶</span> Explore Earth launch</button><button type="button" onClick={()=>onWatch('moon')} aria-haspopup="dialog"><span aria-hidden="true">▶</span> Explore Moon launch</button></div>}
    {!world&&!exampleFlight&&view==='map'&&<div className="map-actions example-route"><button type="button" onClick={()=>setExampleFlight({expanded:false})}>Follow example payload</button><small>Earth → Phobos · 3 t equipment</small></div>}
    {!world&&exampleFlight?<Suspense fallback={<p className="system-loading" role="status">Opening payload camera…</p>}>
      <ExampleShipment startExpanded={exampleFlight.expanded} onExit={()=>setExampleFlight(null)} onSite={site=>changeView('orbital',site)}/>
    </Suspense>:view==='orbital'?<Suspense fallback={<p className="system-loading" role="status">Opening orbital camera…</p>}>
      <OrbitalView key={world?.id??'preview'} world={world} site={cameraSites.includes(cameraSite)?cameraSite:'earth'} sites={cameraSites} onFollowPayload={followPayload} onFollowExample={expanded=>setExampleFlight({expanded})} resumeName={resumeName} onResume={onResume} playing={playing} rate={daysPerSecond} events={events} traffic={traffic} trackedArrival={activeShot?.event} replayTrackedArrival={activeShot?.replay} startExpanded={activeShot?.expanded} onWatchPickup={onWatchPickup} pickupDisabled={pickupDisabled} clockDisabled={clockDisabled} onToggleCampaign={onToggleCampaign}
        onSite={site=>{changeView('orbital',site);onSelect(site);}} onSystem={()=>changeView('3d')}/>
    </Suspense>:view==='3d'?<Suspense fallback={<p className="system-loading" role="status">Opening 3D system…</p>}><SystemView key={world?.id??'preview'} world={world} selected={selected} onSelect={onSelect} traffic={traffic} tracked={tracked} arrival={trackedArrival} onArrival={receiveTrackedFlight} onTrack={chooseFlight} startExpanded={chase?.expanded} initialFlight={chase?.flight} onFollowExample={expanded=>setExampleFlight({expanded})} onToggleCampaign={onToggleCampaign} clockDisabled={clockDisabled} route={route} playing={playing} daysPerSecond={daysPerSecond} onOrbital={site=>changeView('orbital',site)} onChart={()=>changeView('map')}/></Suspense>:<div ref={visual} className="map-visual">
    <svg key={world?.id??'preview'} viewBox="0 0 1000 550" role="group" aria-label="Transport network connecting Earth, the Moon and Phobos, with Mercury available through the solar swarm expedition and Ceres through Phobos. Orbital motion is illustrative and follows Play and Pause.">
      <defs>
        <radialGradient id="map-sun" cx="40%" cy="35%"><stop stopColor="#fff6d8"/><stop offset=".6" stopColor="#efc38e"/><stop offset="1" stopColor="#c77b47"/></radialGradient>
        <radialGradient id="sun-halo"><stop stopColor="#e7ab64" stopOpacity=".2"/><stop offset=".35" stopColor="#c88343" stopOpacity=".08"/><stop offset="1" stopColor="#c88343" stopOpacity="0"/></radialGradient>
        <radialGradient id="earth-halo"><stop offset=".55" stopColor="#83c4d9" stopOpacity=".14"/><stop offset="1" stopColor="#83c4d9" stopOpacity="0"/></radialGradient>
      </defs>
      <g aria-hidden="true">{Array.from({length:80},(_,i)=><circle key={i} cx={(i*137.508)%1000} cy={(i*i*31.7+23)%550} r={i%7===0?1.1:.6} fill="#bfd0d8" opacity={i%3===0?.45:.2}/>)}</g>
      <circle cx="95" cy="215" r="200" fill="url(#sun-halo)"/>
      <circle cx="460" cy="290" r="100" fill="url(#earth-halo)"/>
      <path d="M-180 495C-110-120 905-155 1140 362 M-160 590C-130-280 1190-235 1230 480" className="map-orbit"/>
      <ellipse cx="460" cy="290" rx="212" ry="155" transform="rotate(-27 460 290)" className="map-orbit"/>
      <ellipse cx="95" cy="215" rx="140" ry="217" transform="rotate(-24 95 215)" className="map-orbit"/>
      {ROUTES.filter(r=>(r.b!=='mercury'||world?.solar.unlocked)&&(r.b!=='ceres'||world?.belt.unlocked)).map(r=><line key={r.id} x1={POINTS[r.a][0]} y1={POINTS[r.a][1]} x2={POINTS[r.b][0]} y2={POINTS[r.b][1]} className={route&&((route.from===r.a&&route.to===r.b)||(route.from===r.b&&route.to===r.a))?'map-route route-planned':'map-route'}/>)}
      {followed&&destination&&(followed.to==='swarm'?<path d={mirrorPath(mirrorLane(followed.id))} className="map-tracked-route mirrors"/>:<line x1={POINTS[followed.from][0]} y1={POINTS[followed.from][1]} x2={destination[0]} y2={destination[1]} className={'map-tracked-route '+followed.kind}/>)}
      <g className="map-swarm" aria-label="Solar swarm, schematic mirror batches" transform="translate(95 215)">
        {shells.map(ring=><g key={ring} data-shell={ring} transform="scale(.75 1)">
          {swarmCount>0&&<circle r={78+ring*22} className="map-swarm-track"/>}
          <g className="map-swarm-motion" style={{animationDuration:(34+ring*14)+'s'}}>
            {Array.from({length:ring<2?Math.ceil((swarmCount-ring)/2):Math.min(24,Math.ceil(12*swarmMass/[1,1,2000,10000,50000][ring]))},(_,i)=>{const angle=i*2.399963+ring,r=78+ring*22,x=Math.cos(angle)*r,y=Math.sin(angle)*r;return <rect key={i} x={x-3} y={y-1.5} width="6" height="3" fill="#efc995" transform={`rotate(${angle*180/Math.PI} ${x} ${y})`}/>;})}
          </g>
        </g>)}
      </g>
      {world?.solar.launchArray&&<g className="map-mirror-lanes" aria-label="Mirror deployments from Mercury to the swarm"><path d={mirrorPath(0)}/><text x="24" y="415">MIRRORS ↗</text></g>}
      {world?.solar.powerLink&&<g className="map-power-link" aria-label="Power returned to Mercury, schematic energy flow"><path className="map-power-conduit" d="M111 274Q119 342 174 391"/><path className="map-power-flow" d="M111 274Q119 342 174 391"/><text x="101" y="335">POWER RETURN</text></g>}
      <circle cx="95" cy="215" r="35" fill="url(#map-sun)"/><text x="95" y="271" textAnchor="middle" className="map-body-label">SOL</text>
      <g opacity={world?.solar.unlocked?1:.5}><PlanetDisc body="mercury" cx={180} cy={420} r={25} loadImage={loadImages}/></g>
      <PlanetDisc body="earth" cx={460} cy={290} r={56} loadImage={loadImages}/>
      <PlanetDisc body="moon" cx={595} cy={130} r={24} loadImage={loadImages}/>
      {world?.solar.powerLink&&<g opacity={world.belt.unlocked?1:.5}><PlanetDisc body="ceres" cx={840} cy={110} r={25} loadImage={loadImages}/></g>}
      <PlanetDisc body="mars" cx={855} cy={403} r={50} loadImage={loadImages}/><text x="913" y="438" className="map-body-label">MARS</text>
      {(!world||world.ports.earth.level>0)&&<OrbitalTether site="earth" cx={460} cy={290} radius={86} seconds={30} phase={-30}/>}
      {!!world?.ports.moon.level&&<OrbitalTether site="moon" cx={595} cy={130} radius={50} seconds={38} phase={-24}/>}
      <OrbitalTether site="phobos" cx={855} cy={403} radius={88} seconds={42} phase={-10} commissioned={!!world?.ports.phobos.level} loadImage={loadImages}/>
      {!!world?.ports.mercury.level&&<OrbitalTether site="mercury" cx={180} cy={420} radius={54} seconds={26} phase={-30}/>}
      {!!world?.ports.ceres.level&&<OrbitalTether site="ceres" cx={840} cy={110} radius={50} seconds={50} phase={24}/>}
      {world&&([{id:'launch',name:'Mirror array',level:world.development.launchLevel,x:219,y:453},{id:'water',name:'Water works',level:world.development.waterLevel,x:885,y:119},{id:'fuel',name:'Fuel works',level:world.development.fuelLevel,x:915,y:353}]).filter(item=>item.level>0).map(item=><g key={item.id} className="map-infrastructure" transform={`translate(${item.x} ${item.y})`} role="img" aria-label={item.name+' at '+2**item.level+' times base capacity'}><path d="M-3 12H35"/>{Array.from({length:item.level},(_,i)=><rect key={i} x={i*11} y={8-i*3} width="7" height={4+i*3} rx="1"/>)}<text y="25">{2**item.level}× {item.name.toUpperCase()}</text></g>)}
      {visibleSites.map(id=><g key={id} role="button" tabIndex={0} aria-label={'Locate '+SITE[id].name} aria-pressed={selected===id} onClick={()=>onSelect(id)} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();onSelect(id);}}}><rect x={POINTS[id][0]-75} y={POINTS[id][1]-75} width="150" height={id==='phobos'?260:150} fill="transparent"/><circle cx={id==='phobos'?855:POINTS[id][0]} cy={id==='phobos'?403:POINTS[id][1]} r={id==='phobos'?112:id==='earth'?69:36} className={selected===id?'map-selected':'map-ring'} stroke={SITE[id].color}/><text x={POINTS[id][0]} y={id==='moon'||id==='ceres'?30:id==='mercury'?516:POINTS[id][1]+(id==='earth'?114:-68)} textAnchor="middle" className="map-label">{SITE[id].name.toUpperCase()}</text><text x={POINTS[id][0]} y={id==='moon'||id==='ceres'?47:id==='mercury'?535:POINTS[id][1]+(id==='earth'?134:-49)} textAnchor="middle" className="map-site-state">{id==='ceres'&&!world?.belt.unlocked?'CHAPTER 05':id==='mercury'&&!world?.solar.unlocked?'CHAPTER 03':world?.ports[id].level?'TIER '+world.ports[id].level+' / '+SITE[id].facility.toUpperCase():'AWAITING CONSTRUCTION'}</text></g>)}
    </svg>
    <svg ref={trafficLayer} key={'traffic-'+(world?.id??'preview')} className="map-traffic-layer" viewBox="0 0 1000 550" aria-hidden="true">
      {world&&[...traffic.filter(f=>f.id!==tracked),...(followed?[followed]:[])].map(f=><g key={f.id} className={'map-flight '+f.kind+(tracked===f.id?' tracked':'')} data-traffic-id={f.id}>
        {tracked===f.id&&<circle r="14" className="map-flight-halo"/>}<path d={f.kind==='mirrors'?(f.id===tracked?'M0-5L7 0 0 5-7 0Z':'M0-2L2.8 0 0 2-2.8 0Z'):f.kind==='water'?'M8 0Q0-8-5-4Q-11 0-5 4Q0 8 8 0Z':f.kind==='equipment'?'M7 0L-1-5-6-3-6 3-1 5Z':'M8 0L-6-5-3 0-6 5Z'}/><title>{f.label+': '+f.mass+' t '+f.cargo.toLowerCase()+' to '+f.toName}</title>
      </g>)}
    </svg>
    </div>}
    {!exampleFlight&&(view!=='orbital'||world)&&<div className={'map-inspector'+(tracked?' tracking':'')} id="flight-inspector" data-display={world?view:undefined} role="region" aria-label={tracked?'Tracked flight':'Planned route'} tabIndex={-1}>
      <div className="map-inspector-detail"><b>{followed?<>{followed.fromName} <span>→</span> {followed.toName}</>:complete?(tracked.startsWith('mirror-')?'Deployment complete':'Delivery complete'):route?<>{SITE[route.from].name} <span>→</span> {SITE[route.to].name}</>:'Your transport network'}</b><p title={detail}>{detail}</p></div>
      {followed&&world&&<div className="map-eta"><strong>{number(followed.arrival-world.day)}<small> d</small></strong><span>TO ARRIVAL</span></div>}
      <div className="map-inspector-actions">
        {view==='map'&&traffic.length>0&&<button className="map-chase" type="button" onClick={()=>followPayload((followed??traffic[0]).id)}>Follow {(followed??traffic[0]).label}</button>}
        {trackedArrival&&view!=='orbital'&&<button type="button" onClick={()=>receiveTrackedFlight(trackedArrival,false,true)}>Replay arrival</button>}
      </div>
      {tracked&&<button className="map-stop-tracking" aria-label="Stop tracking" title="Stop tracking" onClick={()=>onTrack?.(null)}>×</button>}
    </div>}
    {!exampleFlight&&view!=='orbital'&&<div className="map-key"  aria-label="Map legend"><span><i className="cargo-swatch materials"/>Materials</span><span><i className="cargo-swatch equipment"/>Equipment</span><span><i className="cargo-swatch mirrors"/>Mirrors</span>{world?.belt.unlocked&&<span><i className="cargo-swatch water"/>Water</span>}<span>Illustrative · not to scale</span></div>}
  </div>;
}

export function FacilityDrawing({site}:{site:SiteId}) {
  return <svg className="facility-drawing" viewBox="0 0 330 138" role="img" aria-label={site==='phobos'?'Phobos at the central anchor, one tether toward Mars and one extending away.':site==='moon'?'A rotating lunavator in free orbit above the Moon; no surface anchor.':'A rotating tether in free orbit above '+SITE[site].name+'; no surface anchor.'}>
    <path d="M-25 151Q155 56 355 151" fill={site==='moon'?'#23282a':'#1d2a2f'} stroke="#506067"/>
    {site==='phobos'?<><path d="M170 8L170 116" stroke="#efa477" strokeWidth="2"/><path d="M161 50l14-3 8 12-12 12-16-9z" fill="#b19f8e"/><text x="192" y="62">PHOBOS / ANCHOR</text><text x="190" y="19">OUTWARD</text><text x="189" y="110">TOWARD MARS</text></>:<><path d="M126 99L201 24" stroke={SITE[site].color} strokeWidth="2"/><circle cx="163.5" cy="61.5" r="5" fill={SITE[site].color}/><circle cx="126" cy="99" r="3" fill="#efa477"/><path d="M135 40A34 34 0 0 1 190 37" fill="none" stroke="#60737a" strokeDasharray="3 4"/><path d="M187 31l4 8-9-1" fill="none" stroke="#60737a"/><text x="219" y="66">FREE ORBIT</text></>}
    <text x="12" y="128">{site==='phobos'?'MARS':site.toUpperCase()}</text>
  </svg>;
}
