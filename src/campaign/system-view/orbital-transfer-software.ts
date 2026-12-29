import * as T from 'three';

type Geometry = { xyz:Float32Array; normals:Float32Array; indices:Uint32Array; count:number; uv:Float32Array|undefined };
type Surface = {
  geometry:Geometry; projected:Float32Array; colors:Float32Array; specular:Float32Array;
  angleKey:Float64Array; projection:T.Matrix4; hasProjection:boolean; stencil?:ImageData;
};

// Workshop meshes share facet vertices after baking. Index their position and
// normal together, retaining hard edges while avoiding repeated transforms.
function compact(g:T.BufferGeometry):Geometry{
  const p=g.getAttribute('position'),n=g.getAttribute('normal'),unique=new Map<number,number>();
  const xyz=new Float32Array(p.count*3),normals=new Float32Array(xyz.length);
  const links=new Int32Array(p.count),vertexIds=new Uint32Array(p.count);
  const sourceUV=g.getAttribute('uv'),uv=sourceUV?new Float32Array(p.count*2):undefined;
  const floats=new Float32Array(uv?8:6),bits=new Uint32Array(floats.buffer);
  let count=0;
  for(let i=0;i<p.count;i++){
    floats[0]=p.getX(i)||0;floats[1]=p.getY(i)||0;floats[2]=p.getZ(i)||0;
    floats[3]=n.getX(i)||0;floats[4]=n.getY(i)||0;floats[5]=n.getZ(i)||0;
    if(uv){floats[6]=sourceUV.getX(i);floats[7]=sourceUV.getY(i);}
    let key=2166136261;
    for(let k=0;k<bits.length;k++)key=Math.imul(key^bits[k],16777619);
    const head=unique.get(key)??-1;
    let found=head;
    while(found>=0){
      const j=found*3;
      if(xyz[j]===floats[0]&&xyz[j+1]===floats[1]&&xyz[j+2]===floats[2]&&
        normals[j]===floats[3]&&normals[j+1]===floats[4]&&normals[j+2]===floats[5]&&
        (!uv||uv[found*2]===floats[6]&&uv[found*2+1]===floats[7]))break;
      found=links[found];
    }
    if(found<0){
      found=count++;unique.set(key,found);links[found]=head;
      const j=found*3;
      xyz[j]=floats[0];xyz[j+1]=floats[1];xyz[j+2]=floats[2];
      normals[j]=floats[3];normals[j+1]=floats[4];normals[j+2]=floats[5];
      if(uv){uv[found*2]=sourceUV.getX(i);uv[found*2+1]=sourceUV.getY(i);}
    }
    vertexIds[i]=found;
  }
  const indices=g.index?Uint32Array.from(g.index.array,i=>vertexIds[i]):vertexIds;
  return {xyz,normals,count,indices,uv};
}

const sunlight=new T.Vector3(-4.4,4,2.4).normalize();
const tone=Uint8ClampedArray.from({length:4096},(_,i)=>{
  const x=i/768,filmic=Math.min(1,x*(2.51*x+.03)/(x*(2.43*x+.59)+.14));
  return 255*(filmic<=.00313?12.92*filmic:1.055*filmic**(1/2.4)-.055);
});
const encode=(value:number)=>tone[Math.max(0,Math.min(4095,value*768|0))];

function makeSurface(geometry:Geometry,material:T.MeshStandardMaterial):Surface{
  const specular=Float32Array.from({length:256},(_,i)=>(i/255)**(5+64*(1-material.roughness)));
  const plate=material.map?.image as HTMLCanvasElement|undefined;
  const stencil=plate?.getContext?.('2d')?.getImageData(0,0,plate.width,plate.height);
  return {geometry,stencil,projected:new Float32Array(geometry.count*3),colors:new Float32Array(geometry.count*3),
    specular,angleKey:new Float64Array(12).fill(NaN),projection:new T.Matrix4(),hasProjection:false};
}

