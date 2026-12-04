import {useEffect, useRef, useState, type KeyboardEvent, type PointerEvent} from 'react';
import {SITE, tetherCapacity, type Campaign, type SiteId} from '../model.js';
import {createOrbitalCamera, type OrbitalShot} from './orbital-camera.js';
import './system-view.css';
import './orbital-view.css';

type Props = {
  world:Campaign|null; site:SiteId; sites:SiteId[]; playing:boolean; rate:number;
  onSite:(site:SiteId)=>void; onSystem:()=>void;
};
const home={yaw:0,pitch:0,zoom:1};
const clamp=(value:number,min:number,max:number)=>Math.min(max,Math.max(min,value));
const mounts:Record<SiteId,string>={
  earth:'Rotovator', moon:'Lunavator', phobos:'Anchor hub', mercury:'Rotovator', ceres:'Rotovator',
};

export default function OrbitalView({world,site,sites,playing,rate,onSite,onSystem}:Props){
  const host=useRef<HTMLDivElement>(null), panel=useRef<HTMLDialogElement>(null), expandButton=useRef<HTMLButtonElement>(null);
  const camera=useRef<ReturnType<typeof createOrbitalCamera>|null>(null);
  const drag=useRef<{x:number;y:number;yaw:number;pitch:number}|null>(null);
  const [pose,setPose]=useState(home), [expanded,setExpanded]=useState(false), [failed,setFailed]=useState(false);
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
  const commissioned=world?world.ports[site].level>0:site==='earth';
  const shot=useRef<OrbitalShot>({site,commissioned,day:0,playing:moving,rate,...pose});
  shot.current={site,commissioned,day:world?.day??0,playing:moving,rate,...pose};
  useEffect(()=>{
    if(!host.current)return;
    try{camera.current=createOrbitalCamera(host.current,()=>shot.current);}
    catch{setFailed(true);}
    return ()=>{camera.current?.dispose();camera.current=null;};
  },[]);
  useEffect(()=>camera.current?.invalidate(),[pose,site,commissioned,moving,world?.day,rate,expanded]);
  function toggleExpanded(){
    const node=panel.current;if(!node)return;
    node.close();
    if(expanded){node.show();setExpanded(false);expandButton.current?.focus({preventScroll:true});}
    else{node.showModal();setExpanded(true);}
  }
  function changeSite(next:SiteId){setPose(home);drag.current=null;onSite(next);}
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
  const name=SITE[site].name;
  return <dialog open ref={panel} role={expanded?'dialog':'region'} aria-label={expanded?'Expanded orbital camera':'Onboard camera controls'}
    className={'orbital-panel'+(expanded?' orbital-expanded':'')} onCancel={e=>{e.preventDefault();if(expanded)toggleExpanded();}}>
    <div className="orbital-screen">
      <div className="orbital-host" ref={host} role="img" aria-label={name+' orbital camera'} tabIndex={0}
        aria-description="Drag or use the arrow keys to aim the camera. Use plus and minus to zoom."
        onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={()=>{drag.current=null;}}
        onLostPointerCapture={()=>{drag.current=null;}} onKeyDown={keyDown}/>
      <div className="orbital-slate"><span>Onboard camera</span><strong>{site==='phobos'?'Phobos · Mars orbit':name+' orbit'}</strong></div>
      {(failed)&&<div className="system-error">Camera unavailable. <button onClick={onSystem}>Open 3D system</button></div>}
    </div>
    <div className="orbital-console">
      <label className="orbital-target">Camera mount<select aria-label="3D camera target" value={site} onChange={e=>changeSite(e.target.value as SiteId)}>
        {sites.map(id=><option key={id} value={id}>{SITE[id].name} · {(world?world.ports[id].level>0:id==='earth')?mounts[id]:'Survey camera'}</option>)}
      </select></label>
      <div className="orbital-tools">
        <button type="button" onClick={()=>setMotionOverride(!moving)}>{moving?'Pause camera':'Play camera'}</button>
        <button type="button" aria-label="Zoom out" disabled={pose.zoom<=.7} onClick={()=>zoom(.8)}>−</button>
        <button type="button" aria-label="Zoom in" disabled={pose.zoom>=2.15} onClick={()=>zoom(1.25)}>+</button>
        <button type="button" onClick={()=>setPose(home)}>Reset angle</button>
        <button type="button" ref={expandButton} onClick={toggleExpanded}>{expanded?'Close expanded view':'Expand'}</button>
      </div>
    </div>
    <p className="orbital-caption">{commissioned
      ?(site==='phobos'?'Mounted at the Phobos anchor hub.':'Mounted beside the tether fairlead.')
      :'Survey camera · tether awaiting construction.'} {world&&commissioned?'Campaign payload capacity '+tetherCapacity(world,site)+' t. ':''}
      This simulated view plays independently of campaign speed. <a href="/lab/method/#imagery">Imagery credits</a></p>
  </dialog>;
}
