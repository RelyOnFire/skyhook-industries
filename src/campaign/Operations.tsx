import {milestoneGuide} from './milestone-guide.js';
import { useEffect, useRef, useState } from 'react';
import { tetherCapacity, BELT, beltObjectives, beltProduction, developmentObjectives, developmentProjects, build, buildCost, CARGO, INDUSTRY, industryStatus, installIndustry, contractRemaining, isCustomerFreight, serviceFlightPlan, LIMITS, mercuryProduction, networkObjectives, objectives, powerObjectives, removeService, resupply, SITE, SITES, siteLocked, solarObjectives, swarmPower, toggleService, type Campaign, type CargoKind, type SiteId } from './model.js';
import { FacilityDrawing } from './NetworkMap.js';
import { useOngoingForecast } from './use-ongoing-forecast.js';
import { trafficItems, type TrafficId, type TrafficItem } from './traffic.js';
import NetworkOutlook from './NetworkOutlook.js';
import Contracts from './Contracts.js';
import ServiceEditor from './ServiceEditor.js';
import { suggestSupply } from './supply.js';

export const n = (v:number,digits=1) => v.toLocaleString('en-US',{maximumFractionDigits:digits});
export const date = (v:number) => 'Day '+n(v);
export type Act = (fn:(w:Campaign)=>Campaign)=>void;
export type Prepare = (from:SiteId,to:SiteId,kind:CargoKind,cargoT?:number)=>void;
export function projectSupplyNeed(world:Campaign,project:ReturnType<typeof developmentProjects>[number]) {
  const port=world.ports[project.site],inbound=world.flights.filter(flight=>flight.to===project.site&&!isCustomerFreight(world,flight));
  const inboundMaterial=inbound.filter(flight=>flight.kind==='materials').reduce((sum,flight)=>sum+flight.cargoT,0);
  const inboundEquipment=inbound.filter(flight=>flight.kind==='equipment').reduce((sum,flight)=>sum+flight.cargoT,0);
  return {
    inboundMaterial,inboundEquipment,
    materialShort:Math.max(0,Math.ceil(project.materialsT-port.materialsT-inboundMaterial-1e-8)),
    equipmentShort:Math.max(0,Math.ceil(project.equipmentT-port.equipmentT-inboundEquipment-1e-8)),
  };
}

function Stock({value,testId}:{value:number;testId?:string}) {
  const text=n(value);
  return <dd data-testid={testId} className={text.length>6?'stock-long':undefined}><span>{text}</span> <small>t</small></dd>;
}

