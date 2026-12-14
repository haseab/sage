import { randomUUID } from 'node:crypto';
import { insertTrace, updateTrace } from './db';
import type { TimingEvent } from './diagnostic-types';
export type Observe=(stage:string,details?:Record<string,unknown>)=>void;
export function createTrace(action:string,nodeId:string|null,started=performance.now(),emit?:(value:Record<string,unknown>)=>void){
 const id=randomUUID(),events:TimingEvent[]=[],metadata:Record<string,unknown>={};
 insertTrace(id,action,nodeId);
 emit?.({type:'trace',traceId:id});
 const mark:Observe=(stage,details)=>{events.push({stage,ms:Math.round((performance.now()-started)*10)/10,...(details?{details}:{})});updateTrace(id,'events',JSON.stringify(events));emit?.({type:'timing',traceId:id,event:events.at(-1)});};
 events.push({stage:'request_received',ms:0});updateTrace(id,'events',JSON.stringify(events));
 return {id,mark,input(value:Record<string,unknown>){updateTrace(id,'input',JSON.stringify(value));},meta(value:Record<string,unknown>){Object.assign(metadata,value);updateTrace(id,'metadata',JSON.stringify(metadata));},finish(status:string){mark('request_finished');updateTrace(id,'status',status);}};
}
