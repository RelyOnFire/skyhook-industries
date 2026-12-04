import {useEffect,useLayoutEffect,useRef,useState,type PointerEvent} from 'react';
import {SITE,SITES,siteLocked,swarmPower,tetherCapacity,type Campaign,type SiteId} from '../model.js';
import type {OrbitalEvent} from '../orbital-events.js';
import type {TrafficId,TrafficItem} from '../traffic.js';
import {progress} from './geometry.js';
import {createSystemCamera,home,type Scene,type Target} from './render.js';
import './system-view.css';

const number=(n:number)=>n.toLocaleString('en-US',{maximumFractionDigits:1});
type Props={world:Campaign|null;selected:SiteId;onSelect:(site:SiteId)=>void;traffic:TrafficItem[];tracked:TrafficId|null;
  arrival?:OrbitalEvent;onArrival:(event:OrbitalEvent,expanded:boolean)=>void;onTrack?:(id:TrafficId|null)=>void;route?:Scene['route'];onChart:()=>void;playing:boolean;daysPerSecond:number;onOrbital:(site:SiteId)=>void};
export default function SystemView({world,selected,onSelect,traffic,tracked,arrival,onArrival,onTrack,route,onChart,playing,daysPerSecond,onOrbital}:Props){
  const [target,setTarget]=useState<Target>(tracked?'flight':'system'),[camera,setCamera]=useState({...home});
  const [expanded,setExpanded]=useState(false),[failed,setFailed]=useState(false);
  const canvas=useRef<HTMLCanvasElement>(null),dialog=useRef<HTMLDialogElement>(null),expandButton=useRef<HTMLButtonElement>(null);
  const previousSite=useRef(selected);
  const painter=useRef<ReturnType<typeof createSystemCamera>|null>(null);
  const drag=useRef<{x:number;y:number;yaw:number;pitch:number;moved:boolean}|null>(null);
  const item=traffic.find(f=>f.id===tracked),lastWatched=useRef<TrafficItem|undefined>(undefined);
  // Keep the last flight framing while the destination camera loads. A reopened
  // system view has no watched flight, so it cannot retrigger an old arrival.
  const arriving=target==='flight'&&!item&&arrival&&lastWatched.current?.id===arrival.flight.id?arrival:undefined;
  const cameraFlight=item??arriving?.flight;
  const effective=target==='flight'&&!cameraFlight?'system':target;
  useLayoutEffect(()=>{
    if(target!=='flight'||!tracked){lastWatched.current=undefined;return;}
    if(item){lastWatched.current=item;return;}
    if(arriving){onArrival(arriving,expanded);return;}
    const batch=lastWatched.current;
    if(batch?.id===tracked&&batch.to==='swarm'&&world&&world.day>=batch.arrival){
      setTarget('swarm');setCamera({...home});
    }
  },[target,tracked,item,arriving,world,expanded,onArrival]);
  const swarm=effective==='swarm';
  const site=effective==='system'||effective==='flight'||swarm?null:effective;
  const visible=SITES.filter(id=>id!=='ceres'||world?.solar.powerLink);
  const scene=useRef<Scene>({world,target:effective,traffic,tracked:cameraFlight,route,camera,playing,daysPerSecond});
  scene.current={world,target:effective,traffic,tracked:cameraFlight,route,camera,playing,daysPerSecond};
  // Tracking from the traffic board enters the same camera as selecting that manifest here.
  useEffect(()=>{if(tracked){setTarget('flight');setCamera({...home});}},[tracked]);
  useEffect(()=>{
    if(previousSite.current!==selected){previousSite.current=selected;setTarget(selected);setCamera({...home});}
  },[selected]);
  useEffect(()=>{
    if(!canvas.current)return;
    drag.current=null;
    try{painter.current=createSystemCamera(canvas.current,()=>scene.current);setFailed(false);}catch{setFailed(true);}
    return()=>{painter.current?.dispose();painter.current=null;};
  },[expanded]);
  useEffect(()=>{painter.current?.invalidate();},[world,effective,tracked,route?.from,route?.to,camera,playing,daysPerSecond]);
  useEffect(()=>{
    if(expanded&&!dialog.current?.open)dialog.current?.showModal();
  },[expanded]);
  function change(next:string){
    if(next.startsWith('cargo-')||next.startsWith('mirror-')){onTrack?.(next as TrafficId);setTarget('flight');}
    else{const target=next as Target;setTarget(target);if(visible.includes(target as SiteId))onSelect(target as SiteId);}
    setCamera({...home});
  }
  const zoom=(factor:number)=>setCamera(c=>({...c,zoom:Math.min(2.15,Math.max(.7,c.zoom*factor))}));
  const rotate=(dx:number,dy:number)=>setCamera(c=>({...c,yaw:c.yaw+dx,pitch:Math.min(1.32,Math.max(-.42,c.pitch+dy))}));
  function press(e:PointerEvent<HTMLCanvasElement>){
    if(!e.isPrimary||e.button!==0)return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current={x:e.clientX,y:e.clientY,yaw:camera.yaw,pitch:camera.pitch,moved:false};
  }
  function move(e:PointerEvent<HTMLCanvasElement>){
    const d=drag.current;if(!d||!e.currentTarget.hasPointerCapture(e.pointerId))return;
    const dx=e.clientX-d.x,dy=e.clientY-d.y;
    if(Math.hypot(dx,dy)>4)d.moved=true;
    if(d.moved)setCamera(c=>({...c,yaw:d.yaw-dx*.008,pitch:Math.max(-.42,Math.min(1.32,d.pitch+dy*.006))}));
  }
  function release(e:PointerEvent<HTMLCanvasElement>){
    const d=drag.current;drag.current=null;if(!d||d.moved)return;
    const r=e.currentTarget.getBoundingClientRect(),hit=painter.current?.pick(e.clientX-r.left,e.clientY-r.top);
    if(hit)change(hit);
  }
  const current=effective==='flight'&&cameraFlight?cameraFlight:null,port=site&&world?world.ports[site]:null;
  const day=world?.day??0,flightCount=traffic.length;
  const incoming=site?traffic.filter(f=>f.to===site):[];
  const deployed=world?.solar.deployedT??0;
  const title=current?current.label:swarm?'Solar swarm':site?SITE[site].name:'Solar system';
  const caption=current?current.fromName+' → '+current.toName:swarm?'Mercury mirror deployments':site?(port?.level?SITE[site].facility:world&&siteLocked(world,site)?'Expedition locked':world?'Awaiting construction':SITE[site].facility):'Transport network';
  const metric=(label:string,value:string)=><div><dt>{label}</dt><dd>{value}</dd></div>;
  const panel=<div className="system-view">
    <div className="system-toolbar">
      <label>Camera target<select aria-label="3D camera target" value={current?.id??effective} onChange={e=>change(e.target.value)}>
        <option value="system">Solar system</option>
        {world?.solar.unlocked&&<option value="swarm">Solar swarm</option>}
        <optgroup label="Outposts">{visible.map(id=><option key={id} value={id}>{SITE[id].name}</option>)}</optgroup>
        {arriving&&<option value={arriving.flight.id}>{arriving.flight.label} · Arrival at {arriving.flight.toName}</option>}
        {traffic.length>0&&<optgroup label="Flights in transit">{traffic.map(f=><option key={f.id} value={f.id}>{f.label} · {f.fromName} → {f.toName}</option>)}</optgroup>}
      </select></label>
      <div className="system-tools"><button type="button" className="onboard-shortcut" onClick={()=>onOrbital(site??current?.from??'earth')}>Onboard view</button><button type="button" aria-label="Zoom out" title="Zoom out" disabled={camera.zoom<=.7} onClick={()=>zoom(1/1.25)}>−</button><button type="button" aria-label="Zoom in" title="Zoom in" disabled={camera.zoom>=2.15} onClick={()=>zoom(1.25)}>+</button><button type="button" onClick={()=>setCamera({...home})}>Reset angle</button>
      <button ref={expanded?undefined:expandButton} type="button" onClick={()=>expanded?dialog.current?.close():setExpanded(true)}>{expanded?'Close expanded view':'Expand'}</button></div>
    </div>
    <div className="system-frame">
      <canvas ref={canvas} tabIndex={0} role="img" aria-label={title+' in 3D. Drag or use arrow keys to orbit. Use the camera target menu to inspect outposts and flights.'}
        onPointerDown={press} onPointerMove={move} onPointerUp={release} onPointerCancel={()=>{drag.current=null;}} onLostPointerCapture={()=>{drag.current=null;}}
        onKeyDown={e=>{if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();rotate(e.key==='ArrowLeft'?-.18:.18,0);}
          if(e.key==='ArrowUp'||e.key==='ArrowDown'){e.preventDefault();rotate(0,e.key==='ArrowUp'?.12:-.12);}
          if(e.key==='+'||e.key==='='){e.preventDefault();zoom(1.25);}if(e.key==='-'){e.preventDefault();zoom(.8);}}}/>
      <div className="system-film-title"><span>{caption}</span><strong>{title}</strong></div>
      <span className="system-frame-day">{world?'Day '+number(day):'Network preview'}</span>
      <span className="system-gesture">{current&&current.to!=='swarm'&&progress(current,day)>.82?'On arrival · '+current.toName+' receiving camera':'Drag to orbit'}</span>
      {failed&&<div className="system-error">The 3D camera is unavailable. <button onClick={onChart}>Open route map</button></div>}
    </div>
    <dl className="system-instruments">
      {current?<>{metric('Manifest',number(current.mass)+' t · '+current.cargo)}{metric('Journey',Math.floor(progress(current,day)*100)+'%')}{metric('Arrival','Day '+number(current.arrival))}</>
      :swarm&&world?<>{metric('Mirrors deployed',number(deployed)+' t')}{metric('Collector area',number(swarmPower(world).areaKm2)+' km²')}{metric('Power to Mercury',number(swarmPower(world).returnedGW)+' GW')}</>
      :site&&world&&port?<>{metric('Tether capacity',port.level?number(tetherCapacity(world,site))+' t':'Uncommissioned')}{metric('Depot',number(port.materialsT)+' t material')}{metric('Next inbound',incoming.length?number(incoming[0].arrival-day)+' d':'None')}</>
      :world?<>{metric('In transit',flightCount+' flight'+(flightCount===1?'':'s'))}{metric('Online outposts',String(SITES.filter(id=>world.ports[id].level>0).length))}{metric(world.solar.powerLink?'Returned power':'Deployed mirrors',world.solar.powerLink?number(swarmPower(world).returnedGW)+' GW':number(deployed)+' t')}</>
      :<div className="system-preview-note"><dd>{site?SITE[site].description:'Select an outpost to inspect it. Start or continue a network to follow your own shipments.'}</dd></div>}
    </dl>
    <p className="system-scale">Illustrative distances, body sizes and corridors. Flight progress follows the campaign timetable.</p>
  </div>;
  return <>{!expanded&&panel}<dialog className="system-dialog" ref={dialog} aria-label="Expanded 3D system" onClose={()=>{setExpanded(false);requestAnimationFrame(()=>expandButton.current?.focus({preventScroll:true}));}}>{expanded&&panel}</dialog></>;
}
