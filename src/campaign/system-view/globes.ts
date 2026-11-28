import {bodies,dot,minus,unit,type Body,type Projection,type Vec} from './geometry.js';

type Pixels={data:Uint8ClampedArray;w:number;h:number};
function layer(size:number){const c=document.createElement('canvas');c.width=c.height=size;return c;}
const longitude:Record<Body,number>={earth:.29,moon:.02,mars:.33,phobos:.12,mercury:.20,ceres:.29,sun:0};

// Cache the lit disc until its camera orientation or required resolution changes.
// Only requested bodies load a texture. No background downloads or animation loop.
export function globePainter(invalidate:()=>void){
  const maps=new Map<string,Pixels>(),pending=new Set<string>();
  const cache=new Map<Body,{key:string;canvas:HTMLCanvasElement}>();
  let alive=true;
  function load(id:string){
    if(pending.has(id))return;
    pending.add(id);
    const image=new Image();
    image.onload=()=>{
      if(!alive)return;
      const c=layer(1);c.width=Math.min(1200,image.naturalWidth);c.height=Math.round(image.naturalHeight*c.width/image.naturalWidth);
      const ctx=c.getContext('2d',{willReadFrequently:true});if(!ctx)return;
      ctx.drawImage(image,0,0,c.width,c.height);
      maps.set(id,{data:ctx.getImageData(0,0,c.width,c.height).data,w:c.width,h:c.height});
      if(id==='earth-clouds')cache.delete('earth');else cache.delete(id as Body);
      invalidate();
    };
    image.src='/textures/'+id+'.webp';
  }
  function sample(m:Pixels,u:number,v:number){return 4*(Math.min(m.h-1,Math.max(0,Math.floor(v*m.h)))*m.w+Math.min(m.w-1,Math.max(0,Math.floor(u*m.w))));}
  function get(id:Body,size:number,view:Projection){
    if(id!=='sun')load(id);if(id==='earth')load('earth-clouds');
    const n=Math.min(640,Math.max(32,Math.ceil(size/16)*16));
    const key=[n,...view.front.map(v=>Math.round(v*65)),...view.right.map(v=>Math.round(v*65))].join('/');
    const old=cache.get(id);if(old?.key===key)return old.canvas;
    const c=old?.canvas??layer(n);c.width=c.height=n;
    const ctx=c.getContext('2d')!,out=ctx.createImageData(n,n),buf=out.data;
    const {right,up,front}=view, sun=unit(minus(bodies.sun.at,bodies[id].at)),earth=id==='earth';
    const lamp:Vec=[dot(sun,right),dot(sun,up),dot(sun,front)];
    const texture=maps.get(id),cloud=earth?maps.get('earth-clouds'):undefined;
    const base=parseInt(bodies[id].color.slice(1),16);
    for(let y=0;y<n;y++)for(let x=0;x<n;x++){
      const nx=(2*x+1)/n-1,ny=1-(2*y+1)/n,r2=nx*nx+ny*ny;
      if(r2>=1)continue;
      const nz=Math.sqrt(1-r2),off=4*(y*n+x);
      const wx=right[0]*nx+up[0]*ny+front[0]*nz,wy=right[1]*nx+up[1]*ny+front[1]*nz,wz=right[2]*nx+up[2]*ny+front[2]*nz;
      const u=((Math.atan2(-wz,wx)/(2*Math.PI)+.5+longitude[id])%1+1)%1,v=Math.acos(Math.max(-1,Math.min(1,wy)))/Math.PI;
      let r=base>>16,g=(base>>8)&255,b=base&255;
      if(id==='sun'){
        const swirl=Math.sin(u*32+2*Math.sin(v*23))+Math.cos(v*45+Math.sin(u*33));
        const grain=.5+.5*Math.sin(u*370+swirl*2.3)*Math.cos(v*250+3*swirl),limb=.52+.48*Math.pow(nz,.45);
        r=255;g=(183+grain*27+swirl*8)*limb;b=(84+grain*35+swirl*12)*limb;
      }else{
        if(texture){const i=sample(texture,u,v);r=texture.data[i];g=texture.data[i+1];b=texture.data[i+2];}
        if(cloud){const k=cloud.data[sample(cloud,u,v)]/255*.82;r+=(245-r)*k;g+=(250-g)*k;b+=(252-b)*k;}
        const incidence=nx*lamp[0]+ny*lamp[1]+nz*lamp[2];
        const light=.20+1.08*Math.pow(Math.max(0,incidence),.63);
        const rim=earth?Math.pow(1-nz,3)*(.38+.62*Math.max(0,incidence)):0;
        r=r*light+rim*32;g=g*light+rim*119;b=b*light+rim*190;
      }
      buf[off]=r;buf[off+1]=g;buf[off+2]=b;buf[off+3]=Math.min(1,(1-Math.sqrt(r2))*n*.52)*255;
    }
    ctx.putImageData(out,0,0);cache.set(id,{key,canvas:c});return c;
  }
  return {get,dispose(){alive=false;maps.clear();cache.clear();}};
}
