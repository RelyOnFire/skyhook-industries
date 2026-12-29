import * as T from 'three';

/** Camera-distance surface finishes. Small procedural maps are made once per rig,
 * with no image requests or per-frame texture work. */
export function orbitalSurfaces(siteName:string,rotatingTip=false){
  let seed=0x9384fe;
  const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
  const textures:T.Texture[]=[];
  function paint(w:number,h:number,fn:(ctx:CanvasRenderingContext2D)=>void,color=true){
    const c=document.createElement('canvas');c.width=w;c.height=h;
    const ctx=c.getContext('2d')!;fn(ctx);
    const tex=new T.CanvasTexture(c);if(color)tex.colorSpace=T.SRGBColorSpace;
    tex.anisotropy=4;textures.push(tex);return tex;
  }

  // Measure the slope of a continuous buckled sheet. Warped ridges change
  // direction across the foil, exposing alternate faces to the lit underside
  // of the bus and dark sky. Colour and relief use the same height field.
  const size=256,stride=size+2;
  const heights=new Float32Array(stride*stride);
  for(let y=-1;y<=size;y++)for(let x=-1;x<=size;x++){
    const u=x/size,v=y/size;
    const a=3.8*u+1.9*v+.35*Math.sin(8*v+4*u)+.18*Math.sin(17*u-24*v);
    const b=1.2*u-5.7*v+.44*Math.sin(8*u-2*v)+.19*Math.sin(19*v+8*u);
    const c=9.7*u-4.1*v+.72*Math.sin(a*3.1)+.14*Math.sin(b*5.2);
    const d=23.2*u+18.7*v+.82*Math.sin(b*4.6)+.40*Math.sin(a*8);
    const crease=(n:number)=>Math.abs(Math.sin(n*Math.PI));
    heights[(y+1)*stride+x+1]=
      (1.25+.8*Math.sin(v*7+u*5))*crease(a)+
      (1.02+.8*Math.sin(u*6-v*4))*crease(b)+
      .43*crease(c)+.085*crease(d);
  }
  const foilMap=(height:boolean)=>paint(size,size,ctx=>{
    const pixels=ctx.createImageData(size,size);
    for(let y=0;y<size;y++)for(let x=0;x<size;x++){
      const n=(y+1)*stride+x+1,o=(y*size+x)*4;
      if(height){
        const h=heights[n]*47;
        pixels.data[o]=pixels.data[o+1]=pixels.data[o+2]=h;
      }else{
        const dx=(heights[n+1]-heights[n-1])*4.3,dy=(heights[n+stride]-heights[n-stride])*4.3;
        const inv=1/Math.hypot(dx,dy,1),tilt=(dx*.86-dy*.51)*inv;
        const transition=Math.tanh((tilt+.12)*3.5);
        const luminance=168+45*transition+44*tilt+21*Math.exp(-((tilt-.57)**2)/.024);
        pixels.data[o]=luminance*1.04+4;pixels.data[o+1]=luminance*.98+3;pixels.data[o+2]=luminance*.88+5;
      }
      pixels.data[o+3]=255;
    }
    ctx.putImageData(pixels,0,0);
  },!height);
  const foil=foilMap(false),foilBump=foilMap(true);
  const brushed=paint(192,192,ctx=>{
    ctx.fillStyle='#eeeef0';ctx.fillRect(0,0,192,192);
    for(let y=0;y<192;y++){
      const tone=Math.floor(212+random()*26);
      ctx.fillStyle='rgba('+tone+','+tone+','+(tone+2)+',.65)';
      ctx.fillRect(0,y,192,1);
    }
    for(let i=0;i<100;i++){
      const x=random()*192,y=random()*192,length=3+random()**2*37;
      ctx.strokeStyle=i%4?'rgba(130,131,129,.08)':'rgba(255,255,255,.55)';
      ctx.lineWidth=.5;ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x+length,y+random()*1.8);ctx.stroke();
    }
  });
  brushed.wrapS=brushed.wrapT=T.RepeatWrapping;

  const blanket=paint(320,384,ctx=>{
    ctx.fillStyle='#deded7';ctx.fillRect(0,0,320,384);
    for(let i=0;i<384;i+=2){ctx.fillStyle=i%4===0?'#d8dad5':'#e2e2dc';ctx.fillRect(0,i,320,1);}
    for(let i=0;i<320;i+=3){ctx.fillStyle='rgba(113,111,97,.10)';ctx.fillRect(i,0,1,384);}
    // Tension ripples fade into the cloth away from the fastened seams.
    for(let i=0;i<66;i++){
      const left=i%2===0,x=left?0:320,y=random()*384,endX=(left?1:-1)*(12+random()**1.5*85);
      const endY=(random()-.5)*53;
      ctx.beginPath();ctx.moveTo(x,y);ctx.quadraticCurveTo(x+endX*.45,y+endY*.75,x+endX,y+endY);
      ctx.strokeStyle='rgba(87,87,77,.18)';ctx.lineWidth=1+random()*2.2;ctx.stroke();
      ctx.beginPath();ctx.moveTo(x,y-2);ctx.quadraticCurveTo(x+endX*.45,y+endY*.75-1,x+endX,y+endY);
      ctx.strokeStyle='rgba(255,255,255,.55)';ctx.lineWidth=1.3;ctx.stroke();
    }
    ctx.lineWidth=4;ctx.strokeStyle='#b9bbb2';ctx.strokeRect(4,4,312,376);
    ctx.strokeStyle='#777d78';ctx.lineWidth=1.1;ctx.setLineDash([3,5]);ctx.strokeRect(7,7,306,370);
    ctx.strokeRect(12,12,296,360);
  });
  const composite=paint(128,128,ctx=>{
    ctx.fillStyle='#424c54';ctx.fillRect(0,0,128,128);
    for(let y=-6;y<133;y+=5)for(let x=-6;x<133;x+=5){
      const alt=((x+y+12)/5)%4<2;
      ctx.fillStyle=alt?'#5c6870':'#35434b';ctx.beginPath();
      ctx.moveTo(x,y);ctx.lineTo(x+2,y);ctx.lineTo(x+7,y+5);ctx.lineTo(x+5,y+5);ctx.fill();
    }
  });
  composite.wrapS=composite.wrapT=T.RepeatWrapping;composite.repeat.set(3,3);

  const plate=paint(512,184,ctx=>{
    ctx.fillStyle='#d3d5ce';ctx.fillRect(0,0,512,184);
    ctx.fillStyle='#2d363a';ctx.fillRect(12,12,488,37);
    ctx.fillStyle='#e7e9dd';ctx.font='bold 22px sans-serif';ctx.fillText('SKYHOOK  /  '+siteName.toUpperCase(),23,38);
    ctx.fillStyle='#263036';ctx.font='bold 39px sans-serif';ctx.fillText(rotatingTip?'TIP TERMINAL':'TRANSFER BUS',19,103);
    ctx.font='19px monospace';ctx.fillText(rotatingTip?'MAIN ARM   /   TO HUB':'OPTICAL HEAD   •   DATUM A',20,145);
    for(let i=0;i<26;i++){const x=370+i*4;ctx.fillRect(x,64,i%3+1,60);}
    ctx.strokeStyle='#737d7a';ctx.lineWidth=1;ctx.strokeRect(5,5,502,174);
  });
  return {foil,foilBump,brushed,blanket,composite,plate,dispose(){textures.forEach(t=>t.dispose());}};
}
