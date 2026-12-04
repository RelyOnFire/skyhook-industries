// Coalesce animation, asset completion and ResizeObserver invalidations into
// one pending frame. Sleep between paints instead of polling high-refresh
// displays while the CPU or GPU is already busy.
export function createCameraFrameQueue(draw:(now:number)=>void,software:()=>boolean) {
  let timer=0,raf=0,blocked=false,disposed=false,notBefore=0;
  let drawing=false,dirty=false;
  function cancel(){
    window.clearTimeout(timer);cancelAnimationFrame(raf);timer=raf=0;
  }
  function frame(now:number){
    raf=0;
    if(disposed||blocked)return;
    const start=performance.now();
    dirty=false;drawing=true;
    try{draw(now);}
    finally{
      drawing=false;
      const cost=performance.now()-start;
      // Target 30 fps on hardware and 24 fps with the CPU compositor. If
      // drawing takes longer, also leave the main thread time for input.
      notBefore=start+Math.max(1000/(software()?24:30),cost*(software()?3:1.75));
      if(dirty)request();
    }
  }
  function wake(){
    timer=0;
    if(!blocked&&!disposed&&!raf)raf=requestAnimationFrame(frame);
  }
  function request(){
    if(disposed||blocked)return;
    if(drawing){dirty=true;return;}
    if(raf||timer)return;
    const wait=notBefore-performance.now();
    if(wait>4)timer=window.setTimeout(wake,wait-3);
    else wake();
  }
  return {request,block(value:boolean){
    if(value===blocked)return;
    blocked=value;
    if(value){dirty=false;cancel();}
    else{notBefore=0;request();}
  },dispose(){disposed=true;cancel();}};
}
