import {airlessOrbits,airlessTipFrame,type AirlessSite} from '../airless-orbit.js';
import {DEFAULT} from '../../simulation/engine.js';
import {earthOrbitRate,earthTipFrame,type CameraDesign,type EarthFrame} from '../earth-orbit.js';

// Equirectangular instrument. Break the line at ±180° instead of drawing a
// false segment across the map. The dot marks the camera's current subpoint.
export function createEarthTrack(host:HTMLElement) {
  const ns='http://www.w3.org/2000/svg';
  const box=document.createElement('div');box.className='earth-track';box.hidden=true;
  const svg=document.createElementNS(ns,'svg');svg.setAttribute('viewBox','0 0 180 90');
  svg.setAttribute('aria-hidden','true');
  const map=document.createElementNS(ns,'image');map.setAttribute('width','180');map.setAttribute('height','90');
  const equator=document.createElementNS(ns,'path');equator.setAttribute('d','M0 45h180');equator.setAttribute('class','earth-equator');
  const line=document.createElementNS(ns,'path');line.setAttribute('class','earth-trace');
  const dot=document.createElementNS(ns,'circle');dot.setAttribute('r','2.8');
  svg.append(map,equator,line,dot);box.append(svg);host.append(box);
  let last=-Infinity,lastPathTime=Infinity,lastDesign='',lastSite:AirlessSite|'earth'|undefined;
  return {box,update(now:number,seconds:number,phase:number,frame:EarthFrame,design:CameraDesign=DEFAULT,
    commissioned=true,site:AirlessSite|'earth'='earth'){
    if(box.hidden)return;
    const mountChanged=site!==lastSite;
    if(mountChanged){
      map.setAttribute('href','/textures/'+site+'-overview.webp');lastSite=site;
    }
    if(!mountChanged&&now-last<240)return;last=now;
    const o=site==='earth'?null:airlessOrbits[site];
    const n=o?.orbitalRate??earthOrbitRate(design.altitudeKm);
    const relativeRate=(o?.spinRate??2*design.tipSpeedKms/design.spanKm)-n;
    const key=[site,design.spanKm,design.altitudeKm,design.recovery,relativeRate,commissioned].join('/');
    const period=2*Math.PI/n;
    if(key!==lastDesign||Math.abs(seconds-lastPathTime)>period/120){
      lastPathTime=seconds;lastDesign=key;
      const path:string[]=[];let previous=NaN;
      for(let i=-32;i<=32;i++) {
        const dt=i/64*period,time=seconds+dt,angle=phase+relativeRate*dt;
        const p=site==='earth'?earthTipFrame(time,angle,design,!commissioned):airlessTipFrame(site,time,angle,!commissioned);
        const x=(p.longitude+180)/2,y=(90-p.latitude)/2;
        path.push((!Number.isFinite(previous)||Math.abs(x-previous)>90?'M':'L')+x.toFixed(2)+' '+y.toFixed(2));
        previous=x;
      }
      line.setAttribute('d',path.join(' '));
    }
    dot.setAttribute('cx',String((frame.longitude+180)/2));dot.setAttribute('cy',String((90-frame.latitude)/2));
  }};
}