export function Outposts({world,busy,selected,onSelect,act,prepare,onEarthDesign}:{world:Campaign;busy:boolean;selected:SiteId;onSelect:(site:SiteId)=>void;act:Act;prepare:Prepare;onEarthDesign:()=>void}) {
  const visibleSites=SITES.filter(s=>s!=='ceres'||world.solar.powerLink);
  return <section className="ops-outposts" id="outposts" aria-labelledby="outposts-heading">
    <header className="panel-title"><h2 id="outposts-heading">Outposts</h2><span>{visibleSites.filter(s=>world.ports[s].level).length} / {visibleSites.length} online</span></header>
    {visibleSites.map(id=>{
      const p=world.ports[id], locked=siteLocked(world,id), cost=buildCost(world,id);
      const incoming=world.flights.filter(f=>f.to===id&&!isCustomerFreight(world,f)).sort((a,b)=>a.arrival-b.arrival);
      const material=incoming.filter(f=>f.kind==='materials').reduce((a,f)=>a+f.cargoT,0),equipment=incoming.filter(f=>f.kind==='equipment').reduce((a,f)=>a+f.cargoT,0),water=incoming.filter(f=>f.kind==='water').reduce((a,f)=>a+f.cargoT,0);
      const hasWater=world.belt.unlocked&&(id==='ceres'||id==='phobos');
      const materialSupply=id==='earth'?null:suggestSupply(world,id,'materials');
      const equipmentSupply=id==='earth'?null:suggestSupply(world,id,'equipment');
      const status=industryStatus(world,id),waiting=status.startsWith('Waiting')||status.includes('exhausted')||status.includes('full');
      const production=mercuryProduction(world);
      const rate=id==='earth'?'+0.5 t equipment · +1 t fuel / day':id==='moon'?'+1 t material · −0.05 t equipment / day':id==='phobos'?'+1 Mars point · −0.5 t material · −0.02 t equipment / day':id==='ceres'?'+'+n(beltProduction(world).waterCapacity)+' t water · −'+n(beltProduction(world).waterCapacity*BELT.mineEquipmentPerT,2)+' t equipment / day':'Refinery '+n(production.mineCapacity)+' t/d · mirrors '+n(production.mirrorCapacity)+' t/d';
      const machine=id==='moon'?'lunavator':id==='phobos'?'anchor hub':'rotovator';
      return <article key={id} id={'outpost-'+id} className={'outpost'+(selected===id?' selected':'')+(locked?' locked':'')} aria-label={SITE[id].name+' outpost'}>
        <div className="outpost-title"><button className="outpost-select" aria-pressed={selected===id} onClick={()=>onSelect(id)}><i style={{background:SITE[id].color}}/>{SITE[id].name}<span className="sr-only"> {locked?'Chapter '+(id==='ceres'?'05':'03'):p.level?'Tier '+p.level:'Awaiting construction'}</span></button><span>{locked?'EXPEDITION':p.level?'T'+p.level+' · '+tetherCapacity(world,id)+' t':'UNBUILT'}</span>{!locked&&p.level>0&&p.level<3&&<button className="outpost-upgrade" disabled={busy||p.materialsT<cost} aria-label={'Upgrade '+machine+' · '+cost+' t'} title={'Upgrade '+machine+' · '+cost+' t material'} onClick={()=>act(w=>build(w,id))}>↑ {cost} t</button>}</div>
        {locked?<div className="outpost-locked">{id==='ceres'?<><p><b>{n(world.solar.deployedT)} / {n(BELT.minSwarmT)} t</b> deployed · tier-2 Phobos hub</p><a href="#belt-operations">Ceres expedition ↗</a></>:<><p><b>{n(world.marsOperations)} / 100</b> Mars points to unlock</p><a href="#solar-heading">Mercury expedition ↗</a></>}</div>:<>
          <dl className="outpost-stock"><div><dt>Material</dt><Stock value={p.materialsT} testId={id+'-materials'}/></div><div><dt>Equipment</dt><Stock value={p.equipmentT} testId={id+'-equipment'}/></div><div><dt>{hasWater?'Water':'Inbound'}</dt><Stock value={hasWater?p.waterT:material+equipment+water} testId={hasWater?id+'-water':undefined}/></div></dl>
          <div className="outpost-inbound"><span>Next arrival</span><b>{incoming.length?n(incoming[0].arrival-world.day)+' d':'—'}</b><small>{incoming.length?(water?n(material+equipment)+' t supplies · '+n(water)+' t water':n(material)+' t material · '+n(equipment)+' t equipment'):'No cargo in transit'}</small></div>
          {p.industry&&<p className={'outpost-industry'+(waiting?' needs-supply':'')}><span className="status-dot"/>{waiting?status:'Industry active'}</p>}
          {p.industry&&<p className="outpost-rate">{rate}{id==='mercury'&&<span>{world.solar.powerLink?'Local tooling replaces maintenance':'Up to '+n(production.equipmentDemand,2)+' t equipment / day'}</span>}</p>}
          <p className="outpost-rating">{!p.level?'Tether not commissioned':p.readyDay>world.day?'Tether ready in '+n(p.readyDay-world.day)+' days':'Tether ready for departure'}</p>
          <div className="outpost-supply"><span>{id==='earth'?'Ship':'Supply'}</span><button aria-label={(id==='earth'?'Ship Earth material to Moon':'Supply '+SITE[id].name+' with material')} title={materialSupply?`${materialSupply.cargoT} t from ${SITE[materialSupply.from].name}${materialSupply.reason?' · '+materialSupply.reason:''}`:undefined} onClick={()=>prepare(materialSupply?.from??'earth',id==='earth'?'moon':id,'materials',materialSupply?.cargoT)}>Material ↗</button><button aria-label={id==='earth'?'Ship Earth equipment to Moon':'Supply '+SITE[id].name+' with equipment'} title={equipmentSupply?`${equipmentSupply.cargoT} t from ${SITE[equipmentSupply.from].name}${equipmentSupply.reason?' · '+equipmentSupply.reason:''}`:undefined} onClick={()=>prepare(equipmentSupply?.from??'earth',id==='earth'?'moon':id,'equipment',equipmentSupply?.cargoT)}>Equipment ↗</button></div>
          {p.level===0&&<button className="outpost-build" disabled={busy||p.materialsT<cost} onClick={()=>act(w=>build(w,id))}>{p.level?'Upgrade':'Commission'} {machine} · {cost} t</button>}
          {p.level>0&&!p.industry&&<><button className="outpost-build" disabled={busy||p.materialsT<20||p.equipmentT<5} onClick={()=>act(w=>installIndustry(w,id))}>Install {INDUSTRY[id].name.toLowerCase()}</button><p className="tiny">20 t material + 5 t equipment</p></>}
          {id==='earth'&&<div className="earth-allocation"><button disabled={busy||world.day<world.nextSupplyDay} onClick={()=>act(resupply)}>{world.day<world.nextSupplyDay?'Next allocation: '+date(world.nextSupplyDay):'Request supply allocation'}</button><p>+60 t material +60 t fuel · every 30 days</p></div>}
      {id==='earth'&&<button className="earth-design-open" onClick={onEarthDesign}>{world.earthDesign?'Lab design · commissioned':'Earth design · Flight Studio'} ↗</button>}
      {(id==='moon'||id==='phobos')&&<a className="outpost-experiment" href={id==='moon'?'/lab/lunar/':'/lab/phobos/'} target="_blank" rel="noopener" aria-label={`Explore the ${id==='moon'?'lunar':'Phobos'} tether in Flight Studio (opens a new tab)`}>Explore this tether <span>↗</span><small>Flight Studio · separate {id==='moon'?'orbital':'anchored'} experiment</small></a>}
        </>}
      </article>;
    })}
    <details className="outpost-architecture"><summary>{SITE[selected].facility} · architecture</summary><p>{SITE[selected].description}</p><FacilityDrawing site={selected}/><a href={selected==='earth'?'/lab/':'/lab/campaign/method/#'+(selected==='moon'?'lunavator':selected)}>Model & research ↗</a></details>
  </section>;
}