const normalBasis=new T.Matrix3(),worldCenter=new T.Vector3(),eyeDirection=new T.Vector3(),half=new T.Vector3();
function illuminate(s:Surface,mesh:T.Mesh,material:T.MeshStandardMaterial,camera:T.PerspectiveCamera){
  const basis=normalBasis.getNormalMatrix(mesh.matrixWorld).elements;
  // All meshes in the transfer head have a uniform scale. Remove scale from
  // the normal matrix once per mesh rather than normalizing each vertex.
  const norm=1/Math.hypot(basis[0],basis[1],basis[2]);
  const pos=mesh.geometry.boundingSphere!;
  worldCenter.copy(pos.center).applyMatrix4(mesh.matrixWorld);
  eyeDirection.setFromMatrixPosition(camera.matrixWorld).sub(worldCenter).normalize();
  let same=true;
  for(let i=0;i<9;i++){
    const value=basis[i]*norm;basis[i]=value;
    if(Math.abs(s.angleKey[i]-value)>.008||!Number.isFinite(s.angleKey[i]))same=false;
  }
  const eye=eyeDirection;
  if(same&&Math.abs(s.angleKey[9]-eye.x)+Math.abs(s.angleKey[10]-eye.y)+Math.abs(s.angleKey[11]-eye.z)<.04)return;
  s.angleKey.set(basis);s.angleKey[9]=eye.x;s.angleKey[10]=eye.y;s.angleKey[11]=eye.z;
  half.copy(eye).add(sunlight).normalize();
  const {normals,count}=s.geometry,colors=s.colors,base=material.color,m=material.metalness;
  for(let i=0;i<count*3;i+=3){
    const x=normals[i],y=normals[i+1],z=normals[i+2];
    const nx=basis[0]*x+basis[3]*y+basis[6]*z,ny=basis[1]*x+basis[4]*y+basis[7]*z,nz=basis[2]*x+basis[5]*y+basis[8]*z;
    const sun=Math.max(0,nx*sunlight.x+ny*sunlight.y+nz*sunlight.z);
    const gloss=s.specular[Math.max(0,Math.min(255,(nx*half.x+ny*half.y+nz*half.z)*255|0))];
    const horizon=Math.max(0,-ny*.52+.12);
    const diffuse=(.18+.16*horizon+1.57*sun)*(1-.51*m);
    const refl=(.06+.85*m)*(gloss*(.65+1.1*m)+.28*horizon);
    colors[i]=encode(base.r*diffuse+refl*(.5+.5*base.r));
    colors[i+1]=encode(base.g*diffuse+refl*(.55+.45*base.g));
    colors[i+2]=encode(base.b*diffuse+refl*(.66+.34*base.b));
  }
}

