import { useState, useMemo, useEffect, type CSSProperties } from 'react';
import { initial, fields, names, routes, maxDemand, years, annualRate, query, readScenario, valid,
  presets, scan, prepare, tankerParity, keys, outerArm, type Study, type Scenario, type Route, type Key, type Bill } from '../simulation/transport.js';

const groups: [string,Key[],string][] = [
  ['Starship & propellant',['shipLoad','topUp','tankerLoad','loss','shipCost','tankerCost','depotCost'],
    'Both ship routes pool propellant. Charge a complete ship for a partial load. Include launch, ship replacement and Mars landing in the ship price.'],
  ['Earth skyhook',['load','altitude','pickup','strength','limit','rocketCost'],
    'Use strength after all losses and safety factors. Include propellant and recovery in each rocket price. Reprice the flight when you change the pickup speed or mass.'],
  ['Depot delivery',['propShare','impulse','tankCost'],
    'The propellant module burns part of its load to circularize before storage losses. Include tank and engine costs here.'],
  ['Mars delivery',['directShare','directCost','networkShare','networkCost','receiverCost','catches'],
    'Fractions give useful cargo as a share of gross pickup mass. The balance pays the mass cost of cruise, capture and landing hardware. Prices are per module, plus one build cost per Phobos station.'],
  ['Power & cadence',['window','availability','power','force','couple','plant','efficiency','energy'],
    'Set net continuous power after eclipse and storage losses. Thrust and total tip pair force apply only with recovery required. Include actuators in assembly cost. Availability applies at both ends. Include momentum management at Phobos in its station budget.'],
  ['Construction & life',['installed','build','life','interest','upkeep'],
    'Price rotor mass separately from assembly and power. Life, financing and maintenance apply to every depot, rotor and receiver.']
];
const descriptions = {
  ship:'Launch ships and orbital tankers. Refuel in Earth orbit, then fly and land under ship power.',
  depot:'Launch the same Mars ships. Replace the tankers with propellant modules flown to a skyhook.',
  direct:'Send cargo modules from a suborbital rocket straight onto a Mars transfer. Each module lands independently.',
  network:'Send modules to a Phobos tether. A separate descent system completes the journey to the surface.'
};
const colors={ship:'#ffb07d',depot:'#92b9ff',direct:'#69ded0',network:'#ceabff'};
const fmt=(n:number,d=0)=>n.toLocaleString('en-US',{maximumFractionDigits:d});
const dollars=(n:number)=>'$'+fmt(n,n<10?2:0);
const million=(n:number)=>n>=1000?'$'+fmt(n/1000,2)+'B':n>0 && n<.01?'$'+fmt(n*1e6,2):'$'+fmt(n,2)+'M';
const tint=(id:Route)=>({'--route':colors[id]}) as CSSProperties;
type Edit = (key:Key,value:number)=>void;

function NumberField({k,value,edit}:{k:Key;value:number;edit:Edit}) {
  const [,min,max,title,unit]=fields[k];
  const [draft,setDraft]=useState<string|null>(null);
  const bad=draft!==null && (!draft.trim() || !valid(k,Number(draft)));
  return <label className="tr-field">
    <span>{title}</span>
    <span className="tr-entry"><input type="number" step={k==='demand'?1:'any'} min={min} max={max}
      aria-label={title+' ('+unit+')'} aria-invalid={bad} value={draft??value}
      onChange={e=>{
        const text=e.currentTarget.value;
        setDraft(text);
        if (text.trim() && valid(k,Number(text))) edit(k,Number(text));
      }}
      onBlur={()=>setDraft(null)} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur();}}/>
      <span>{unit}</span></span>
    {bad && <small role="alert">Use {k==='demand'?'whole tonnes, ':''}{fmt(min,2)}–{fmt(max)}. Results retain {fmt(value,4)}.</small>}
  </label>;
}