export function NextMove({world,prepare,onSelect,onMilestones,onOutlook,onTract}:{world:Campaign;prepare:Prepare;onSelect:(site:SiteId)=>void;onMilestones:()=>void;onOutlook:()=>void;onTract:()=>void}) {
  const chapters=[objectives(world),networkObjectives(world),solarObjectives(world),powerObjectives(world),beltObjectives(world),developmentObjectives(world)], all=chapters.flat(), done=all.filter(g=>g.done).length;
  const chapter=chapters.findIndex(gs=>gs.some(g=>!g.done)), next=all.find(g=>!g.done);
  const guide=next?milestoneGuide(world,all.indexOf(next),prepare,onSelect):undefined;
  const outlook=useOngoingForecast(world,!next&&world.day<LIMITS.days);
  const scaleTarget=[100000,200000,400000,800000].find(mass=>world.solar.deployedT<mass);
  const gained=outlook?outlook.swarmLater-outlook.swarmNow:0;
  const powerGain=outlook?swarmPower({...world,solar:{...world.solar,deployedT:outlook.swarmLater}}).returnedGW-swarmPower({...world,solar:{...world.solar,deployedT:outlook.swarmNow}}).returnedGW:0;
  const tract=developmentProjects(world).find(project=>project.id==='mercuryTract');
  const needsMercuryTract=world.solar.depositT<=0&&!!tract&&tract.level<tract.maxLevel;
  const tractNeed=tract?projectSupplyNeed(world,tract):null;
  const tractShortfall=tractNeed?[tractNeed.materialShort>0?n(tractNeed.materialShort,0)+' t material':'',tractNeed.equipmentShort>0?n(tractNeed.equipmentShort,0)+' t equipment':''].filter(Boolean).join(' · '):'';
  let advice='The power loop is growing; keep the supply lines and fuel flowing.';
  if(world.day>=LIMITS.days)advice='The simulation horizon has been reached.';
  else if(!world.solar.autoLaunch)advice='Automatic mirror launches are paused. Enable them in Mirror operations.';
  else if(needsMercuryTract)advice='Mercury’s mining tract is exhausted. '+(tractShortfall?'Still to send '+tractShortfall+'.':tract!.reason?'Supplies are in flight; wait for delivery.':'Supplies ready to open the next tract.');
  else if(outlook?.holds.length)advice=outlook.holds.length+' departure '+(outlook.holds.length===1?'cause needs':'causes need')+' review in Network outlook.';
  else if(outlook&&gained<=0)advice='No mirror deployment is projected in this window. Review supplies and launch controls.';
  return <section className={'ops-next'+(!next?' ongoing':'')} aria-label={next?'Next milestone':'Ongoing network objective'}>
    <div className="next-index">{chapter<0?'↗':String(chapter+1).padStart(2,'0')}</div>
    <div className="next-copy">
      <p className="campaign-eyebrow">{next?'NEXT MILESTONE':'ONGOING OPERATIONS'}</p>
      <h2>{next?.name||(scaleTarget?'Grow the swarm to '+n(scaleTarget,0)+' t deployed':'Sustain the industrial network')}</h2>
      {next?<><p className="next-detail">{next.detail}</p>{guide&&<p className="next-status">{guide.status}</p>}</>:<>
        <p className="next-forecast">{outlook?<>Current schedules project <b>+{n(gained)} t mirrors</b> and <b>+{n(powerGain)} GW returned</b> over {n(outlook.days)} days.</>:world.day>=LIMITS.days?'Your network reached the simulation horizon.':'Calculating the 90-day forecast…'}</p>
        {scaleTarget&&<progress className="next-progress" aria-label={'Progress toward '+n(scaleTarget,0)+' t deployed'} value={world.solar.deployedT} max={scaleTarget}/>}
        <p className="next-advice">{advice}</p>
      </>}
    </div>
    <div className="next-actions">
      {next?(guide?.action?<button className="next-power" onClick={guide.action.run}>{guide.action.label} ↗</button>:guide?.href?<a className="next-power" href={guide.href}>{guide.label} ↗</a>:chapter===2?<a className="next-power" href="#solar-heading">Mercury operations ↗</a>:chapter===5?<a className="next-power" href="#development-operations">Plan industrial expansion ↗</a>:chapter===4?<a className="next-power" href="#belt-operations">Open belt operations ↗</a>:chapter===3?<a className="next-power" href="#swarm-power">{world.solar.powerLink?'View power loop ↗':'Connect the power loop ↗'}</a>:<button onClick={onMilestones}>Review milestones ↗</button>):!world.solar.autoLaunch?<a className="next-power" href="#solar-heading">Review mirror controls ↗</a>:needsMercuryTract?<button className="next-power" onClick={onTract}>Plan Mercury supply ↗</button>:<button className="next-power" onClick={onOutlook}>Review network outlook ↗</button>}
      {!next&&<a className="text-button" href="#contracts">Freight contracts ↗</a>}
      <button className="text-button" onClick={onMilestones}>{done} / {all.length} milestones</button>
    </div>
  </section>;
}

