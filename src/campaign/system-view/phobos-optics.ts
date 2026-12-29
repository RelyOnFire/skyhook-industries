import {orbitGeometry,polarPlates} from './phobos-orbit.js';
import {MARS,PHOBOS,PHOBOS_DEFAULT} from '../../simulation/phobos.js';
import {transferPhase,type TransferView} from './orbital-transfer-pose.js';
import {createMarswardGround,MARSWARD_GATE_HEIGHT} from './phobos-ground.js';

export type PhobosStation='orbit'|'anchor'|'terminal'|'marsward';
export type PhobosLens=PhobosStation|'handling';
export type PhobosView='survey'|PhobosStation;
export const MARSWARD_CLEARANCE_KM=MARS.cutoff/1000;
export const PHOBOS_EXAMPLE_DURATION=27;

type Shot={site?:string;commissioned:boolean;phobosStation?:PhobosStation;example?:string;transfer?:Pick<TransferView,'mode'>|null};

export function phobosView(shot:Shot):PhobosView{
  if(!shot.commissioned||shot.transfer?.mode==='tug')return 'survey';
  if(shot.transfer&&shot.example!=='handling')return 'terminal';
  return shot.phobosStation??(shot.transfer?'terminal':'anchor');
}

export function emptyPhobosBerth(shot:Shot):TransferView|null{
  if(shot.site!=='phobos'||!shot.commissioned||shot.transfer||
      !(shot.phobosStation==='terminal'||shot.phobosStation==='marsward'))return null;
  return {mode:'tether',direction:'arrival',kind:'equipment',progress:.32};
}

export function phobosExample(seconds:number){
  const time=Math.max(0,Math.min(PHOBOS_EXAMPLE_DURATION,seconds));
  let station:PhobosStation,transfer:TransferView|null=null,label:string;
  if(time<10){
    station='terminal';
    transfer={mode:'tether',direction:'arrival',kind:'equipment',progress:Math.min(1,time/8.4)};
    label='Outward terminal · '+transferPhase(transfer);
  }else if(time<15){
    station='orbit';label='Phobos orbit · 1,200×';
  }else{
    station='marsward';
    transfer={mode:'tether',direction:'departure',kind:'equipment',progress:.54+.46*Math.min(1,(time-15)/10)};
    label='Mars-facing berth · '+transferPhase(transfer);
  }
  return {station,transfer,label,orbitSeconds:0,relativePhase:0};
}

type Framing={x:number;y:number;diameter:number;marsDiameter:number;width:number;height:number;zoom:number;aimX:number;aimY:number;roll:number};

// The upper terminal's illustrative camera uses the Flight Studio reference
// reach. Its optical angular sizes are independent of the network map scale.
export function phobosFraming(width:number,height:number,zoom:number,yaw:number,pitch:number,view:PhobosView):Framing{
  const landscape=Math.min(1,Math.max(0,(width/height-.7)/.8));
  const focal=height*zoom/(2*Math.tan(27*Math.PI/180));
  const anchored=view==='anchor';
  const x=width*(anchored?.55:.47-.14*landscape)+focal*.68*Math.tan(yaw);
  const y=height*(anchored?.41+.05*landscape:.39+.08*landscape)+focal*.68*Math.tan(pitch);
  const optics={width,height,zoom,roll:anchored?.36+.51*landscape:0,aimX:focal*.68*Math.tan(yaw),aimY:focal*.68*Math.tan(pitch)};
  if(view==='terminal'){
    const distance=PHOBOS.radius+PHOBOS_DEFAULT.outwardKm*1000;
    const disc=(radius:number,range:number)=>2*focal*radius/Math.sqrt(range*range-radius*radius);
    return {...optics,x,y,diameter:disc(PHOBOS.radius,distance),marsDiameter:disc(MARS.radius,PHOBOS.separation+distance)};
  }
  const size=anchored?.48:.94-.10*landscape;
  return {...optics,x,y,diameter:Math.min(width,height)*size*zoom,marsDiameter:0};
}

type Source=HTMLCanvasElement|HTMLImageElement;
export type PhobosLayer={image:Source;x:number;y:number;width:number;height:number;angle:number;revision?:number;opacity?:number};
const outwardAngle=Math.asin(.37);

// This profile uses the example berth above Mars, independent of the lab design.
export const lowerReachKm=(PHOBOS.separation-PHOBOS.radius-MARS.radius-MARS.cutoff)/1000;
function profileReach(frame:Framing){
  const angle=outwardAngle+frame.roll;
  return frame.zoom*Math.min(.39*frame.width/Math.sin(angle),.37*frame.height/Math.cos(angle));
}

