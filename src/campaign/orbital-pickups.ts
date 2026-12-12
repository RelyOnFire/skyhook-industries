import {advance, isCustomerFreight, LIMITS, routeFor, SITE, type Campaign, type SiteId} from './model.js';
import {activeOrbitalDepartures, advanceWithOrbitalEvents, type OrbitalEvent} from './orbital-events.js';
import {cargoTrafficItem} from './traffic.js';

const LOOKAHEAD_DAYS = 365;
const EPS = 1e-8;
export interface PickupForecast {
  event: OrbitalEvent | null;
  throughDay: number;
  reason: string;
}
const forecasts = new WeakMap<Campaign, Map<SiteId, PickupForecast>>();
const fmt = (n: number) => n.toLocaleString('en-US', {maximumFractionDigits: 1});

export function lastLocalPickup(world: Campaign, site: SiteId, events: readonly OrbitalEvent[]) {
  let recent: OrbitalEvent | null = null;
  for (let i=events.length-1;i>=0;i--) {
    if (events[i].site === site && events[i].flight.mode === 'tether') {recent = events[i]; break;}
  }
  const launch = activeOrbitalDepartures(world, site).find(event => event.flight.mode === 'tether');
  return launch && (!recent || launch.day > recent.day) ? launch : recent ?? null;
}

function project(world: Campaign, site: SiteId): PickupForecast {
  let end = Math.min(LIMITS.days, world.day + LOOKAHEAD_DAYS);
  const empty = (reason: string): PickupForecast => ({event: null, throughDay: end, reason});
  if (world.day >= LIMITS.days) return empty('The campaign has reached its final day.');
  if (!world.ports[site].level) return empty('Commission the '+SITE[site].facility.toLowerCase()+' here to receive tether flights.');
  const local = world.services.filter(s => s.mode === 'tether' && (s.from === site || s.to === site));
  const scheduled = local.filter(s => s.enabled);
  const incoming = world.flights.filter(f => f.mode === 'tether' && f.to === site && f.arrival <= LIMITS.days)
    .sort((a, b) => a.arrival - b.arrival || a.id - b.id)[0];
  if (incoming) end = Math.max(end, incoming.arrival);
  const earliest = scheduled.reduce((day, s) => {
    const route = routeFor(s.from, s.to);
    return Math.min(day, s.nextDay + (s.from === site ? 0 : route.coastDays + route.handlingDays));
  }, Infinity);
  if (incoming && incoming.arrival <= earliest + EPS) {
    const flight = cargoTrafficItem(incoming, isCustomerFreight(world, incoming));
    const event: OrbitalEvent = {id: `${flight.id}:arrival`, phase: 'arrival', site, day: flight.arrival, flight};
    return {event, throughDay: event.day, reason: ''};
  }
  if (!scheduled.length) {
    if (local.length) return empty('Local tether services are paused. Resume a service to schedule a pickup.');
    return empty('No tether pickup is booked here. In Send cargo, choose a commissioned destination and Tether corridor to dispatch or schedule a flight.');
  }
  if (earliest > LIMITS.days) return empty('No scheduled pickup can reach this outpost by the final day of the campaign.');
  if (earliest > end) return empty('Earliest possible scheduled pickup is Day '+fmt(earliest)+'.');
  const ids = new Set(scheduled.map(s => s.id));
  let blocked = '';
  // The actual engine resolves shared stock, priorities, incoming deliveries,
  // contract deadlines and cooldowns. Probe a short interval first, since
  // active depots usually have an appointment in the next few game days.
  const probe = Math.min(end, earliest + 3);
  for (const toDay of new Set([probe, Math.min(end, earliest + 30), end])) {
    let event: OrbitalEvent | null = null;
    advance(world, toDay - world.day, attempt => {
      if (!blocked && attempt.kind === 'service' && ids.has(attempt.serviceId)) blocked = 'Service '+attempt.serviceId+' on Day '+fmt(attempt.day)+' — '+attempt.reason;
    }, transfer => {
      if (event || !('shipment' in transfer) || transfer.shipment.mode !== 'tether') return;
      const {shipment, phase} = transfer;
      if ((phase === 'arrival' ? shipment.to : shipment.from) !== site) return;
      const flight = cargoTrafficItem(shipment, transfer.customer);
      event = {id: `${flight.id}:${phase}`, phase, site, day: phase === 'arrival' ? flight.arrival : flight.departed, flight};
    });
    if (event) return {event, throughDay: toDay, reason: ''};
  }
  return empty('No tether pickup through Day '+fmt(end)+'. '+(blocked || 'Check the local service schedule.'));
}

export function forecastLocalPickup(world: Campaign, site: SiteId) {
  let bySite = forecasts.get(world);
  if (!bySite) {bySite = new Map(); forecasts.set(world, bySite);}
  const known = bySite.get(site);
  if (known) return known;
  const forecast = project(world, site);
  bySite.set(site, forecast);
  return forecast;
}

/** Only ordinary clock advancement inherits a prediction. A dispatch, service
 * edit, supply action or imported save immediately gets its own forecast. */
export function advanceCameraClock(world: Campaign, days: number, emit: (event: OrbitalEvent) => void) {
  const next = advanceWithOrbitalEvents(world, days, emit);
  const known = forecasts.get(world);
  if (known) {
    const future = new Map([...known].filter(([, f]) => f.event ? f.event.day > next.day + EPS : f.throughDay - next.day > 30));
    if (future.size) forecasts.set(next, future);
  }
  return next;
}

/** Recheck the promised handoff while performing the ordinary campaign step.
 * A stale button cannot advance the clock to an unrelated delivery. */
export function advanceToPickup(world: Campaign, target: OrbitalEvent, emit: (event: OrbitalEvent) => void) {
  const stale = 'The pickup timetable changed. Check the next pickup again.';
  if (target.flight.mode !== 'tether' || target.day <= world.day || target.day > LIMITS.days) throw Error(stale);
  const events: OrbitalEvent[] = [];
  const next = advanceCameraClock(world, target.day - world.day, event => events.push(event));
  const actual = events.find(event => event.id === target.id && event.site === target.site && Math.abs(event.day-target.day) < EPS &&
    event.flight.mode === 'tether' && event.flight.from === target.flight.from && event.flight.to === target.flight.to &&
    event.flight.kind === target.flight.kind && event.flight.mass === target.flight.mass);
  if (!actual) throw Error(stale);
  events.forEach(emit);
  return {world: next, event: actual};
}
