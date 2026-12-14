import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { createInterface, type Interface } from 'node:readline';
import { randomUUID } from 'node:crypto';
import { TUTOR_RUNTIME_CONFIG, tutorRuntimeArguments, disabledMcpConfig } from './tutor-runtime';
import type { Observe } from './diagnostics';
export type ModelMeta={thread:{id:string};model?:string;modelProvider?:string;serviceTier?:string|null;reasoningEffort?:string;instructionSources?:string[]};
type Observer={observe:Observe;meta:(value:Record<string,unknown>)=>void};
type RpcPending={resolve:(value:any)=>void;reject:(error:Error)=>void;timer:ReturnType<typeof setTimeout>};
type TurnListener={event:(method:string,params:any)=>void;fail:(error:Error)=>void};
export class CodexRpcError extends Error{constructor(public code:number){super(`Codex request failed (${code}).`);}}
class CodexRuntime{
 readonly id=randomUUID();readonly signature=JSON.stringify(TUTOR_RUNTIME_CONFIG);
 private child?:ChildProcessWithoutNullStreams;private lines?:Interface;private ready?:Promise<void>;private nextId=0;private pending=new Map<number,RpcPending>();private turns=new Map<string,TurnListener>();private queues=new Map<string,Promise<unknown>>();private loaded=new Map<string,ModelMeta>();private config={mcp_servers:{} as Record<string,{enabled:false}>};private generation=0;
 get activeTurns(){return this.turns.size;}
 async queue<T>(key:string,work:()=>Promise<T>):Promise<T>{const previous=this.queues.get(key)||Promise.resolve();const current=previous.catch(()=>{}).then(work);this.queues.set(key,current);try{return await current;}finally{if(this.queues.get(key)===current)this.queues.delete(key);}}
 private send(message:unknown){if(!this.child||this.child.killed)throw Error('The tutor connection is closed.');this.child.stdin.write(JSON.stringify(message)+'\n');}
 private disconnected(child:ChildProcessWithoutNullStreams,error:Error){if(this.child!==child)return;this.child=undefined;this.ready=undefined;this.loaded.clear();this.lines?.close();for(const request of this.pending.values()){clearTimeout(request.timer);request.reject(error);}this.pending.clear();const active=[...this.turns.values()];this.turns.clear();for(const turn of active)turn.fail(error);}
 request(method:string,params:unknown,timeout=15_000):Promise<any>{return new Promise((resolve,reject)=>{const id=++this.nextId,timer=setTimeout(()=>{this.pending.delete(id);reject(Error(`Codex ${method} timed out.`));},timeout);this.pending.set(id,{resolve,reject,timer});try{this.send({id,method,params});}catch(e){clearTimeout(timer);this.pending.delete(id);reject(e);}});}
 async ensure(observer:Observer){if(this.ready){observer.meta({newProcess:false,runtimeId:this.id});observer.observe('runtime_reused');return this.ready;}
  observer.meta({newProcess:true,runtimeId:this.id});observer.observe('process_start_requested');
  const child=spawn('codex',['app-server','--listen','stdio://','-c','model_reasoning_effort="low"',...tutorRuntimeArguments()],{cwd:process.cwd(),stdio:['pipe','pipe','pipe']});this.child=child;this.generation++;
  // An idle runtime must not prevent a CLI/test or the application from exiting.
  child.unref();for(const stream of [child.stdin,child.stdout,child.stderr])(stream as any).unref?.();
  child.stdin.on('error',()=>this.disconnected(child,Error('The tutor connection closed. Your draft is kept.')));child.stderr.resume();child.on('spawn',()=>observer.observe('process_spawned'));child.on('error',()=>this.disconnected(child,Error('Could not start Codex. Check that it is installed and signed in.')));child.on('close',()=>this.disconnected(child,Error('Codex exited before the response finished. Your draft is kept.')));
  this.lines=createInterface({input:child.stdout});this.lines.on('line',line=>{if(this.child!==child)return;let message:any;try{message=JSON.parse(line);}catch{return;}
   if(message.id!==undefined&&!message.method){const request=this.pending.get(message.id);if(!request)return;clearTimeout(request.timer);this.pending.delete(message.id);if(message.error)request.reject(new CodexRpcError(Number(message.error.code)));else request.resolve(message.result);return;}
   if(message.id!==undefined){try{this.send({id:message.id,error:{code:-32601,message:'Tools are unavailable in this learning session.'}});}catch{}return;}
   const params=message.params||{};if(params.threadId)this.turns.get(params.threadId)?.event(message.method,params);
  });
  const startup=(async()=>{try{observer.observe('initialize_sent');await this.request('initialize',{clientInfo:{name:'sage_learning',title:'Sage',version:'0.1.0'}});this.send({method:'initialized'});observer.observe('initialize_complete');observer.observe('context_isolation_started');const effective=await this.request('config/read',{cwd:process.cwd(),includeLayers:false});this.config=disabledMcpConfig(effective.config||{});observer.observe('context_isolation_complete');}catch(e){this.disconnected(child,e instanceof Error?e:Error('Could not initialize Codex.'));child.kill('SIGTERM');throw e;}})();this.ready=startup;return startup;
 }
 threadConfig(){return this.config;}
 hasThread(id:string){return this.loaded.get(id);}
 forgetThread(id:string){this.loaded.delete(id);}
 async thread(baseInstructions:string,persistent:boolean,savedId:string|undefined,observer:Observer):Promise<{meta:ModelMeta;mode:'new'|'resumed'|'reused'|'rebuilt'}>{
  if(savedId){const cached=this.loaded.get(savedId);if(cached){observer.observe('conversation_reused');return {meta:cached,mode:'reused'};}
   observer.observe('conversation_resume_started');try{const meta=await this.request('thread/resume',{threadId:savedId,cwd:process.cwd(),approvalPolicy:'never',sandbox:'read-only',baseInstructions,config:this.config,excludeTurns:true}) as ModelMeta;this.loaded.set(meta.thread.id,meta);observer.observe('conversation_resumed');return {meta,mode:'resumed'};}catch(e){observer.observe('conversation_resume_failed',{code:e instanceof CodexRpcError?e.code:'unavailable'});}
  }
  observer.observe('thread_start_sent');const meta=await this.request('thread/start',{cwd:process.cwd(),approvalPolicy:'never',sandbox:'read-only',ephemeral:!persistent,baseInstructions,config:this.config}) as ModelMeta;this.loaded.set(meta.thread.id,meta);observer.observe('thread_start_complete');return {meta,mode:savedId?'rebuilt':'new'};
 }
 async turn(threadId:string,params:Record<string,unknown>,onText:(text:string)=>void,observer:Observer,timeoutMs=120_000):Promise<string>{return this.queue('turn:'+threadId,()=>new Promise((resolve,reject)=>{
  let settled=false,output='',turnId='',deltas=0,reasoning=false;const generation=this.generation;
  const finish=(error?:Error)=>{if(settled)return;settled=true;clearTimeout(timer);this.turns.delete(threadId);observer.observe(error?'generation_failed':'generation_complete');observer.meta({deltaCount:deltas,outputCharacters:output.length});if(error){this.loaded.delete(threadId);reject(error);}else resolve(output);};
  const timer=setTimeout(()=>{if(turnId)void this.request('turn/interrupt',{threadId,turnId},2000).catch(()=>{});finish(Error('The tutor took too long. Your draft is kept.'));},timeoutMs);
  this.turns.set(threadId,{fail:finish,event:(method,p)=>{if(generation!==this.generation)return;if(p.turnId&&!turnId)turnId=p.turnId;if(turnId&&p.turnId&&turnId!==p.turnId)return;
   if(method==='error')observer.observe('codex_error',{willRetry:Boolean(p.willRetry)});
   if(method==='thread/tokenUsage/updated'){const usage=p.tokenUsage?.last;if(usage){const tokens:Record<string,number>={};for(const key of ['inputTokens','cachedInputTokens','outputTokens','reasoningOutputTokens','totalTokens'])if(typeof usage[key]==='number')tokens[key]=usage[key];observer.meta({tokens});}}
   if(!reasoning&&method.startsWith('item/reasoning/')){reasoning=true;observer.observe('reasoning_activity');}
   if(method==='item/agentMessage/delta'){if(!deltas)observer.observe('first_model_text');deltas++;output+=String(p.delta||'');if(output.length>100_000){finish(Error('The tutor response was too large.'));return;}onText(output);}
   if(method==='item/completed'&&p.item?.type==='agentMessage'){if(!deltas)observer.observe('first_model_text');output=String(p.item.text||output);onText(output);}
   if(method==='turn/completed'){if(turnId&&p.turn.id!==turnId)return;if(p.turn.status==='completed'&&output.trim())finish();else finish(Error('The tutor could not finish. Your draft is kept.'));}
  }});
  observer.observe('turn_submitted');void this.request('turn/start',{...params,threadId}).then(result=>{if(settled)return;turnId=result.turn.id;observer.observe('turn_acknowledged');}).catch(error=>finish(error instanceof Error?error:Error('Could not start the tutor response.')));
 }));}
 async archiveThread(id:string){await this.request('thread/archive',{threadId:id});this.loaded.delete(id);}
 shutdown(){const child=this.child;if(child){this.disconnected(child,Error('The tutor runtime was restarted. Your draft is kept.'));child.kill('SIGTERM');}}
}
const runtimeKey=Symbol.for('sage.codex.runtime.v1');const exitKey=Symbol.for('sage.codex.exit-handler.v1');
export function getCodexRuntime():CodexRuntime{const global=globalThis as any;const signature=JSON.stringify(TUTOR_RUNTIME_CONFIG);let runtime=global[runtimeKey] as CodexRuntime|undefined;if(runtime&&runtime.signature!==signature){if(runtime.activeTurns)throw Error('Tutor settings changed during a response. Please retry after it finishes.');runtime.shutdown();runtime=undefined;}if(!runtime){runtime=new CodexRuntime();global[runtimeKey]=runtime;}if(!global[exitKey]){global[exitKey]=true;process.once('exit',()=>global[runtimeKey]?.shutdown());}return runtime;}
export function withExplorationQueue<T>(webId:string,work:()=>Promise<T>){return getCodexRuntime().queue('exploration:'+webId,work);}
