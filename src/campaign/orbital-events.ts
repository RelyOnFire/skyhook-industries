import {advance,isCustomerFreight,type Campaign,type SiteId} from './model.js';
import {cargoTrafficItem,mirrorTrafficItem,type TrafficId,type TrafficItem} from './traffic.js';

type Phase='departure'|'arrival';
export interface OrbitalEvent {
  id:`${TrafficId}:${Phase}`; phase:Phase; site:SiteId; day:number; flight:TrafficItem;
}

function departure(flight:TrafficItem):OrbitalEvent {
  return {id:`${flight.id}:departure`,phase:'departure',site:flight.from,day:flight.departed,flight};
}

/** Observe the same chronological engine run that updates the depots. An entire
 * cislunar flight can start and finish inside a single 30-day campaign step. */
export function advanceWithOrbitalEvents(world:Campaign,days:number,emit:(event:OrbitalEvent)=>void):Campaign {
  return advance(world,days,undefined,event=>{
    if('deployment' in event){emit(departure(mirrorTrafficItem(event.deployment)));return;}
    const flight=cargoTrafficItem(event.shipment,event.customer);
    if(event.phase==='arrival'){
      emit({id:`${flight.id}:arrival`,phase:'arrival',site:event.shipment.to,day:flight.arrival,flight});
    }else emit(departure(flight));
  });
}

/** A same-day dispatch (manual cargo, contract freight or mirrors) leaves its
 * new manifest in transit. Upgrades, blocked bookings and save-only revisions
 * never produce footage. */
export function manualOrbitalDepartures(before:Campaign,after:Campaign):OrbitalEvent[] {
  if(before.id!==after.id||before.day!==after.day)return [];
  const events:OrbitalEvent[]=[];
  if(after.nextShipment>before.nextShipment){
    for(const f of after.flights)if(f.id>=before.nextShipment)events.push(departure(cargoTrafficItem(f,isCustomerFreight(after,f))));
  }
  if(after.solar.nextDeployment>before.solar.nextDeployment){
    for(const d of after.solar.deployments)if(d.id>=before.solar.nextDeployment)events.push(departure(mirrorTrafficItem(d)));
  }
  return events;
}

/** Known launches whose payload is still in transit, for opening a saved
 * campaign. This reconstructs a past departure, never an arrival or new launch. */
export function activeOrbitalDepartures(world:Campaign,site:SiteId):OrbitalEvent[] {
  const flights=world.flights.filter(f=>f.from===site).map(f=>cargoTrafficItem(f,isCustomerFreight(world,f)));
  if(site==='mercury')flights.push(...world.solar.deployments.map(mirrorTrafficItem));
  // Manifests within each dispatch stream are appended in booking order.
  return flights.reverse().sort((a,b)=>b.departed-a.departed).map(departure);
}
