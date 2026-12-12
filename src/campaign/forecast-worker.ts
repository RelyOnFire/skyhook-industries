import {forecastNetwork} from './forecast.js';
import type {Campaign} from './model.js';

self.onmessage=({data}:{data:{world:Campaign;sequence:number}})=>{
  const {world,sequence}=data;
  self.postMessage({sequence,outlook:forecastNetwork(world,90)});
};
