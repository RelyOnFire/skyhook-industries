import {useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent} from 'react';
import './camera-picker.css';

type Option = {value:string; label:string; group?:string};
type Props = {
  label:string;
  value:string;
  options:readonly Option[];
  onChange:(value:string)=>void;
  onOpenChange?:(open:boolean)=>void;
};
type Placement = {above:boolean; alignRight:boolean; maxHeight:number; maxWidth:number};

export default function CameraPicker({label,value,options,onChange,onOpenChange}:Props) {
  const button=useRef<HTMLButtonElement>(null), list=useRef<HTMLDivElement>(null);
  const root=useRef<HTMLDivElement>(null), id=useId();
  const [placement,setPlacement]=useState<Placement|null>(null);
  const [highlight,setHighlight]=useState(value);
  const focused=options.findIndex(option=>option.value===highlight);
  const current=options.find(option=>option.value===value);
  const active=focused>=0?focused:Math.max(0,options.findIndex(option=>option.value===value));
  const open=placement!==null;
  const notify=useRef(onOpenChange);
  notify.current=onOpenChange;
  const search=useRef({prefix:'',when:0});

  // Keep the list inside the camera's clipping area. Measure only on an
  // explicit open, so a moving canvas never drives a menu layout loop.
  function show() {
    if(!options.length||!button.current)return;
    const rect=button.current.getBoundingClientRect();
    const boundary=button.current.closest('dialog:modal, .network-map')?.getBoundingClientRect();
    const above=rect.top-Math.max(0,boundary?.top??0);
    const below=Math.min(window.innerHeight,boundary?.bottom??window.innerHeight)-rect.bottom;
    const left=rect.right-Math.max(0,boundary?.left??0);
    const right=Math.min(document.documentElement.clientWidth,boundary?.right??innerWidth)-rect.left;
    const opensUp=below<Math.min(320,options.length*36+16)&&above>below;
    const alignRight=right<260&&left>right;
    setHighlight(current?.value??options[0].value);
    setPlacement({above:opensUp,alignRight,maxHeight:Math.max(40,(opensUp?above:below)-8),
      maxWidth:Math.max(rect.width,(alignRight?left:right)-4)});
  }
  function close(restoreFocus=false) {
    setPlacement(null);
    if(restoreFocus)button.current?.focus({preventScroll:true});
  }
  function choose(next:string) {
    close(true);
    if(next!==value)onChange(next);
  }
  useLayoutEffect(()=>{
    if(!open)return;
    notify.current?.(true);
    list.current?.focus({preventScroll:true});
    function outside(event:PointerEvent) {
      if(event.target instanceof Node&&!root.current?.contains(event.target))setPlacement(null);
    }
    document.addEventListener('pointerdown',outside,true);
    return ()=>{
      document.removeEventListener('pointerdown',outside,true);
      notify.current?.(false);
      search.current={prefix:'',when:0};
    };
  },[open]);
  useEffect(()=>{
    const box=list.current, option=box?.querySelector<HTMLElement>('[data-highlighted="true"]');
    if(!open||!box||!option)return;
    const top=option.getBoundingClientRect().top-box.getBoundingClientRect().top;
    if(top<0)box.scrollTop+=top;
    else if(top+option.offsetHeight>box.clientHeight)box.scrollTop+=top+option.offsetHeight-box.clientHeight;
  },[open,active,options[active]?.value]);

  function navigate(event:KeyboardEvent<HTMLDivElement>) {
    const {key}=event;
    if(key==='Tab'){close(true);return;}
    if(key==='Escape'){event.preventDefault();event.stopPropagation();close(true);return;}
    if(!options.length)return;
    let index=active;
    if(key==='ArrowDown')index=Math.min(active+1,options.length-1);
    else if(key==='ArrowUp')index=Math.max(0,active-1);
    else if(key==='Home')index=0;
    else if(key==='End')index=options.length-1;
    else if(key==='Enter'||key===' '){event.preventDefault();choose(options[active].value);return;}
    else if(key.length===1&&!event.ctrlKey&&!event.altKey&&!event.metaKey){
      const now=performance.now(),letter=key.toLocaleLowerCase();
      const last=search.current;
      const prefix=now-last.when<650&&last.prefix!==letter?last.prefix+letter:letter;
      search.current={prefix,when:now};
      const start=prefix.length>1?active:active+1;
      for(let offset=0;offset<options.length;offset++){
        const pos=(start+offset)%options.length;
        if(options[pos].label.toLocaleLowerCase().startsWith(prefix)){index=pos;break;}
      }
    }else return;
    event.preventDefault();
    setHighlight(options[index].value);
  }
  const groups:{label?:string; start:number; rows:Option[]}[]=[];
  if(open)options.forEach((option,index)=>{
    const last=groups[groups.length-1];
    if(last&&last.label===option.group)last.rows.push(option);
    else groups.push({label:option.group,start:index,rows:[option]});
  });
  return <div ref={root} className="camera-picker" onBlur={event=>{
    if(!event.currentTarget.contains(event.relatedTarget))setPlacement(null);
  }}>
    <button type="button" ref={button} className="camera-picker-trigger" aria-label={label}
      aria-describedby={id+'-value'} data-value={value} aria-expanded={open} aria-haspopup="listbox"
      aria-controls={open?id:undefined} disabled={!options.length} onClick={()=>open?close():show()}
      onKeyDown={event=>{if(event.key==='ArrowDown'||event.key==='ArrowUp'){event.preventDefault();show();}}}>
      <span id={id+'-value'}>{current?.label??value}</span><i aria-hidden="true"/>
    </button>
    {placement&&<div id={id} ref={list} role="listbox" aria-label={label} tabIndex={-1}
      aria-activedescendant={options.length?id+'-'+active:undefined}
      className="camera-picker-list" data-above={placement.above} data-right={placement.alignRight}
      style={{maxHeight:`min(20rem, 55dvh, ${placement.maxHeight}px)`,maxWidth:placement.maxWidth}}
      onKeyDown={navigate}>
      {groups.map(group=><div key={group.start} role={group.label?'group':'presentation'} aria-label={group.label}>
        {group.label&&<div aria-hidden="true" className="camera-picker-group">{group.label}</div>}
        {group.rows.map((option,i)=><div key={option.value} id={id+'-'+(group.start+i)} role="option"
          aria-selected={value===option.value} data-value={option.value} data-highlighted={group.start+i===active}
          onMouseDown={event=>event.preventDefault()} onClick={()=>choose(option.value)}>{option.label}</div>)}
      </div>)}
    </div>}
  </div>;
}
