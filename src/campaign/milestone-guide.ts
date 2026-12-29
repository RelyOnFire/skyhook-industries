import {CARGO, SITE, LIMITS, isCustomerFreight, serviceFlightPlan, type Campaign, type CargoKind, type SiteId} from './model.js';

type Action={label:string;run:()=>void};
type Plan=(from:SiteId,to:SiteId,kind:CargoKind,mass:number)=>void;
const fmt=(n:number)=>n.toLocaleString('en-US',{maximumFractionDigits:2});

export function milestoneGuide(w:Campaign,index:number,prepare:Plan,focus:(id:SiteId)=>void):{status:string;action?:Action;href?:string;label?:string}|undefined{
  const flights=w.flights.filter(f=>!isCustomerFreight(w,f));
  const stock=(site:SiteId,kind:CargoKind)=>kind==='equipment'?w.ports[site].equipmentT:w.ports[site].materialsT;
  const inbound=(site:SiteId,kind:CargoKind)=>flights.filter(f=>f.to===site&&f.kind===kind).reduce((sum,f)=>sum+f.cargoT,0);
  const ship=(from:SiteId,to:SiteId,kind:CargoKind,mass:number,label='Plan '+CARGO[kind].toLowerCase()):Action=>
    ({label,run:()=>prepare(from,to,kind,mass)});
  const visit=(site:SiteId):Action=>({label:'Open '+SITE[site].name+' outpost',run:()=>focus(site)});
  function supply(site:SiteId,material:number,equipment=0){
    const lines:string[]=[];
    let action:Action|undefined,waiting=false;
    for(const kind of ['materials','equipment'] as const){
      const need=kind==='materials'?material:equipment;
      if(!need)continue;
      const have=stock(site,kind),coming=inbound(site,kind),missing=need-have-coming;
      lines.push(fmt(have)+' / '+need+' t '+CARGO[kind].toLowerCase()+(coming?' (+'+fmt(coming)+' t inbound)':''));
      if(missing>1e-8&&!action)action=ship('earth',site,kind,missing);
      if(have<need)waiting=true;
    }
    const step=action?'':waiting?' · Advance time for delivery.':' · Ready to build.';
    return {status:SITE[site].name+' · '+lines.join(' · ')+step,action:action??visit(site)};
  }
  if(index===0)return supply('moon',30);
  if(index===2)return supply('phobos',30);
  if(index===3)return supply(w.ports.phobos.materialsT+inbound('phobos','materials')>w.ports.moon.materialsT+inbound('moon','materials')?'phobos':'moon',60);
  if(index===4)return supply('moon',20,5);
  if(index===1||index===5){
    const to=index===1?'earth':'phobos';
    const flight=flights.find(f=>f.from==='moon'&&f.to===to&&(index===1||f.kind==='materials'));
    if(flight)return {status:'Advance time to Day '+fmt(flight.arrival)+' for delivery.',action:visit(to)};
    const p=w.ports.moon,kind=index===1&&p.materialsT<1&&p.equipmentT>=1?'equipment':'materials';
    if(stock('moon',kind)<1){
      if(inbound('moon',kind))return {status:'Advance time until the incoming lunar supplies arrive.',action:visit('moon')};
      if(p.industry&&p.equipmentT>=.05)return {status:'Advance one day for the lunar processor to produce material.',action:visit('moon')};
      return {status:'First replenish the Moon from Earth.',action:ship('earth','moon','materials',10)};
    }
    return {status:'Moon · '+fmt(stock('moon',kind))+' t '+CARGO[kind].toLowerCase()+' available',action:ship('moon',to,kind,Math.min(10,Math.floor(stock('moon',kind))),'Plan Moon → '+SITE[to].name)};
  }
  if(index===6){
    const score=(s:Campaign['services'][number])=>Math.min(3,s.dispatched)+Number(s.deliveredT>0);
    const service=w.services.filter(s=>s.from==='moon'&&s.to==='phobos'&&s.kind==='materials')
      .sort((a,b)=>score(b)-score(a)||Number(b.enabled)-Number(a.enabled))[0];
    if(!service){
      if(w.services.length>=LIMITS.services)return {status:'All service slots are full. Review your schedules before adding a route.',href:'#schedules-heading',label:'Review services'};
      return {status:'0 / 3 departures · 0 / 1 delivery · Set a repeat interval and choose Schedule service.',
        action:ship('moon','phobos','materials',10,'Set up service')};
    }
    const arrival=w.flights.find(f=>f.serviceId===service.id);
    const hint=service.dispatched>=3&&arrival?'Advance to Day '+fmt(arrival.arrival)+' for delivery.':
      !service.enabled?'Service paused. Check the schedule.':
      (serviceFlightPlan(w,service).reason.split('. ')[0]||'Next departure attempt on Day '+fmt(service.nextDay)+'.');
    return {status:'Service #'+service.id+' · '+service.dispatched+' / 3 departures · '+Number(service.deliveredT>0)+' / 1 delivery · '+hint,
      href:'#service-'+service.id,label:'View service #'+service.id};
  }
  if(index===7){
    if(!w.ports.phobos.industry)return supply('phobos',20,5);
    const p=w.ports.phobos;
    const action=p.materialsT<.5?ship('moon','phobos','materials',10):p.equipmentT<.02?ship('earth','phobos','equipment',10):visit('phobos');
    return {status:fmt(w.marsOperations)+' / 100 points · Each day uses 0.5 t construction material and 0.02 t equipment.',action};
  }
  if(index===8&&w.solar.unlocked)return supply('mercury',w.ports.mercury.level?20:30,w.ports.mercury.level?5:0);
}
