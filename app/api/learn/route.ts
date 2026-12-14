import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { createTrace } from '@/lib/diagnostics';
import { streamWithCodex, type ConversationOptions, type TutorImage } from '@/lib/codex-stream';
import { withExplorationQueue } from '@/lib/codex-runtime';
import { TUTOR_INSTRUCTIONS } from '@/lib/tutor-instructions';
import { partialGuide } from '@/lib/partial-reply';
import { readImage } from '@/lib/images';
import { assessAnswer, type Gap } from "@/lib/assess-answer";
import { getHints,saveHint,assessmentContext,linkAutomaticStep,setRemoved,findPrerequisite,savePrerequisite,addWeb,getImage,getNode,getChildTitles,getState,getTurns,saveImage,saveTurn,updateNode,getExplorationHistory,getTutorReply,saveTutorReply,getSavedTurn,getWebTitle } from '@/lib/db';
export const runtime='nodejs';
const fail=(error:string,status=400)=>NextResponse.json({error},{status});
type Emit=(event:Record<string,unknown>)=>void;
export async function GET(){return NextResponse.json(getState());}
export async function POST(req:Request){
 const started=performance.now();if(!req.headers.get('accept')?.includes('application/x-ndjson'))return run(req,undefined,started);
 let closed=false;const encoder=new TextEncoder();
 const stream=new ReadableStream<Uint8Array>({async start(controller){const emit:Emit=event=>{if(!closed)controller.enqueue(encoder.encode(JSON.stringify(event)+'\n'));};emit({type:'started'});try{const response=await run(req,emit,started);const result=await response.json();emit(response.ok?{type:'done',result}:{type:'error',error:result.error});}catch{emit({type:'error',error:'The tutor connection ended. Your draft is kept.'});}finally{if(!closed){closed=true;controller.close();}}},cancel(){closed=true;}});
 return new Response(stream,{headers:{'Content-Type':'application/x-ndjson','Cache-Control':'no-cache, no-transform','X-Accel-Buffering':'no'}});
}
function normalize(output:string):{message:string;question:string;options:string[];branches:Gap[];prerequisiteId?:string}{const parsed=JSON.parse(output);return {message:String(parsed.message||''),question:String(parsed.question||''),options:[],branches:Array.isArray(parsed.branches)?parsed.branches.filter((b:{title?:unknown;description?:unknown;question?:unknown})=>typeof b.title==='string'&&typeof b.description==='string'&&typeof b.question==='string').slice(0,5):[]};}
function bootstrap(webId:string,delta:Record<string,unknown>,excludeId:string){
 let remaining=32_000;const history=getExplorationHistory(webId,excludeId).reverse().flatMap((turn:any)=>{const content=String(turn.content).slice(0,Math.min(5000,remaining));if(!content)return [];remaining-=content.length;return [{...turn,content}];}).reverse();
 const ids=[...new Set(history.flatMap((turn:any)=>{try{return JSON.parse(turn.images||'[]') as string[];}catch{return [];}}))].slice(-8);
 const images=ids.map(id=>getImage(id)).filter((image):image is NonNullable<typeof image>=>Boolean(image));
 return {history,prompt:JSON.stringify({restoredFromLearningHistory:true,exploration:getWebTitle(webId),recentHistory:history,current:delta}),images};
}
async function run(req:Request,emit:Emit|undefined,started:number){
 let trace:ReturnType<typeof createTrace>|undefined,failed=false;
 async function generate(prompt:string,images:TutorImage[],options:ConversationOptions|'hint'){trace?.mark('generation_requested');let previous='',complete=false;return streamWithCodex(prompt,images,text=>{const guide=partialGuide(text);if(!guide)return;if(guide.text!==previous){if(!previous)trace?.mark('first_guide_text');previous=guide.text;emit?.({type:'guide',text:guide.text});}if(guide.complete&&!complete){complete=true;trace?.mark('guide_complete');emit?.({type:'guide_done'});} },trace?{observe:trace.mark,input:trace.input,meta:trace.meta}:undefined,options);}
 try{
  const form=req.headers.get('content-type')?.includes('multipart/form-data')?await req.formData():null;
  const body=form?{action:form.get('action'),title:form.get('title')}:await req.json();
  if(body.action==='web'){
   const files=form?.getAll('images')||[];if(files.length>4||files.some(file=>!(file instanceof File)))return fail('Choose up to four images.');
   let images:Awaited<ReturnType<typeof readImage>>[];try{images=await Promise.all((files as File[]).map(readImage));}catch(e){return fail(e instanceof Error?e.message:'Choose valid images.');}
   const title=String(body.title||'').trim().slice(0,240)||(images.length?'Explore these images':'');if(!title)return fail('Enter a question or paste an image to explore.');
   const id=addWeb(title),node=getNode(id)!;
   if(images.length){trace=createTrace('web',id,started,emit);trace.mark('request_parsed');return await withExplorationQueue(node.web_id,async()=>{
    const saved=images.map(image=>saveImage(id,image.name,image.mime,image.data));const requestId=randomUUID();saveTurn(id,'user',title,'What do you want to understand?',requestId,saved.map(image=>image.id));trace!.mark('answer_saved');
    const modelImages=images.map((image,index)=>({...image,id:saved[index].id}));const prompt=JSON.stringify({task:'start',topic:title,answer:title,question:'What do you want to understand?',attachedImageIds:saved.map(image=>image.id)});
    try{await generate(prompt,modelImages,{key:'web:'+node.web_id,instructions:TUTOR_INSTRUCTIONS,bootstrapPrompt:prompt,commit:output=>{const result=normalize(output);result.branches=[];saveTutorReply(id,JSON.stringify(result),requestId);trace!.mark('response_saved');}});return NextResponse.json({id});}
    catch{failed=true;return NextResponse.json({id,warning:'Your exploration and images are saved. The tutor could not respond yet; try answering or asking for a hint.'});}
   });}
   return NextResponse.json({id});
  }
  if(body.action==='remove'||body.action==='restore'){
   const id=String(body.nodeId||'');
   const entry=body.action==='restore'
    ? getState().removed.find(n=>n.id===id) : getNode(id);
   if(!entry)return fail('Topic unavailable.',404);
   return withExplorationQueue(String(entry.web_id),async()=>setRemoved(id,body.action==='remove')
    ? NextResponse.json({ok:true}) : fail('The main question must stay on the map.'));
  }
  const node=getNode(String(body.nodeId||''));if(!node)return fail('This topic could not be found.',404);
  if(body.action==='confidence'){const c=Number(body.confidence);if(!Number.isInteger(c)||c<0||c>100)return fail('Choose a confidence from 0 to 100.');updateNode(node.id,c,node.status==='complete'?'complete':'learning');return NextResponse.json({ok:true});}
  if(body.action==='complete'){if(node.confidence!==100)return fail('Set your confidence to 100% first.');if(!getTurns(node.id).some(turn=>turn.role==='user'&&String(turn.content).trim().length>=30))return fail('First write an explanation in your own words.');updateNode(node.id,100,'complete');return NextResponse.json({ok:true});}
  if(body.action==='reopen'){updateNode(node.id,node.confidence??0,'learning');return NextResponse.json({ok:true});}
  if(body.action==='hint'||(body.action==='answer'&&body.hint===true)){
   trace=createTrace('hint',node.id,started,emit);
   return await withExplorationQueue(node.web_id,async()=>{
    const current=getNode(node.id);
    if(!current)return fail('Topic unavailable.',404);
    const previous=getTurns(node.id).reverse().find(t=>t.role==='assistant');
    const questionId=String(previous?.id??node.id);
    const question=(previous&&JSON.parse(String(previous.content)).question)||current.question;
    if((body.questionId&&body.questionId!==questionId)||(body.question&&body.question!==question))
     return fail('This question has changed. Reopen the topic to get a hint.',409);
    const hints=getHints(node.id,questionId);
    const prompt=JSON.stringify({task:'hint',topic:current.title,context:current.description,question,
     hintNumber:hints.length+1,previousHints:hints.slice(-12).map(h=>h.content)});
    const output=await generate(prompt,[],'hint');
    const content=String(JSON.parse(output).message||'').trim();
    if(!content||hints.some(h=>h.content===content))throw Error('No new hint was generated. Try again.');
    return NextResponse.json(saveHint(node.id,questionId,content));
   });
  }
  if(body.action!=='answer'&&body.action!=='stuck')return fail('Unknown action.');
  const text=String(body.text||'').trim().slice(0,6000),imageIds:string[]=Array.isArray(body.images)?body.images:[];
  if(imageIds.length>4||imageIds.some(id=>typeof id!=='string'||getImage(id)?.node_id!==node.id))return fail('Choose up to four images from this topic.');
  if(body.action==='answer'&&!text&&!imageIds.length)return fail('Write an answer first.');
  const confidence=body.confidence===undefined?undefined:Number(body.confidence);if(confidence!==undefined&&(!Number.isInteger(confidence)||confidence<0||confidence>100))return fail('Choose a confidence from 0 to 100.');
  const suppliedId=body.action==='answer'?body.turnId:body.requestId,requestId=typeof suppliedId==='string'&&/^[0-9a-f-]{36}$/i.test(suppliedId)?suppliedId:randomUUID();
  trace=createTrace(String(body.action),node.id,started,emit);trace.mark('request_parsed');trace.mark('exploration_queue_entered');
  return await withExplorationQueue(node.web_id,async()=>{
   trace!.mark('exploration_queue_acquired');
   const current=getNode(node.id);
   if(!current)return fail('This topic was removed.',404);
   if(body.action==='stuck'){
    const previous=getTurns(node.id).reverse().find(t=>t.role==='assistant');
    const question=(previous && JSON.parse(String(previous.content)).question)||current.question;
    if(body.question!==question)return fail('The question changed. Reopen this topic and try again.',409);
    const obstacle=String(body.obstacle||'').trim().slice(0,500);
    const prior=findPrerequisite(node.id,question,obstacle);
    if(prior)return NextResponse.json(prior);
    const input={task:'stuck',mainQuestion:getWebTitle(node.web_id),topic:current.title,question,obstacle,
     draft:String(body.draft||'').slice(0,6000),existingChildren:getChildTitles(node.id)};
    const restored=bootstrap(node.web_id,input,requestId);
    let id:string|undefined;
    await generate(JSON.stringify(input),[],{key:'web:'+node.web_id,instructions:TUTOR_INSTRUCTIONS,
     bootstrapPrompt:restored.prompt,bootstrapImages:restored.images,bootstrapHistoryTurns:restored.history.length,
     commit:output=>{
      const step=normalize(output).branches[0];
      if(!step?.title.trim()||!step.question.trim()||!step.description.trim()||step.question.trim()===question)
       throw Error('No simpler question was found. Try describing where you got stuck.');
      id=savePrerequisite(node.id,question,obstacle,{title:step.title.trim(),question:step.question.trim(),description:step.description.trim()});
     }});
    return NextResponse.json({id});
   }
   const existing=body.action==='answer'?getSavedTurn(requestId):undefined;
   if(existing&&(existing.node_id!==node.id||existing.content!==text||existing.role!=='user'||existing.images!==JSON.stringify(imageIds)))return fail('This request ID belongs to another answer.',409);
   const prior=getTutorReply(requestId);if(prior){if(prior.node_id!==node.id)return fail('This request ID belongs to another topic.',409);trace!.meta({replayedSavedResponse:true});return NextResponse.json(JSON.parse(prior.content));}
   if(confidence!==undefined){current.confidence=confidence;updateNode(current.id,confidence,current.status==='complete'?'complete':'learning');}
   const question=String(body.question||current.question).trim().slice(0,2000);
   if(body.action==='answer'){saveTurn(node.id,'user',text,question,requestId,imageIds);trace!.mark('answer_saved');}
   const delta={task:body.action,mainQuestion:getWebTitle(node.web_id),blockedQuestion:current.blocked_question,nodeId:node.id,topic:current.title,context:current.description,question,confidence:current.confidence,existingChildren:getChildTitles(node.id),answer:text,attachedImageIds:imageIds};
   const restored=bootstrap(node.web_id,delta,requestId);trace!.mark('history_loaded');trace!.meta({availableHistoryTurns:restored.history.length,answerCharacters:text.length});
   const images=imageIds.map(id=>getImage(id)!).filter(Boolean);trace!.mark('prompt_ready');let result:ReturnType<typeof normalize>|undefined;
   const context=assessmentContext(node.id,requestId);
   let gap:Gap|null=null;
   const check=async()=>{
    trace!.mark('assessment_started');
    try{
     gap=await assessAnswer({...context,mainQuestion:delta.mainQuestion,topic:current.title,question,answer:text,existingChildren:delta.existingChildren},images);
     trace!.mark('assessment_complete',{gap:Boolean(gap)});
    }catch{
     trace!.mark('assessment_unavailable');
    }
   };
   const assessment=check();
   try{
   await generate(JSON.stringify(delta),images,{beforeCommit:assessment,key:'web:'+node.web_id,instructions:TUTOR_INSTRUCTIONS,bootstrapPrompt:restored.prompt,bootstrapImages:[...restored.images,...images].filter((image,index,list)=>list.findIndex(other=>other.id===image.id)===index).slice(-8),bootstrapHistoryTurns:restored.history.length,commit:output=>{
    result=normalize(output);result.branches=[];trace!.mark('response_parsed');
    if(gap){
     const id=linkAutomaticStep(node.id,question,gap,[...context.ancestors,...context.removed]);
     if(id){
      result.prerequisiteId=id;
      result.question=question;
      trace!.mark('prerequisite_linked');
     }
    }
    saveTutorReply(node.id,JSON.stringify(result),requestId);
    if(current.status==='unexplored')updateNode(node.id,current.confidence??0,'learning');trace!.mark('response_saved');
   }});
   }finally{await assessment;}
   return NextResponse.json(result);
  });
 }catch(e){failed=true;console.error(e);return fail(e instanceof Error?e.message:'Something went wrong. Please try again.',500);}
 finally{trace?.finish(failed?'failed':'complete');}
}