function raster(s:Surface,w:number,h:number,depth:Float32Array,rgba:Uint32Array,doubleSided:boolean){
  const v=s.projected,c=s.colors,tri=s.geometry.indices;
  for(let i=0;i<tri.length;i+=3){
    let a=tri[i]*3,b=tri[i+1]*3,d=tri[i+2]*3;
    if(v[a+2]<=0||v[b+2]<=0||v[d+2]<=0)continue;
    const signed=(v[b]-v[a])*(v[d+1]-v[a+1])-(v[b+1]-v[a+1])*(v[d]-v[a]);
    if(doubleSided?Math.abs(signed)<.12:signed>-.12)continue;
    // Scan along horizontal spans inside the triangle. Thin tethers can
    // cross the frame diagonally without iterating their whole bounding box.
    if(v[a+1]>v[b+1]){const k=a;a=b;b=k;}
    if(v[b+1]>v[d+1]){const k=b;b=d;d=k;}
    if(v[a+1]>v[b+1]){const k=a;a=b;b=k;}
    const ax=v[a],ay=v[a+1],az=v[a+2],x1=v[b]-ax,y1=v[b+1]-ay,x2=v[d]-ax,y2=v[d+1]-ay;
    const top=Math.max(0,Math.ceil(ay-.5)),end=Math.min(h,Math.ceil(v[d+1]-.5));
    if(top>=end||Math.max(ax,v[b],v[d])<0||Math.min(ax,v[b],v[d])>=w)continue;
    const inv=1/(x1*y2-y1*x2),du=y2*inv,dv=-y1*inv;
    const dz1=v[b+2]-az,dz2=v[d+2]-az,dz=du*dz1+dv*dz2;
    const r=c[a],g=c[a+1],blue=c[a+2];
    const r1=c[b]-r,r2=c[d]-r,g1=c[b+1]-g,g2=c[d+1]-g,b1=c[b+2]-blue,b2=c[d+2]-blue;
    const dr=r1*du+r2*dv,dg=g1*du+g2*dv,db=b1*du+b2*dv;
    const plate=s.stencil,uv=s.geometry.uv;
    const ai=a/3*2,bi=b/3*2,di=d/3*2;
    const tx=uv?uv[ai]:0,ty=uv?uv[ai+1]:0;
    const tx1=uv?uv[bi]-tx:0,tx2=uv?uv[di]-tx:0,ty1=uv?uv[bi+1]-ty:0,ty2=uv?uv[di+1]-ty:0;
    const k0=x2/y2,k1=y1===0?0:x1/y1,k2=y2===y1?0:(x2-x1)/(y2-y1);
    for(let yy=top;yy<end;yy++){
      const y=yy+.5-ay,long=ax+k0*y,short=y<y1?ax+k1*y:v[b]+k2*(y-y1);
      const start=Math.max(0,Math.ceil(Math.min(long,short)-.5)),stop=Math.min(w,Math.ceil(Math.max(long,short)-.5));
      const x=start+.5-ax,u=(x*y2-y*x2)*inv,t=(x1*y-y1*x)*inv;
      let z=az+u*dz1+t*dz2,rr=r+u*r1+t*r2,gg=g+u*g1+t*g2,bb=blue+u*b1+t*b2;
      for(let xx=start,pixel=yy*w+start;xx<stop;xx++,pixel++,z+=dz,rr+=dr,gg+=dg,bb+=db){
        if(z>depth[pixel]){
          depth[pixel]=z;
          if(plate){
            const uu=u+(xx-start)*du,vv=t+(xx-start)*dv;
            const txel=Math.max(0,Math.min(plate.width-1,((tx+uu*tx1+vv*tx2)*plate.width)|0));
            const tyel=Math.max(0,Math.min(plate.height-1,((1-ty-uu*ty1-vv*ty2)*plate.height)|0));
            const j=4*(tyel*plate.width+txel),data=plate.data;
            rgba[pixel]=0xff000000|(data[j+2]*bb/255<<16)|(data[j+1]*gg/255<<8)|(data[j]*rr/255);
          }else rgba[pixel]=0xff000000|((bb+.5)<<16)|((gg+.5)<<8)|(rr+.5);
        }
      }
    }
  }
}

// Nearby silhouettes shade fitting recesses and intersecting truss joints.
// Depth limits prevent a distant craft or a cable against the sky from casting
// a screen-space shadow onto a different part of the assembly.
function contactShadows(w:number,h:number,depth:Float32Array,pixels:Uint32Array){
  const step=Math.max(2,Math.round(h/126)),row=step*w;
  for(let y=step;y<h-step;y++){
    for(let i=y*w+step,end=(y+1)*w-step;i<end;i++){
      const z=depth[i];if(z===0)continue;
      const lo=.014*z*z,hi=.55*z*z;
      const a=depth[i-step]-z,b=depth[i+step]-z,c=depth[i-row]-z,d=depth[i+row]-z;
      const count=Number(a>lo&&a<hi)+Number(b>lo&&b<hi)+Number(c>lo&&c<hi)+Number(d>lo&&d<hi);
      if(!count)continue;
      const color=pixels[i],light=1-count*.065;
      pixels[i]=0xff000000|(((color>>16&255)*light)<<16)|(((color>>8&255)*light)<<8)|((color&255)*light);
    }
  }
}

/** Rasterize the same eye, pin, carrier and grapple as the WebGL camera to a
 * transparent optical layer. One joint depth buffer puts the sliding pin inside
 * the eye even when a player pans, zooms or pauses halfway through engagement. */
