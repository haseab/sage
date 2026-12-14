const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
exports.installMock=(directory,mode='normal')=>{
 fs.writeFileSync(path.join(directory,'codex'),`#!${process.execPath}\nrequire(${JSON.stringify(__filename)}).run();\n`,{mode:0o755});
 process.env.PATH=directory+path.delimiter+process.env.PATH;process.env.SAGE_MOCK_DIR=directory;process.env.SAGE_MOCK_MODE=mode;
};
exports.run=()=>{
 if(process.argv.includes('login'))process.exit(0);
 const dir=process.env.SAGE_MOCK_DIR,log=value=>fs.appendFileSync(path.join(dir,'requests.jsonl'),JSON.stringify({pid:process.pid,at:Date.now(),...value})+'\n');
 log({method:'process_started'});
 const rl=require('node:readline').createInterface({input:process.stdin}),send=value=>process.stdout.write(JSON.stringify(value)+'\n');
 const meta=id=>({thread:{id},model:'test-model',reasoningEffort:'low',instructionSources:[]});
 const timers=new Map();
 rl.on('line',line=>{
  const request=JSON.parse(line),params=request.params||{};log({method:request.method,params});
  if(request.method==='initialize')send({id:request.id,result:{}});
  if(request.method==='config/read')send({id:request.id,result:{config:{mcp_servers:{example_server:{enabled:true}}}}});
  if(['thread/start','thread/resume'].includes(request.method)){
   if(params.config?.mcp_servers?.example_server?.enabled!==false||!process.argv.includes('features.shell_tool=false')){send({id:request.id,error:{code:-32602,message:'Tutor isolation was not applied'}});return;}
   const id=request.method==='thread/start'?crypto.randomUUID():params.threadId,file=path.join(dir,id+'.thread');
   if(request.method==='thread/resume'&&!fs.existsSync(file)){send({id:request.id,error:{code:-32000,message:'Thread unavailable'}});return;}
   fs.writeFileSync(file,'saved');send({id:request.id,result:meta(id)});
  }
  if(request.method==='thread/archive'){fs.rmSync(path.join(dir,params.threadId+'.thread'),{force:true});send({id:request.id,result:{}});}
  if(request.method==='turn/interrupt'){clearTimeout(timers.get(params.turnId));send({id:request.id,result:{}});}
  if(request.method==='turn/start'){
   const threadId=params.threadId,turnId=crypto.randomUUID(),emit=(method,p)=>send({method,params:{threadId,turnId,...p}});
   send({id:request.id,result:{turn:{id:turnId}}});
   const images=params.input.filter(item=>item.type==='image');
   if(images.length){const bytes=Buffer.from(images.at(-1).url.split(',')[1],'base64');fs.writeFileSync(path.join(dir,'image-sha'),crypto.createHash('sha256').update(bytes).digest('hex'));}
   // Match only the current submitted answer, not the recovery history.
   let input;try{input=JSON.parse(params.input[0].text);}catch{}const current=input?.current||input;
   if(current?.task==='hint'){
    const text=JSON.stringify({message:'Consider example '+current.hintNumber+' before solving.'});
    emit('item/agentMessage/delta',{delta:text.slice(0,22)});
    emit('item/agentMessage/delta',{delta:text.slice(22)});
    emit('turn/completed',{turn:{id:turnId,status:'completed'}});
    return;
   }
   if(current?.task==='assess'){
    const answer=current.answer;
    const gap=answer.includes('always doubles')||answer.includes('cannot get started');
    const result={kind:gap?(answer.includes('always')?'misconception':'blocked'):'none',evidence:answer,
     title:'Scaling a square',description:'Check whether length and area scale together.',question:'How many unit tiles fit in a two by two square?'};
    emit('item/completed',{item:{type:'agentMessage',text:JSON.stringify(result)}});
    emit('turn/completed',{turn:{id:turnId,status:answer==='assessment-failure'?'failed':'completed'}});
    return;
   }
   const fail=process.env.SAGE_MOCK_MODE==='fail'||String(current?.answer||'').includes('simulate-stream-failure');
   const branches=current?.task==='stuck'?[1,2,3].map(i=>({
    title:'Concept '+i,description:'This helps explain the original problem.',
    question:'How would you test idea '+i+' for '+current.topic+'?'
   })):[];
   const result={message:'You identified a useful assumption. Let’s test it.',question:'What would change if that assumption failed?',options:[],branches},serialized=JSON.stringify(result),split=serialized.indexOf(',"question"'),prefix='{"message":"You identified';
   emit('item/reasoning/summaryTextDelta',{delta:'Never show this private reasoning'});
   emit('item/agentMessage/delta',{delta:prefix});
   setTimeout(()=>emit('item/agentMessage/delta',{delta:serialized.slice(prefix.length,split)}),60);
   timers.set(turnId,setTimeout(()=>{if(!fail){emit('item/agentMessage/delta',{delta:serialized.slice(split)});emit('item/completed',{item:{type:'agentMessage',text:serialized}});}emit('turn/completed',{turn:{id:turnId,status:fail?'failed':'completed'}});log({method:'mock_completed',threadId,turnId});timers.delete(turnId);},250));
  }
 });
};
