import {visibleFrames} from '../visibility.js';
import {useLayoutEffect,useRef} from 'react';
import {createPlaybackClock} from './system-view/playback.js';
import type {TrafficItem} from './traffic.js';

type Frame={id:string|null;day:number;playing:boolean;rate:number;traffic:TrafficItem[]};
type Marker={element:SVGGElement;flight:TrafficItem;lastTransform:string};
type Locate=(flight:TrafficItem,day:number)=>{x:number;y:number;angle:number};

// React owns the roster. Updating only its SVG transforms leaves the instrument
// panel, accessible titles and background chart untouched between campaign ticks.
export function useMapTrafficPlayback(enabled:boolean,frame:Frame,locate:Locate){
  const svg=useRef<SVGSVGElement>(null),latest=useRef(frame),refresh=useRef<()=>void>(()=>{});
  useLayoutEffect(()=>{latest.current=frame;});
  useLayoutEffect(()=>{
    const layer=svg.current;
    if(!enabled||!layer)return;
    const frames=visibleFrames(layer);
  const clock=createPlaybackClock(),media=matchMedia('(prefers-reduced-motion: reduce)');
    let markers:Marker[]=[],pending=0,inView=true;

    function draw(){
      pending=0;
      const {id,day,playing,rate}=latest.current;
      const moving=playing&&!media.matches&&!document.hidden&&inView;
      const visualDay=clock.sample(id,day,moving,rate,performance.now());
      for(const marker of markers){
        const {x,y,angle}=locate(marker.flight,visualDay);
        const transform='translate('+x+'px,'+y+'px) rotate('+angle+'deg)';
        if(marker.lastTransform!==transform){
          marker.element.style.transform=transform;
          marker.lastTransform=transform;
        }
      }
      if(moving&&markers.length)pending=frames.request(draw);
    }
    function sync(){
      frames.cancel(pending);
      draw();
    }
    function restart(){clock.reset();sync();}
    const observer=typeof IntersectionObserver==='undefined'?null:new IntersectionObserver(entries=>{
      const visible=entries.some(e=>e.isIntersecting);
      if(visible!==inView){inView=visible;restart();}
    });
    observer?.observe(layer);
    document.addEventListener('visibilitychange',restart);
    media.addEventListener('change',restart);
    refresh.current=()=>{
      const flights=new Map(latest.current.traffic.map(f=>[f.id,f]));
      markers=[];
      for(const node of Array.from(layer.children)){
        const element=node as SVGGElement;
        const flight=flights.get(element.dataset.trafficId as TrafficItem['id']);
        if(flight)markers.push({element,flight,lastTransform:''});
      }
      sync();
    };
    return ()=>{
      refresh.current=()=>{};frames.cancel(pending);observer?.disconnect();
      document.removeEventListener('visibilitychange',restart);media.removeEventListener('change',restart);
    };
  },[enabled,frame.id,locate]);
  useLayoutEffect(()=>{refresh.current();},[enabled,frame.id,frame.day,frame.playing,frame.rate,frame.traffic]);
  return svg;
}
