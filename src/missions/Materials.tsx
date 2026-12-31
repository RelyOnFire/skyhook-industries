import {useState} from 'react';
import {baseline,rawPbo,deratedPbo,entries,screens,reference,retention,importedMaterial,type Settings} from '../simulation/material-screen.js';
const display=(n:number)=>!Number.isFinite(n)||n>1e6?'> 10⁶':n.toFixed(n<1?3:2);
const factors={scale:'Manufacture',joint:'Joints & splices',cycle:'Shock & fatigue',environment:'Orbital exposure',factor:'Safety factor'};
export default function Materials(){
 const [upper,setUpper]=useState(false),[moon,setMoon]=useState(false);
 const [selected,select]=useState('pbo');
 const [values,set]=useState<Settings>(baseline);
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
  <section aria-labelledby="architecture">
   <h2 id="architecture">Architecture screening</h2>
   <p>These two Zylon HM columns stay fixed as you explore other materials. Raw fibre gives {display(rawPbo)} MJ/kg. Retaining 75% through manufacture and joints, then applying a safety factor of 2, gives {display(deratedPbo)} MJ/kg.</p>
   <div className="sheet" tabIndex={0} role="region" aria-label="Architecture thresholds">
    <table><thead><tr><th>Architecture</th><th>Required<br/>MJ/kg</th><th>Assumed tip Δv<br/>km/s</th><th>Matched taper<br/>area ratio</th><th>Raw Zylon HM<br/>clears?</th><th>Derated Zylon HM<br/>clears?</th></tr></thead>
    <tbody>{screens.map(x=><tr key={x.name}><th scope="row">{x.name}{x.name.startsWith('Moon')&&<small>Mass-driver assisted</small>}</th>
     <td>{display(x.s)}</td><td>{x.tipSpeed===null?'No free rotor':x.tipSpeed.toFixed(2)}</td><td>{x.taper.toFixed(2)}×</td>
     {[rawPbo,deratedPbo].map(v=><td key={v} data-clear={v>=x.s}>{v>=x.s?'Yes':'No'}</td>)}</tr>)}</tbody></table>
   </div>
   <p>Tip Δv is the spin speed relative to the hub. An ideal half turn reverses that velocity. The Moon case needs a mass driver to deliver moving cargo to 150 km altitude. It cannot pick up stationary surface cargo.</p>
   <p>Each free rotor shows hub area divided by tip area at its own 300 t threshold. Anchored Phobos uses a uniform line. The GEO elevator shares the Earth reference taper cap.</p>
  </section>
  <div className="closure" aria-live="polite"><small>EARTH v0.4 · EARLIER 15 t CASE</small>
  {pick.url?<><h3>{size.mass<=300?'Within':'Exceeds'} the 300 t dry mass budget</h3>
  <p>{display(size.mass)} t dry · {display(size.taper)}× hub-to-tip area · {size.maxPayload<0?'Even empty tip modules exceed the budget':display(size.maxPayload)+' t maximum payload at this strength'}.</p></>:<p>No calculation until both stress and density are supplied.</p>}</div>
  <h2>What survives the journey from fibre to line?</h2>
  <p>The preset books the entire 25% combined loss under joints, once. Manufacturing, fatigue and exposure start at 100% retention. Adjust each with test data. Treat this as a sensitivity study.</p>
  <button type="button" onClick={()=>{set(baseline);setUpper(false);select('pbo')}}>Use derated Zylon HM · {display(deratedPbo)} MJ/kg</button>
  <div className="factors">{(Object.keys(values) as (keyof Settings)[]).map(k=><label key={k}>{factors[k]}{k==='factor'?'':' (%)'}<input disabled={upper} type="number" step="any" min={k==='factor'?1.2:1} max={k==='factor'?5:100} value={Number.isNaN(values[k])?'':values[k]} onChange={e=>set({...values,[k]:e.target.valueAsNumber})}/></label>)}</div>
  {!valid&&!upper&&<p role="alert">Use 1–100% retention and a safety factor of 1.2–5.</p>}
  <label>Load into<select value={moon?'moon':'earth'} onChange={e=>setMoon(e.target.value==='moon')}><option value="earth">Earth relay · 600 km</option><option value="moon">Lunar relay · 200 km</option></select></label>
  <p>Studio simulates the selected relay with its own payload, fixed section and dynamics. The earlier 4,000 km case uses an ideal taper. The <a href="/reference-architecture/">220 km simulation</a> has its own mass distribution. A missing value requires your own hypothetical input. No missing data is filled from a different fibre.</p>
  <h2>Specimen scale and test method</h2>
  <p>Compare like tests. The fibre figures exclude braiding and jacket mass. The monolayer estimate uses graphite density and excludes its support. Only complete tensile pairs appear in the raw column.</p>
  <div className="sheet" tabIndex={0} role="region" aria-label="Specimen evidence">
   <table><thead><tr><th>Material</th><th>Scale and test method</th><th>Raw MJ/kg</th></tr></thead>
   <tbody>{entries.map(e=><tr key={e.id}><th scope="row"><a href={'#sample-'+e.id}>{e.name}</a></th><td>{e.method}</td><td>{e.stress&&e.density?display(e.stress*1000/e.density)+(e.id==='single'?' proxy':''):'—'}</td></tr>)}</tbody></table>
  </div>
  <p><a href="https://doi.org/10.1038/s41467-024-49426-3">Jaddi et al. (2024)</a> found a 57–110 GPa envelope in on-chip tension. The lower edge, 57 GPa, is their proposed ceiling for conservative larger-area design. The specimens were cut within large domains. This does not establish a minimum across grain boundaries.</p>
  <p><a href="https://doi.org/10.1038/s41467-019-14130-0">Microscale single-crystal tension</a> at roughly 50–60 GPa and bicrystal indentation are context only. For the single-crystal preset we use the centimetre tensile experiment below.</p>
  <div className="samples">{data.map(e=><article id={'sample-'+e.id} key={e.id} data-selected={selected===e.id}>
   <small>TIER {e.tier}　 /　 {e.tier===1?'Theoretical':e.tier===2?'Monolayer / micro':'Manufactured'}</small>
   <h3>{e.name}</h3><small>{e.method}</small>
   {e.risks&&<ul className="risks">{e.risks.map(r=><li key={r}>{r}</li>)}</ul>}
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
