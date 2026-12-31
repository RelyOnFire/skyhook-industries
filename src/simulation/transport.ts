// Cost screen, revision 2. Distances in km, speeds km/s, mass t, prices USD millions.
// Prices and operating margins are editable scenarios, not measurements.
import { campaign } from './recovery.js';
import { EARTH_ENV } from './environment.js';
import { rotor, deratedPbo } from './material-screen.js';
import { MARS, PHOBOS, RATE } from './phobos.js';

export const years = 26/12;
export const maxDemand = 100_000;
export const routes = ['ship', 'depot', 'direct', 'network'] as const;
export type Route = typeof routes[number];
export const names = {ship:'Starship', depot:'Skyhook to depot', direct:'Direct injection', network:'Earth–Phobos'};
export const fields = {
  // Default, inclusive minimum and maximum, display label and unit.
  demand: [1000, 1, maxDemand, 'Annual cargo', 't/yr'],
  shipLoad: [100, 1, 250, 'Cargo landed per ship', 't'],
  topUp: [1200, 1, 3000, 'Top-up per ship', 't'],
  tankerLoad: [100, 1, 300, 'Tanker delivery to orbit', 't'],
  loss: [5, 0, 95, 'Boil-off & transfer loss', '%'],
  shipCost: [85, 0.1, 2000, 'Ship, launch & landing', '$M'],
  tankerCost: [15, 0.1, 1000, 'Tanker sortie', '$M'],
  depotCost: [300, 0, 50000, 'Shared depot build', '$M'],
  load: [15, 1, 100, 'Gross mass at pickup', 't'],
  altitude: [100, 100, 300, 'Low point altitude', 'km'],
  pickup: [4.1, 1, 6, 'Inertial pickup speed', 'km/s'],
  strength: [6, 0.5, 50, 'Allowable strength', 'MJ/kg'],
  limit: [300, 50, 10000, 'Dry mass ceiling', 't'],
  rocketCost: [2, 0.01, 500, 'Suborbital launch', '$M'],
  tankCost: [0.35, 0, 100, 'Propellant module', '$M'],
  propShare: [85, 1, 100, 'Propellant in module', '%'],
  impulse: [360, 100, 500, 'Circularization Isp', 's'],
  directShare: [55, 1, 100, 'Direct cargo fraction', '%'],
  directCost: [8, 0, 1000, 'Cruise & direct landing', '$M'],
  networkShare: [80, 1, 100, 'Network cargo fraction', '%'],
  networkCost: [5, 0, 1000, 'Cruise, handoff & descent', '$M'],
  receiverCost: [4000, 0, 100000, 'Phobos station build', '$M'],
  catches: [10, 0.1, 100, 'Arrivals per station', '/day'],
  window: [30, 1, 180, 'Transfer window', 'days'],
  availability: [80, 1, 100, 'Operating availability', '%'],
  installed: [4500, 0, 100000, 'Delivered rotor hardware', '$/kg'],
  build: [500, 0, 100000, 'Assembly per rotor', '$M'],
  power: [100, 0, 10000, 'Net power per rotor', 'MW'],
  checked: [0, 0, 1, 'Require three recoveries', '0/1'],
  force: [20, 0, 5000, 'Net thrust limit', 'kN'],
  couple: [10, 0, 5000, 'Tip pair force budget', 'kN'],
  plant: [1000, 0, 100000, 'Power system build', '$/kW'],
  efficiency: [70, 1, 100, 'Reboost efficiency', '%'],
  energy: [0.2, 0, 100, 'Marginal electricity', '$/kWh'],
  life: [15, 1, 100, 'Service life', 'yr'],
  interest: [8, 0, 50, 'Real discount rate', '%'],
  upkeep: [3, 0, 50, 'Annual upkeep', '%']
} as const;
export type Key = keyof typeof fields;
export type Scenario = Record<Key, number>;
export const keys = Object.keys(fields) as Key[];
export const initial = Object.fromEntries(keys.map(k=>[k,fields[k][0]])) as Scenario;
export const poweredTrial:Scenario={...initial,checked:1,altitude:300,strength:12,pickup:2.3,power:500,force:125,couple:62.5,load:5};
export const presets: Record<string,Scenario> = {
  'Reference': initial,
  'Powered trial': poweredTrial,
  'Cheap rockets': {...initial, shipCost:30, tankerCost:3, tankerLoad:150},
  '1,000 ships': {...initial, demand:46153},
  'Derated Zylon': {...initial, strength:deratedPbo}
};

