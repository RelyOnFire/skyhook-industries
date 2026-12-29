import {useEffect,useMemo,useState} from 'react';
import {initial,poweredTrial,departure,fields,query,readScenario,valid,type Key,type Scenario} from '../simulation/transport.js';
import {campaign,recover,momentumBudget,verdict,type Recovery,type Target,type Trace} from '../simulation/recovery.js';

const scenarios:Record<string,Scenario>={
  'Earth reference':initial,
  '150 km pickup':{...initial,altitude:150},
  'Coast after release':{...poweredTrial,power:0},
  'Powered trial':poweredTrial
};
const groups:[string,Key[]][]=[
  ['Pickup & line',['altitude','pickup','load','strength','limit']],
  ['External actuators',['force','couple','power','efficiency']],
  ['Depot module',['propShare','impulse']]
];
const format=(v:number,d=1)=>Number(v.toFixed(d)).toLocaleString('en-US',{maximumFractionDigits:d});
const minutes=(t:number)=>format(t/60,2)+' min';
const km=(v:number)=>format(v)+' km';
const scale=(v:number)=>Math.abs(v)<.00001?'0':v.toExponential(3);
// Engine-specific rounding in the last bits of conserved quantities can
// change the displayed residual during hydration. Report an absolute bound.
const balance=(v:number)=>Math.abs(v)<1e-10?'below 1e−10':Math.abs(v).toExponential(2);
const modes={direct:'Mars departure',depot:'400 km depot'};
const plots={
  clearance:['Lowest point','km'],phase:['Swing from nadir','°'],spin:['Spin speed at tip','km/s'],
  perigee:['Centroid perigee','km'],electrical:['Bus energy','MWh']
} as const;
type Plot=keyof typeof plots;
function Graph({r}:{r:Recovery}){
  const [metric,select]=useState<Plot>('clearance');
  const [index,focus]=useState(-1);
  const frames=r.frames;
  const i=index===-1?frames.length-1:Math.min(index,frames.length-1);
  const active=frames[i];
  const values=frames.map(v=>v[metric]);
  const low=Math.min(...values,...(metric==='clearance'?[120]:[]));
  const high=Math.max(...values,...(metric==='clearance'?[120]:[]));
  const pad=Math.max((high-low)*.1,.01);
  const max=high+pad,min=low-pad;
  const x=(t:number)=>100*t/Math.max(1,r.end.time);
  const y=(value:number)=>100*(max-value)/(max-min);
  const line=frames.map((v,j)=>(j?'L':'M')+x(v.time).toFixed(4)+' '+y(v[metric]).toFixed(4)).join(' ');
  return <div className="tr-panel rc-chart">
    <div className="tr-top"><h3>Flight trace</h3>
      <select aria-label="Trace quantity" value={metric} onChange={e=>select(e.target.value as Plot)}>
        {Object.entries(plots).map(([k,[name]])=><option key={k} value={k}>{name}</option>)}
      </select>
    </div>
    <div className="rc-read"><span>{minutes(active.time)} · {active.loaded?'Attached':'Released'}</span>
      <b>{format(active[metric],3)} {plots[metric][1]}</b></div>
    <div className="rc-drawing" onClick={e=>{
      const rect=e.currentTarget.getBoundingClientRect(),at=(e.clientX-rect.left)/rect.width*r.end.time;
      focus(frames.reduce((k,v,j)=>Math.abs(v.time-at)<Math.abs(frames[k].time-at)?j:k,0));
    }}>
      {[0,.25,.5,.75,1].map(n=><span className="rc-tick" key={n} style={{top:n*100+'%'}}>{format(max-(max-min)*n,2)}</span>)}
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        {metric==='clearance'&&<rect x="0" y={y(120)} width="100" height={100-y(120)} fill="#f2975920"/>}
        {r.release&&<rect x={x(r.release.time)} y="0" width={100-x(r.release.time)} height="100" fill="#6bd8b511"/>}
        <path d={line} fill="none" stroke="#77ded3" strokeWidth="2.5" vectorEffect="non-scaling-stroke"/>
      </svg>
      {r.release&&<i className="rc-mark" style={{left:x(r.release.time)+'%'}}/>}
      {r.passes.map(p=><i key={p.time} className="rc-mark rc-pass" style={{left:x(p.time)+'%'}}/>)}
      <i className="tr-cursor" style={{left:x(active.time)+'%'}}/>
      <i className="tr-dot" style={{left:x(active.time)+'%',top:y(active[metric])+'%',background:'#fff'}}/>
    </div>
    <div className="rc-scrub"><input type="range" min="0" max={frames.length-1} value={i}
      aria-label="Inspect flight sample" aria-valuetext={minutes(active.time)} onChange={e=>focus(Number(e.target.value))}/>
      <div className="tr-top"><span>Pickup · 0 min</span><span>{minutes(r.end.time)}</span></div></div>
    <p className="tr-info">Scrub the trace to inspect a sample. {metric==='clearance'&&'Amber marks the region below 120 km. '}
      {r.release&&'The gold line marks release. Dotted lines mark later tip passes.'}</p>
  </div>;
}