export function Milestones({world}:{world:Campaign}) {
  const first=objectives(world),network=networkObjectives(world),solar=solarObjectives(world),power=powerObjectives(world),belt=beltObjectives(world),development=developmentObjectives(world);
  return <div className="milestone-columns">
    {[{title:'First corridors',goals:first,cls:'campaign-progress'},{title:'Working network',goals:network,cls:'campaign-network-goals'},{title:'First light',goals:solar,cls:'solar-goals'},{title:'The power loop',goals:power,cls:'power-goals'},{title:'Into the Belt',goals:belt,cls:'belt-goals'},{title:'Industrial scale',goals:development,cls:'development-goals'}].map(({title,goals,cls},i)=><section className={cls} key={title}><p className="campaign-eyebrow">CHAPTER 0{i+1}</p><h3>{title}</h3><ol>{goals.map(g=><li key={g.name} className={g.done?'complete':''}><b>{g.done?'✓ ':''}{g.name}</b><p>{g.detail}</p></li>)}</ol></section>)}
    {first.every(g=>g.done)&&<p className="milestone-achievement">The first network is established.</p>}
  </div>;
}

export function TrafficBoard({world,busy,act,prepareContract,tracked,onTrack,onWatch,arrivals,onDismiss}:{world:Campaign;busy:boolean;act:Act;prepareContract:(id:number)=>void;tracked:TrafficId|null;onTrack:(id:TrafficId|null)=>void;onWatch:(id:TrafficId)=>void;arrivals:string[];onDismiss:()=>void}) {
  const [kind,setKind]=useState<'all'|'cargo'|TrafficItem['kind']>('all');
  const [destination,setDestination]=useState<'all'|TrafficItem['to']>('all');
  const flightList=useRef<HTMLDivElement>(null),reveal=useRef<TrafficId|null>(null);
  const flights=trafficItems(world);
  const filtered=kind!=='all'||destination!=='all';
  const shown=flights.filter(f=>(kind==='all'||(kind==='cargo'?f.kind!=='mirrors':f.kind===kind))&&(destination==='all'||f.to===destination));
  const hiddenTracked=tracked&&flights.some(f=>f.id===tracked)&&!shown.some(f=>f.id===tracked);
  const clearFilters=()=>{setKind('all');setDestination('all');};
  useEffect(()=>{
    const list=flightList.current;if(!list)return;
    list.scrollTop=0;
    if(reveal.current){
      const button=list.querySelector<HTMLButtonElement>(`[data-traffic-id="${reveal.current}"] button[aria-pressed]`);
      button?.scrollIntoView({block:'nearest'});button?.focus({preventScroll:true});reveal.current=null;
    }
  },[kind,destination]);
  const services=<section className="campaign-schedules" aria-labelledby="schedules-heading"><header className="panel-title"><h2 id="schedules-heading">Scheduled services</h2><span>{world.services.length} / 12</span></header>
      <div className="traffic-scroll service-scroll" tabIndex={0} role="region" aria-label="Scheduled service list">{!world.services.length?<p className="campaign-empty">Start a regular supply line using the cargo controls. Your services and any shortages will appear here.</p>:world.services.map(s=>{
        const currentReason=serviceFlightPlan(world,s).reason;
        const order=s.contractId===null?null:world.commerce.contracts.find(c=>c.id===s.contractId);
        const assigned=!!order&&contractRemaining(world,order.id).unassignedT===0;
        const cannotResume=!!order&&(order.status!=='active'||assigned);
        const serviceState=order&&order.status!=='active'?order.status[0].toUpperCase()+order.status.slice(1):assigned?'Cargo assigned':!s.enabled?'Paused':null;
        const recoveryEnds=Math.max(world.ports[s.from].readyDay,world.ports[s.to].readyDay);
        const reason=s.enabled&&s.nextDay<=world.day+1+1e-8&&!(currentReason.includes('recovering')&&recoveryEnds<=s.nextDay)?currentReason.split('. ')[0]:'';
        return <article className="service-row" id={'service-'+s.id} tabIndex={-1} key={s.id} aria-label={'Service '+s.id}><div className="traffic-row-title"><h3>{SITE[s.from].name} <span>→</span> {SITE[s.to].name}</h3><span className={'traffic-state'+(!s.enabled?' paused':reason?' waiting':'')}>{serviceState||(reason?'Waiting':'Scheduled')}</span></div><p><b>{s.cargoT} t</b> {CARGO[s.kind].toLowerCase()} · every {s.intervalDays} d{s.contractId!==null&&<span className="contract-service-tag"> · contract #{s.contractId}</span>}</p><p className="traffic-timing">{s.enabled?(reason?reason+' Retry ':'Next departure ')+date(s.nextDay):'In-flight deliveries continue.'}</p><div className="service-row-controls"><small>#{s.id} · {s.dispatched} sent · {n(s.deliveredT)} t delivered</small><ServiceEditor key={world.id+':'+s.id} world={world} service={s} busy={busy} act={act}/><button disabled={busy||!s.enabled&&cannotResume} title={!s.enabled&&cannotResume?currentReason:undefined} aria-label={(s.enabled?'Pause service ':'Resume service ')+s.id} onClick={()=>act(w=>toggleService(w,s.id))}>{s.enabled?'Pause':'Resume'}</button><button disabled={busy} aria-label={'Remove service '+s.id} onClick={()=>act(w=>removeService(w,s.id))}>Remove</button></div></article>;
      })}</div>
    </section>;
  return <aside className="ops-traffic" id="traffic" aria-label="Live logistics">
    <section className="campaign-traffic" aria-labelledby="traffic-heading"><header className="panel-title"><h2 id="traffic-heading">In flight</h2>{hiddenTracked?<button className="traffic-filter-action" title="The tracked flight is hidden by your filters" onClick={()=>{reveal.current=tracked;clearFilters();}}>Show tracked</button>:filtered?<button className="traffic-filter-action" onClick={clearFilters}>Clear filters</button>:<span>{flights.length} active</span>}</header>
      <div className="traffic-capacity" aria-label="Independent flight capacities"><span>Cargo <b data-testid="cargo-capacity">{world.flights.length} / {LIMITS.cargoFlights}</b></span>{world.solar.unlocked&&<span>Mirrors <b data-testid="mirror-capacity">{world.solar.deployments.length} / {LIMITS.mirrorDeployments}</b></span>}</div>
      <div className="traffic-filters">
        <label>Cargo<select aria-label="Filter flights by cargo" value={kind} onChange={e=>setKind(e.target.value as typeof kind)}><option value="all">All traffic</option><option value="cargo">Cargo only</option><option value="materials">Material</option><option value="equipment">Equipment</option><option value="water">Water</option><option value="mirrors">Mirrors</option></select></label>
        <label>Destination<select aria-label="Filter flights by destination" value={destination} onChange={e=>setDestination(e.target.value as typeof destination)}><option value="all">Everywhere</option>{SITES.filter(id=>!siteLocked(world,id)).map(id=><option key={id} value={id}>{SITE[id].name}</option>)}{world.solar.unlocked&&<option value="swarm">Solar swarm</option>}</select></label>
      </div>
      <div className="traffic-total" data-testid="traffic-summary"><b>{n(shown.reduce((a,f)=>a+f.mass,0))} t</b> {filtered?'matching':'in transit'} <span>{shown.length} / {flights.length} flights</span></div>
      <div ref={flightList} className="traffic-scroll flight-scroll" tabIndex={0} role="region" aria-label="Active flight list" title="Next arrivals first">{!shown.length?<div className="campaign-empty"><p>{!flights.length?'No cargo in transit. Send a shipment and watch it cross the map.':'No flights match these filters.'}</p>{filtered&&<button onClick={clearFilters}>Show all traffic</button>}</div>:shown.map(f=><article className={'flight-row'+(tracked===f.id?' tracked':'')} key={f.id} data-traffic-id={f.id} data-arrival={f.arrival} data-kind={f.kind} data-destination={f.to}><div className="traffic-row-title"><h3>{f.fromName} <span>→</span> {f.toName}</h3><b>{n(f.arrival-world.day)}<small> d</small></b></div><p><i className={'cargo-swatch '+f.kind} aria-hidden="true"/><b>{f.mass} t</b> {f.cargo.toLowerCase()}{f.customer&&<em className="contract-service-tag"> · customer freight</em>} <span>· {date(f.arrival)}</span></p><div className="flight-row-bottom"><progress aria-label={f.label+' progress'} value={world.day-f.departed} max={f.arrival-f.departed}/>{f.kind==='mirrors'&&<span className="mirror-tag">SOLAR</span>}{(f.from==='earth'||f.from==='moon')&&f.mode==='tether'&&<button className="flight-watch" aria-label={'Explore '+(f.from==='moon'?'Moon':'Earth')+' launch for '+f.label.toLowerCase()} onClick={()=>onWatch(f.id)}>{f.from==='moon'?'Moon':'Earth'} launch</button>}<button aria-pressed={tracked===f.id} aria-label={(tracked===f.id?'Tracking ':'Track ')+f.label.toLowerCase()} onClick={()=>onTrack(tracked===f.id?null:f.id)}>{tracked===f.id?'Tracking':'Track'}</button></div></article>)}</div>
    </section>
    {services}
    <Contracts key={world.id} world={world} busy={busy} act={act} prepareContract={prepareContract}/>
    <NetworkOutlook key={world.id} world={world} busy={busy} act={act}/>
    {!!arrivals.length&&<section className="campaign-arrivals" aria-label="Recent arrivals"><header><b>Deliveries received</b><button aria-label="Dismiss arrival notifications" onClick={onDismiss}>Dismiss</button></header><div role="status">{arrivals.map((text,i)=><p key={i}>{text}</p>)}</div></section>}
    <details className="campaign-history"><summary>Activity log <span>{world.log.length} events</span></summary><ol>{[...world.log].reverse().map((e,i)=><li key={i}><time>{date(e.day)}</time><span>{e.text}</span></li>)}</ol></details>
  </aside>;
}
