import {LIMITS} from '../model.js';

/** Display-only clock. The campaign still owns time, manifests and all arrivals. */
export function createPlaybackClock(){
  let worldId:string|null=null,previousDay=0,previousRate=0,running=false;
  let startTime=0,startDay=0,endDay=0,tickMs=1000;

  function position(now:number){
    const t=Math.max(0,(now-startTime)/(tickMs*1.10));
    // Ordinary commits arrive before this tail. A delayed save approaches the
    // next step smoothly, without ever advancing more than one uncommitted tick.
    const blend=t<=.96?t:1-.04*Math.exp(-25*(t-.96));
    return startDay+(endDay-startDay)*blend;
  }

  return {
    sample(id:string|null,day:number,playing:boolean,daysPerSecond:number,now:number){
      const live=playing&&id!==null&&daysPerSecond>0&&day<LIMITS.days;
      const reset=id!==worldId||!running||!live||daysPerSecond!==previousRate||
        day<previousDay||day>previousDay+daysPerSecond+1e-6||now<startTime;
      if(reset){
        startDay=day;endDay=Math.min(LIMITS.days,day+daysPerSecond);
        startTime=now;tickMs=1000;
      }else if(day!==previousDay){
        // Keep the exact current pose when a saved tick arrives. Include normal
        // IndexedDB latency in the estimated interval before the next commit.
        startDay=position(now);
        const interval=Math.min(1750,Math.max(800,now-startTime));
        tickMs+=.25*(interval-tickMs);
        startTime=now;endDay=Math.min(LIMITS.days,day+daysPerSecond);
      }
      worldId=id;previousDay=day;previousRate=daysPerSecond;running=live;
      return live?position(now):day;
    },
    reset(){running=false;}
  };
}