function Record({r,a}:{r:Recovery;a:Scenario}){
  const bound=momentumBudget(r);
  const events:[string,Trace][]=[['Before contact',r.initial],['Matched pickup',r.capture]];
  if(r.release)events.push(['After release',r.release]);
  r.passes.forEach((v,i)=>events.push(['Pass '+(i+1),v]));
  if(r.passes.at(-1)?.time!==r.end.time)events.push(['End of run',r.end]);
  return <>
    <div className="rc-pair">
      <Graph r={r}/>
      <div className="tr-panel rc-data">
        <h3>Recovery budget</h3>
        <dl>
          <div><dt>Dry mass</dt><dd>{format(r.mass)} t</dd></div>
          <div><dt>Minimum clearance</dt><dd>{km(r.minHeight)}</dd></div>
          <div><dt>Release</dt><dd>{r.release?minutes(r.release.time):'Not reached'}</dd></div>
          <div><dt>Time after release</dt><dd>{r.release?minutes(r.end.time-r.release.time):'—'}</dd></div>
          <div><dt>Payload energy gain</dt><dd>{r.release?format(r.cargoWork,2)+' MWh':'—'}</dd></div>
          <div><dt>Electrical input</dt><dd>{format(r.electrical,2)} MWh</dd></div>
          <div><dt>External work, net</dt><dd>{format(r.work,2)} MWh</dd></div>
          <div><dt>Thrust impulse</dt><dd>{format(r.impulse/1e6,2)} MN·s</dd></div>
          <div><dt>Spin impulse, absolute</dt><dd>{format(r.torqueImpulse/1e12,2)} TN·m·s</dd></div>
        </dl>
        {r.release ? <p>{r.target==='direct'?'Earth departure energy reached. Transfer direction remains open.':
          'Depot braking requires '+format(r.burn,0)+' m/s. '+format(Math.max(0,r.fuel),2)+' t remain before storage losses.'}</p> :
          <p>Reboost starts after release. Raising the power or force limit alone cannot fix this first swing.</p>}
        {r.mass>a.limit&&<p className="tr-caution">Exceeds the {format(a.limit)+' t'} dry mass ceiling. Excluded from pricing.</p>}
      </div>
    </div>
    {bound&&<div className="tr-panel rc-record">
      <h3>Could the Flight Studio conductors do it?</h3>
      <p>The cargo takes away <strong>{scale(r.transferH)} kg·m²/s</strong> of angular momentum.
        Two {bound.edLengthKm} km conductors at {bound.edCurrentA} A each need at least <strong>{format(bound.seconds/86400,2)} days</strong> to replace that much, even with ideal alignment in the E0 dipole field above 120 km.</p>
      {r.release&&r.status==='recovered'&&bound.amps!==null&&<p>To match this run’s {minutes(r.end.time-r.release.time)} recovery, the same conductor lengths would need at least <strong>{format(bound.amps,0)} A each</strong>. The simulated actuators have no plasma or conductor limits.</p>}
      <p className="tr-info">This is an optimistic torque bound for a different actuator. It does not show that the rotor can stay aloft for that long or that the required current is achievable.</p>
    </div>}
    <div className="tr-panel rc-record">
      <h3>Orbit and spin through the handoff</h3>
      <p>Perigee here describes the instantaneous orbit of the centre of mass. Clearance measures the actual lowest point along the tether. The centre moves when cargo joins or leaves, while the hardware keeps its velocity.</p>
      <div className="rc-table" role="region" aria-label="Flight events, scroll for velocities" tabIndex={0}>
        <table>
          <thead><tr>{['Event','Time','Centre altitude','Centre perigee','Clearance','Spin at tip','Radial speed','Along-track'].map(n=><th key={n}>{n}</th>)}</tr></thead>
          <tbody>{events.map(([name,v])=><tr key={name}>
            <th>{name}</th><td>{minutes(v.time)}</td><td>{km(v.altitude)}</td><td>{km(v.perigee)}</td><td>{km(v.clearance)}</td>
            <td>{format(v.spin*1000,1)} m/s</td><td>{format(v.radial,1)} m/s</td><td>{format(v.tangential,1)} m/s</td>
          </tr>)}</tbody>
        </table>
      </div>
      {r.release&&<p>At the end, the rotor still needs {format(r.energyGap,3)} MWh and {scale(r.angularGap)} kg·m²/s to match the design. Negative values mean a surplus.</p>}
      <p className="tr-info">Relative balance errors after accounting for the cargo and actuators · energy {balance(r.energyResidual)} · angular momentum {balance(r.angularResidual)}.</p>
    </div>
  </>;
}

