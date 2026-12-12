import { CARGO, SITE, isCustomerFreight, type Campaign, type Deployment, type Shipment, type SiteId } from './model.js';

/** Presentation-only identities: cargo and mirror launch numbers can overlap. */
export type TrafficId = `cargo-${number}` | `mirror-${number}`;
export interface TrafficItem {
  id: TrafficId; label: string; from: SiteId; to: SiteId | 'swarm';
  fromName: string; toName: string; mass: number;
  kind: 'materials' | 'equipment' | 'water' | 'mirrors'; cargo: string;
  mode?: 'tug' | 'tether';
  departed: number; arrival: number; customer?: boolean;
  serviceId?:number|null; contractId?:number|null;
}

export function cargoTrafficItem(flight:Readonly<Shipment>,customer:boolean):TrafficItem {
  return {id:`cargo-${flight.id}`,label:'Flight '+flight.id,from:flight.from,to:flight.to,
    fromName:SITE[flight.from].name,toName:SITE[flight.to].name,mass:flight.cargoT,customer,
    kind:flight.kind,cargo:CARGO[flight.kind],mode:flight.mode,departed:flight.departed,arrival:flight.arrival,
    serviceId:flight.serviceId,contractId:flight.contractId};
}
export function mirrorTrafficItem(deployment:Readonly<Deployment>):TrafficItem {
  return {id:`mirror-${deployment.id}`,label:'Mirror launch '+deployment.id,from:'mercury',to:'swarm',
    fromName:'Mercury',toName:'Solar swarm',mass:deployment.massT,kind:'mirrors',cargo:'Mirrors',
    departed:deployment.departed,arrival:deployment.arrival};
}
export function trafficItems(world: Campaign): TrafficItem[] {
  return [
    ...world.flights.map(f=>cargoTrafficItem(f,isCustomerFreight(world,f))),
    ...world.solar.deployments.map(mirrorTrafficItem),
  ].sort((a,b)=>a.arrival-b.arrival||a.id.localeCompare(b.id));
}
