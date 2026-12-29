import * as T from 'three';
import {EYE} from '../../visuals/capture-fitting.js';
import {workshop,vec} from '../../visuals/FlightHardware.js';
import type {TransferView} from './orbital-transfer-pose.js';

const labels={
  materials:['STRUCTURAL STOCK','CARGO RACK'],equipment:['FLIGHT EQUIPMENT','AVIONICS MODULE'],
  water:['WATER','PRESSURE VESSEL'],mirrors:['REFLECTOR STACK','LAUNCH CASSETTE'],
} as const;

// Cargo and tug are visual envelopes. All classes carry the same dimensioned
// transfer eye as the Capture Station and meet the pin in the same local frame.
export function createOrbitalFreight(kind:TransferView['kind'],tug:boolean){
  const w=workshop();
  const white=w.finish('Off-white thermal cover','#dbddd2',.16,.62);
  const frame=w.finish('Bead-blasted frame','#929c9d',.56,.40);
  const rim=w.finish('Machined collars','#c5c6bf',.67,.31);
  const dark=w.finish('Graphite and seals','#252e34',.28,.45);
  const amber=w.finish('Anodized hardware','#b68a50',.63,.37);
  const accent=w.finish('Cargo identification',kind==='water'?'#407587':kind==='equipment'?'#ac7655':kind==='mirrors'?'#687c91':'#ac873e',.26,.50);
  const sides=[-1,1];
  function drum(y1:number,y2:number,r:number,m:T.Material,r2=r,s=24){
    w.rod(vec(0,y1,0),vec(0,y2,0),r,m,r2,s);
  }
  function strut(ax:number,ay:number,az:number,bx:number,by:number,bz:number,r:number,m:T.Material,s=8){
    w.rod(vec(ax,ay,az),vec(bx,by,bz),r,m,r,s);
  }
  w.part(new T.TorusGeometry(EYE.radius,EYE.tube,12,56),rim);
  drum(-.26,-.46,.092,frame,.15);drum(-.42,-.50,.18,dark);drum(-.48,-.56,.24,rim);
  for(const x of sides)for(const z of sides){
    strut(x*.10,-.54,z*.10,x*.53,-.90,z*.31,.043,rim);
    w.box(x*.52,-.835,z*.31,.102,.11,.14,frame);
    strut(x*.526,-.832,z*.31-.083,x*.526,-.832,z*.31+.083,.043,amber,6);
  }
  w.box(0,-.90,0,1.34,.12,.87,frame);
  let labelY=-1.52,labelZ=.54;
  let tankShell:T.LatheGeometry|undefined,tankFinish:T.CanvasTexture|undefined;
  if(kind==='materials'){
    // Bundled rectangular extrusions: the open square ends face the lens.
    for(let i=0;i<5;i++)for(let j=0;j<3;j++){
      const x=(i-2)*.24,y=-1.12-j*.252,z=.15*((i+j)%3)-.19;
      // A genuine open extrusion and inner web remain visible from either end.
      for(const side of sides){
        w.box(x+side*.104,y,z,.015,.223,1.46,frame);
        w.box(x,y+side*.104,z,.195,.015,1.46,rim);
      }
      w.box(x,y,z,.014,.195,1.46,frame);
    }
    for(const z of [-.54,.56]){
      for(const x of sides){
        w.box(x*.616,-1.34,z,.044,.79,.092,amber);
        w.box(x*.635,-1.28,z,.054,.14,.12,rim);
      }
      w.box(0,-.979,z,1.26,.045,.089,amber);
      w.box(0,-1.715,z,1.26,.045,.089,amber);
    }
    w.box(0,-1.82,0,1.44,.15,1.58,frame);
    for(const x of sides){
      w.box(x*.67,-1.71,0,.068,.13,1.59,dark);
      for(const z of [-.64,.64])strut(.67*x,-1.82,z, .67*x,-.98,z,.025,rim);
    }
    labelY=-1.80;labelZ=.804;
  }else if(kind==='equipment'){
    w.box(0,-1.62,0,1.26,1.36,.98,dark);
    for(const x of sides)for(const row of [0,1]){
      const y=-1.27-row*.67;
      w.box(x*.315,y,.51,.58,.61,.09,white);
      w.box(x*.315,y+.09,.562,.20,.044,.022,dark);
      for(const dx of [-.22,.22])for(const dy of [-.23,.23])
        strut(x*.315+dx,y+dy,.56,x*.315+dx,y+dy,.58,.022,frame,6);
    }
    for(const y of [-.98,-1.61,-2.30])w.box(0,y,0,1.34,.074,1.06,frame);
    for(const x of sides)for(const z of sides)w.box(x*.644,-1.64,z*.51,.064,1.38,.064,rim);
    for(let i=0;i<9;i++)w.box(.659,-1.29-i*.094,0,.056,.03,.80,frame);
    labelY=-1.99;labelZ=.573;
  }else if(kind==='water'){
    const tank=w.finish('Thermal tank shell','#c5d0cc',.43,.42);
    const profile=[
      [.02,-2.46],[.14,-2.455],[.29,-2.424],[.44,-2.365],[.54,-2.29],[.615,-2.20],[.656,-2.11],[.67,-2.04],
      [.67,-1.24],[.655,-1.16],[.616,-1.08],[.552,-1.00],[.46,-.935],[.34,-.889],[.17,-.862],[.02,-.86],
    ];
    tankShell=new T.LatheGeometry(profile.map(([r,y])=>new T.Vector2(r,y)),40);
    // Faint circumferential finishing marks and panel seams follow the tank
    // around its curvature. A single bitmap serves both optical backends.
    const wrap=document.createElement('canvas');wrap.width=512;wrap.height=256;
    const brush=wrap.getContext('2d')!;
    const shade=brush.createLinearGradient(0,0,512,0);
    for(const [x,color] of [[0,'#e1e4dc'],[.19,'#eaede4'],[.47,'#d7dedb'],[.78,'#e8e9de'],[1,'#e1e4dc']] as const)shade.addColorStop(x,color);
    brush.fillStyle=shade;brush.fillRect(0,0,512,256);
    for(let i=0;i<256;i+=2){
      brush.fillStyle='rgba(102,110,110,'+(.033+.032*Math.sin(i*53.1))+')';
      brush.fillRect(0,i,512,1);
    }
    for(const x of [34,192,365]){
      brush.fillStyle='#b9c3be';brush.fillRect(x,0,1.5,256);
      brush.fillStyle='#edf0e7';brush.fillRect(x+1.5,0,1,256);
    }
    tankFinish=new T.CanvasTexture(wrap);tankFinish.colorSpace=T.SRGBColorSpace;tankFinish.anisotropy=4;
    tank.map=tankFinish;w.group.add(new T.Mesh(tankShell,tank));
    drum(-2.44,-2.51,.19,frame);drum(-2.51,-2.58,.11,accent);
    for(const y of [-1.25,-2.00]){
      drum(y,y-.067,.678,accent);
      drum(y+.012,y,.682,rim);drum(y-.069,y-.08,.68,rim);
      for(const x of sides){
        w.box(x*.576,y-.036,.36,.076,.13,.076,frame);
        strut(x*.576,y-.03,.39,x*.576,y-.03,.42,.022,amber,6);
      }
    }
    drum(-1.63,-1.643,.672,rim);
    for(const x of sides){
      const xx=x*.56;
      for(const z of [-.36,.36]){
        strut(xx,-.93,z,xx,-2.30,z,.022,frame);
        strut(xx,-2.30,z,x*.31,-2.426,z*.52,.028,frame);
      }
    }
    // A flanged service port, band clips and a protected line on the forward shell.
    strut(.28,-1.40,.60,.28,-1.40,.704,.097,frame,18);
    strut(.28,-1.40,.699,.28,-1.40,.743,.073,rim,12);
    strut(.28,-1.40,.741,.28,-1.40,.762,.043,amber,6);
    strut(.278,-1.46,.69,.32,-1.57,.632,.021,amber);
    strut(.32,-1.57,.632,.32,-1.98,.609,.021,rim);
    labelY=-1.60;labelZ=.677;
  }else{
    const panel=w.finish('Folded reflector films','#b6c8ce',.72,.27);
    for(let i=0;i<7;i++){
      const y=-1.05-i*.138;
      w.box(0,y,0,1.62,.054,1.04,panel);
      w.box(0,y+.031,.005,1.54,.018,.95,i%2?white:rim);
      for(const x of sides)strut(x*.80,y,-.55,x*.80,y,.55,.033,amber);
    }
    for(const x of sides)w.box(x*.74,-1.52,0,.055,1.27,1.13,frame);
    w.box(0,-2.02,0,1.68,.17,1.14,dark);
    labelY=-2.00;labelZ=.578;
  }
  if(tug){
    const cells=w.finish('Solar cells','#213849',.40,.33);
    w.box(0,-2.57,0,1.05,.41,.83,white);
    drum(-2.78,-2.94,.18,dark,.24);drum(-2.93,-3.04,.24,frame,.37);
    drum(-3.039,-3.048,.309,dark);
    strut(-1.62,-2.50,0,1.62,-2.50,0,.048,rim);
    for(const side of sides)for(let j=0;j<3;j++){
      const x=side*(1.12+.48*j);
      w.box(x,-2.46,0,.47,.86,.066,frame);
      for(let k=0;k<4;k++)w.box(x,-2.16-k*.20,.042,.431,.176,.022,cells);
    }
  }
  w.bake();
  // Small real stencil on the freight shell. It stays fixed to the load at
  // every camera angle, including while the body rolls during separation.
  const source=document.createElement('canvas');source.width=384;source.height=96;
  const ctx=source.getContext('2d')!;
  ctx.fillStyle=kind==='water'?'#d5d9cc':'#d9dacf';ctx.fillRect(0,0,384,96);
  ctx.fillStyle='#273135';ctx.fillRect(0,0,14,96);
  ctx.font='bold 39px sans-serif';ctx.fillText(labels[kind][0],24,44,343);
  ctx.font='22px monospace';ctx.fillText(labels[kind][1],25,76,340);
  for(let i=0;i<15;i++)ctx.fillRect(307+i*4,56,i%3+1,19);
  const map=new T.CanvasTexture(source);map.colorSpace=T.SRGBColorSpace;
  const material=new T.MeshStandardMaterial({name:'Freight stencil',map,roughness:.72});
  const geom=new T.PlaneGeometry(kind==='materials'?.52:.61,kind==='materials'?.13:.1525);
  const tag=new T.Mesh(geom,material);tag.position.set(0,labelY,labelZ);w.group.add(tag);
  return {group:w.group,dispose(){w.dispose();geom.dispose();material.dispose();map.dispose();tankShell?.dispose();tankFinish?.dispose();}};
}
