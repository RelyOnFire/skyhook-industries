// An exterior mount on the transfer arm looks back at Phobos. The actual
// HiRISE image supplies both the surface detail and the irregular silhouette.
export function phobosFraming(width:number,height:number,zoom:number,yaw:number,pitch:number,seconds:number){
  const aspect=width/height;
  const landscape=Math.min(1,Math.max(0,(aspect-.7)/.8));
  const relativeSize=.94-.10*landscape;
  const diameter=Math.min(width,height)*relativeSize*zoom;
  const focal=height*zoom/(2*Math.tan(27*Math.PI/180));
  // A small attitude oscillation keeps the fixed anchor in view under
  // prolonged playback. The strategic campaign rate does not spin the moon.
  const panX=focal*(.68*Math.tan(yaw)+.016*Math.sin(seconds*.014));
  const panY=focal*(.68*Math.tan(pitch)+.008*Math.sin(seconds*.019));
  const clamp=(n:number,lo:number,hi:number)=>Math.max(lo,Math.min(hi,n));
  const x=clamp(width*(.47-.14*landscape)+panX,.08*width,.92*width);
  const y=clamp(height*(.39+.08*landscape)+panY,.10*height,.85*height);
  return {x,y,diameter};
}

// If the high-resolution photo fails, retain the mapped Viking/USGS body
// already shipped with the network overview.
export function loadPhobosImage(ready:(image:HTMLImageElement)=>void,failed:()=>void){
  const image=new Image();
  image.decoding='async';
  image.onload=()=>ready(image);
  image.onerror=()=>{
    image.onerror=failed;
    image.src='/planets/phobos.webp';
  };
  image.src='/expeditions/orbit/phobos.webp';
  return image;
}
