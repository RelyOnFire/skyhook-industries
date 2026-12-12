import {observeActivity} from '../visibility.js';
import {useEffect,useRef,useState} from 'react';
import {forecastNetwork} from './forecast.js';
import type {Campaign} from './model.js';

type Outlook=ReturnType<typeof forecastNetwork>;

// The ongoing objective reruns 90 days of industrial activity on each campaign
// tick. Run that projection away from the render thread while players are flying.
export function useOngoingForecast(world:Campaign,enabled:boolean){
  const [visible,setVisible]=useState(false);
  useEffect(()=>{
    const owner=document.querySelector('.ops-next');
    if(owner)return observeActivity(owner,setVisible);
  },[]);
  const [result,setResult]=useState<{id:string;outlook:Outlook}|null>(null);
  const worker=useRef<Worker|null>(null),sequence=useRef(0);
  useEffect(()=>{
    if(!enabled||!visible)return;
    try{worker.current=new Worker(new URL('./forecast-worker.ts',import.meta.url),{type:'module'});}catch{}
    return ()=>{worker.current?.terminate();worker.current=null;};
  },[enabled,visible]);
  useEffect(()=>{
    if(!enabled||!visible)return;
    const job=++sequence.current;
    let active=true,timer:number|undefined;
    function receive(outlook:Outlook){if(active)setResult({id:world.id,outlook});}
    function fallback(){
      worker.current?.terminate();worker.current=null;
      timer=window.setTimeout(()=>{if(active)receive(forecastNetwork(world,90));},0);
    }
    const running=worker.current;
    if(running){
      running.onmessage=({data}:{data:{sequence:number;outlook:Outlook}})=>{if(data.sequence===job)receive(data.outlook);};
      running.onerror=fallback;
      try{running.postMessage({world,sequence:job});}catch{fallback();}
    }else fallback();
    return ()=>{active=false;clearTimeout(timer);if(running){running.onmessage=null;running.onerror=null;}};
  },[world,enabled,visible]);
  return enabled&&result?.id===world.id?result.outlook:null;
}
