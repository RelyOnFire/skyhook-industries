import type {Campaign,SiteId} from '../model.js';
import {ROUTES,siteLocked} from '../model.js';
import type {TrafficItem} from '../traffic.js';
import {bodies,corridor,progress,plus,minus,magnitude,times,unit,projector,type Body,type Vec} from './geometry.js';
import {globePainter} from './globes.js';
import {drawCraft} from './craft.js';

export type Target='system'|'flight'|'swarm'|SiteId;
export type Camera={yaw:number;pitch:number;zoom:number};
export const home:Camera={yaw:0,pitch:.60,zoom:1};
export type Scene={world:Campaign|null;target:Target;traffic:TrafficItem[];tracked?:TrafficItem;route?:{from:SiteId;to:SiteId};camera:Camera};
export type Hit={id:SiteId|string;x:number;y:number;r:number};
const ink={materials:'#c8d7de',equipment:'#e0a76e',water:'#80d2e9',mirrors:'#f1cd79'};
const tau=Math.PI*2;
const visibleBodies=(world:Campaign|null):Body[]=>['sun','mercury','earth','moon','mars','phobos',...(world?.solar.powerLink?['ceres']:[])] as Body[];
export function createSystemCamera(canvas:HTMLCanvasElement,read:()=>Scene){
  const ctx=canvas.getContext('2d',{alpha:false});if(!ctx)throw Error('Canvas unavailable');
  const g=ctx;
  let hits:Hit[]=[],pending=0,active=true;
  const invalidate=()=>{if(active&&!pending)pending=requestAnimationFrame(()=>{pending=0;draw();});};
  const spheres=globePainter(invalidate);
  function draw(){
    if(!active)return;
    const w=canvas.clientWidth,h=canvas.clientHeight;if(!w||!h)return;
    const dpr=Math.min(1.8,window.devicePixelRatio||1);
    const rw=Math.round(w*dpr),rh=Math.round(h*dpr);
    if(canvas.width!==rw||canvas.height!==rh){canvas.width=rw;canvas.height=rh;}
    g.setTransform(dpr,0,0,dpr,0,0);hits=[];
    const {world,target,traffic,tracked,route,camera}=read();
    const day=world?.day??0,follow=target==='flight'?tracked:undefined;
    const swarm=target==='swarm';
    const site=target==='system'||target==='flight'||swarm?null:target,wide=!follow&&!site&&!swarm;
    const center:Vec=follow?corridor(follow.from,follow.to,progress(follow,day)):swarm?bodies.sun.at:site?bodies[site].at:[.05,0,-.65];
    const span=(follow?1.35:swarm?3.8:site?Math.max(1.5,bodies[site].r*5.6):12.0)/camera.zoom;
    const view=projector(w,h,center,span,camera.yaw,camera.pitch),p=view.project;
    const grad=g.createLinearGradient(0,0,w*.85,h);grad.addColorStop(0,'#141b26');grad.addColorStop(.39,'#09111e');grad.addColorStop(1,'#030710');g.fillStyle=grad;g.fillRect(0,0,w,h);
    // Fixed sky directions remain stable while focusing or zooming.
    for(let i=0;i<390;i++){
      const az=i*2.399963,el=Math.asin((i+.5)/195-1),v:Vec=[Math.cos(az)*Math.cos(el),Math.sin(el),Math.sin(az)*Math.cos(el)];
      const side=v[0]*view.right[0]+v[2]*view.right[2],up=v[0]*view.up[0]+v[1]*view.up[1]+v[2]*view.up[2],depth=-(v[0]*view.front[0]+v[1]*view.front[1]+v[2]*view.front[2]);
      if(depth<.35)continue;
      const x=w*.5+side*w*.63/depth,y=h*.5-up*w*.63/depth;
      g.fillStyle=i%7===0?'#a9bbd0':'#5b687d';g.fillRect(x,y,i%7===0?1.45:1,i%7===0?1.45:1);
    }
    interface Paint{z:number;run:()=>void}
    const shapes:Paint[]=[];
    const shown=visibleBodies(world);
    const surfaces=shown.map(id=>{const v=p(bodies[id].at);return {v,r:bodies[id].r*v.scale,body:id};});
    // A line in front of a globe's centre can still be behind its visible surface.
    function blocked(x:number,y:number,z:number){
      return surfaces.some(({v,r,body})=>{
        if(!v.visible||z>v.z+bodies[body].r)return false;
        const xNorm=(x-v.x)/r,yNorm=(y-v.y)/(r*(body==='phobos'?.83:1));
        const limb=1-xNorm*xNorm-yNorm*yNorm;
        return limb>0&&z<v.z+bodies[body].r*Math.sqrt(limb);
      });
    }
    const labels:{name:string;x:number;y:number;r:number;color:string;priority:number;id?:string}[]=[];
    const inFrame=(x:number,y:number,r:number)=>x+r>=0&&x-r<=w&&y+r>=0&&y-r<=h;
    function segment(a:Vec,b:Vec,color:string,width=1){
      const l=p(a),r=p(b);if(!l.visible||!r.visible)return;
      if(Math.max(l.x,r.x)<0||Math.min(l.x,r.x)>w||Math.max(l.y,r.y)<0||Math.min(l.y,r.y)>h)return;
      if(blocked((l.x+r.x)/2,(l.y+r.y)/2,(l.z+r.z)/2))return;
      shapes.push({z:(l.z+r.z)/2,run:()=>{g.strokeStyle=color;g.lineWidth=width;g.beginPath();g.moveTo(l.x,l.y);g.lineTo(r.x,r.y);g.stroke();}});
    }
    function curve(fn:(t:number)=>Vec,color:string,width=1,steps=72){
      let a=fn(0);for(let j=1;j<=steps;j++){const b=fn(j/steps);segment(a,b,color,width);a=b;}
    }
    function orbit(c:Vec,r:number,color:string){
      curve(t=>plus(c,[Math.cos(t*tau)*r,0,Math.sin(t*tau)*r]),color,1,110);
    }
    for(const id of shown){
      if(id==='sun')continue;
      const parent=id==='phobos'?'mars':id==='moon'?'earth':'sun';
      orbit(bodies[parent].at,magnitude(minus(bodies[id].at,bodies[parent].at)),id===site?'#69798a88':'#52627a4a');
    }
    const sameLeg=(a:SiteId,b:SiteId,from?:SiteId,to?:string)=>(a===from&&b===to)||(a===to&&b===from);
    for(const leg of ROUTES){
      if([leg.a,leg.b].some(id=>world?siteLocked(world,id):id==='mercury'||id==='ceres'))continue;
      const followed=tracked&&sameLeg(leg.a,leg.b,tracked.from,tracked.to);
      const planned=sameLeg(leg.a,leg.b,route?.from,route?.to);
      curve(t=>corridor(leg.a,leg.b,t),followed?ink[tracked.kind]:planned?'#dca878':'#749fa67a',followed||planned?1.65:.8,45);
    }
    if(world?.solar.launchArray)curve(t=>corridor('mercury','swarm',t),'#e2bc728c',1,40);
    if(world?.solar.powerLink)segment(plus(bodies.sun.at,[.7,.12,.75]),bodies.mercury.at,'#79c8b28a',1.4);
    for(const id of shown){
      const body=bodies[id],point=p(body.at),r=body.r*point.scale;if(!point.visible||!inFrame(point.x,point.y,r*2))continue;
      shapes.push({z:point.z,run:()=>{
        const {x,y}=point;
        if(id==='sun'||id==='earth'){
          const outer=id==='sun'?r*2.5:r*1.10,glow=g.createRadialGradient(x,y,r*.90,x,y,outer);
          glow.addColorStop(0,id==='sun'?'#ffc379ab':'#56aeef70');glow.addColorStop(.3,id==='sun'?'#e9954b35':'#548bc422');glow.addColorStop(1,'#00000000');
          g.fillStyle=glow;g.fillRect(x-outer,y-outer,outer*2,outer*2);
        }
        const disc=spheres.get(id,2*r*dpr,view),ell=id==='phobos'?.83:1;
        g.drawImage(disc,x-r,y-r*ell,2*r,2*r*ell);
      }});
      if(!follow&&(wide||id===site||id==='mars'&&site==='phobos')){
        if(id!=='sun'&&id!=='mars')hits.push({id,x:point.x,y:point.y,r:Math.max(12,Math.min(90,r))});
        labels.push({name:body.label,x:point.x,y:point.y,r,color:id===site?'#ffcf9b':'#d0d9e3',priority:id===site?4:id==='phobos'?3:1,id:id==='mars'||id==='sun'?undefined:id});
      }
      if(id==='sun'||id==='mars'||!(world?world.ports[id].level:id==='earth'))continue;
      if(id==='phobos'){
        const radial=unit(minus(body.at,bodies.mars.at));
        segment(plus(body.at,times(radial,-body.r*2.7)),plus(body.at,times(radial,-body.r*.85)),'#f6c597',1.8);
        segment(plus(body.at,times(radial,body.r*.85)),plus(body.at,times(radial,body.r*3.25)),'#f6c597',1.8);
      }else{
        const phase=-.88+day*.045,rr=body.r*1.46;
        const track=(a:number):Vec=>plus(body.at,[rr*Math.cos(a),rr*.8*Math.sin(a),rr*.6*Math.sin(a)]);
        curve(t=>track(t*tau),'#91b4c05a',.8,74);
        const hub=track(phase),spin=day*.37+.55,arm:Vec=[Math.sin(spin)*body.r*.56,Math.cos(spin)*body.r*.56,0];
        segment(minus(hub,arm),plus(hub,arm),'#e5c59d',wide?1.1:2);
        for(const pos of [hub,minus(hub,arm),plus(hub,arm)]){
          const o=p(pos);if(!o.visible)continue;
          shapes.push({z:o.z,run:()=>{g.fillStyle='#d7e2e7';const n=wide?2:3.4;g.fillRect(o.x-n/2,o.y-n/2,n,n);}});
        }
      }
    }
    const mass=world?.solar.deployedT??0;
    if(mass>0){
      const count=Math.min(100,Math.ceil(mass/10)),shells=mass>=50000?5:mass>=10000?4:mass>=2000?3:2;
      for(let i=0;i<count;i++){
        const a=i*2.39996+day*.017,ring=i%shells,rr=1.02+ring*.18;
        const tilt=.2+ring*.23,at=plus(bodies.sun.at,[rr*Math.cos(a),rr*Math.sin(a)*Math.sin(tilt),rr*Math.sin(a)*Math.cos(tilt)]);
        const pos=p(at);
        if(!pos.visible||blocked(pos.x,pos.y,pos.z))continue;
        const along:Vec=[-.045*Math.sin(a),.045*Math.cos(a)*Math.sin(tilt),.045*Math.cos(a)*Math.cos(tilt)];
        const across:Vec=[0,.025*Math.cos(tilt),-.025*Math.sin(tilt)];
        const corners=[minus(minus(at,along),across),minus(plus(at,along),across),plus(plus(at,along),across),plus(minus(at,along),across)].map(p);
        shapes.push({z:pos.z,run:()=>{
          g.fillStyle=i%4===0?'#e3dfb5':'#bc9a68';g.strokeStyle='#ffe3a8';g.lineWidth=.65;
          g.beginPath();corners.forEach((v,j)=>j?g.lineTo(v.x,v.y):g.moveTo(v.x,v.y));g.closePath();g.fill();g.stroke();
        }});
      }
    }
    for(const f of traffic){
      const t=progress(f,day),at=corridor(f.from,f.to,t),q=p(at);if(!q.visible||!inFrame(q.x,q.y,60))continue;
      const chosen=f.id===tracked?.id;
      if(!(follow&&chosen)&&blocked(q.x,q.y,q.z))continue;
      if(follow&&chosen){
        const dir=minus(corridor(f.from,f.to,Math.min(1,t+.01)),corridor(f.from,f.to,Math.max(0,t-.01)));
        shapes.push({z:q.z,run:()=>drawCraft(g,view,at,.20,Math.atan2(dir[2],dir[0]),f)});
      }else{
        shapes.push({z:q.z+.012,run:()=>{g.save();g.translate(q.x,q.y);g.rotate(Math.PI/4);g.fillStyle=ink[f.kind];const n=chosen?7:4;g.fillRect(-n/2,-n/2,n,n);
          if(chosen){g.strokeStyle=ink[f.kind];g.lineWidth=1;g.strokeRect(-7,-7,14,14);}g.restore();}});
        hits.push({id:f.id,x:q.x,y:q.y,r:chosen?14:9});
        if(chosen)labels.push({name:f.label,x:q.x,y:q.y,r:8,color:ink[f.kind],priority:5,id:f.id});
      }
    }
    shapes.sort((a,b)=>a.z-b.z).forEach(s=>s.run());
    const occupied:{x:number;y:number;w:number}[]=[];
    labels.sort((a,b)=>b.priority-a.priority);
    g.textAlign='left';g.font='500 '+(w<430?'10':'11')+'px system-ui,sans-serif';
    for(const label of labels){
      const {name,x,y,r,color}=label,tw=g.measureText(name).width;
      const tx=Math.max(5,Math.min(w-tw-6,x-tw/2));
      const rows=[y+r+14,y-r-7,y+r+28,y-r-22];
      const ty=rows.find(v=>v>14&&v<h-9&&occupied.every(b=>Math.abs(b.y-v)>13||tx+tw<b.x-4||tx>b.x+b.w+4));
      if(ty===undefined||!inFrame(x,y,4))continue;
      occupied.push({x:tx,y:ty,w:tw});g.lineWidth=3;g.strokeStyle='#060c14';g.strokeText(name,tx,ty);g.fillStyle=color;g.fillText(name,tx,ty);
      if(label.id)hits.push({id:label.id,x:tx+tw/2,y:ty-4,r:Math.max(10,tw*.52)});
    }
  }
  const observer=new ResizeObserver(invalidate);observer.observe(canvas);invalidate();
  return {invalidate,pick(x:number,y:number){return hits.filter(s=>Math.hypot(x-s.x,y-s.y)<=s.r).sort((a,b)=>Math.hypot(x-a.x,y-a.y)/a.r-Math.hypot(x-b.x,y-b.y)/b.r)[0]?.id;},
    dispose(){active=false;observer.disconnect();cancelAnimationFrame(pending);spheres.dispose();}};
}
