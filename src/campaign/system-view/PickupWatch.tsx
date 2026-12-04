import {useMemo} from 'react';
import type {Campaign, SiteId} from '../model.js';
import type {OrbitalEvent} from '../orbital-events.js';
import {forecastLocalPickup, lastLocalPickup} from '../orbital-pickups.js';
import './pickup-watch.css';

type Props = {
  world: Campaign;
  site: SiteId;
  events: readonly OrbitalEvent[];
  disabled?: boolean;
  onWatchPickup?: (target: OrbitalEvent) => Promise<OrbitalEvent | null>;
  onShowPickup: (event: OrbitalEvent, source: 'live' | 'replay') => void;
};
const day = (value: number) => value.toLocaleString('en-US', {maximumFractionDigits: 2});

export default function PickupWatch({world, site, events, disabled, onWatchPickup, onShowPickup}: Props) {
  const forecast = useMemo(() => forecastLocalPickup(world, site), [world, site]);
  const last = useMemo(() => lastLocalPickup(world, site, events), [world, site, events]);
  const next = forecast.event;
  async function watch() {
    if (!next || !onWatchPickup) return;
    const actual = await onWatchPickup(next);
    if (actual) onShowPickup(actual, 'live');
  }
  return <div className="orbital-pickup-watch" role="group" aria-label="Local tether pickups">
    {next ? <>
      <div><strong>Next tether pickup · Day {day(next.day)}</strong>
        <span>{next.flight.fromName} → {next.flight.toName} · {day(next.flight.mass)} t {next.flight.cargo.toLowerCase()} · {next.phase === 'arrival' ? 'arriving' : 'departing'}</span></div>
      {onWatchPickup && <div className="orbital-pickup-actions"><button type="button" disabled={disabled} onClick={watch} aria-describedby="pickup-advance-day">Watch next pickup</button>
        <small id="pickup-advance-day">Advances campaign to Day {day(next.day)}</small></div>}
    </> : <span>{forecast.reason}</span>}
    {last && !next && <button type="button" onClick={() => onShowPickup(last, 'replay')}>Replay last pickup</button>}
  </div>;
}