function Curves({study,demand,edit}:{study:Study;demand:number;edit:Edit}) {
  const graph=useMemo(()=>{
    const points=Array.from(new Set(Array.from({length:601},(_,i)=>Math.round(maxDemand**(i/600)))));
    const series=study.plans.filter(p=>!p.error).map(p=>({id:p.id,points:points.map(d=>[d,p.quote(d)!.kg])}));
    const logs=series.flatMap(s=>s.points.map(([,kg])=>Math.log10(kg)));
    const lo=Math.floor(Math.min(...logs)), hi=Math.max(lo+1,Math.ceil(Math.max(...logs)));
    const x=(d:number)=>Math.log10(d)/5*1000, y=(v:number)=>(hi-Math.log10(v))/(hi-lo)*300;
    return {lo,hi,x,y,paths:series.map(s=>({id:s.id,path:s.points.map(([d,v],i)=>
      (i?'L':'M')+x(d).toFixed(2)+','+y(v).toFixed(2)).join('')}))};
  },[study]);
  const {lo,hi,x,y,paths}=graph;
  return <div className="tr-plot">
    <div className="tr-grid" onClick={e=>{
      const r=e.currentTarget.getBoundingClientRect();
      edit('demand',Math.min(maxDemand,Math.max(1,Math.round(maxDemand**((e.clientX-r.left)/r.width)))));
    }}>
      {Array.from({length:hi-lo+1},(_,i)=><span key={i} style={{top:(i/(hi-lo)*100)+'%'}}>
        {'$'+(10**(hi-i)).toLocaleString('en-US',{notation:'compact',maximumFractionDigits:2})}</span>)}
      {[1,10,100,1000,10000,maxDemand].map(n=><b key={n} style={{left:x(n)/10+'%'}}>{n>=1000?n/1000+'k':n}</b>)}
      <svg viewBox="0 0 1000 300" preserveAspectRatio="none" aria-hidden="true">
        {paths.map(p=><path key={p.id} stroke={colors[p.id]} d={p.path} vectorEffect="non-scaling-stroke" strokeWidth="2.2" fill="none"/>)}
      </svg>
      <i className="tr-cursor" style={{left:x(demand)/10+'%'}}/>
      {paths.map(p=><i className="tr-dot" key={p.id} style={{left:x(demand)/10+'%',
        top:y(study.plans.find(s=>s.id===p.id)!.quote(demand)!.kg)/3+'%',background:colors[p.id]}}/>)}
    </div>
    <input type="range" min={0} max={5} step="0.001" value={Math.log10(demand)}
      aria-label="Explore annual cargo on logarithmic scale" aria-valuetext={fmt(demand)+' tonnes per year'}
      onChange={e=>edit('demand',Math.round(10**Number(e.target.value)))}
      onKeyDown={e=>{if(e.key.startsWith('Arrow')){
        e.preventDefault();
        const step=Math.max(1,Math.round(demand*.02));
        edit('demand',Math.min(maxDemand,Math.max(1,demand+(['ArrowRight','ArrowUp'].includes(e.key)?step:-step))));
      }}}/>
    <div className="tr-axis">Annual demand · {fmt(demand)} t/yr</div>
  </div>;
}