export function createTransferCompositor(){
  const optical=document.createElement('canvas'),out=optical.getContext('2d')!;
  const geometry=new WeakMap<T.BufferGeometry,Geometry>(),surfaces=new WeakMap<T.Mesh,Surface>();
  const viewModel=new T.Matrix4(),projection=new T.Matrix4(),lastProjection=new T.Matrix4();
  const eye=new T.Vector3();
  let image:ImageData,pixels:Uint32Array,depth:Float32Array,lastW=0,lastH=0;
  let previous:Surface[]=[],motionPixels=420_000;
  return {draw(ctx:CanvasRenderingContext2D,group:T.Group,view:T.PerspectiveCamera,width:number,height:number,playing=false){
    const scale=Math.min(1,Math.sqrt((playing?motionPixels:770_000)/(width*height)));
    const start=performance.now();
    const w=Math.max(1,Math.round(width*scale)),h=Math.max(1,Math.round(height*scale));
    const lensChanged=lastW!==w||lastH!==h||!lastProjection.equals(view.projectionMatrix);
    let dirty=lensChanged;
    if(w!==lastW||h!==lastH){
      optical.width=w;optical.height=h;image=out.createImageData(w,h);
      pixels=new Uint32Array(image.data.buffer);depth=new Float32Array(w*h);lastW=w;lastH=h;
    }
    lastProjection.copy(view.projectionMatrix);
    group.updateMatrixWorld(true);view.updateMatrixWorld(true);
    const current:Surface[]=[],sided:boolean[]=[];
    group.traverseVisible(node=>{
      if(!(node instanceof T.Mesh)||!(node.material instanceof T.MeshStandardMaterial))return;
      if(!node.geometry.boundingSphere)node.geometry.computeBoundingSphere();
      viewModel.multiplyMatrices(view.matrixWorldInverse,node.matrixWorld);
      const bounds=node.geometry.boundingSphere;
      eye.copy(bounds.center).applyMatrix4(viewModel);
      if(eye.z-bounds.radius*node.matrixWorld.getMaxScaleOnAxis()>=-view.near)return;
      let surface=surfaces.get(node);
      if(!surface){
        const g=geometry.get(node.geometry)??compact(node.geometry);
        geometry.set(node.geometry,g);surface=makeSurface(g,node.material);surfaces.set(node,surface);
      }
      const s=surface,projectionDirty=lensChanged||!s.hasProjection||!s.projection.equals(viewModel);
      if(projectionDirty){
        s.projection.copy(viewModel);s.hasProjection=true;
        illuminate(s,node,node.material,view);
        const m=projection.multiplyMatrices(view.projectionMatrix,viewModel).elements;
        const p=s.geometry.xyz,v=s.projected;
        for(let i=0;i<s.geometry.count*3;i+=3){
          const x=p[i],y=p[i+1],z=p[i+2],d=m[3]*x+m[7]*y+m[11]*z+m[15];
          const inv=d>=view.near?1/d:0;
          v[i]=(1+(m[0]*x+m[4]*y+m[8]*z+m[12])*inv)*w*.5;
          v[i+1]=(1-(m[1]*x+m[5]*y+m[9]*z+m[13])*inv)*h*.5;
          v[i+2]=inv;
        }
      }
      if(projectionDirty||previous[current.length]!==s)dirty=true;
      current.push(s);sided.push(node.material.side===T.DoubleSide);
    });
    if(dirty||current.length!==previous.length){
      pixels.fill(0);depth.fill(0);
      for(let i=0;i<current.length;i++)raster(current[i],w,h,depth,pixels,sided[i]);
      contactShadows(w,h,depth,pixels);
      out.putImageData(image,0,0);previous=current;
      if(playing){
        const ms=Math.max(1,performance.now()-start);
        const target=Math.min(580_000,Math.max(180_000,w*h*11/ms));
        if(target<motionPixels*.65||target>motionPixels*1.65)motionPixels=Math.round(target/20_000)*20_000;
      }
    }
    ctx.drawImage(optical,0,0,width,height);
  },dispose(){previous=[];optical.width=optical.height=1;}};
}
