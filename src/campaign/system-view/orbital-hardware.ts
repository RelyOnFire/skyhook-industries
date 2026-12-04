import {armInExteriorCamera} from '../earth-orbit.js';
import * as T from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {SITE,type SiteId} from '../model.js';
import {orbitalSurfaces} from './orbital-hardware-surface.js';

type XYZ=[number,number,number];
const vec=(p:XYZ)=>new T.Vector3(...p);
const up=new T.Vector3(0,1,0),identity=new T.Quaternion(),tau=2*Math.PI;

/** A fixed exterior camera, looking down -Z from the origin. The instrument
 * bus is common to the site survey view; commissioned facilities add their
 * own guide mechanism. All dimensions below describe the visual rig in metres. */
export function createOrbitalHardware(site:SiteId,commissioned:boolean){
  const earthTip=commissioned&&site==='earth';
  const group=new T.Group(),surfaces=orbitalSurfaces(SITE[site].name,earthTip);
  const materials:T.MeshStandardMaterial[]=[],buckets=new Map<T.Material,T.BufferGeometry[]>();
  function finish(name:string,color:string,metalness:number,roughness:number,map?:T.Texture){
    const material=new T.MeshStandardMaterial({name,color,metalness,roughness,map:map??null});
    materials.push(material);return material;
  }
  const steel=finish('Worn machined edges','#c5cbd0',.72,.31,surfaces.brushed);
  const frame=finish('Machined titanium','#79858c',.67,.43,surfaces.brushed);
  const graphite=finish('Graphite structure','#81939f',.28,.48,surfaces.composite);
  const black=finish('Bearing seals and cable jackets','#20282d',.13,.53);
  const matte=finish('Thermal cloth','#faf9ee',.10,.77,surfaces.blanket);
  const foil=finish('Aluminized multilayer blanket','#f4f1ed',.58,.35,surfaces.foil);
  foil.bumpMap=surfaces.foilBump;foil.bumpScale=.017;
  const anodized=finish('Captive fittings','#a18055',.58,.46);
  const marker=finish('Oxide alignment witness','#c87d45',.13,.56);
  const tag=finish('Equipment identification','#ffffff',.19,.52,surfaces.plate);

  function part(geometry:T.BufferGeometry,material:T.Material,at:XYZ=[0,0,0],q=identity){
    geometry.applyQuaternion(q);geometry.translate(...at);
    const flat=geometry.index?geometry.toNonIndexed():geometry;
    if(flat!==geometry)geometry.dispose();
    if(!flat.getAttribute('normal'))flat.computeVertexNormals();
    if(!flat.getAttribute('uv'))flat.setAttribute('uv',new T.Float32BufferAttribute(new Float32Array(flat.getAttribute('position').count*2),2));
    if(!buckets.has(material))buckets.set(material,[]);
    buckets.get(material)!.push(flat);
  }
  function box(at:XYZ,w:number,h:number,d:number,m:T.Material,q=identity){
    part(new T.BoxGeometry(w,h,d),m,at,q);
  }
  function rod(a:XYZ,b:XYZ,r:number,m:T.Material,r2=r,sides=12){
    const v=vec(b).sub(vec(a));const g=new T.CylinderGeometry(r2,r,v.length(),sides);
    part(g,m,vec(a).lerp(vec(b),.5).toArray(),new T.Quaternion().setFromUnitVectors(up,v.normalize()));
  }
  function hose(waypoints:XYZ[],radius:number,m:T.Material){
    const path=new T.CatmullRomCurve3(waypoints.map(vec));
    part(new T.TubeGeometry(path,waypoints.length*5,radius,7,false),m);
  }
  function stud(a:XYZ,normal:XYZ,r:number){
    const start=vec(a),n=vec(normal).normalize();
    const out=(dist:number):XYZ=>start.clone().addScaledVector(n,dist).toArray();
    rod(a,out(r*.20),r,frame,r,10);
    rod(out(r*.19),out(r*.63),r*.78,steel,r*.78,6);
    rod(out(r*.63),out(r*.65),r*.29,black,r*.29,6);
  }

  // Cylindrical bus barrel with overlapping thermal blankets, blanket tape,
  // exposed structural belts and a cropped docking flange close to the camera.
  function skin(t:number,a:number,r:number):XYZ{
    return [1.50+.32*t+r*Math.cos(a),-1.48-.12*t+r*Math.sin(a),-4.58+3.71*t];
  }
  function quilt(l:number,u:number,a0:number,a1:number,material:T.Material,thickness:number){
    const vertices:number[]=[],uv:number[]=[],tri:number[]=[];
    const nx=10,ny=7;
    for(let j=0;j<=ny;j++)for(let i=0;i<=nx;i++){
      const s=i/nx,v=j/ny,t=l+(u-l)*v,a=a0+(a1-a0)*s;
      const cushion=Math.sin(s*Math.PI)*Math.sin(v*Math.PI);
      const wrinkle=.01*Math.sin(16*s+13*v+a0)+.009*Math.sin(19*v-9*s+t);
      vertices.push(...skin(t,a,.914+cushion*(thickness+wrinkle)));
      uv.push(s,1-v);
      if(i&&j){
        const n=j*(nx+1)+i;
        tri.push(n-nx-2,n-nx-1,n,n-nx-2,n,n-1);
      }
    }
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(vertices,3));g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
    g.setIndex(tri);g.computeVertexNormals();part(g,material);
  }
  rod(skin(0,0,0),skin(1,0,0),.904,graphite,.904,54);
  for(let row=0;row<3;row++)for(let panel=0;panel<9;panel++){
    const a=panel*tau/9,t=row/3,thermal=row===1&&panel===3||row===0&&panel===2?foil:matte;
    quilt(t+.009,t+1/3-.01,a+.007,a+tau/9-.007,thermal,thermal===foil?.037:.020);
  }
  for(const t of [.003,.335,.674,.991]){
    rod(skin(t-.010,0,0),skin(t+.010,0,0),.925,frame,.925,54);
    rod(skin(t+.007,0,0),skin(t+.012,0,0),.930,steel,.930,54);
    for(let j=1;j<=6;j++){
      const ang=j*.35;stud(skin(t,ang,.928),[Math.cos(ang),Math.sin(ang),0],.023);
    }
  }

  // A bracket bridges the curved bus and the flat maintenance deck. Exposed
  // edges, the hatch gasket and its captive screws give the lens a scale cue.
  const deck:XYZ=[1.54,-.58,-2.61];
  box([deck[0],-.75,deck[2]],.67,.38,1.66,graphite);
  box(deck,.97,.072,1.81,frame);
  box([1.54,-.537,-2.61],.86,.018,1.61,black);
  box([1.54,-.523,-2.61],.80,.018,1.55,matte);
  for(const x of [1.136,1.944])for(const z of [-3.34,-3,-2.61,-2.22,-1.89]){
    stud([x,-.525,z],[0,1,0],.021);
  }
  // Standing front flange carries the equipment plate and service connectors.
  box([1.47,-.77,-1.67],.91,.37,.075,frame);
  box([1.47,-.77,-1.622],.74,.277,.024,black);
  part(new T.PlaneGeometry(.61,.22),tag,[1.46,-.75,-1.606]);
  for(const x of [1.089,1.855])for(const y of [-.913,-.631])stud([x,y,-1.628],[0,0,1],.022);

  hose([[1.12,-.60,-3.36],[.97,-.66,-3.1],[.89,-.88,-2.36],[.92,-.94,-1.93],[1.10,-.86,-1.80]],.028,black);
  hose([[1.08,-.59,-3.27],[.932,-.67,-3.06],[.852,-.885,-2.36],[.881,-.936,-1.92],[1.08,-.86,-1.74]],.013,anodized);
  for(const [x,y,z] of [[.923,-.781,-2.74],[.887,-.919,-2.15]]){
    box([x,y,z],.086,.034,.048,steel);
    rod([x+.01,y-.008,z],[x+.28,y-.08,z],.013,frame);
  }
  // Two hand-holds remain usable when the thermal blankets are installed.
  for(const z of [-3.70,-1.57]){
    hose([[1.43,-.58,z],[1.41,-.49,z+.02],[1.42,-.45,z+.07],[1.69,-.45,z+.07],[1.72,-.49,z+.025],[1.69,-.58,z]],.022,steel);
  }

  if(earthTip){
    // At the Earth's tip the main arm is physically terminated on the load
    // frame. Looking obliquely across it lets the tapes leave the image on
    // their way to the hub. Only the near-field portion is resolvable here.
    const root=vec([1.00,-.055,-2.83]),hubward=vec(armInExteriorCamera).normalize();
    const across=vec([hubward.y,-hubward.x,0]).normalize();
    const face=across.clone().cross(hubward);
    const basis=new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(across,hubward,face));
    const at=(x:number,y:number,z=0):XYZ=>root.clone().addScaledVector(across,x)
      .addScaledVector(hubward,y).addScaledVector(face,z).toArray();
    const block=(x:number,y:number,z:number,w:number,h:number,t:number,m:T.Material)=>
      box(at(x,y,z),w,h,t,m,basis);
    const tape=finish('Graphite load tapes','#606974',.21,.43);
    const selvage=finish('Woven selvage','#a1a7aa',.19,.39);
    const tie=finish('Secondary lacing','#707b82',.13,.53);

    // Two pairs of stays pass the axial load on to the barrel's structural
    // belts. The nearby black and orange leads terminate at local equipment.
    block(0,-.143,0,.616,.089,.169,frame);
    block(0,-.205,0,.617,.041,.19,graphite);
    for(const side of [-1,1]){
      for(const end of [-1,1]){
        const x=1.47+side*.27,z=-2.64+end*.67;
        box([x,-.503,z],.18,.065,.19,frame);
        for(const offset of [-.053,.053])stud([x+offset,-.464,z],[0,1,0],.024);
        rod([x,-.497,z],at(side*.268,-.165,end*.054),.049,graphite,.055);
      }
    }

    // Each tape enters a wedge socket, with its own eye, clevis and retained
    // pin. The width and the spacing depict the construction concept. The
    // modeled load-bearing area depends on the selected design in Flight Studio.
    const paths=[-.207,-.069,.069,.207];
    const eye=new T.Shape();
    eye.moveTo(-.051,0);eye.absarc(0,0,.051,Math.PI,2*Math.PI,false);
    eye.lineTo(.044,.094);eye.lineTo(.025,.124);eye.lineTo(.044,.224);
    eye.lineTo(.048,.276);eye.lineTo(-.048,.276);eye.lineTo(-.044,.224);
    eye.lineTo(-.025,.124);eye.lineTo(-.044,.094);eye.closePath();
    const bore=new T.Path();bore.absarc(0,0,.024,0,tau,true);eye.holes.push(bore);
    const visibleArm=110;
    for(const x of paths){
      for(const side of [-1,1]){
        const z=side*.044;
        block(x,-.054,z,.087,.142,.023,frame);
        rod(at(x,0,z-.012),at(x,0,z+.012),.043,frame,.043,28);
      }
      part(new T.ExtrudeGeometry(eye,{depth:.052,bevelEnabled:true,bevelSize:.003,bevelThickness:.003,
        bevelSegments:2,curveSegments:12}),anodized,at(x,0,-.026),basis);
      rod(at(x,0,-.068),at(x,0,.066),.024,steel,.024,24);
      rod(at(x,0,.062),at(x,0,.077),.031,steel,.031,6);
      rod(at(x,0,.077),at(x,0,.079),.014,black,.014,12);
      block(x,.232,0,.102,.069,.070,frame);
      block(x,.26,0,.105,.021,.074,steel);
      for(const offset of [-.031,.031])stud(at(x+offset,.23,.036),face.toArray(),.011);

      const start=.265,finish=(visibleArm+start)*.5;
      block(x,finish,0,.076,visibleArm-start,.004,tape);
      for(const edge of [-.034,.034])block(x+edge,finish,.0005,.006,visibleArm-start,.004,selvage);
      // The short protective sleeves surround the tape at the termination.
      // Index wraps make individual members easy to follow in perspective.
      block(x,.340,0,.080,.147,.014,graphite);
      for(const y of [.403,.442,1.92,1.96,4.4,8.6]){
        block(x,y,0,.079,.014,.006,y<.5?marker:selvage);
      }
    }
    // Diagonal secondary ties bridge neighbouring primaries across a damaged
    // bay. They are visibly lighter than the four continuous structural tapes.
    const localZ=new T.Vector3(0,0,1);
    for(const y of [.78,2.1,4.7,8.9,14.6]){
      const step=.48;
      for(let i=1;i<paths.length;i++){
        for(const sign of [-1,1]){
          const dx=sign*(paths[i]-paths[i-1]);
          const turn=new T.Quaternion().setFromAxisAngle(localZ,-Math.atan2(dx,step));
          const position=at((paths[i]+paths[i-1])*.5,y+step*.5,-.0035);
          box(position,.012,Math.hypot(dx,step),.003,tie,basis.clone().multiply(turn));
        }
      }
    }
  }else if(commissioned){
    const pivot:XYZ=[1.07,-.19,-2.77],radius=.238;
    const px=pivot[0],py=pivot[1],pz=pivot[2];
    const axle=(x:number):XYZ=>[px+x,py,pz];
    // Faces of the machined yoke. Positive local X is +Z (toward the lens);
    // pierced webs leave the guide, bearing and rear structure visible.
    const orient=new T.Quaternion().setFromAxisAngle(new T.Vector3(0,1,0),-Math.PI/2);
    function cheek(x:number){
      const shape=new T.Shape();
      shape.moveTo(-.52,-.362);shape.lineTo(-.46,-.255);shape.lineTo(-.14,.095);
      shape.quadraticCurveTo(-.055,.178,.035,.16);
      shape.quadraticCurveTo(.118,.15,.167,.064);shape.lineTo(.484,-.257);
      shape.lineTo(.50,-.357);shape.lineTo(.37,-.387);shape.lineTo(-.39,-.387);shape.closePath();
      const bearing=new T.Path();bearing.absarc(0,0,.089,0,tau,true);shape.holes.push(bearing);
      for(const side of [-1,1]){
        const pocket=new T.Path();
        pocket.moveTo(side*.08,-.280);pocket.lineTo(side*.294,-.280);pocket.lineTo(side*.125,-.109);pocket.closePath();
        shape.holes.push(pocket);
      }
      const g=new T.ExtrudeGeometry(shape,{depth:.052,bevelEnabled:true,bevelSize:.008,bevelThickness:.006,bevelSegments:2,curveSegments:12});
      part(g,frame,[x+.026,py,pz],orient);
      box([x,py-.373,pz],.15,.048,1.07,steel);
      for(const z of [-.438,.443])stud([x,py-.349,pz+z],[0,1,0],.031);
    }
    for(const offset of [-.196,.196])cheek(px+offset);
    box([px,py-.435,pz],.62,.092,1.19,graphite);
    box([px,py-.484,pz],.69,.035,1.24,frame);
    // Twin flanges keep the guide groove exposed. The running strand leaves
    // tangent to the upper side of the wheel instead of intersecting its axle.
    rod(axle(-.169),axle(.169),radius,graphite,radius,40);
    for(const side of [-1,1]){
      rod(axle(side*.105),axle(side*.138),radius+.019,frame,radius+.019,40);
      rod(axle(side*.136),axle(side*.149),radius+.023,steel,radius+.023,40);
      rod(axle(side*.15),axle(side*.245),.086,steel,.086,32);
    }
    rod(axle(-.216),axle(-.234),.148,black,.148,40);
    rod(axle(-.235),axle(-.251),.135,steel,.135,40);
    rod(axle(-.252),axle(-.269),.106,frame,.106,36);
    rod(axle(-.270),axle(-.296),.063,anodized,.063,6);
    rod(axle(-.297),axle(-.299),.031,black,.031,6);
    for(let i=0;i<8;i++){
      const a=i*tau/8;
      stud([px-.25,py+.115*Math.sin(a),pz+.115*Math.cos(a)],[-1,0,0],.012);
    }

    // Structural connections into four deck hardpoints; steel ferrules and
    // bolted feet visibly close the load path against the cylindrical bus.
    for(const zsign of [-1,1]){
      const z=pz+zsign*.45,foot=pz+zsign*.76;
      box([1.32,-.54,foot],.29,.078,.21,frame);
      rod([px-.20,py-.386,z],[1.22,-.511,foot],.045,graphite,.055);
      rod([px+.19,py-.344,z],[1.40,-.505,foot],.048,steel,.06);
      for(const x of [1.208,1.425])stud([x,-.499,foot],[0,1,0],.023);
    }
    const lead=vec([-.104,.252,-.962]).normalize();
    const radial=new T.Vector3(0,-lead.z,lead.y).normalize().multiplyScalar(radius+.015);
    function cable(x:number,dist:number):XYZ{
      return vec(pivot).add(radial).add(new T.Vector3(x,0,0)).addScaledVector(lead,dist).toArray();
    }
    const tracks=site==='phobos'?[-.041,.041]:[0];
    for(const x of tracks){
      // The inboard strand follows the drum before passing through the deck.
      // The outbound strand begins at that same tangency point.
      const axleAxis=new T.Vector3(1,0,0);
      const contact=(angle:number)=>vec(pivot).add(new T.Vector3(x,0,0)).add(radial.clone().applyAxisAngle(axleAxis,angle));
      const wrap=1.84;
      const strand=Array.from({length:7},(_,i)=>contact(i*wrap/6).toArray());
      const inboardDirection=new T.Vector3().crossVectors(axleAxis,radial).applyAxisAngle(axleAxis,wrap).normalize();
      strand.push(contact(wrap).addScaledVector(inboardDirection,.65).toArray());
      hose(strand,.025,graphite);
      rod(cable(x,0),cable(x,51),.027,graphite,.012,10);
      rod(cable(x-.018,.04),cable(x-.008,51),.005,steel,.002,6);
      for(const distance of [.76,3.8,11.4])rod(cable(x,distance),cable(x,distance+.040),.0275,frame,.0275,10);
    }

    // The pair of rollers is visibly open between cheeks. A band protected
    // power lead follows the drive case, with a separate amber fibre line.
    rod(axle(.24),axle(.41),.164,graphite,.141,32);
    for(const x of [.267,.298,.33,.365])rod(axle(x),axle(x+.014),.168,steel,.162,32);
    hose([[1.48,-.17,-2.78],[1.54,-.15,-2.68],[1.58,-.34,-2.38],[1.81,-.43,-2.19],[1.80,-.50,-2.07]],.027,black);
    hose([[1.47,-.14,-2.81],[1.55,-.117,-2.67],[1.62,-.31,-2.40],[1.86,-.41,-2.16],[1.85,-.50,-2.06]],.012,marker);
    box([1.806,-.516,-2.09],.21,.059,.18,black);
  }

  // A static assembly can be rendered by finish in either camera pipeline.
  // Keep the UVs so the software camera sees the same cloth, folds and plate.
  for(const [material,parts] of buckets){
    const geometry=mergeGeometries(parts,false)!;parts.forEach(p=>p.dispose());
    const mesh=new T.Mesh(geometry,material);mesh.castShadow=true;mesh.receiveShadow=true;group.add(mesh);
  }
  return {group,dispose(){group.children.forEach(o=>(o as T.Mesh).geometry.dispose());materials.forEach(m=>m.dispose());surfaces.dispose();}};
}