function Ledger({study,bill,a}:{study:Study;bill:Bill;a:Scenario}) {
  const {id,ships,tonnes,pickups,tankers,earthUnits,receivers}=bill;
  const parity=tankerParity(a,study.plans[0].quote(a.demand)!,bill);
  const plan=study.plans.find(p=>p.id===id)!;
  const rows:[string,string][]=[
    ['Cargo delivered',fmt(tonnes,2)+' t'],
    ['Net per full load',fmt(plan.net,2)+' t'],
    ['Ship launches',fmt(ships)],
    ['Orbital tanker flights',fmt(tankers)],
    ['Suborbital launches',fmt(pickups)],
    ...(ships?[
      ['Propellant needed',fmt(ships*a.topUp,2)+' t'],
      ['After storage loss',fmt((tankers*a.tankerLoad+pickups*study.f.propellant)*(1-a.loss/100),2)+' t'],
      ['Ship departures / day',fmt(ships/a.window,2)]
    ] as [string,string][]:[]),
    ['Earth rotors',fmt(earthUnits)],
    ['Phobos receivers',fmt(receivers)]
  ];
  const costs:[string,number][]=[['Ships & launches',bill.transport],['Module hardware & delivery',bill.hardware],
    ['Electricity',bill.electricity],['Capital recovery & upkeep',bill.infrastructure],['Campaign total',bill.total]];
  return <div className="tr-ledger" style={tint(id)}>
    <h3>{names[id]} <span>{dollars(bill.kg)}/kg</span></h3>
    <p>{descriptions[id]}</p>
    <div className="tr-ledger-grid">
      <div><h4>Per 26 months</h4>
        <dl>{rows.map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl></div>
      <div><h4>Cost to deliver</h4>
        <dl>{costs.map(([k,v])=><div key={k}><dt>{k}</dt><dd>{million(v)}</dd></div>)}</dl>
        <p>Initial build of <strong>{million(bill.build)}</strong> charged at {fmt(100*annualRate(a),2)}% per year including upkeep. {dollars(bill.kg*1000)} per useful tonne.</p></div>
      <div><h4>{pickups?'Earth rotor duty':'Tanker duty'}</h4>
        {pickups ? <><dl>
          <div><dt>Energy transferred / lift</dt><dd>{fmt(plan.work,2)} MWh</dd></div>
          <div><dt>Electricity / lift</dt><dd>{fmt(plan.mwh,2)} MWh</dd></div>
          <div><dt>{plan.test?'Mean full-power equivalent':'Recharge time'}</dt><dd>{fmt(plan.recharge,2)} h</dd></div>
          <div><dt>{plan.test?'Longest cycle':'Pickup interval'}</dt><dd>{fmt(plan.spacing,2)} h</dd></div>
          <div><dt>Slots per rotor</dt><dd>{fmt(plan.capacity)}</dd></div>
          <div><dt>Slots used</dt><dd>{fmt(100*pickups/(plan.capacity*earthUnits),1)}%</dd></div>
        </dl><p>{fmt(pickups/plan.days,2)} launches per day across all rotors over {fmt(plan.days,1)} days.
          {receivers>0 && ' Each Phobos station has '+fmt(study.receiverSlots)+' arrival slots.'}</p></> :
          <p>{fmt(tankers/ships,2)} tanker flights per ship on average. The depot receives {fmt(tankers*a.tankerLoad)} t before losses, averaging {fmt(tankers/plan.days,2)} tanker flights per day over {fmt(plan.days,1)} days.</p>}
      </div>
    </div>
    {id!=='ship' && <p className="tr-parity"><strong>Tanker price at parity · </strong>
      {parity>=0 ? <>Starship matches this route at <strong>{million(parity)} per tanker flight</strong> and wins below that price. The current assumption is {million(a.tankerCost)}.</> :
        'Even with free tanker flights, ships and the depot alone would cost more than this route.'}
    </p>}
  </div>;
}

function download(a:Scenario,study:Study) {
  const base=study.plans[0].quote(a.demand)!;
  const rows=[
    ['Earth to Mars v2','Annual demand t','Useful cargo per campaign t','USD/kg','Campaign USD M','Launches','Ships','Tankers','Pickups','Rotors','Receivers','Build USD M','Ship and launch USD M','Modules USD M','Electricity USD M','Capital plus upkeep USD M','Tanker parity USD M per flight','Screen'],
    ...study.plans.map(p=>{
      const b=p.quote(a.demand);
      return b?[names[p.id],a.demand,b.tonnes,b.kg,b.total,b.launches,b.ships,b.tankers,b.pickups,b.earthUnits,b.receivers,b.build,b.transport,b.hardware,b.electricity,b.infrastructure,p.id==='ship'?'':tankerParity(a,base,b),a.checked?'Recovery required':'Prescribed motion']:
        [names[p.id],a.demand,...Array(15).fill(''),p.error];
    }),[],['Inputs','Unit','Value'],...keys.map(k=>[fields[k][3],fields[k][4],a[k]])
  ];
  const data=rows.map(row=>row.map(v=>'"'+String(v).replaceAll('"','""')+'"').join(',')).join('\r\n');
  const url=URL.createObjectURL(new Blob([data],{type:'text/csv'}));
  const link=document.createElement('a');
  link.href=url;link.download='earth-mars-costs.csv';link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}

export default function TransportLab(){
  const [a,set]=useState(initial);
  const [picked,pick]=useState<Route|null>(null);
  const [notice,say]=useState('');
  const [preset,choose]=useState('Reference');
  useEffect(()=>{
    if (!location.search) return;
    const shared=readScenario(location.search);
    if(shared){set(shared);choose('');say('Loaded shared assumptions.');}
    else say('Invalid inputs in this link. Showing the reference case.');
  },[]);
  const edit:Edit=(k,value)=>{if(valid(k,value)){set(prev=>({...prev,[k]:value}));choose('');say('');}};
  // Scrubbing the demand axis only needs four quotes, not another sweep.
  const signature=query({...a,demand:1});
  const study=useMemo(()=>prepare(readScenario(signature)!),[signature]);
  const crossings=useMemo(()=>scan(study),[study]);
  const {f,plans}=study;
  const bills=plans.map(p=>p.quote(a.demand));
  const available=bills.filter((b):b is Bill=>!!b);
  const best=available.reduce((b,c)=>c.kg<b.kg?c:b);
  const largest=Math.max(...available.map(b=>b.kg));
  const selected=available.find(b=>b.id===picked)??best;
  const base=bills[0]!;
  const inspect='/research/orbital-recovery/?'+query(a)+'&target='+(selected.id==='depot'?'depot':'direct');
  const referenceSwing=a.load===15 && a.strength===6 && a.pickup===4.1 && (a.altitude===100 || a.altitude===150);
  async function share(){
    const url=new URL(location.href);
    url.search=query(a);url.hash='';
    try{await navigator.clipboard.writeText(url.href);say('Scenario link copied.');}
    catch {say(url.href);}
  }
  return <>
    <div className="tr-toolbar">
      <div>{Object.entries(presets).map(([name,value])=>
        <button key={name} aria-pressed={preset===name} onClick={()=>{choose(name);set({...value,checked:name==='Powered trial'?1:a.checked});pick(null);say('');}}>{name}</button>)}</div>
      <div><button onClick={share}>Copy link</button><button onClick={()=>download(a,study)}>Export CSV ↓</button></div>
    </div>
    <div className="tr-mode">
      <div className="tr-toggle">
        <button aria-pressed={!a.checked} onClick={()=>edit('checked',0)}>Prescribed motion</button>
        <button aria-pressed={!!a.checked} onClick={()=>edit('checked',1)}>Require recovery</button>
      </div>
      <p>{a.checked?'Only tether routes with three consecutive simulated recoveries are priced.':
        referenceSwing?'Cost estimates only. This rotor reverses before release in the unpowered swing test.':
          'Cost estimates only. This mode assumes the tether completes its swing and can be recharged.'}
        {' '}<a href={inspect}>Inspect the recovery trial →</a></p>
    </div>
    {notice && <p role="status" className="tr-notice">{notice}</p>}
    <div className="tr-main">
      <div className="tr-panel tr-cost">
        <div className="tr-top"><h2>Delivered cost <small>USD/kg</small></h2>
          <NumberField k="demand" edit={edit} value={a.demand}/></div>
        <p className="tr-info">{fmt(base.tonnes,1)} t of usable cargo per 26-month opportunity. Select a route to inspect its costs.</p>
        <div className="tr-bars">{plans.map((p,i)=>{
          const b=bills[i];
          return <button key={p.id} disabled={!b} style={tint(p.id)} aria-pressed={selected.id===p.id}
            onClick={()=>pick(p.id)}>
            <span className="tr-barhead"><strong>{names[p.id]}</strong>
              {b && b.kg===best.kg && <em>{available.length===1?'Only route':'Lowest'}</em>}
              <b>{b?dollars(b.kg):'Excluded'}</b></span>
            {b ? <><span className="tr-track"><i style={{width:100*b.kg/largest+'%'}}/></span>
            <span className="tr-meta">{fmt(b.launches)} launches · {b.earthUnits?fmt(b.earthUnits)+' Earth rotor'+(b.earthUnits===1?'':'s'):fmt(b.tankers)+' tanker flights'}{b.receivers>0&&' · '+fmt(b.receivers)+' at Phobos · speculative'}</span></> :
            <span className="tr-meta">{p.error}</span>}
          </button>;
        })}</div>
        <p className="tr-finding" aria-live="polite">
          {available.length===1?'Only the ship route remains in this screen.':
            best.id==='ship'?'Starship sets the lowest cost at this demand.':
            names[best.id]+' costs '+fmt(100*(1-best.kg/base.kg),1)+'% less than Starship at this demand.'}
          {' '}<a href="#ledger">Inspect {names[selected.id]} ↓</a></p>
      </div>
      <div className="tr-panel tr-chart">
        <h2>When do tethers pay?</h2>
        <p className="tr-info">USD/kg against annual demand. Both axes are logarithmic. Tap the plot or move the slider.</p>
        <Curves study={study} demand={a.demand} edit={edit}/>
        <table><caption>Cheaper than Starship · tonnes/year</caption>
          <thead><tr><th>Architecture</th><th>First win</th><th>Holds to 100k</th></tr></thead>
          <tbody>{crossings.map(({id,first,through})=>
            <tr key={id}><th style={tint(id)}>{names[id]}</th>
              {plans.find(p=>p.id===id)!.error?<td colSpan={2}>Excluded</td>:<><td>{first?fmt(first):'Never'}</td><td>{through?fmt(through):'No'}</td></>}</tr>)}</tbody>
        </table>
        <p className="tr-info">A new ship or rotor can reverse a win. The last column gives the start of an unbroken advantage through 100,000 t/yr, checked at every whole tonne.</p>
      </div>
    </div>
    <div className="tr-panel" id="ledger">
      <div className="tr-switch">{routes.map((id,i)=><button key={id} disabled={!bills[i]} style={tint(id)}
        aria-pressed={selected.id===id} onClick={()=>pick(id)}>{names[id]}</button>)}</div>
      <Ledger study={study} a={a} bill={selected}/>
    </div>
    <section id="inputs">
      <div className="tr-top"><h2>Change the assumptions</h2><a href="#compare">Back to costs ↑</a></div>
      <p>These are hypothetical prices and capacities. Adjust related inputs together. The model does not infer a new launch price or payload capacity from a different vehicle design.</p>
      <div className="tr-pulse">
        <span>At {fmt(a.demand)} t/yr</span>
        {plans.map((p,i)=><span style={tint(p.id)} key={p.id}>{names[p.id]} <strong>{bills[i]?dollars(bills[i]!.kg)+'/kg':'excluded'}</strong></span>)}
      </div>
      <div className="tr-inputs">
        {groups.map(([name,group,text])=><details key={name} className="tr-panel">
          <summary>{name}</summary><p>{text}</p>
          {group.map(k=><NumberField key={k} k={k} value={a[k]} edit={edit}/>)}
        </details>)}
      </div>
    </section>
    <section id="physics">
      <h2>Does the hardware pass the screen?</h2>
      {a.checked ? <div className="tr-ledger-grid">
        <div className="tr-panel"><h3>Earth rotor</h3>
          <strong>{fmt(f.mass,1)} t</strong><p>{fmt(a.limit)} t dry mass ceiling. Power and actuator masses remain open.</p>
          <a href="/research/materials/">Check the material →</a></div>
        {plans.slice(1,3).map(p=><div key={p.id} className="tr-panel"><h3>{p.id==='direct'?'Mars transfer':'Orbital depot'}</h3>
          <strong>{p.error||'Three recoveries'}</strong>
          {!p.error&&<p>{fmt(p.spacing*60,2)} min longest cycle · {fmt(p.mwh,2)} MWh mean bus energy.
            {p.id==='depot'&&' '+fmt(p.test!.fuel,2)+' t minimum propellant before storage loss.'}</p>}
          <p><a href={'/research/orbital-recovery/?'+query(a)+'&target='+p.id}>Inspect cycles →</a></p>
        </div>)}
      </div> : <>
      <p>The numbers below assume an imposed circular orbit and spin. <a href={inspect}>Simulate the swing and recovery →</a></p>
      <div className="tr-ledger-grid">
        <div className="tr-panel"><h3>Earth rotor</h3>
        <strong>{fmt(f.mass,1)} t</strong><p>{fmt(a.limit)} t ceiling · {fmt(f.taper,2)}× taper. The 4,000 km rotor picks up {fmt(a.load,2)} t at {fmt(a.altitude,1)} km. {f.period?'Alternating tips reach nadir every '+fmt(f.period*60,1)+' minutes.':'No forward swing.'}</p>
        <a href="/research/materials/">Check the material →</a></div>
        <div className="tr-panel"><h3>Orbital depot</h3>
        <strong>{f.depotError?'Excluded':fmt(f.propellant,2)+' t per lift'}</strong>
        <p>{f.depotError||'A returning 400 km perigee requires a '+fmt(f.burn*1000)+' m/s braking burn. The remaining propellant still incurs storage and transfer losses.'}</p>
        <a href="/reference-architecture/">See the mass model →</a></div>
        <div className="tr-panel"><h3>Mars transfer</h3>
        <strong>{fmt(f.upperSpeed,2)} km/s</strong><p>Unloaded upper tip. Departure needs {fmt(f.requiredSpeed,2)} km/s at that altitude. {f.directError||'The energy check passes. Release direction and timing remain open.'}</p>
        <a href="/lab/phobos/">Study Phobos →</a></div>
      </div>
      </>}
      <p className="tr-caution"><strong>Phobos remains speculative.</strong> Matching a tangential, prograde Mars arrival by speed alone would require an outward arm of about {fmt(outerArm)} km from the surface of Phobos. The network price assumes a station capable of handling each {fmt(a.load,2)} t module. The anchored tether, momentum control and surface descent still need independent designs.</p>
    </section>
  </>;
}