export default function RecoveryLab(){
  const [a,set]=useState(initial);
  const [target,route]=useState<Target>('direct');
  const [cycle,pick]=useState(0);
  const [name,preset]=useState('Earth reference');
  const [note,say]=useState('');
  const [dirty,flag]=useState(false);
  const [revision,reset]=useState(0);
  function load(value:Scenario,n:string){
    set(value);preset(n);pick(0);flag(false);say('');reset(k=>k+1);
  }
  useEffect(()=>{
    if(!location.search)return;
    const value=readScenario(location.search);
    if(value)load(value,'');
    else say('Invalid scenario. Showing the Earth reference.');
    if(new URLSearchParams(location.search).get('target')==='depot')route('depot');
  },[]);
  const result=useMemo(()=>campaign(a,target,departure),[a,target]);
  const empty=useMemo(()=>recover(a,'direct',departure,{empty:true}),[a]);
  const r=result.cycles[cycle]??result.cycles[0];
  const first=result.cycles[0];
  const costLink='/research/transport-economics/?'+query({...a,checked:1});
  async function share(){
    const url=new URL(location.href);
    url.search=query(a)+'&target='+target;url.hash='';
    try {await navigator.clipboard.writeText(url.href);say('Scenario link copied.');}
    catch {say(url.href);}
  }
  return <>
    <div className="tr-toolbar">
      <div>{Object.entries(scenarios).map(([n,s])=><button key={n} aria-pressed={name===n} onClick={()=>load(s,n)}>{n}</button>)}</div>
      <div><button onClick={share}>Copy link</button><a href="#controls">Edit inputs ↓</a></div>
    </div>
    {note&&<p role="status">{note}</p>}
    <div id="result" className="tr-panel rc-status">
      <div className="tr-top"><div className="tr-switch">
        {(['direct','depot'] as const).map(k=><button key={k} aria-pressed={target===k} onClick={()=>{route(k);pick(0);say('');}}>{modes[k]}</button>)}
      </div><span className="tr-kicker">{result.cycles.filter(c=>c.status==='recovered').length} / 3 recovered</span></div>
      <h2 aria-live="polite" className={result.error?'rc-stop':'rc-ok'}>{result.error||'Three consecutive recoveries'}</h2>
      <p>{format(a.load,2)} t at {km(a.altitude)} · {format(a.pickup,3)} km/s inertial · {format(a.strength,3)} MJ/kg allowable · {format(a.power,2)} MW</p>
      {first.status==='turn'?<p>The loaded arm turns back at <strong>{format(first.maxPhase)}°</strong> from local vertical after {minutes(first.end.time)}.
        {empty.status==='turn'?' Empty, the same rotor turns back at '+format(empty.maxPhase)+'°. Gravity slows the swing even without cargo.':' The empty control reaches '+format(empty.maxPhase)+'°.'}</p>:
        <p>{result.error?'Inspect the last attempted cycle to find the limiting event.':
          'The slowest pickup-to-pickup cycle takes '+minutes(result.spacing*3600)+'. This assumes ideal external force and torque.'}
          {' '}The empty rotor reaches {format(empty.maxPhase)}° on its first swing.</p>}
      {result.cycles.some(c=>c.minHeight<120)&&<p className="tr-caution"><strong>Below the 120 km Flight Studio cutoff.</strong> The vacuum trace continues for diagnosis only. Atmospheric drag and heating would change the motion. This case cannot qualify for reuse.</p>}
      <a href={costLink}>Price these inputs with recovery required →</a>
    </div>
    <div className="tr-toolbar">
      <div>{result.cycles.map((c,i)=><button key={i} aria-pressed={i===cycle} onClick={()=>pick(i)}>Cycle {i+1} · {minutes(c.end.time)}</button>)}</div>
      <span>{verdict[r.status]}</span>
    </div>
    <Record key={revision+target+cycle} r={r} a={a}/>
    <section id="controls">
      <h2>Design a recovery trial</h2>
      <p>Set the pickup, then choose the external force, torque and electrical power available after release. The tip pair budget is the sum of two equal and opposite forces. The powered preset is a demanding hypothetical test.</p>
      <form key={revision} onInput={()=>flag(true)} onSubmit={e=>{
        e.preventDefault();
        const data=new FormData(e.currentTarget), next={...a};
        for(const [,group] of groups)for(const k of group){
          const value=Number(data.get(k));
          if(!valid(k,value))return;
          next[k]=value;
        }
        load(next,'');
        document.getElementById('result')?.scrollIntoView();
      }}>
        <div className="tr-ledger-grid">{groups.map(([group,list])=><div key={group} className="tr-panel">
          <h3>{group}</h3>
          {list.map(k=><label key={k} className="tr-field"><span>{fields[k][3]}</span><span className="tr-entry">
            <input name={k} type="number" step="any" min={fields[k][1]} max={fields[k][2]} defaultValue={a[k]} required/>
            <span>{fields[k][4]}</span></span></label>)}
          {group==='Depot module'&&<p>Used only for the 400 km depot. Each module pays for its braking burn before passing propellant to storage.</p>}
        </div>)}</div>
        <div className="tr-toolbar"><button type="submit">Run recovery trial ↑</button>
          {dirty&&<span role="status">Results and links still use the last run.</span>}</div>
      </form>
    </section>
  </>;
}
