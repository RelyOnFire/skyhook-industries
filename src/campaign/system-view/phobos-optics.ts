import {MARS,PHOBOS,PHOBOS_DEFAULT} from '../../simulation/phobos.js';
import type {TransferView} from './orbital-transfer-pose.js';

export type PhobosView='survey'|'anchor'|'terminal';

export function phobosView(shot:{commissioned:boolean;transfer?:Pick<TransferView,'mode'>|null}):PhobosView{
  if(!shot.commissioned||shot.transfer?.mode==='tug')return 'survey';
  return shot.transfer?'terminal':'anchor';
}

type Framing={x:number;y:number;diameter:number;marsDiameter:number};

// The upper terminal's illustrative camera uses the Flight Studio reference
// reach. Its optical angular sizes are independent of the network map scale.
export function phobosFraming(width:number,height:number,zoom:number,yaw:number,pitch:number,view:PhobosView):Framing{
  const landscape=Math.min(1,Math.max(0,(width/height-.7)/.8));
  const focal=height*zoom/(2*Math.tan(27*Math.PI/180));
  const anchored=view==='anchor';
  const x=width*(anchored?.5:.47-.14*landscape)+focal*.68*Math.tan(yaw);
  const y=height*(anchored?.41+.05*landscape:.39+.08*landscape)+focal*.68*Math.tan(pitch);
  if(view==='terminal'){
    const distance=PHOBOS.radius+PHOBOS_DEFAULT.outwardKm*1000;
    const disc=(radius:number,range:number)=>2*focal*radius/Math.sqrt(range*range-radius*radius);
    return {x,y,diameter:disc(PHOBOS.radius,distance),marsDiameter:disc(MARS.radius,PHOBOS.separation+distance)};
  }
  const size=anchored?.60:.94-.10*landscape;
  return {x,y,diameter:Math.min(width,height)*size*zoom,marsDiameter:0};
}

type Source=HTMLCanvasElement|HTMLImageElement;
export type PhobosLayer={image:Source;x:number;y:number;width:number;height:number;angle:number};
const outwardAngle=Math.asin(.37);

export function phobosArmPosition(frame:Framing,outward:boolean,mapped:boolean){
  // The anchors start just inside the two limbs of the corresponding registered
  // image, on opposite sides of its center. Both cable axes intersect that center.
  const angle=outwardAngle+(outward?0:Math.PI);
  const start=(mapped?.379:outward?.445:.451)*frame.diameter;
  const length=4.5*frame.diameter;
  return {x:frame.x+Math.sin(angle)*(start+length/2),y:frame.y-Math.cos(angle)*(start+length/2),
    width:frame.diameter*.071,height:length,angle};
}

function armImage(){
  // Longitudinal strip for both arms. A flared footing, stayed mast, crosshead
  // and paired ribbon edges remain legible as the camera moves in on the root.
  const image=document.createElement('canvas');
  image.width=96;image.height=4096;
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
  // The paired tension members continue off the gate. Intermediate collars
  // alternate warm sunlit metal and the unlit face of the ribbon.
  for(const x of [-2.4,2.4]){
    line(x,52,x,foot+2,2.7,'#869399');
    line(x-.65,52,x-.65,foot+2,1.25,'#f0dfc3');
  }
  for(let y=116;y<foot;y+=104){
    g.fillStyle='#504c47';g.fillRect(-4,-y,8,2);
    g.fillStyle='#b89d75';g.fillRect(-3,-y-1,6,1);
  }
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

export function createPhobosOptics(changed:(surfaceReady:boolean)=>void){
  const photo=new Image(),mars=new Image(),transit=new Image();
  let active=true,photoReady=false,mapped=false,terminalRequested=false;
  let arm:HTMLCanvasElement|undefined;
  photo.decoding=mars.decoding=transit.decoding='async';
  photo.onload=()=>{photoReady=true;changed(true);};
  photo.onerror=()=>{
    if(!mapped){mapped=true;photo.src='/planets/phobos.webp';}
    else changed(false);
  };
  photo.src='/expeditions/orbit/phobos.webp';
  const disc=(image:Source,x:number,y:number,d:number):PhobosLayer=>({image,x,y,width:d,height:d,angle:0});
  return {layers(frame:Framing,view:PhobosView){
    const layers:PhobosLayer[]=[];
    if(view==='terminal'){
      if(!terminalRequested){
        terminalRequested=true;
        const repaint=()=>{if(active)changed(photoReady||mars.naturalWidth>0);};
        mars.onload=transit.onload=repaint;
        mars.src='/planets/mars.webp';transit.src='/planets/phobos.webp';
      }
      if(mars.complete&&mars.naturalWidth)layers.push(disc(mars,frame.x,frame.y,frame.marsDiameter));
      // Both sight lines share the radial. The mapped transparent limb keeps
      // Mars visible around the small disc in transit across it.
      if(transit.complete&&transit.naturalWidth)layers.push(disc(transit,frame.x,frame.y,frame.diameter/.773));
    }else if(photoReady){
      layers.push(disc(photo,frame.x,frame.y,frame.diameter));
      if(view==='anchor'){
        arm??=armImage();
        for(const outward of [false,true])layers.push({image:arm,...phobosArmPosition(frame,outward,mapped)});
      }
    }
    return layers;
  },dispose(){
    active=false;
    for(const image of [photo,mars,transit]){
      image.onload=image.onerror=null;image.removeAttribute('src');
    }
  }};
}