export function valid(k:Key, value:number) {
  return Number.isFinite(value) && value>=fields[k][1] && value<=fields[k][2] &&
    ((k!=='demand' && k!=='checked') || Number.isInteger(value));
}
export function readScenario(search:string):Scenario | null {
  const params = new URLSearchParams(search);
  const a = {...initial};
  for (const key of keys) {
    if (!params.has(key)) continue;
    const raw = params.get(key)!;
    const v = Number(raw);
    if (!raw.trim() || !valid(key,v) || params.getAll(key).length!==1) return null;
    a[key] = v;
  }
  return a;
}
export function query(a:Scenario) {
  return new URLSearchParams(keys.map(k=>[k,String(a[k])])).toString();
}

// Circular, coplanar Hohmann benchmark, JPL approximate elements at J2000.
const AU = 149597870.7, sun = 1.3271244004127942e11;
const earth = AU*1.00000261, mars = AU*1.52371034;
function excess(r:number) {
  return Math.abs(Math.sqrt(sun*(2/r-2/(earth+mars))) - Math.sqrt(sun/r));
}
export const departure = excess(earth), arrival = excess(mars);
const mu = EARTH_ENV.mu/1e9, R = EARTH_ENV.radius/1000, L = 2000;
const depotR = R+400;

// The required Phobos radius matches an ideal prograde hyperbola at periapsis.
// This checks speed only. It does not size an anchored arm or dispose of momentum.
function root(fn:(x:number)=>number, lo:number, hi:number) {
  for (let i=0;i<60;i++) {
    const mid=(lo+hi)/2;
    if (fn(mid)<0) lo=mid; else hi=mid;
  }
  return hi;
}
export const outerArm = root(r=>RATE*r-Math.sqrt(arrival**2+2*MARS.mu/1e9/r), PHOBOS.separation/1000, 50000)
  - (PHOBOS.separation+PHOBOS.radius)/1000;

export function flight(a:Scenario) {
  const low = R+a.altitude, hub = low+L, v = Math.sqrt(mu/hub);
  const spin = v-a.pickup, omega = spin/L, n = v/hub;
  const {mass,taper} = rotor(mu,hub,L,spin).size(a.strength,a.load);
  const pickupEnergy = a.pickup**2/2-mu/low;
  // x = -cos(angle from nadir). Ideal, prescribed circular hub. Arm velocity
  // is inertial. Ignore recoil and flex during pickup and release.
  const energy = (x:number) => (v*v+spin*spin+2*v*spin*x)/2 - mu/Math.sqrt(hub*hub+L*L+2*hub*L*x);
  const h = (x:number) => hub*v+L*spin+(hub*spin+L*v)*x;
  const perigee = (x:number) => h(x)**2/mu/(1+Math.sqrt(Math.max(0,1+2*energy(x)*h(x)**2/mu**2)));
  // For a prograde forward swing, solve the first ellipse whose returning
  // perigee touches the depot. Burn retrograde there and charge the module.
  const x = root(z=>perigee(z)-depotR,-1,1);
  const burn = h(x)/depotR - Math.sqrt(mu/depotR);
  const propellant = a.load*(a.propShare/100 - (1-Math.exp(-burn/(.00980665*a.impulse))));
  const period = omega>n ? Math.PI/(omega-n)/3600 : 0;
  const target = departure**2/2;
  const common = mass>a.limit ? 'Dry mass exceeds the ceiling.' :
    !period ? 'No forward swing relative to nadir.' : !a.power ? 'Reboost power is zero.' : '';
  const directError = common || (energy(1)<target ? 'Upper tip falls short of Mars departure energy.' : '');
  const depotError = common || (energy(x)>=0 || Math.abs(perigee(x)-depotR)>.001 || burn<0 ?
    'No usable depot transfer ellipse.' : propellant<=0 ? 'Circularization consumes all propellant.' : '');
  return {mass,taper,period,spin,burn,propellant,pickupEnergy,
    directWork:target-pickupEnergy, depotWork:energy(x)-pickupEnergy,
    upperSpeed:v+spin, requiredSpeed:Math.sqrt(2*mu/(hub+L)+2*target), depotError,directError};
}
export function annualRate(a:Scenario) {
  const r=a.interest/100;
  return (r ? r/-Math.expm1(-a.life*Math.log1p(r)) : 1/a.life) + a.upkeep/100;
}
// Round exact capacity boundaries only to floating-point precision.
const whole = (x:number)=>Math.ceil(x-4*Number.EPSILON*x);
const slots = (x:number)=>Math.floor(x+4*Number.EPSILON*x);

