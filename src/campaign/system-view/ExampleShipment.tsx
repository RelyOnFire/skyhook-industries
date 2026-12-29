import {useEffect,useRef,useState} from 'react';
import {createCampaign,dispatch,type SiteId} from '../model.js';
import {advanceWithOrbitalEvents,type OrbitalEvent} from '../orbital-events.js';
import {trafficItems} from '../traffic.js';
import SystemView from './SystemView.js';
import OrbitalView from './OrbitalView.js';

function exampleShipment(){
  const network=createCampaign('camera-example','Example flight');
  network.ports.phobos.level=1;
  const departure=dispatch(network,'earth','phobos',3,'tether','equipment');
  const manifests=trafficItems(departure),flight=manifests[0];
  const events:OrbitalEvent[]=[];
  const destination=advanceWithOrbitalEvents(departure,flight.arrival-departure.day,event=>events.push(event));
  const arrival=events.find(event=>event.flight.id===flight.id&&event.phase==='arrival');
  if(!arrival)throw Error('Missing receipt for the example shipment.');
  return {departure,manifests,flight,destination,arrival};
}

// The public camera follows one ephemeral dispatch through the ordinary freight
// and receiving-camera models. It never opens a campaign save.
export default function ExampleShipment({startExpanded,onExit,onSite}:{
  startExpanded:boolean;onExit:()=>void;onSite:(site:SiteId)=>void;
}){
  const [trip]=useState(exampleShipment);
  const [day,setDay]=useState(trip.departure.day);
  const [running,setRunning]=useState(()=>!matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [expanded,setExpanded]=useState(startExpanded);
  const host=useRef<HTMLDivElement>(null);
  const rate=(trip.flight.arrival-trip.departure.day)/16;
  const landed=day>=trip.flight.arrival;

  useEffect(()=>{
    const node=host.current;
    if(!node||!running||landed)return;
    let visible=expanded||typeof IntersectionObserver==='undefined';
    let timer:number|undefined;
    function schedule(){
      window.clearInterval(timer);
      if(document.hidden||!(expanded||visible))return;
      timer=window.setInterval(()=>setDay(previous=>Math.min(trip.flight.arrival,previous+rate)),1000);
    }
    const observer=typeof IntersectionObserver==='undefined'?null:new IntersectionObserver(entries=>{
      visible=entries.some(entry=>entry.isIntersecting);schedule();
    });
    observer?.observe(node);
    document.addEventListener('visibilitychange',schedule);schedule();
    return ()=>{window.clearInterval(timer);observer?.disconnect();document.removeEventListener('visibilitychange',schedule);};
  },[expanded,running,landed,trip,rate]);

  function flyAgain(full:boolean){
    setExpanded(full);setDay(trip.departure.day);setRunning(true);
  }
  return <div ref={host}>
    {landed?<OrbitalView world={trip.destination} site="phobos" sites={['earth','moon','phobos','mercury','ceres']}
      onSite={onSite} onSystem={onExit} playing={running} rate={1} exampleReceipt clockDisabled
      events={[trip.arrival]} traffic={[]} trackedArrival={trip.arrival} startExpanded={expanded}
      receiptControls={full=><><button type="button" onClick={()=>flyAgain(full)}>Fly example again</button>
        <button type="button" onClick={onExit}>Exit example</button></>}/>
    :<SystemView world={{...trip.departure,day}} selected="earth" onSelect={onSite} traffic={trip.manifests}
      tracked={trip.flight.id} onArrival={()=>setDay(trip.flight.arrival)} playing={running} daysPerSecond={rate}
      onOrbital={onSite} onChart={onExit} startExpanded={expanded} onExpandChange={setExpanded}
      exampleControls={()=><><button type="button" onClick={()=>setRunning(value=>!value)}>{running?'Pause example':'Play example'}</button>
        <button type="button" onClick={()=>{setRunning(true);setDay(trip.flight.arrival);}}>Watch arrival</button>
        <button type="button" onClick={onExit}>Exit example</button></>}/>}
  </div>;
}
