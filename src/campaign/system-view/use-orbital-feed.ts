import {useCallback,useLayoutEffect,useRef,useState,type RefObject} from 'react';
import type {OrbitalEvent} from '../orbital-events.js';
import type {SiteId} from '../model.js';
import {OrbitalFeedDirector,type FeedSnapshot} from './orbital-feed.js';

export {viewForTransfer} from './orbital-feed.js';

interface FeedOptions{
  worldId:string|null;
  events:readonly OrbitalEvent[];
  site:SiteId;
  followNetwork:boolean;
  playing:boolean;
  trackedArrival?:OrbitalEvent;
  replayTrackedArrival?:boolean;
  viewport?:RefObject<HTMLElement|null>;
}

function unchanged(a:FeedSnapshot,b:FeedSnapshot){
  return a.event===b.event&&a.source===b.source&&a.phase===b.phase&&a.waiting===b.waiting&&a.skipped===b.skipped&&a.settled===b.settled;
}

export function useOrbitalFeed({worldId,events,site,followNetwork,playing,viewport,trackedArrival,replayTrackedArrival}:FeedOptions){
  const [director]=useState(()=>new OrbitalFeedDirector());
  const [snapshot,setSnapshot]=useState(()=>director.snapshot(0));
  const timer=useRef<number|undefined>(undefined), inView=useRef(true);
  const wantsPlayback=useRef(playing);
  const refresh=useCallback(function update(){
    clearTimeout(timer.current);
    const now=performance.now();
    director.setPlaying(wantsPlayback.current&&inView.current&&!document.hidden,now);
    const next=director.snapshot(now);
    setSnapshot(old=>unchanged(old,next)?old:next);
    const delay=director.nextUpdateIn(now);
    if(delay!==null)timer.current=window.setTimeout(update,delay);
  },[director]);

  useLayoutEffect(()=>{
    wantsPlayback.current=playing;
    director.observe(worldId,events,site,followNetwork,performance.now());
    refresh();
  },[director,events,site,worldId,followNetwork,playing,refresh]);

  const focus=useCallback((event:OrbitalEvent,source:'live'|'replay')=>{
    director.focus(event,source,performance.now());
    refresh();
  },[director,refresh]);
  useLayoutEffect(()=>{
    if(trackedArrival)focus(trackedArrival,replayTrackedArrival?'replay':'live');
  },[trackedArrival,replayTrackedArrival,focus]);

  useLayoutEffect(()=>{
    const element=viewport?.current;
    const observer=element&&typeof IntersectionObserver!=='undefined'?new IntersectionObserver(entries=>{
      inView.current=entries.some(e=>e.isIntersecting);
      refresh();
    }):null;
    if(element)observer?.observe(element);
    document.addEventListener('visibilitychange',refresh);
    return ()=>{
      document.removeEventListener('visibilitychange',refresh);
      observer?.disconnect();
      clearTimeout(timer.current);
    };
  },[refresh,viewport]);

  const progress=useCallback(()=>director.progress(performance.now()),[director]);
  const replay=useCallback((event:OrbitalEvent)=>{
    director.replay(event,performance.now());
    refresh();
  },[director,refresh]);
  const returnToMount=useCallback(()=>{
    director.returnToMount(performance.now());
    refresh();
  },[director,refresh]);
  return {...snapshot,progress,replay,focus,returnToMount};
}
