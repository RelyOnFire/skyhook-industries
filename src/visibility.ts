// One observer per active view. Never poll for visibility from a sleeping frame.
export function observeActivity(owner: Element, change: (active:boolean)=>void, selector?:string) {
  let visible = false, previous:boolean|undefined, timer=0,disposed=false;
  const sync = () => {
    if(disposed)return;
    const modal=document.querySelector('dialog:modal,[aria-modal="true"]:not([hidden])');
    const picker=document.querySelector('.brand-mobile[open],[role="listbox"]:not([hidden]),[aria-haspopup="listbox"][aria-expanded="true"]');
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
      else if(['change','focusout'].includes(e.type)||(e instanceof KeyboardEvent&&['Enter','Escape'].includes(e.key)))delete e.target.dataset.picking;
    }
    clearTimeout(timer);timer=window.setTimeout(sync,0);
  };
  const io=new IntersectionObserver(entries=>{const current=entries[entries.length-1];if(current.target===owner){visible=current.isIntersecting;sync()}});
  io.observe(owner);
  const mo=new MutationObserver(entries=>{
    // React swaps the whole workbench for the guided first flight.
    if(selector&&!owner.isConnected){
      const replacement=document.querySelector(selector);
      if(replacement){
        io.unobserve(owner);owner=replacement;visible=false;sync();io.observe(owner);
      }
    }
    if(entries.some(e=>e.type==='attributes'||Array.from(e.addedNodes).concat(Array.from(e.removedNodes)).some(n=>
      n instanceof Element && (n.matches('dialog,[role=listbox],[aria-modal]')||n.querySelector('dialog,[role=listbox],[aria-modal]')))))sync();
  });
  mo.observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['open','aria-expanded','aria-modal']});
  const events=['pointerdown','pointerup','keydown','keyup','focusout','change'];
  events.forEach(type=>document.addEventListener(type,input,true));
  document.addEventListener('visibilitychange',sync);
  sync();
  return ()=>{disposed=true;io.disconnect();mo.disconnect();clearTimeout(timer);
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
      if(stop){schedule();return frame;}
      const element=typeof owner==='string'?document.querySelector(owner):owner;
      if(element)stop=observeActivity(element,value=>{
        active=value;if(!value){window.cancelAnimationFrame(frame);frame=0;}else schedule();
      });
      if(!element){
        // A guided page can temporarily replace the workbench panel.
        // Its own replay has a separate clock.
        const root=document.getElementById('lab-content');
        if(root)stop=observeActivity(root,value=>{
          active=value;
          if(value)schedule();else{window.cancelAnimationFrame(frame);frame=0;}
        });
      }
      schedule();return frame;
    },
    cancel(_id:number){
      window.cancelAnimationFrame(frame);frame=0;pending=undefined;stop?.();stop=undefined;active=false;
    }
  };
}

// Dedicated workers cannot pause a synchronous solver. These jobs are pure,
// deterministic and single-input. On resume replay the input, suppressing
// progress rows already delivered. Never use for storage or network effects.
export class CalculationJob {
  onmessage: ((event:MessageEvent)=>void)|null=null;
  onerror: (()=>void)|null=null;
  private running?:Worker;
  private prepared?:Worker;
  private stop?:()=>void;
  private delivered=0;
  constructor(private create:()=>Worker,private selector:string){}
  postMessage(input:unknown){
    const owner=document.querySelector(this.selector);
    if(!owner)throw Error('Calculation owner unavailable');
    // Construct synchronously so callers retain their startup error paths.
    // No calculation is submitted before the visibility gate opens.
    const first=this.prepared=this.create();
    first.onerror=()=>{if(this.prepared===first)this.onerror?.();};
    this.stop=observeActivity(owner,active=>{
      if(!active){this.release();return;}
      try{
        const worker=this.running=this.prepared??this.create();
        this.prepared=undefined;
        let seen=0;
        worker.onmessage=e=>{
          if(this.running!==worker||seen++<this.delivered)return;
          this.delivered++;
          this.onmessage?.(e);
        };
        worker.onerror=()=>{if(this.running===worker)this.onerror?.();};
        worker.postMessage(input);
      }catch{this.terminate();this.onerror?.();}
    },this.selector);
  }
  private release(){
    this.running?.terminate();
    this.running=undefined;
  }
  terminate(){
    this.stop?.();this.stop=undefined;
    this.prepared?.terminate();this.prepared=undefined;
    this.release();
  }
}