export function prepare(a:Scenario) {
  if (!keys.every(k=>valid(k,a[k]))) throw new RangeError('Outside the scenario bounds');
  const f=flight(a);
  const charge=annualRate(a)*years;
  const capital=a.build + (f.mass*a.installed + a.power*a.plant)/1000;
  const uptime=a.availability/100;
  const receiverSlots=slots(a.catches*a.window*uptime);
  const run=a.checked && f.mass<=a.limit ? {
    direct:campaign(a,'direct',departure),depot:campaign(a,'depot',departure)
  } : null;
  function plan(id:Route) {
    const assists=id==='depot', usesShip=assists || id==='ship', hasRotor=id!=='ship';
    const days=usesShip ? years*365.25 : a.window;
    const net=usesShip ? a.shipLoad : a.load*(id==='direct'?a.directShare:a.networkShare)/100;
    const test=hasRotor && run ? (assists?run.depot:run.direct) : null;
    const work=test?.work ?? (hasRotor ? (assists?f.depotWork:f.directWork)*a.load/3.6 : 0);
    const mwh=test?.electrical ?? work/(a.efficiency/100);
    const recharge=a.power?mwh/a.power:0;
    // A recharge taking just over one interval forces a skipped opportunity.
    const spacing=test?.spacing ?? (hasRotor && f.period ? f.period*Math.max(1,whole(recharge/f.period)) : 0);
    const capacity=spacing?slots(24*days*uptime/spacing):0;
    const error=!hasRotor?'':(test?.error ?? (assists?f.depotError:f.directError)) ||
      (!capacity?'No full cycle fits in the operating period.':
        id==='network' && !receiverSlots?'No arrival slot fits at Phobos.':'');
    const modulePrice=assists?a.tankCost:id==='direct'?a.directCost:a.networkCost;
    const storedPerLoad=(1-a.loss/100)*(assists && !error ? (test?.fuel ?? f.propellant) : a.tankerLoad);
    const loadsPerShip=a.topUp/storedPerLoad;
    function quote(demand:number) {
      if (error) return null;
      const tonnes=demand*years;
      const loads=whole(tonnes/net);
      const ships=usesShip?loads:0;
      const fuelRuns=whole(ships*loadsPerShip);
      const tankers=hasRotor?0:fuelRuns;
      const pickups=assists?fuelRuns:hasRotor?loads:0;
      const earthUnits=hasRotor?whole(pickups/capacity):0;
      const receivers=id==='network'?whole(loads/receiverSlots):0;
      const build=(usesShip?a.depotCost:0) + earthUnits*capital + receivers*a.receiverCost;
      const infrastructure=build*charge;
      const launches=ships+pickups+tankers;
      const transport=ships*a.shipCost+tankers*a.tankerCost+pickups*a.rocketCost;
      const hardware=pickups*modulePrice;
      const electricity=pickups*mwh*a.energy/1000;
      const total=infrastructure+transport+hardware+electricity;
      return {id, tonnes,loads,ships,tankers,pickups,launches,earthUnits,receivers,build,propellantAfterLoss:fuelRuns*storedPerLoad,
        infrastructure,transport,hardware,electricity,total,kg:total*1000/tonnes};
    }
    return {id,error,days,net,work,mwh,recharge,spacing,capacity,quote,test};
  }
  return {f,capital,receiverSlots,plans:routes.map(plan)};
}
// Vary only the tanker price. Subtract the fixed ship bill directly to
// preserve precision and avoid comparing the depot route to its own costs.
export function tankerParity(a:Scenario, base:Bill, other:Bill) {
  return (other.total - base.ships*a.shipCost - base.infrastructure)/base.tankers;
}
export type Study=ReturnType<typeof prepare>;
export type Bill=NonNullable<ReturnType<Study['plans'][number]['quote']>>;

// Check *every* integer tonne/year. A partial ship or a new facility can reverse
// a previous win. Never extrapolate one crossing to unlimited demand.
export function scan(study:Study) {
  const [base,...other]=study.plans;
  const thresholds=other.map(({id})=>({id,first:0,through:0,runs:0}));
  for (let demand=1;demand<=maxDemand;demand++) {
    const benchmark=base.quote(demand)!.total;
    for (let i=0;i<other.length;i++) {
      const row=thresholds[i], cost=other[i].quote(demand)?.total;
      if (cost!==undefined && cost<benchmark) {
        if (!row.first) row.first=demand;
        if (!row.through) {row.through=demand; row.runs++;}
      } else row.through=0;
    }
  }
  return thresholds;
}
