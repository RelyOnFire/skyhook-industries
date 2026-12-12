// One observer per active view. Never poll for visibility from a sleeping frame.
export function observeActivity(owner: Element, change: (active:boolean)=>void) {
  let visible = false, previous:boolean|undefined, timer=0;
  const sync = () => {
    const modal=document.querySelector('dialog:modal,[aria-modal="true"]:not([hidden])');
    const picker=document.querySelector('[role="listbox"]:not([hidden]),[aria-haspopup="listbox"][aria-expanded="true"]');
    const select=document.activeElement;
    const native=select instanceof HTMLSelectElement &&
      (CSS.supports('selector(select:open)') ? select.matches(':open') : select.dataset.picking==='true');
    const active=visible && !document.hidden && (!modal||modal.contains(owner)) && !picker && !native;
    if(active!==previous){previous=active;change(active);}
  };
  const input=(e:Event)=>{
    if(e.target instanceof HTMLSelectElement){
      const start=e.type==='pointerdown'||(e instanceof KeyboardEvent && [' ','F4','ArrowDown'].includes(e.key));
      if(start)e.target.dataset.picking='true';
      else if(e.type!=='keydown'||(e instanceof KeyboardEvent&&['Enter','Escape'].includes(e.key)))delete e.target.dataset.picking;
    }
    clearTimeout(timer);timer=window.setTimeout(sync,0);
  };
  const io=new IntersectionObserver(entries=>{visible=entries[entries.length-1].isIntersecting;sync()});
  io.observe(owner);
  const mo=new MutationObserver(entries=>{
    if(entries.some(e=>e.type==='attributes'||Array.from(e.addedNodes).concat(Array.from(e.removedNodes)).some(n=>
      n instanceof Element && (n.matches('dialog,[role=listbox],[aria-modal]')||n.querySelector('dialog,[role=listbox],[aria-modal]')))))sync();
  });
  mo.observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['open','aria-expanded','aria-modal']});
  const events=['pointerdown','pointerup','keydown','keyup','focusout','change'];
  events.forEach(type=>document.addEventListener(type,input,true));
  document.addEventListener('visibilitychange',sync);
  sync();
  return ()=>{io.disconnect();mo.disconnect();clearTimeout(timer);
    events.forEach(type=>document.removeEventListener(type,input,true));
    document.removeEventListener('visibilitychange',sync);};
}

// A suspended loop owns one pending callback, never a queue of missed frames.
export function visibleFrames(owner:Element|string) {
  let frame=0,active=false,pending:FrameRequestCallback|undefined,stop:(()=>void)|undefined;
  function schedule(){
    if(active&&pending&&!frame)frame=window.requestAnimationFrame(now=>{
      frame=0;const cb=pending;pending=undefined;cb?.(now);
    });
  }
  return {
    request(cb:FrameRequestCallback){
      pending=cb;
      const element=typeof owner==='string'?document.querySelector(owner):owner;
      if(!stop&&element)stop=observeActivity(element,value=>{
        active=value;if(!value){window.cancelAnimationFrame(frame);frame=0;}else schedule();
      });
      if(!element)active=true;
      schedule();return frame;
    },
    cancel(_id:number){
      window.cancelAnimationFrame(frame);frame=0;pending=undefined;stop?.();stop=undefined;active=false;
    }
  };
}
