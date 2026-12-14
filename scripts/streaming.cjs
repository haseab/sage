const next=require('next'),http=require('node:http'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict'),ts=require('typescript');
const partialModule={};new Function('exports',ts.transpileModule(fs.readFileSync(path.join(__dirname,'../lib/partial-reply.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText)(partialModule);
const sample=JSON.stringify({branches:[{message:'hidden branch'}],message:'Think about "why".\nThen compare α and β.',question:'Hidden next question',options:[]});
for(let i=0;i<=sample.length;i++){const part=partialModule.partialGuide(sample.slice(0,i));if(part){assert.ok('Think about "why".\nThen compare α and β.'.startsWith(part.text));}}
assert.deepEqual(partialModule.partialGuide(sample),{text:'Think about "why".\nThen compare α and β.',complete:true});
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'sage-stream-test-'));process.env.DATABASE_PATH=path.join(tmp,'test.sqlite');
if(!process.env.SAGE_REAL_CODEX)require('./mock-codex.cjs').installMock(tmp);
const app=next({dev:false,hostname:'localhost'}),sock=path.join(tmp,'s.sock');let server;
function request(method,body,stream=false,url='/api/learn'){return new Promise((resolve,reject)=>{const events=[];const q=http.request({socketPath:sock,path:url,method,headers:{...(body?{'content-type':'application/json'}:{}),...(stream?{accept:'application/x-ndjson'}:{})}},r=>{let buffer='';r.on('data',d=>{buffer+=d;if(stream){let end;while((end=buffer.indexOf('\n'))>=0){events.push({event:JSON.parse(buffer.slice(0,end)),at:Date.now()});buffer=buffer.slice(end+1);}}});r.on('end',()=>resolve(stream?events:JSON.parse(buffer)));});q.on('error',reject);q.end(body?JSON.stringify(body):undefined);});}
(async()=>{try{await app.prepare();server=http.createServer(app.getRequestHandler());await new Promise(r=>server.listen(sock,r));const initial=await request('GET');const node=initial.nodes.find(n=>!n.parent_id);
const hintRequest={action:'hint',nodeId:node.id,questionId:node.id,question:node.question};
const firstHint=await request('POST',hintRequest,true);
assert.ok(firstHint.some(e=>e.event.type==='guide'&&e.event.text));
assert.equal(firstHint.at(-1).event.type,'done');
const secondHint=await request('POST',hintRequest,true);
assert.equal(secondHint.at(-1).event.type,'done');
const hinted=await request('GET');
assert.deepEqual(hinted.turns,initial.turns);
assert.deepEqual(hinted.nodes,initial.nodes);
assert.equal(hinted.hints.length,2);
assert.ok(hinted.hints.every(h=>h.question_id===node.id&&h.node_id===node.id));
assert.notEqual(hinted.hints[0].content,hinted.hints[1].content);
if(!process.env.SAGE_REAL_CODEX){
 const log=fs.readFileSync(path.join(tmp,'requests.jsonl'),'utf8').trim().split('\n').map(JSON.parse);
 const starts=log.filter(x=>x.method==='thread/start');
 assert.equal(starts.length,2);
 assert.ok(starts.every(x=>x.params.ephemeral));
 const hints=log.filter(x=>x.method==='turn/start');
 assert.deepEqual(JSON.parse(hints[1].params.input[0].text).previousHints,[hinted.hints[0].content]);
}
console.log('Passed: two independent streamed hints, same question and no new turns or map changes.');
const events=await request('POST',{action:'answer',nodeId:node.id,text:'I think a smaller switch has less capacitance.',confidence:55},true);
const guide=events.filter(e=>e.event.type==='guide'),guideDone=events.findIndex(e=>e.event.type==='guide_done'),done=events.findIndex(e=>e.event.type==='done');assert.ok(guide.length>1,'real incremental text events');assert.ok(guideDone>0&&done>guideDone,'guide finishes before the next step is delivered');assert.ok(!JSON.stringify(events.filter(e=>e.event.type!=='done')).includes('What would change'),'next question is hidden during streaming');assert.ok(!JSON.stringify(events).includes('Never show this private reasoning'));assert.ok(events[done].event.result.question);assert.deepEqual(events[done].event.result.options,[],'answer suggestions are never returned');const state=await request('GET');assert.equal(state.turns.filter(t=>t.node_id===node.id&&t.role==='assistant').length,1);
const stale=await request('POST',hintRequest,true);
assert.equal(stale.at(-1).event.type,'error');
assert.equal((await request('GET')).hints.length,2);
assert.ok(!JSON.stringify(state.turns).includes(hinted.hints[0].content));
const traceId=events.find(e=>e.event.type==='trace').event.traceId;
const diagnostic=await request('GET',undefined,false,'/api/diagnostics/'+traceId);
assert.equal(diagnostic.status,'complete');assert.ok(diagnostic.input.prompt.includes('I think a smaller switch has less capacitance.'));assert.equal(diagnostic.input.effort,'low');assert.ok(!JSON.stringify(diagnostic).includes('Never show this private reasoning'));assert.ok(diagnostic.events.some(e=>e.stage==='first_model_text'));assert.ok(diagnostic.events.some(e=>e.stage==='guide_complete'));
await request('POST',{firstGuideMs:123,stateReloadMs:45,ignoreMe:999},false,'/api/diagnostics/'+traceId);
const withClient=await request('GET',undefined,false,'/api/diagnostics/'+traceId);assert.equal(withClient.client.firstGuideMs,123);assert.equal(withClient.client.ignoreMe,undefined);
console.log('Measured server phases (ms):',JSON.stringify(Object.fromEntries(diagnostic.events.map(e=>[e.stage,e.ms]))));console.log('Model metadata:',JSON.stringify(diagnostic.metadata));
if(!process.env.SAGE_REAL_CODEX){const beforeBenchmark=await request('GET');const baselineEvents=await request('POST',undefined,true,'/api/diagnostics/benchmark');assert.ok(baselineEvents.some(e=>e.event.type==='done'));const afterBenchmark=await request('GET');assert.equal(afterBenchmark.turns.length,beforeBenchmark.turns.length,'benchmark never changes learning history');}
if(!process.env.SAGE_REAL_CODEX){const failed=await request('POST',{action:'answer',nodeId:node.id,text:'simulate-stream-failure: my answer should still be saved.'},true);assert.ok(failed.some(e=>e.event.type==='error'));const recovered=await request('GET');assert.ok(recovered.turns.some(t=>t.content.startsWith('simulate-stream-failure')));assert.equal(recovered.turns.filter(t=>t.node_id===node.id&&t.role==='assistant').length,1);}
console.log('Passed: progressive guide text, guide completion before next-step delivery, hidden next question, reasoning excluded, final persistence, failure recovery.');console.log('Guide updates:',guide.length,'guide finished before final result:',events[done].at-events[guideDone].at,'ms');
}catch(e){console.error(e);process.exitCode=1;}finally{if(server)await new Promise(r=>server.close(r));await app.close();fs.rmSync(tmp,{recursive:true,force:true});}})();
