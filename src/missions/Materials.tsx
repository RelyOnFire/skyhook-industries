import {useState} from 'react';
import {entries,screens,reference,retention,importedMaterial,type Settings} from '../simulation/material-screen.js';
const display=(n:number)=>!Number.isFinite(n)||n>1e6?'> 10⁶':n.toFixed(n<1?3:2);
const factors={scale:'Manufacture',joint:'Joints & splices',cycle:'Shock & fatigue',environment:'Orbital exposure',factor:'Safety factor'};
export default function Materials(){
 const [upper,setUpper]=useState(false),[moon,setMoon]=useState(false);
 const [selected,select]=useState('pbo');
 const [values,set]=useState<Settings>({scale:100,joint:100,cycle:100,environment:100,factor:2});
 const [user,edit]=useState<Record<string,string>>({});
 const valid=Object.entries(values).every(([k,v])=>Number.isFinite(v)&&v>=(k==='factor'?1.2:1)&&v<=(k==='factor'?5:100));
 const data=entries.map(e=>{
   const params=new URLSearchParams({sample:e.id,basis:upper?'upper':'screen',rho:user[e.id+'rho']||'',stress:user[e.id+'stress']||''});
   for(const [k,v] of Object.entries(values))params.set(k,String(v));
   let url='';
   try{if(importedMaterial(params,moon))url=(moon?'/lab/lunar/':'/lab/')+'?'+params;}catch{/* Incomplete user inputs stay local. */}
   const raw=(e.stress??Number(user[e.id+'stress']))*1000/(e.density??Number(user[e.id+'rho']));
   return {...e,url,raw,s:url?raw*(upper?1:retention(values)/values.factor):NaN};
 });
 const pick=data.find(e=>e.id===selected)!;
 const size=reference.size(pick.s);
 return <div className="observatory">
  <div className="comparison" id="compare">
   <div><small>CALCULATED MODEL　 /　 MJ/kg = MYuri</small><h2>Which design clears the strength screen?</h2>
   <p>Short, slow rotors come first in these scenarios. A stationary elevator supports its own weight through Earth’s gravity well. Change the spin, mass budget or allowable taper and the order can change.</p>
   <label>Compare a specimen<select value={selected} onChange={e=>select(e.target.value)}>{entries.map(e=><option key={e.id} value={e.id}>{e.name}</option>)}</select></label>
   <div className="basis">{[false,true].map(v=><button key={String(v)} aria-pressed={upper===v} onClick={()=>setUpper(v)}>{v?'Lab / supplier upper input':'Derated scenario'}</button>)}</div>
   <strong aria-live="polite">{pick.url?display(pick.s)+' MJ/kg':'Enter missing properties below'}</strong>
   <p>{upper?'Optimistic comparison only. Flight Studio enforces a minimum factor of 1.2.':'Assumed retention × input ÷ safety factor. No entry has a qualified flight allowable.'}</p>
   </div>
   <div className="ranking"><small>REQUIRED STRENGTH　 /　 LOG SCALE</small>
   {screens.map(x=><details key={x.name}><summary><span>{x.name}</span><b>{display(x.s)}</b>
    <div className="track"><i style={{width:(100*Math.log(x.s/.04)/Math.log(50/.04))+'%'}} data-pass={!pick.url?'none':pick.s>=x.s?'yes':'no'}/></div>
    <em>{!pick.url?'Unknown':pick.s>=x.s?'Clears':'Below'}</em></summary><p>{x.note}</p></details>)}
    <p>Expand a row for geometry. The anchored row holds the P1 baseline line mass constant. The elevator uses a taper limit. Neither uses the rotor mass budget.</p>
   </div>
  </div>
  <div className="closure" aria-live="polite"><small>EARTH REFERENCE　 /　 15 t PAYLOAD</small>
  {pick.url?<><h3>{size.mass<=300?'Within':'Exceeds'} the 300 t dry mass budget</h3>
  <p>{display(size.mass)} t dry · {display(size.taper)}× hub-to-tip area · {size.maxPayload<0?'Even empty tip modules exceed the budget':display(size.maxPayload)+' t maximum payload at this strength'}.</p></>:<p>No calculation until both stress and density are supplied.</p>}</div>
  <h2>What survives the journey from fibre to line?</h2>
  <p>Set the percentage retained after each loss. The starting values deliberately assume no losses beyond the Earth Lab’s default safety factor. Replace them with test data. These independent multipliers are a sensitivity study.</p>
  <div className="factors">{(Object.keys(values) as (keyof Settings)[]).map(k=><label key={k}>{factors[k]}{k==='factor'?'':' (%)'}<input disabled={upper} type="number" step="any" min={k==='factor'?1.2:1} max={k==='factor'?5:100} value={Number.isNaN(values[k])?'':values[k]} onChange={e=>set({...values,[k]:e.target.valueAsNumber})}/></label>)}</div>
  {!valid&&!upper&&<p role="alert">Use 1–100% retention and a safety factor of 1.2–5.</p>}
  <label>Load into<select value={moon?'moon':'earth'} onChange={e=>setMoon(e.target.value==='moon')}><option value="earth">Earth relay · 600 km</option><option value="moon">Lunar relay · 200 km</option></select></label>
  <p>Studio simulates the selected relay with its own payload, fixed section and dynamics. The 4,000 km reference above is a separate ideal taper calculation. A missing value requires your own hypothetical input. No missing data is filled from a different fibre.</p>
  <div className="samples">{data.map(e=><article key={e.id} data-selected={selected===e.id}>
   <small>TIER {e.tier}　 /　 {e.tier===1?'Theoretical':e.tier===2?'Microscale':'Manufactured'}</small>
   <h3>{e.name}</h3>
   <strong>{e.url?display(e.s)+' MJ/kg':'Incomplete pair'}</strong>
   <p>{e.stress?Number(e.stress.toFixed(3))+' GPa':'Stress unknown'} · {e.density?e.density+' kg/m³':'Density unknown'}{e.url?' · '+display(e.raw)+' MJ/kg raw':''}</p>
   <p>{e.note}</p>
   {e.hold&&<p className="hold">Reported via ISEC — primary source unverified<br/>{e.hold}</p>}
   <a href={e.source}>{e.citation} ↗</a>
   {(['stress','rho'] as const).map(k=>(k==='stress'?e.stress:e.density)?null:<label key={k}>Your assumed {k==='rho'?'density (500–12,000 kg/m³)':'stress (0.1–100 GPa)'}<input type="number" step="any" value={user[e.id+k]||''} onChange={ev=>edit({...user,[e.id+k]:ev.target.value})}/></label>)}
   {!e.url&&<p>Supply valid inputs. Retained stress must be 0.1–100 GPa.</p>}
   <div className="actions"><button onClick={()=>{select(e.id);document.getElementById('compare')?.scrollIntoView()}}>Compare ↑</button>
   {e.url?<a href={e.url}>Load in Tether Lab →</a>:<button disabled>Load in Tether Lab</button>}</div>
  </article>)}</div>
 </div>
}