export function phobosArmPosition(frame:Framing,outward:boolean,mapped:boolean){
  // The anchors start just inside the two limbs of the corresponding registered
  // image, on opposite sides of its center. Both cable axes intersect that center.
  const angle=outwardAngle+frame.roll+(outward?0:Math.PI);
  const start=(mapped?.379:outward?.445:.451)*frame.diameter;
  const length=(profileReach(frame)-.451*frame.diameter)*(outward?PHOBOS_DEFAULT.outwardKm/lowerReachKm:1);
  return {x:frame.x+Math.sin(angle)*(start+length/2),y:frame.y-Math.cos(angle)*(start+length/2),
    width:frame.diameter*.15,height:length,angle};
}

function armImage(){
  // Longitudinal strip for both arms. A flared footing, stayed mast, crosshead
  // and paired ribbon edges remain legible as the camera moves in on the root.
  const image=document.createElement('canvas');
  image.width=96;image.height=384;
  const g=image.getContext('2d')!;
  const foot=image.height-2,mid=image.width/2;
  g.translate(mid,foot);
  const line=(x1:number,y1:number,x2:number,y2:number,width:number,color:string)=>{
    g.beginPath();g.moveTo(x1,-y1);g.lineTo(x2,-y2);g.strokeStyle=color;g.lineWidth=width;g.stroke();
  };
  const beam=(x1:number,y1:number,x2:number,y2:number,width:number)=>{
    line(x1,y1,x2,y2,width,'#495053');
    line(x1-width*.27,y1,x2-width*.27,y2,width*.32,'#d7c6a9');
  };
  // Two metal-edged tapes meet a gold-collared terminal with paired arrays.
  for(const x of [-5,5]){
    line(x,52,x,350,8,'#283847');
    line(x-1,52,x-1,350,4.5,'#fff1d2');
  }
  for(let y=78;y<335;y+=44)beam(-11,y,11,y,5);
  for(const x of [-46,18]){
    g.fillStyle='#ced2c9';g.fillRect(x,-366,28,30);
    g.fillStyle='#234671';
    for(let i=0;i<3;i++)g.fillRect(x+2+i*8,-364,7,26);
  }
  beam(0,320,0,374,34);
  line(0,332,0,344,39,'#efa650');
  for(const x of [-10,10])line(x,372,x,382,7,'#eee4d0');
  // Three piles spread the cable load across the surface. Structural pieces
  // are enlarged for optical identification, not a dimensioned anchor design.
  for(const x of [-26,0,26]){
    g.fillStyle='#343332';g.fillRect(x-9,-6,18,6);
    g.fillStyle='#ad9e88';g.fillRect(x-8,-8,16,3);
  }
  beam(-26,6,-6,46,3.8);beam(26,6,6,46,3.8);
  beam(-12,10,12,10,5);beam(-12,10,-4,52,4.4);beam(12,10,4,52,4.4);
  for(let i=0;i<4;i++){
    const a=12-i*1.65,b=a-1.65,y=10+i*9;
    line(i%2?-a:a,y,i%2?b:-b,y+9,1.6,'#acb0ac');
  }
  g.fillStyle='#776955';g.fillRect(-11,-54,22,6);
  g.fillStyle='#d5bc8d';g.fillRect(-11,-55,22,2);
  return image;
}

// The profile camera sees Mars along the inward ribbon. The perspective toward
// the much more distant lower station converges on Mars's center.
function anchorMars(frame:Framing){
  const focal=frame.height*frame.zoom/(2*Math.tan(27*Math.PI/180));
  const displacement=profileReach(frame)+focal*MARS.radius/Math.sqrt(PHOBOS.separation**2-MARS.radius**2)+.04*frame.diameter;
  return {x:frame.x-Math.sin(outwardAngle+frame.roll)*displacement,y:frame.y+Math.cos(outwardAngle+frame.roll)*displacement,
    diameter:2*focal*MARS.radius/Math.sqrt(PHOBOS.separation**2-MARS.radius**2)};
}

