import {DEFAULT,LUNAR_DEFAULT,validate,type Design} from './engine.js';
import {MARS,PHOBOS_DEFAULT,armLoads} from './phobos.js';
import {MOON_ENV,EARTH_ENV} from './environment.js';

// v0.4 lower-arm gravity gradient + inertial spin. km, s, tonnes, MJ/kg.
export function rotor(mu:number,r:number,L:number,v:number) {
  const w=v/L;
  function potential(x:number){return mu*x*x/(r*r*(r-x))+.5*(w*x)**2}
  const head=potential(L),tip=mu/(r-L)**2-mu/r**2+w*w*L;
  function size(S:number,payload=15){
    // Integrate area from the loaded tip back to the hub.
    let sum=0;
    for(let i=0;i<512;i++)sum+=Math.exp((head-potential(L*(i+.5)/512))/S);
    const ratio=tip*L*sum/(512*S);
    return {mass:40+2*(payload+5)*ratio,taper:Math.exp(head/S),maxPayload:130/ratio-5};
  }
  let lo=.001,hi=100;
  for(let i=0;i<48;i++){
    const mid=(lo+hi)/2;
    if(size(mid).mass>300)lo=mid;else hi=mid;
  }
  return {threshold:hi,size,head};
}
const mu=EARTH_ENV.mu/1e9,R=EARTH_ENV.radius/1000,n=EARTH_ENV.rotationRate;
export const reference=rotor(mu,R+2100,2000,Math.sqrt(mu/(R+2100))-4.1);
const geo=Math.cbrt(mu/n**2);
const lift=(r:number)=>mu*(1/r-1/geo)+.5*n*n*(r*r-geo*geo);
const taper=reference.size(reference.threshold).taper;
const anchored=Math.max(...(['inward','outward'] as const).map(arm=>armLoads(PHOBOS_DEFAULT,arm).maxStressPa/1560/1e6));
export const screens=[
  {name:'Moon · rotor',s:rotor(MOON_ENV.mu/1e9,MOON_ENV.radius/1000+250,100,.4).threshold,note:'Lunar Studio geometry · 200 km span, 250 km hub altitude, 0.4 km/s spin speed.'},
  {name:'Mars · rotor',s:rotor(MARS.mu/1e9,MARS.radius/1000+650,500,1.5).threshold,note:'Comparison scenario · 1,000 km span, 650 km hub altitude, 1.5 km/s spin speed.'},
  {name:'Phobos orbit · rotor',s:rotor(MARS.mu/1e9,9375,100,.4).threshold,note:'Free rotor elsewhere on the same Mars orbit · lunar span and spin. Excludes Phobos gravity.'},
  {name:'Phobos · anchored',s:anchored,note:'Separate P1 default · peak of both uniform arms, 50 mm² Zylon HM, 3 t inward payload. Depends on density.'},
  {name:'LEO · relay',s:rotor(mu,R+1600,300,1.2).threshold,note:'Earth Studio geometry · 600 km span, 1,600 km hub altitude, 1.2 km/s spin speed.'},
  {name:'Earth · reference',s:reference.threshold,note:'4,000 km span, 2,100 km hub altitude, 4.1 km/s groundward tip speed in the inertial frame.'},
  {name:'Earth · GEO elevator',s:Math.max(lift(R),lift(R+100000))/Math.log(taper),note:'100,000 km stationary line · same peak-to-end taper cap as Earth reference ('+taper.toFixed(2)+'×). Separate self-weight test.'}
].sort((a,b)=>a.s-b.s);
export const graphite='https://ntrs.nasa.gov/citations/20090034484';
export const isec='https://www.isec.org/space-elevator-newsletter-';
export interface Entry {id:string;name:string;tier:1|2|3;stress?:number;density?:number;source:string;citation:string;note:string;hold?:string}
export const entries:Entry[]=[
 {id:'pbo',name:'Zylon HM · PBO',tier:3,stress:5.8,density:1560,citation:'Toyobo · p. 3',source:'https://cn.toyobo-global.com/seihin/kc/pbo/zylon-p/bussei-p/technical.pdf',note:'Commercial filament. Measure retained strength after braid formation, handling and UV exposure.'},
 {id:'spectra',name:'Spectra S-1000 · UHMWPE',tier:3,stress:41*9.80665*.009*970/1000,density:970,citation:'Honeywell · capability guide',source:'https://prod-edam.honeywell.com/content/dam/honeywell-edam/pmt/oneam/en-us/high-performance-fibers/documents/SpectraFiber-CapabilityGuide-Brochure.pdf',note:'Commercial yarn. Upper end of 34–41 gram-force per denier. Multiply by 0.009 × standard gravity for MJ/kg. Check creep at service temperature.'},
 {id:'toray',name:'T1100G · carbon',tier:3,stress:7,density:1790,citation:'Toray · T1100G',source:'https://www.toraycma.com/wp-content/uploads/Torayca-Technical-Manual_4-28-2020.pdf#page=31',note:'Commercial carbon tow. Test bending at terminations and load sharing after filament breaks.'},
 {id:'paper',name:'Multilayer graphene · paper',tier:3,stress:1.1,density:1820,citation:'10.1038/s41467-020-16494-0',source:'https://doi.org/10.1038/s41467-020-16494-0',note:'Manufactured crystalline paper. Interlayer shear and sliding can govern a stack. The specimen does not establish a continuous CVD superlaminate.'},
 {id:'cnt',name:'Bridged CNT fibre',tier:3,stress:6.15,citation:'10.1016/j.cej.2026.181725',source:'https://doi.org/10.1016/j.cej.2026.181725',note:'Freezing-assisted SWNT bridges. The publisher abstract confirms tensile stress. Pair it with a measured bulk fibre density before comparing specific strength.'},
 {id:'single',name:'Single-crystal CVD graphene',tier:2,stress:60,density:2220,citation:'10.1038/s41467-019-14130-0',source:'https://doi.org/10.1038/s41467-019-14130-0',note:'Free-standing monolayer in tension, representative range about 50–60 GPa. The plotted upper end uses a graphite density proxy. Edge cracks can control failure.'},
 {id:'poly',name:'Polycrystalline CVD graphene',tier:2,stress:77,density:2220,citation:'10.1038/ncomms3811',source:'https://doi.org/10.1038/ncomms3811',note:'AC–ZZ bicrystal indentation subset, about 77 GPa inferred. Graphite density proxy. Boundary misorientation, voids and transfer damage affect breaking load. Test across many boundaries with recorded gauge length.',hold:'Pooled strength range across incompatible test geometries.'},
 {id:'hbn',name:'Hexagonal boron nitride',tier:2,stress:70.5,citation:'10.1038/ncomms15815',source:'https://doi.org/10.1038/ncomms15815',note:'Monolayer indentation fracture, 70.5 ± 5.5 GPa. The central value is a comparison only. Indentation does not measure axial yarn strength.'},
 {id:'bnnt',name:'Boron nitride nanotubes',tier:2,citation:'NIMS · nanotube test',source:'https://www.nims.go.jp/mana/research/results/2010/09141/index.html',note:'Tube alignment, pull-out and load transfer need independent testing. Sheet measurements do not transfer to a spun tube bundle.',hold:'Continuous BNNT line strength and density.'},
 {id:'diamond',name:'Diamond nanothreads / nanotubes',tier:1,citation:'Nixon · September 2026',source:isec+'2026-september',note:'Separate geometries. Synthesis of a structure does not establish the strength of a joined filament. Tier describes the tether strength claim.',hold:'Predicted strengths and their translation to a cable.'}
];
export type Settings={joint:number;cycle:number;environment:number;scale:number;factor:number};
export function retention(s:Settings){return s.joint*s.cycle*s.environment*s.scale/1e8}
export function importedMaterial(params:URLSearchParams,lunar:boolean):{design:Design;label:string}|null {
  const entry=entries.find(x=>x.id===params.get('sample'));
  if(!entry)return null;
  const upper=params.get('basis')==='upper';
  const n=(key:string,min:number,max:number)=>{
    const val=Number(params.get(key));
    if(!Number.isFinite(val)||val<min||val>max)throw Error('Invalid Observatory input: '+key);
    return val;
  };
  const density=entry.density??n('rho',500,12000);
  const stress=entry.stress??n('stress',.1,100);
  const ratio=upper?1:retention({joint:n('joint',1,100),cycle:n('cycle',1,100),environment:n('environment',1,100),scale:n('scale',1,100),factor:1});
  const safetyFactor=upper?1.2:n('factor',1.2,5);
  const design=validate({...lunar?LUNAR_DEFAULT:DEFAULT,material:'custom',density,ultimateGPa:stress*ratio,safetyFactor});
  return {design,label:entry.name+' · '+(!entry.density||!entry.stress?'user-supplied scenario · ':'')+(upper?'upper input, Studio minimum safety factor 1.2':'assumed retention applied before safety factor')};
}
