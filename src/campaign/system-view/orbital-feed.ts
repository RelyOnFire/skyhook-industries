import type {OrbitalEvent} from '../orbital-events.js';
import type {SiteId} from '../model.js';
import {nextTransferPhaseAt,transferPhase,type TransferView} from './orbital-transfer-pose.js';

export const TRANSFER_SHOT_MS=8000;
const MAX_WAITING=5;

export function viewForTransfer(event:OrbitalEvent,progress:number):TransferView{
  const {flight}=event;
  return {kind:flight.kind,mode:flight.kind==='mirrors'?'array':flight.mode!,
    direction:event.phase,progress};
}

export interface FeedSnapshot{
  event:OrbitalEvent|null;
  source:'live'|'replay'|null;
  phase:string|null;
  waiting:number;
  skipped:number;
}

/** Campaign days identify events. Presentation milliseconds determine the frame
 * within an observed handoff, even when a whole flight fits within one game tick. */
export class OrbitalFeedDirector{
  private scope:string|null=null;
  private cursor:OrbitalEvent['id']|null=null;
  private history:readonly OrbitalEvent[]|null=null;
  private current:OrbitalEvent|null=null;
  private source:FeedSnapshot['source']=null;
  private pending:OrbitalEvent[]=[];
  private skipped=0;
  private running=false;
  private elapsed=0;
  private started=0;

  progress(now:number):number{
    if(!this.current)return 0;
    const elapsed=this.elapsed+(this.running?Math.max(0,now-this.started):0);
    return Math.min(1,elapsed/TRANSFER_SHOT_MS);
  }

  private show(event:OrbitalEvent|null,source:FeedSnapshot['source'],now:number){
    this.current=event;
    this.source=source;
    this.elapsed=0;
    this.started=now;
  }

  observe(worldId:string|null,history:readonly OrbitalEvent[],site:SiteId,followNetwork:boolean,now:number){
    const scope=JSON.stringify([worldId,followNetwork?'network':site]);
    const latest=history.at(-1)?.id??null;
    // The owner supplies a new empty journal for an explicit reload, including
    // re-opening the very same save. Drop its old shots and queued events.
    const cleared=history.length===0&&this.history!==null&&this.history!==history;
    this.history=history;
    if(scope!==this.scope||cleared){
      // A loaded game, mount switch or newly opened camera starts watching now.
      // Existing records remain available for deliberate replay.
      this.scope=scope;
      this.cursor=latest;
      this.pending=[];
      this.skipped=0;
      this.show(null,null,now);
      return;
    }
    if(!worldId||latest===this.cursor)return;
    const cursorIndex=this.cursor===null?-1:history.findIndex(e=>e.id===this.cursor);
    this.cursor=latest;
    for(let i=cursorIndex+1;i<history.length;i++){
      const event=history[i];
      if(!followNetwork&&event.site!==site)continue;
      if(!this.current){
        this.show(event,'live',now);
        continue;
      }
      this.pending.push(event);
      if(this.pending.length>MAX_WAITING){
        // Keep recent shots from distinct mounts when a fast campaign sends
        // dozens of transfers while the camera is still showing its first one.
        const duplicate=this.pending.findIndex((shot,index)=>
          this.pending.some((other,i)=>i>index&&other.site===shot.site));
        this.pending.splice(Math.max(0,duplicate),1);
        this.skipped++;
      }
    }
  }

  setPlaying(playing:boolean,now:number){
    if(playing===this.running)return;
    this.elapsed=this.progress(now)*TRANSFER_SHOT_MS;
    this.started=now;
    this.running=playing;
  }

  replay(event:OrbitalEvent,now:number){
    this.pending=this.pending.filter(e=>e.id!==event.id);
    this.show(event,'replay',now);
  }

  snapshot(now:number):FeedSnapshot{
    if(this.current&&this.progress(now)>=1){
      // Start the next shot at frame zero even if a throttled timer arrived late.
      const next=this.pending.shift()??null;
      this.show(next,next?'live':null,now);
    }
    const phase=this.current?transferPhase(viewForTransfer(this.current,this.progress(now))):null;
    return {event:this.current,source:this.source,phase,waiting:this.pending.length,skipped:this.skipped};
  }

  nextUpdateIn(now:number):number|null{
    if(!this.running||!this.current)return null;
    const view=viewForTransfer(this.current,this.progress(now));
    return Math.max(1,Math.ceil((nextTransferPhaseAt(view)-view.progress)*TRANSFER_SHOT_MS));
  }
}