export function createPhobosOptics(changed:(surfaceReady:boolean)=>void){
  const photo=new Image(),mars=new Image(),transit=new Image(),still=new Image();
  let active=true,photoReady=false,mapped=false,marsRequested=false,terminalRequested=false;
  let arm:HTMLCanvasElement|undefined,ground:ReturnType<typeof createMarswardGround>|undefined;
  const map=new Image();
  let plates:ReturnType<typeof polarPlates>|undefined;
  map.onload=()=>{if(active){plates=polarPlates(map);repaint();}};
  const images=[photo,mars,transit,still,map];
  for(const image of images)image.decoding='async';
  const repaint=()=>{if(active)changed(photoReady||!!mars.naturalWidth||!!still.naturalWidth);};
  mars.onload=transit.onload=still.onload=repaint;
  photo.onload=()=>{photoReady=true;repaint();};
  photo.onerror=()=>{
    if(!mapped){mapped=true;photo.src='/planets/phobos.webp';}
    else repaint();
  };
  photo.src='/expeditions/orbit/phobos.webp';
  const disc=(image:Source,x:number,y:number,d:number):PhobosLayer=>({image,x,y,width:d,height:d,angle:0});
  return {layers(frame:Framing,view:PhobosView,seconds=0){
    const layers:PhobosLayer[]=[];
    const add=(image:HTMLImageElement,x:number,y:number,diameter:number)=>{
      if(image.complete&&image.naturalWidth)layers.push(disc(image,x,y,diameter));
    };
    if(view!=='survey'&&!marsRequested){marsRequested=true;mars.src='/planets/mars.webp';}
    if(view==='orbit'){
      if(!map.src)map.src='/textures/mars.webp';
      const o=orbitGeometry(seconds),scale=Math.min(frame.width,frame.height)*.345*frame.zoom;
      const cx=frame.width/2+frame.aimX,cy=frame.height/2+frame.aimY;
      const diameter=2*scale*o.radius;
      if(plates){
        layers.push({...disc(plates.globe,cx,cy,diameter),angle:o.rotation});
        layers.push(disc(plates.overlay,cx,cy,scale*1280/600));
      }else add(mars,cx,cy,diameter);
      if(photoReady){
        const size=.32*scale;
        layers.push({...disc(photo,cx+scale*o.x,cy+scale*o.y,size),angle:o.angle+Math.PI/2-outwardAngle});
        arm??=armImage();
        for(const outer of [true,false]){
          const root=1+(outer?1:-1)*.32*(mapped?.379:outer?.445:.451);
          const tip=outer?o.upper:o.lower,mid=scale*(root+tip)/2;
          layers.push({image:arm,x:cx+o.x*mid,y:cy+o.y*mid,width:.085*scale,
            height:Math.abs(tip-root)*scale,angle:o.angle+(outer?1:-1)*Math.PI/2});
        }
      }
    }else if(view==='marsward'){
      if(!ground){
        still.src='/expeditions/orbit/marsward-still.webp';
        ground=createMarswardGround(ready=>{if(ready)changed(true);else repaint();});
      }
      const moving=ground.frame(seconds);
      const samples=moving.length?moving:still.complete&&still.naturalWidth?[{image:still,revision:undefined,opacity:1}]:[];
      for(const sample of samples){
        const {image}=sample;
        const scale=Math.max(frame.width/image.width,frame.height/image.height,frame.height*frame.zoom/MARSWARD_GATE_HEIGHT);
        const width=image.width*scale,height=image.height*scale;
        const maxX=(width-frame.width)/2,maxY=(height-frame.height)/2;
        layers.push({...sample,width,height,angle:0,
          x:frame.width/2+Math.min(maxX,Math.max(-maxX,frame.aimX)),
          y:frame.height/2+Math.min(maxY,Math.max(-maxY,frame.aimY))});
      }
    }else if(view==='terminal'){
      if(!terminalRequested){terminalRequested=true;transit.src='/planets/phobos.webp';}
      add(mars,frame.x,frame.y,frame.marsDiameter);
      add(transit,frame.x,frame.y,frame.diameter/.773);
    }else{
      const primary=anchorMars(frame);
      if(view==='anchor')add(mars,primary.x,primary.y,primary.diameter);
      if(photoReady)layers.push({...disc(photo,frame.x,frame.y,frame.diameter),angle:frame.roll});
      if(view==='anchor'&&photoReady){
        arm??=armImage();
        for(const outward of [false,true]){
          const placement=phobosArmPosition(frame,outward,mapped);
          layers.push({image:arm,...placement});
        }
      }
    }
    return layers;
  },dispose(){
    active=false;ground?.dispose();
    for(const image of images){image.onload=image.onerror=null;image.removeAttribute('src');}
  }};
}
