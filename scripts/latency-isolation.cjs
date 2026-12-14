const model=process.env.SAGE_BENCHMARK_MODEL?.trim()||undefined;
if(model&&!/^[a-zA-Z0-9._-]{1,100}$/.test(model))throw Error('Invalid benchmark model');
// Same-model comparisons of process reuse and structured-output constraints.
// Uses synthetic input only; never opens the learning database.
const fs=require('node:fs'),path=require('node:path'),ts=require('typescript');
const {client,initialize,baseInstructions,fullPrompt}=require('./isolate-context.cjs');
function load(file){const value={};new Function('exports',ts.transpileModule(fs.readFileSync(path.join(__dirname,'../lib',file),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText)(value);return value;}
const {TUTOR_RUNTIME_CONFIG,disabledMcpConfig}=load('tutor-runtime.ts'),{partialGuide}=load('partial-reply.ts'),schema=require('../lib/learning-schema.json');
const rounds=Number(process.env.SAGE_LATENCY_ROUNDS||3),results=[];
async function connect(){const started=performance.now(),c=client(TUTOR_RUNTIME_CONFIG);await initialize(c);const effective=await c.request('config/read',{cwd:process.cwd(),includeLayers:false});return {c,config:disabledMcpConfig(effective.config||{}),started};}
async function sample(label,session,constrained,existingThread,promptText=fullPrompt){
 const started=performance.now(),thread=existingThread?{thread:{id:existingThread},model}:await session.c.request('thread/start',{model,cwd:process.cwd(),approvalPolicy:'never',sandbox:'read-only',ephemeral:true,baseInstructions,config:session.config});
 let complete,fail,output='';const done=new Promise((r,j)=>{complete=r;fail=j;}),result={label,model:thread.model,constrained,promptCharacters:promptText.length,threadReadyMs:performance.now()-started};
 const timer=setTimeout(()=>fail(Error('Timed out')),90000),submitted=performance.now();
 session.c.onNotification(event=>{const p=event.params||{};if(p.threadId&&p.threadId!==thread.thread.id)return;if(event.method==='item/agentMessage/delta'){if(result.firstTextMs===undefined)result.firstTextMs=performance.now()-submitted;output+=p.delta;const guide=partialGuide(output);if(guide?.text&&result.firstGuideMs===undefined)result.firstGuideMs=performance.now()-submitted;}if(event.method==='thread/tokenUsage/updated')result.tokens=p.tokenUsage.last;if(event.method==='turn/completed'){result.generationMs=performance.now()-submitted;if(p.turn.status==='completed')complete();else fail(Error('Turn '+p.turn.status));}});
 try{await session.c.request('turn/start',{threadId:thread.thread.id,effort:'low',input:[{type:'text',text:promptText}],...(constrained?{outputSchema:schema}:{})});result.ackMs=performance.now()-submitted;await done;result.totalFromSessionMs=performance.now()-session.started;results.push(result);console.log(JSON.stringify(result));if(process.env.SAGE_LATENCY_REPORT)fs.writeFileSync(process.env.SAGE_LATENCY_REPORT,JSON.stringify(results,null,2),{mode:0o600});return thread.thread.id;}finally{clearTimeout(timer);}
}
function median(values){const sorted=values.slice().sort((a,b)=>a-b);return sorted[Math.floor(sorted.length/2)];}
(async()=>{let warm;try{
 if(process.env.SAGE_LATENCY_CONTROLS){warm=await connect();let thread;for(let i=0;i<rounds;i++){warm.started=performance.now();thread=await sample('same_conversation_structured',warm,true,thread);warm.started=performance.now();await sample('simple_plain_text',warm,false,undefined,'Reply with exactly OK.');}console.log(JSON.stringify({summary:['same_conversation_structured','simple_plain_text'].map(label=>({label,firstTextMs:results.filter(r=>r.label===label).map(r=>Math.round(r.firstTextMs)),inputTokens:results.filter(r=>r.label===label).map(r=>r.tokens?.inputTokens),cachedInputTokens:results.filter(r=>r.label===label).map(r=>r.tokens?.cachedInputTokens)}))}));return;}
 for(let i=0;i<rounds;i++){
 const fresh=await connect();try{await sample('fresh_structured',fresh,true);}finally{fresh.c.close();}
 if(!warm)warm=await connect();warm.started=performance.now();await sample('reused_process_structured',warm,true);
 warm.started=performance.now();await sample('reused_process_unconstrained',warm,false);
 }console.log(JSON.stringify({summary:['fresh_structured','reused_process_structured','reused_process_unconstrained'].map(label=>{const cases=results.filter(x=>x.label===label);return {label,n:cases.length,medianFirstTextMs:Math.round(median(cases.map(x=>x.firstTextMs))),medianFirstGuideMs:Math.round(median(cases.map(x=>x.firstGuideMs))),inputTokens:cases.map(x=>x.tokens?.inputTokens),cachedInputTokens:cases.map(x=>x.tokens?.cachedInputTokens)};})}));}finally{warm?.c.close();}})().catch(e=>{console.error(e.message);process.exitCode=1;});
