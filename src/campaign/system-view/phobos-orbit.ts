import {MARS,PHOBOS,PHOBOS_DEFAULT,RATE} from '../../simulation/phobos.js';

export const orbitSpeed=1200;
const marsSpin=2*Math.PI/(24*3600+37*60+22.66);

// North-up spacecraft view down the orbit normal. Counterclockwise motion
// has negative screen angle. Only the moon and fittings are magnified.
export function orbitGeometry(seconds:number){
  const time=seconds*orbitSpeed,angle=-.32-RATE*time;
  return {angle,rotation:-marsSpin*time,x:Math.cos(angle),y:Math.sin(angle),
    radius:MARS.radius/PHOBOS.separation,lower:(MARS.radius+MARS.cutoff)/PHOBOS.separation,
    upper:1+(PHOBOS.radius+PHOBOS_DEFAULT.outwardKm*1000)/PHOBOS.separation};
}

// Project the north hemisphere once per texture. Two cached layers allow
// terrain to rotate independently of the illumination and the orbit line.
export function polarPlates(map:HTMLImageElement){
  const canvas=(size:number)=>{
    const c=document.createElement('canvas');c.width=c.height=size;return c;
  };
  const n=512,source=canvas(2048),ctx=source.getContext('2d')!;
  ctx.drawImage(map,0,0,2048,1024);
  const pixels=ctx.getImageData(0,0,2048,512).data;
  const globe=canvas(n),g=globe.getContext('2d')!,out=g.createImageData(n,n);
  for(let j=0;j<n;j++)for(let i=0;i<n;i++){
    const x=(i+.5)*2/n-1,y=(j+.5)*2/n-1,r=Math.hypot(x,y);
    if(r>1)continue;
    const u=Math.floor((.5+Math.atan2(-y,x)/(2*Math.PI))*2048)%2048;
    const v=Math.floor(Math.asin(r)*1024/Math.PI);
    const k=4*(u+2048*v),p=4*(i+n*j);
    for(let b=0;b<3;b++)out.data[p+b]=pixels[k+b];
    out.data[p+3]=255;
  }
  g.putImageData(out,0,0);
  const overlay=canvas(1280),h=overlay.getContext('2d')!,r=600*orbitGeometry(0).radius;
  h.translate(640,640);
  h.beginPath();h.arc(0,0,600,0,Math.PI*2);h.lineWidth=2;h.strokeStyle='#9fbfd477';h.stroke();
  for(let i=0;i<60;i++){
    h.rotate(Math.PI/30);h.fillStyle='#b8cddb99';h.fillRect(-1,600,2,i%5?5:13);
  }
  const shade=h.createRadialGradient(-.52*r,-.38*r,.05*r,-.52*r,-.38*r,1.58*r);
  shade.addColorStop(0,'#ffb96612');shade.addColorStop(.52,'#40130830');
  shade.addColorStop(.76,'#100d17ad');shade.addColorStop(1,'#04050afa');
  h.beginPath();h.arc(0,0,r,0,Math.PI*2);h.fillStyle=shade;h.fill();
  h.strokeStyle='#ffa67866';h.shadowColor='#db7035';h.shadowBlur=12;h.stroke();
  return {globe,overlay};
}
