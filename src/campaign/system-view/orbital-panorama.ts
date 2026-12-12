const TAU=Math.PI*2;
const HALF_WIDTH=1.8;

/** A cylindrical panorama about the actual end-over-end spin axis. In each
 * scanline the horizontal film coordinate is linear in position on the atlas.
 * A short strip can therefore use a single native, filtered image draw. */
export function drawSwingPanorama(ctx:CanvasRenderingContext2D,image:HTMLImageElement,width:number,height:number,
  focal:number,aimX:number,aimY:number,phase:number,photograph:HTMLCanvasElement|null){
  const atlasWidth=image.naturalWidth,atlasHeight=image.naturalHeight;
  const centreY=height*.5+aimY,centreX=width*.5+aimX;
  const rowAt=(y:number)=>(.5+(phase-Math.atan((centreY-y)/focal))/TAU)*atlasHeight;
  const band=Math.max(6,Math.round(height/72));
  // The lens photograph provides local detail at its original pointing. Fade
  // its entire exposure as the mount turns out of that optical field. A fixed
  // photographic rectangle would otherwise be visible pasted onto the planet.
  const forward=Math.atan2(Math.sin(phase),Math.cos(phase));
  const visibility=Math.max(0,1-Math.abs(forward)/.50);
  const exposure=visibility*visibility*(3-2*visibility);
  const photo=exposure>.001?photograph:null;
  const halfY=Math.tan(27*Math.PI/180)*1.07*Math.max(1,width/height/1.6);
  let start=rowAt(0);
  for(let y=0;y<height;y+=band){
    const dh=Math.min(band,height-y),end=rowAt(y+dh);
    const midAngle=Math.atan((centreY-y-dh*.5)/focal);
    const du=Math.cos(midAngle)*atlasWidth/(2*HALF_WIDTH*focal);
    const sx=atlasWidth*.5-centreX*du,sw=width*du;
    const sy=((start%atlasHeight)+atlasHeight)%atlasHeight;
    const sh=end-start,first=Math.min(atlasHeight-sy,sh);
    ctx.drawImage(image,sx,sy,sw,first,0,y,width,dh*first/sh);
    if(first<sh)ctx.drawImage(image,sx,0,sw,sh-first,0,y+dh*first/sh,width,dh*(1-first/sh));
    if(photo){
      const a=forward-Math.atan((centreY-y)/focal),b=forward-Math.atan((centreY-y-dh)/focal);
      if(Math.abs(a)<Math.PI/2&&Math.abs(b)<Math.PI/2){
        const pw=photo.width,ph=photo.height;
        const proj=Math.cos(midAngle)/(Math.cos((a+b)*.5)*focal);
        const px=pw*(.5-centreX*proj/(3.2*halfY));
        const py=ph*(.5+Math.tan(a)/(2*halfY));
        const extent=ph*(Math.tan(b)-Math.tan(a))/(2*halfY);
        ctx.globalAlpha=exposure;
        ctx.drawImage(photo,px,py,width*proj*pw/(3.2*halfY),extent,0,y,width,dh);
        ctx.globalAlpha=1;
      }
    }
    start=end;
  }
}
