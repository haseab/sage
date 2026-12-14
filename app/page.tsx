'use client';
import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { isMapUndo } from '../lib/map-undo';
import { StreamingText, createTextStream, type TextStream } from './components/streaming-text';
import LearningCanvas from './components/learning-canvas';
import ResponseInspector from './components/response-inspector';
import { ArrowDownLeft, ArrowLeft, ArrowRight, ArrowUpRight, BookOpen, Check, ChevronDown, ChevronLeft, ChevronRight, CircleHelp, Columns2, Square, Compass, GitBranch, LoaderCircle, Paperclip, Search, X, Plus, Send, Sparkles, Target, Timer } from 'lucide-react';

type Web={id:string;title:string};
type Node={replies:number;blocked_question:string|null;id:string;web_id:string;parent_id:string|null;title:string;description:string;question:string;status:string;confidence:number|null};
type Turn={id:string;node_id:string;role:string;content:string;question?:string|null;images?:string};
type Pending={id:string;nodeId:string;question:string;answer:string;images?:string[]};
type Step={id:string;question:string;answer:string;feedback:string;images?:string[];pending?:boolean};
type Hint={id:string;node_id:string;question_id:string;content:string};
function QuestionHints({hints,stream}:{hints:Hint[];stream?:TextStream}){
 const [offset,setOffset]=useState(0);
 const pending=stream!==undefined;
 const index=pending?hints.length:Math.max(0,hints.length-1-offset);
 const count=hints.length+Number(pending);
 if(!count)return null;
 return <aside className="question-hint" aria-label="Question hints">
  <div className="hint-nav">
   <span>Hint {index+1}{count>1&&` / ${count}`}</span>
   {count>1&&<>
    <button type="button" aria-label="Previous hint" disabled={pending||index===0} onClick={()=>setOffset(offset+1)}><ChevronLeft size={15}/></button>
    <button type="button" aria-label="Next hint" disabled={pending||index===count-1} onClick={()=>setOffset(offset-1)}><ChevronRight size={15}/></button>
   </>}
  </div>
  <div role="status" aria-busy={pending}>{stream?<StreamingText stream={stream} fallback={<LoaderCircle size={15} className="spin" aria-label="Generating hint"/>}/>:hints[index].content}</div>
 </aside>;
}
type State={hints:Hint[];removed:{id:string;web_id:string;title:string}[];webs:Web[];nodes:Node[];turns:Turn[];configured:boolean};
type Reading={guide:string;guideDone:boolean;ready:boolean;continueRequested:boolean;revealed:boolean;failed?:boolean};
type BrowserTrace={id:string;started:number;values:Record<string,number>};
type Reply={prerequisiteId?:string;message:string;question:string;options:string[];branches:{title:string;description:string;question:string}[]};

export default function Home(){
 const [data,setData]=useState<State|null>(null), [selected,setSelected]=useState(''), [webId,setWebId]=useState(''), [drafts,setDrafts]=useState<Record<string,string>>({}), [confidence,setConfidence]=useState(50), [showNew,setShowNew]=useState(false), [newTitle,setNewTitle]=useState(''), [showMap,setShowMap]=useState(true), [selectedStep,setSelectedStep]=useState<string|null>(null), [previewOpen,setPreviewOpen]=useState(false), [lessonOpen,setLessonOpen]=useState(true);
 const [jobs,setJobs]=useState<Record<string,{action:string;nodeId:string;stream:TextStream;pending?:Pending}>>({}),[errors,setErrors]=useState<Record<string,string>>({});
 const [split,setSplit]=useState(false);
 const [stuck,setStuck]=useState(false),[obstacle,setObstacle]=useState('');
 const [toastId,setToastId]=useState('');
 const latestRemoval=data?.removed.find(n=>n.web_id===webId);
 const dismissRemoval=useCallback(()=>setToastId(''),[]);
 const undoRemoval=useEffectEvent((event:KeyboardEvent)=>{
  if(!latestRemoval||editingMap||activeJobs.current.has(webId)||!isMapUndo(event))return;
  event.preventDefault();
  void editMap(latestRemoval.id,false);
 });
 useEffect(()=>{
  function keydown(event:KeyboardEvent){undoRemoval(event);}
  window.addEventListener('keydown',keydown);
  return ()=>window.removeEventListener('keydown',keydown);
 },[]);
 useEffect(()=>setToastId(''),[webId]);
 const [editingMap,setEditingMap]=useState(false),[mapError,setMapError]=useState('');
 const activeJobs=useRef(new Set<string>()),selection=useRef({webId,selected});selection.current={webId,selected};
 const job=jobs[webId],busy=job?.action||'',requestTarget=job?.nodeId||'',pending=job?.pending,newBusy=Boolean(jobs.__new__),error=errors[webId]||'';
 function setError(value:string){setErrors(old=>({...old,[webId]:value}));}
 const [attachments,setAttachments]=useState<Record<string,string[]>>({}),[uploading,setUploading]=useState(false),[switcher,setSwitcher]=useState(false),[search,setSearch]=useState(''),[switchIndex,setSwitchIndex]=useState(0),[tabIds,setTabIds]=useState<string[]>([]),[locations,setLocations]=useState<Record<string,string>>({}),[restored,setRestored]=useState(false);
 const [newImages,setNewImages]=useState<{file:File;url:string}[]>([]),[newError,setNewError]=useState(''),[notice,setNotice]=useState('');
 const newImageInput=useRef<HTMLInputElement>(null);
 const newImageUrls=useRef<string[]>([]);
 useEffect(()=>()=>{newImageUrls.current.forEach(url=>URL.revokeObjectURL(url));},[]);
 function attachNewFiles(files:File[]){setNewError('');if(newImages.length+files.length>4){setNewError('Attach up to four images.');return;}if(files.some(f=>!['image/png','image/jpeg','image/webp'].includes(f.type)||f.size>8*1024*1024)){setNewError('Choose PNG, JPEG, or WebP images under 8 MB each.');return;}const items=files.map(file=>{const url=URL.createObjectURL(file);newImageUrls.current.push(url);return {file,url};});setNewImages(old=>[...old,...items]);}
 const switchDialog=useRef<HTMLDialogElement>(null),newDialog=useRef<HTMLDialogElement>(null),fileInput=useRef<HTMLInputElement>(null);
 const attached=attachments[selected]||[];
 function submitShortcut(event:React.KeyboardEvent<HTMLDialogElement>){
  if(event.currentTarget===lessonDialog.current&&split&&event.key==='Escape'&&!event.defaultPrevented){
   event.preventDefault();setLessonOpen(false);return;
  }
  if(event.key==='Enter'&&(event.target as HTMLElement).closest('button')&&!event.metaKey&&!event.ctrlKey)return;
  const reading=readings[selected];if(event.currentTarget===lessonDialog.current&&event.key==='Enter'&&!event.metaKey&&!event.ctrlKey&&!event.altKey&&!event.shiftKey&&reading&&!reading.revealed&&reading.guideDone&&!reading.failed&&!event.nativeEvent.isComposing){event.preventDefault();event.stopPropagation();if(!event.repeat)continueReading();return;}if((event.metaKey||event.ctrlKey)&&event.key==='Enter'&&!event.nativeEvent.isComposing){event.preventDefault();event.stopPropagation();if(!event.repeat)event.currentTarget.querySelector<HTMLButtonElement>('button[data-submit]')?.click();}}
 function openNew(){setSwitcher(false);setShowNew(true);}
 useEffect(()=>{function shortcut(e:KeyboardEvent){if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k'&&!e.altKey){e.preventDefault();setShowNew(false);setSearch('');setSwitchIndex(0);setSwitcher(v=>!v);}if(e.altKey&&!e.metaKey&&!e.ctrlKey&&!e.shiftKey&&(e.code==='KeyN'||e.key.toLowerCase()==='n')){e.preventDefault();setSwitcher(false);setShowNew(true);}}window.addEventListener('keydown',shortcut,true);return()=>window.removeEventListener('keydown',shortcut,true);},[]);
 useEffect(()=>{for(const [ref,open] of [[switchDialog,switcher],[newDialog,showNew]] as const){const d=ref.current;if(open&&!d?.open)d?.showModal();else if(!open&&d?.open)d.close();}},[switcher,showNew]);
 useEffect(()=>{if(restored)localStorage.setItem('sage-workspace',JSON.stringify({selected,webId,drafts,attachments,tabIds,locations,split}));},[restored,split,selected,webId,drafts,attachments,tabIds,locations]);
 useEffect(()=>{if(node){setLocations(old=>old[node.web_id]===node.id?old:{...old,[node.web_id]:node.id});setTabIds(old=>old.includes(node.web_id)?old:[...old,node.web_id]);}},[selected,data?.nodes]);
 async function attachFiles(files:File[]){
  if(uploading)return;const id=selected,existing=attachments[id]||[];if(files.length+existing.length>4){setError('Attach up to four images per answer.');return;}
  setUploading(true);setError('');
  try{for(const file of files){const form=new FormData();form.set('nodeId',id);form.set('image',file);const res=await fetch('/api/images',{method:'POST',body:form});const img=await res.json();if(!res.ok)throw Error(img.error);setAttachments(old=>({...old,[id]:[...(old[id]||[]),img.id]}));}}
  catch(e){setError(e instanceof Error?e.message:'Could not attach the image.');}finally{setUploading(false);if(fileInput.current)fileInput.current.value='';}
 }
 const [readings,setReadings]=useState<Record<string,Reading>>({});
 const [diagnosticsOpen,setDiagnosticsOpen]=useState(false),[lastTraceId,setLastTraceId]=useState('');
 const browserTraces=useRef<Record<string,BrowserTrace>>({});
 function saveClientTrace(t:BrowserTrace){if(t.id)void fetch(`/api/diagnostics/${t.id}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(t.values)}).catch(()=>{});}
 function clientMark(t:BrowserTrace,key:string,value=performance.now()-t.started){if(t.values[key]!==undefined)return;t.values[key]=value;saveClientTrace(t);}
 const lessonDialog=useRef<HTMLDialogElement>(null);
 const previewTimer=useRef<ReturnType<typeof setTimeout>|null>(null);
 function keepPreview(){if(previewTimer.current)clearTimeout(previewTimer.current);}
 function openPreview(id:string){keepPreview();setSelectedStep(id);setPreviewOpen(true);}
 function leavePreview(){keepPreview();previewTimer.current=setTimeout(()=>setPreviewOpen(false),180);}
 useEffect(()=>()=>{if(previewTimer.current)clearTimeout(previewTimer.current);},[]);
 function navigate(id:string){setSelected(id);setLessonOpen(true);}
 const answer=drafts[selected]||'';
 function setAnswer(value:React.SetStateAction<string>){setDrafts(d=>({...d,[selected]:typeof value==='function'?value(d[selected]||''):value}));}
 const load=useCallback(async()=>{const res=await fetch('/api/learn',{cache:'no-store'});if(!res.ok)throw Error('Could not load your learning webs.');const d:State=await res.json();setData(d);return d;},[]);
 useEffect(()=>{load().then(d=>{let saved:{split?:boolean;selected?:string;webId?:string;drafts?:Record<string,string>;attachments?:Record<string,string[]>;tabIds?:string[];locations?:Record<string,string>}={};try{saved=JSON.parse(localStorage.getItem('sage-workspace')??localStorage.getItem('loom-workspace')??'{}');}catch{}
 const w=d.webs.find(w=>w.id===saved.webId)||d.webs[0];setWebId(w?.id||'');setSelected(d.nodes.find(n=>n.id===saved.selected&&n.web_id===w?.id)?.id||d.nodes.find(n=>n.web_id===w?.id&&!n.parent_id)?.id||'');setDrafts(saved.drafts||{});setAttachments(saved.attachments||{});setTabIds(saved.tabIds?.filter(id=>d.webs.some(w=>w.id===id))||[]);setLocations(saved.locations||{});setSplit(saved.split===true);setRestored(true);}).catch(e=>setError(e.message));},[load]);
 const node=data?.nodes.find(n=>n.id===selected); const web=data?.webs.find(w=>w.id===webId); const children=data?.nodes.filter(n=>n.parent_id===selected)||[]; const turns=data?.turns.filter(t=>t.node_id===selected)||[];
 const path=useMemo(()=>{const p:Node[]=[];let n=data?.nodes.find(x=>x.id===selected);const seen=new Set<string>();while(n&&!seen.has(n.id)){seen.add(n.id);p.unshift(n);n=data?.nodes.find(x=>x.id===n?.parent_id);}return p;},[data,selected]);
 useEffect(()=>{setStuck(false);setObstacle('');setConfidence(node?.confidence??50);setError('');setSelectedStep(null);setPreviewOpen(false);},[node?.id]);
 async function action(action:string,extra:Record<string,unknown>={}){
  const requestNode=selected,requestWeb=webId,jobKey=action==='web'?'__new__':webId;
  if(activeJobs.current.has(jobKey))return;activeJobs.current.add(jobKey);
  const browserTrace:BrowserTrace={id:'',started:performance.now(),values:{}};
  const isAnswer=action==='answer';
  const submitted=isAnswer?String(extra.text||''):'';
  const submittedImages=isAnswer?attached:[];
  const turnId=isAnswer?crypto.randomUUID():'';
  if(isAnswer){ setSelectedStep(null);setPreviewOpen(false);}
  const output=createTextStream();
  setJobs(old=>({...old,[jobKey]:{action,nodeId:requestNode,stream:output,...(isAnswer?{pending:{id:turnId,nodeId:requestNode,question:last?.question||node?.question||'',answer:submitted,images:submittedImages}}:{})}}));setErrors(old=>({...old,[requestWeb]:''}));setNotice('');
  if(action==='hint')setPreviewOpen(false);
  const guided=isAnswer;
  let drained:Promise<void>|undefined;
  if(guided)setReadings(old=>({...old,[requestNode]:{guide:'',guideDone:false,ready:false,continueRequested:false,revealed:false}}));
  try{
   let form:FormData|undefined;
   if(action==='web'){setNewError('');form=new FormData();form.set('action','web');form.set('title',String(extra.title||''));newImages.forEach(image=>form!.append('images',image.file));}
   const res=await fetch('/api/learn',{method:'POST',headers:form?{Accept:'application/x-ndjson'}:{'Content-Type':'application/json',Accept:'application/x-ndjson'},body:form||JSON.stringify({action,nodeId:requestNode,...extra,...(action==='stuck'?{question:last?.question||node?.question,draft:answer,obstacle}:{}),...(isAnswer?{turnId,question:last?.question||node?.question,confidence,images:submittedImages}: {})})});
   clientMark(browserTrace,'headersMs');
   let result:any;
   if(res.headers.get('content-type')?.includes('application/x-ndjson')){
    const reader=res.body?.getReader();if(!reader)throw Error('Could not read the tutor response.');
    const decoder=new TextDecoder();let buffer='',finished=false;
    function receive(line:string){
     if(!line.trim())return;const event=JSON.parse(line);
     if(event.type==='trace'){browserTrace.id=event.traceId;setLastTraceId(event.traceId);if(guided)browserTraces.current[requestNode]=browserTrace;saveClientTrace(browserTrace);}
     if(event.type==='error')throw Error(event.error||'The tutor could not finish.');
     if(event.type==='guide'){
      if(browserTrace.values.firstGuideMs===undefined)requestAnimationFrame(()=>clientMark(browserTrace,'firstGuideMs'));
      output.push(event.text);
     }
     if(event.type==='guide_done'){
      drained=output.drain().then(()=>{
       clientMark(browserTrace,'guideDoneMs');
       if(guided)setReadings(old=>({...old,[requestNode]:{...old[requestNode],guide:output.getSnapshot(),guideDone:true}}));
      });
     }
     if(event.type==='done'){result=event.result;finished=true;}
    }
    try{while(true){const {value,done}=await reader.read();buffer+=decoder.decode(value,{stream:!done});let end;while((end=buffer.indexOf('\n'))>=0){receive(buffer.slice(0,end));buffer=buffer.slice(end+1);}if(done){if(buffer.trim())receive(buffer);break;}}}finally{reader.releaseLock();}
    if(!finished)throw Error('The connection ended before the tutor finished. Your draft is kept.');
   }else {result=await res.json();if(!res.ok)throw Error(result.error||'Something went wrong.');}
   clientMark(browserTrace,'responseDoneMs');const reloadStarted=performance.now();
   if(action==='hint'){
    await (drained??output.drain());
    setData(old=>old&&!old.hints.some(h=>h.id===result.id)?{...old,hints:[...old.hints,result]}:old);
    return;
   }
   const d=await load();clientMark(browserTrace,'stateReloadMs',performance.now()-reloadStarted);clientMark(browserTrace,'nextReadyMs');
   await (drained??output.drain());
   if(guided)setReadings(old=>({...old,[requestNode]:{...old[requestNode],guide:result.message||output.getSnapshot(),guideDone:true,ready:true,revealed:Boolean(old[requestNode]?.continueRequested)}}));
   if(action==='web'){if(browserTrace.id)browserTraces.current[result.id]=browserTrace;const firstGuide=[...d.turns].reverse().find(t=>t.node_id===result.id&&t.role==='assistant');if(firstGuide){try{const reply=JSON.parse(firstGuide.content);setReadings(old=>({...old,[result.id]:{guide:reply.message||'',guideDone:true,ready:true,continueRequested:false,revealed:false}}));}catch{}}setWebId(d.nodes.find(n=>n.id===result.id)?.web_id||'');setSelected(result.id);setShowNew(false);setNewTitle('');setNewImages([]);newImageUrls.current.forEach(url=>URL.revokeObjectURL(url));newImageUrls.current=[];setLessonOpen(true);if(result.warning)setNotice(result.warning);}
   if(isAnswer)setAttachments(old=>({...old,[requestNode]:(old[requestNode]||[]).filter(id=>!submittedImages.includes(id))}));
   if(isAnswer)setDrafts(d=>({...d,[requestNode]:d[requestNode]===submitted?'':d[requestNode]||''}));
   if(action==='stuck'&&selection.current.webId===requestWeb&&selection.current.selected===requestNode){
    setSelected(result.id);
    setReadings(old=>{const next={...old};delete next[result.id];return next;});
   }
  }catch(e){
   output.flush();
   if(guided)setReadings(old=>({...old,[requestNode]:{...old[requestNode],guide:output.getSnapshot(),guideDone:true,failed:true}}));
   if(isAnswer){try{await load();}catch{/* Keep the answer in the input if the server is unreachable. */}}
   if(action==='web')setNewError(e instanceof Error?e.message:'Could not create the exploration.');else setErrors(old=>({...old,[requestWeb]:e instanceof Error?e.message:'Something went wrong.'}));
  }finally{saveClientTrace(browserTrace);activeJobs.current.delete(jobKey);setJobs(old=>{const next={...old};delete next[jobKey];return next;});}
 }
 async function editMap(id:string,remove:boolean){
  if(!data||editingMap||activeJobs.current.has(webId))return;
  const target=data.nodes.find(n=>n.id===id);
  activeJobs.current.add(webId);setEditingMap(true);setMapError('');
  if(remove&&target?.parent_id){
   if(selected===id)setSelected(target.parent_id);
   setData({...data,nodes:data.nodes.filter(n=>n.id!==id).map(n=>n.parent_id===id?{...n,parent_id:target.parent_id,blocked_question:null}:n)});
  }
  try{
   const res=await fetch('/api/learn',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({nodeId:id,action:remove?'remove':'restore'})});
   if(!res.ok)throw Error((await res.json()).error);
   await load();
   if(selection.current.webId===webId)setToastId(remove?id:'');
  }catch(e){
   setMapError(e instanceof Error?e.message:'Could not update map.');
   const state=await load().catch(()=>null);
   if(!state)setData(old=>old&&({...old,nodes:[...old.nodes.filter(n=>n.web_id!==webId),...data.nodes.filter(n=>n.web_id===webId)]}));
   if(selection.current.webId===webId&&selected===id&&(!state||state.nodes.some(n=>n.id===id)))setSelected(id);
  }finally{activeJobs.current.delete(webId);setEditingMap(false);}
 }
 function continueReading(){const timing=browserTraces.current[selected];if(timing)clientMark(timing,'continueMs');setReadings(old=>{const r=old[selected];return r&&!r.failed?{...old,[selected]:{...r,continueRequested:true,revealed:r.ready}}:old;});}
 function selectWeb(id:string){setWebId(id);navigate(data?.nodes.find(n=>n.id===locations[id]&&n.web_id===id)?.id||data?.nodes.find(n=>n.web_id===id&&!n.parent_id)?.id||'');setSwitcher(false);}
 function tree(parent:string,depth=0):React.ReactNode {return data?.nodes.filter(n=>n.parent_id===parent).map(n=><div key={n.id}><button title={n.question} className={`tree-node ${selected===n.id?'active':''} ${n.status==='complete'?'done':''}`} style={{paddingLeft:12+depth*17}} onClick={()=>navigate(n.id)}><span className="tree-dot">{n.status==='complete'?<Check size={10}/>:null}</span><span>{n.title}</span></button>{tree(n.id,depth+1)}</div>);}
 const root=data?.nodes.find(n=>n.web_id===webId&&!n.parent_id); const all=useMemo(()=>data?.nodes.filter(n=>n.web_id===webId)||[],[data?.nodes,webId]); const complete=all.filter(n=>n.status==='complete').length;
 const latestReply=[...turns].reverse().find(t=>t.role==='assistant');
 let last:Reply|null=null;try{if(latestReply)last=JSON.parse(latestReply.content);}catch{}
 const questionId=latestReply?.id??selected;
 const hints=data?.hints?.filter(h=>h.node_id===selected&&h.question_id===questionId)??[];
 const hintPending=busy==='hint'&&requestTarget===selected;
 const steps:Step[]=[]; let currentQuestion=node?.question||'';
 for(const turn of turns){
  if(turn.role==='user') steps.push({id:turn.id,question:turn.question||currentQuestion,answer:turn.content,feedback:'',images:JSON.parse(turn.images||'[]')});
  else if(turn.role==='assistant') {try{const reply=JSON.parse(turn.content) as Reply; const previous=steps[steps.length-1]; if(previous&&!previous.feedback)previous.feedback=reply.message||''; if(reply.question)currentQuestion=reply.question;}catch{/* Older data can still be read below. */}}
 }
 if(pending?.nodeId===selected&&!steps.some(step=>step.id===pending.id)) steps.push({id:pending.id,question:pending.question,answer:pending.answer,feedback:'',images:pending.images,pending:true});
 const focusedStep=steps.find(step=>step.id===selectedStep);
 const thinking=(busy==='answer'||busy==='stuck')&&requestTarget===selected;
 const reading=readings[selected],showGuide=Boolean(reading&&!reading.revealed);
 const prerequisite=all.find(n=>n.id===last?.prerequisiteId&&n.parent_id===selected);
 const prerequisiteLink=prerequisite&&(
  <button className="prerequisite-link" onClick={()=>{
   setReadings(old=>old[selected]?{...old,[selected]:{...old[selected],revealed:true}}:old);
   navigate(prerequisite.id);
  }}>
   <GitBranch size={16}/><span><strong>{prerequisite.title}</strong>
   <small>{prerequisite.description}</small></span><ArrowRight size={16}/>
  </button>
 );
 const submittedStep=steps[steps.length-1];
 useEffect(()=>{if(!lessonOpen)return;requestAnimationFrame(()=>{if(showGuide&&reading?.guideDone)lessonDialog.current?.querySelector<HTMLButtonElement>('.continue-guide')?.focus({preventScroll:true});else if(!showGuide){lessonDialog.current?.querySelector<HTMLTextAreaElement>('#answer')?.focus({preventScroll:true});const timing=browserTraces.current[selected];if(timing?.values.continueMs!==undefined)clientMark(timing,'nextShownMs');}});},[showGuide,reading?.guideDone,lessonOpen]);
 // Keep the same lesson mounted. A non-modal dialog leaves the canvas interactive.
 useLayoutEffect(()=>{
  const dialog=lessonDialog.current;
  if(!dialog||!lessonOpen)return;
  // Native dialog focus would otherwise open the first history preview.
  const initial=dialog.querySelector<HTMLElement>('#answer, .stuck-form input, .continue-guide')??dialog.querySelector<HTMLElement>('.layout-toggle');
  initial?.setAttribute('autofocus','');
  if(split)dialog.show();else dialog.showModal();
  initial?.removeAttribute('autofocus');
  setPreviewOpen(false);
  return ()=>dialog.close();
 },[lessonOpen,split,Boolean(data)]);
 useEffect(()=>{
  const dialog=lessonDialog.current;
  if(!dialog||!lessonOpen)return;
  dialog.scrollTop=0;
  if(editingMap)return;
  const frame=requestAnimationFrame(()=>dialog.querySelector<HTMLElement>('#answer, .stuck-form input, .continue-guide')?.focus({preventScroll:true}));
  return ()=>cancelAnimationFrame(frame);
 },[lessonOpen,selected,Boolean(data)]);
 if(!data)return <div className="loading"><LoaderCircle className="spin" size={22}/> Preparing your space</div>;
 return <div className={`app-shell${split&&lessonOpen?" split-view":""}`}>
  <aside className="sidebar"><div className="brand"><div className="brand-mark"><span>✳</span></div><div><strong>Sage</strong><small>LEARNING WEBS</small></div><button className="icon-btn sidebar-toggle" aria-label="Toggle map" onClick={()=>setShowMap(!showMap)}><ChevronDown size={16}/></button></div>
   <div className="sidebar-section"><div className="eyebrow sidebar-label">YOUR WEBS <button className="icon-btn" aria-label="New learning web" onClick={openNew}><Plus size={16}/></button></div><div className="web-list">{data.webs.map(w=><button key={w.id} onClick={()=>selectWeb(w.id)} className={`web-item ${w.id===webId?'selected':''}`}><span className="web-icon"><Compass size={16}/></span><span>{w.title}</span><ChevronRight size={15}/></button>)}</div></div>
   {showMap&&<div className="sidebar-section map-section"><div className="eyebrow sidebar-label">YOUR MAP <span>{complete}/{all.length}</span></div><div className="tree"><button className={`tree-node root-node ${selected===root?.id?'active':''} ${root?.status==='complete'?'done':''}`} onClick={()=>root&&navigate(root.id)}><span className="tree-dot">{root?.status==='complete'?<Check size={10}/>:null}</span><span>{root?.title}</span></button>{root&&tree(root.id,1)}</div></div>}
   <div className="sidebar-foot"><span className="foot-icon"><Sparkles size={15}/></span><div><strong>Curiosity, mapped.</strong><small>Follow every question.</small></div></div>
  </aside>
  <main className="main"><header className="topbar"><div className="crumb"><button onClick={()=>root&&navigate(root.id)}>My learning</button>{path.map((p,i)=><span key={p.id}><ChevronRight size={14}/><button className={i===path.length-1?'current':''} onClick={()=>navigate(p.id)}>{p.title}</button></span>)}</div><div className="top-right"><select aria-label="Choose learning web" value={webId} onChange={e=>selectWeb(e.target.value)}>{data.webs.map(w=><option key={w.id} value={w.id}>{w.title}</option>)}</select><button className="icon-btn" aria-label="New learning web" onClick={openNew}><Plus size={16}/></button><span className="saved-dot"/></div></header>
   <nav className="exploration-tabs" aria-label="Open explorations">{tabIds.map(id=>{const item=data.webs.find(w=>w.id===id);return item?<button key={id} className={id===webId?'active':''} onClick={()=>selectWeb(id)}><Compass size={13}/><span>{item.title}</span></button>:null;})}<button onClick={()=>{setSearch('');setSwitchIndex(0);setSwitcher(true);}} aria-label="Switch explorations (Command K)"><Search size={13}/><kbd>⌘K</kbd></button><button onClick={openNew} aria-label="New exploration (Option N)"><Plus size={14}/><kbd>⌥N</kbd></button></nav><LearningCanvas split={split&&lessonOpen} removed={latestRemoval?.id===toastId?latestRemoval:undefined} onDismiss={dismissRemoval} error={mapError} disabled={editingMap||!!busy} onEdit={editMap} nodes={all} selected={selected} onSelect={navigate} thinking={thinking}/><dialog onKeyDown={submitShortcut} ref={lessonDialog} className="content lesson-dock lesson-dialog" aria-label="Think it through" onCancel={event=>{event.preventDefault();setLessonOpen(false);}} onClick={event=>{if(split||event.target!==event.currentTarget)return;const rect=event.currentTarget.getBoundingClientRect();if(event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom)setLessonOpen(false);}}><div className="focus-toolbar simple-toolbar">
    <section className="thinking-trail" aria-label="Your question trail" onPointerEnter={keepPreview} onPointerLeave={event=>{if(event.pointerType==='mouse')leavePreview();}} onBlur={event=>{if(!event.currentTarget.contains(event.relatedTarget))setPreviewOpen(false);}} onKeyDown={event=>{if(event.key==='Escape'&&previewOpen){event.preventDefault();event.stopPropagation();setPreviewOpen(false);}}}><div className="trail-track">{steps.map((step,i)=><button key={step.id} className={`trail-step ${previewOpen&&selectedStep===step.id?'selected':''} ${step.pending?'pending':''}`} onPointerEnter={event=>{if(event.pointerType==='mouse')openPreview(step.id);}} onFocus={()=>openPreview(step.id)} onClick={()=>openPreview(step.id)} aria-controls="trail-preview" aria-expanded={previewOpen&&selectedStep===step.id} aria-label={`Question ${i+1}: ${step.question}`}><span className="trail-marker">{step.pending?<span className="tiny-pulse"/>:i+1}</span></button>)}
      {!showGuide&&<span className="trail-marker current-question" aria-current="step" aria-label={`Question ${steps.length+1}`}>{steps.length+1}</span>}
     </div>{focusedStep&&<div id="trail-preview" role="region" aria-label="Earlier question and answer" aria-hidden={!previewOpen} className={`trail-detail ${previewOpen?'preview-open':''}`} key={focusedStep.id} onPointerEnter={keepPreview}><div className="trail-detail-toolbar"><span className="eyebrow">EARLIER THINKING</span><button className="icon-btn" aria-label="Close earlier answer" tabIndex={previewOpen?0:-1} onClick={()=>{setPreviewOpen(false);lessonDialog.current?.querySelector<HTMLTextAreaElement>('#answer')?.focus({preventScroll:true});}}>×</button></div><span className="eyebrow">QUESTION</span><p className="trail-question">{focusedStep.question}</p><span className="eyebrow">YOUR ANSWER</span><p className="trail-answer">{focusedStep.answer}</p>{!!focusedStep.images?.length&&<div className="saved-images">{focusedStep.images.map(id=><a key={id} href={`/api/images/${id}`} target="_blank" rel="noreferrer"><img src={`/api/images/${id}`} alt="Attached to this answer"/></a>)}</div>}{focusedStep.feedback&&<><span className="eyebrow">GUIDE’S RESPONSE</span><p className="trail-feedback">{focusedStep.feedback}</p></>}{focusedStep.pending&&<p className="trail-pending">Saving your thought…</p>}</div>}</section>
    <div className="dock-actions"><button className="icon-btn" aria-label="Response inspector" title="Inspect response timings and input" onClick={()=>setDiagnosticsOpen(true)}><Timer size={15}/></button>{node?.parent_id&&<button className="text-btn" title={node.blocked_question||path.at(-2)?.title} onClick={()=>navigate(node.parent_id!)}><ArrowLeft size={13}/> Back to question</button>}<button className="text-btn layout-toggle" aria-label={split?'Switch to modal view':'Switch to split view'} title={split?'Switch to modal view':'Questions and map side by side'} onClick={()=>setSplit(value=>!value)}>
      {split?<><Square size={15}/> Modal</>:<><Columns2 size={15}/> Split</>}
     </button><button className="icon-btn" aria-label="Back to map" title="Back to map (Esc)" onClick={()=>setLessonOpen(false)}><X size={17}/></button></div></div><div className="workspace"><section className="primary">    {showGuide?<section className="guide-reading" aria-label="Guide response">
     {submittedStep&&<div className="submitted-answer"><span className="eyebrow">YOUR ANSWER</span><p>{submittedStep.answer}</p>{!!submittedStep.images?.length&&<div className="saved-images">{submittedStep.images.map(id=><img key={id} src={`/api/images/${id}`} alt="Attached to your answer"/>)}</div>}</div>}
     <div className="guide-reading-heading"><span className="eyebrow">GUIDE’S RESPONSE</span></div>
     {reading.guideDone?<div className="guide-prose">{reading.guide}</div>:
      <StreamingText stream={job.stream} className="guide-prose is-streaming"
       fallback={<div className="guide-prose"><span className="thinking-orbit" role="status" aria-label="Thinking"><span/><span/><span/></span></div>}/>}
     {reading.failed&&<p className="error" role="alert">{error||'The response was interrupted. Your draft is kept.'}</p>}
     {reading.ready&&prerequisiteLink}
     {reading.guideDone&&<div className="guide-continue-row">{reading.failed?<button className="text-btn continue-guide" onClick={()=>setReadings(old=>({...old,[selected]:{...old[selected],revealed:true}}))}>Back to question <ArrowRight size={16}/></button>:<button className="primary-btn continue-guide" disabled={reading.continueRequested&&!reading.ready} onClick={continueReading}>{reading.continueRequested&&!reading.ready?<>Preparing <LoaderCircle className="spin" size={16}/></>:<>Continue <kbd>↵</kbd><ArrowRight size={16}/></>}</button>}</div>}
    </section>:
    <div className={`question-card ${thinking?'is-thinking':''}`} aria-busy={thinking}><h3 key={last?.question||node?.id}>{last?.question||node?.question}</h3>
     <QuestionHints key={questionId+':'+hints.length} hints={hints} stream={hintPending?job.stream:undefined}/>
     {(!busy||hintPending)&&prerequisiteLink}
     {node?.blocked_question&&<p className="step-reason">{node.description}</p>}
     {thinking&&<div className="step-loading" role="status"><LoaderCircle className="spin" size={16}/> Finding a simpler question…</div>}
     {(error||notice)&&<div className="error inline-error" role="alert">{error||notice}</div>}
     {stuck?<form className="stuck-form" onSubmit={e=>{e.preventDefault();if(!busy)void action('stuck');}}>
      <input autoFocus aria-label="What’s unclear?" placeholder="What’s unclear? (optional)" maxLength={500} value={obstacle} disabled={!!busy} onChange={e=>setObstacle(e.target.value)}/>
      <div className="answer-actions"><button type="button" className="text-btn" disabled={!!busy} onClick={()=>setStuck(false)}>Cancel</button>
       <button className="primary-btn" data-submit disabled={!!busy}>Simpler question <ArrowRight size={16}/></button></div>
     </form>:<>
     <textarea aria-label="Your answer"  onPaste={e=>{const files=Array.from(e.clipboardData.files).filter(f=>f.type.startsWith('image/'));if(files.length){e.preventDefault();void attachFiles(files);}}} onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();void attachFiles(Array.from(e.dataTransfer.files));}} id="answer" value={answer} onChange={e=>setAnswer(e.target.value)} placeholder="Your answer…"/>
     {!!attached.length&&<div className="attachment-row">{attached.map(id=><div key={id} className="draft-image"><a href={`/api/images/${id}`} target="_blank" rel="noreferrer"><img src={`/api/images/${id}`} alt="Attached image"/></a><button aria-label="Remove image" onClick={()=>setAttachments(old=>({...old,[selected]:(old[selected]||[]).filter(x=>x!==id)}))}><X size={12}/></button></div>)}</div>}
     <div className="answer-actions"><div className="answer-tools"><input ref={fileInput} type="file" accept="image/png,image/jpeg,image/webp" multiple hidden onChange={e=>void attachFiles(Array.from(e.target.files||[]))}/><button className="icon-btn" aria-label={uploading?"Attaching images":"Attach images"} title="Attach images (or paste or drop)" disabled={uploading||!!busy||attached.length>=4} onClick={()=>fileInput.current?.click()}>{uploading?<LoaderCircle size={14} className="spin"/>:<Paperclip size={16}/>}</button><button className="hint" disabled={!!busy} onClick={()=>action('hint',{questionId,question:last?.question||node?.question})}><CircleHelp size={15}/> {hints.length?'Another hint':'Hint'}</button><button className="hint" disabled={!!busy||uploading} onClick={()=>setStuck(true)}>I’m stuck</button></div><div className="submit-cluster"><label className="compact-confidence"><span>Confidence <strong>{confidence}%</strong></span><input aria-label="Confidence percentage" type="range" min="0" max="100" step="5" value={confidence} disabled={!!busy} onChange={e=>setConfidence(Number(e.target.value))} onPointerUp={()=>action('confidence',{confidence})} onKeyUp={()=>action('confidence',{confidence})}/></label><button className="primary-btn" data-submit aria-keyshortcuts="Meta+Enter Control+Enter" title="Submit (⌘Enter)" disabled={!!busy||uploading||(!answer.trim()&&!attached.length)} onClick={()=>action('answer',{text:answer})}>{busy==='answer'?<>Thinking <LoaderCircle className="spin" size={16}/></>:<>Submit <ArrowRight size={16}/></>}</button></div></div></>}</div>}

    {!showGuide&&(confidence===100||node?.status==='complete')&&<div className="mastery-inline">{node?.status==='complete'&&<span>Understood</span>}<button className="text-btn" disabled={!!busy||confidence!==100} onClick={()=>action(node?.status==='complete'?'reopen':'complete')}>{node?.status==='complete'?'Reopen':'Mark understood'}<Check size={14}/></button></div>}

   </section></div>
   {!data.configured&&<div className="setup-notice"><CircleHelp size={16}/><span>To generate questions, sign in to Codex on this computer. Run “codex login” in Terminal, then refresh this page.</span></div>}
   </dialog>{!lessonOpen&&<button className="resume-thinking" onClick={()=>setLessonOpen(true)}><span className="resume-number">{steps.filter(step=>!step.pending).length+1}</span><span><strong>Continue thinking</strong><small>{last?.question||node?.question}</small></span><ArrowRight size={18}/></button>}</main>
   <dialog ref={switchDialog} className="exploration-dialog" aria-label="Switch explorations" onKeyDown={e=>{const matches=data.webs.filter(w=>w.title.toLowerCase().includes(search.toLowerCase()));if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();setSwitchIndex(i=>Math.max(0,Math.min(matches.length-1,i+(e.key==='ArrowDown'?1:-1))));}if(e.key==='Enter'&&matches[switchIndex]){e.preventDefault();selectWeb(matches[switchIndex].id);}}} onCancel={()=>setSwitcher(false)} onClick={e=>{if(e.target===e.currentTarget){const r=e.currentTarget.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)setSwitcher(false);}}}><div className="switch-search"><Search size={18}/><input autoFocus value={search} onChange={e=>{setSearch(e.target.value);setSwitchIndex(0);}} placeholder="Find an exploration…" aria-label="Search explorations"/><button className="icon-btn" aria-label="Close exploration switcher" onClick={()=>setSwitcher(false)}><X size={16}/></button></div><div className="switch-results">{data.webs.filter(w=>w.title.toLowerCase().includes(search.toLowerCase())).map((w,i)=><button className={i===switchIndex?'highlighted':''} key={w.id} onClick={()=>selectWeb(w.id)}><Compass size={18}/><span><strong>{w.title}</strong><small>{data.nodes.filter(n=>n.web_id===w.id&&n.status==='complete').length} understood · {data.nodes.filter(n=>n.web_id===w.id).length} ideas</small></span>{w.id===webId?<Check size={17}/>:<ArrowRight size={16}/>}</button>)}{!data.webs.some(w=>w.title.toLowerCase().includes(search.toLowerCase()))&&<p>No explorations match yet.</p>}</div><button className="switch-new" onClick={()=>{setNewTitle(search);openNew();}}><Plus size={17}/> New exploration <kbd>⌥N</kbd></button></dialog>
   <dialog onKeyDown={submitShortcut} ref={newDialog} className="exploration-dialog new-exploration" aria-labelledby="new-title" onCancel={()=>setShowNew(false)}><div className="overline">A NEW THREAD OF CURIOSITY</div><h2 id="new-title">What do you want to understand?</h2><p>Start with a question or paste an image. Your learning web will grow as you explore.</p><textarea aria-label="New exploration question" onPaste={e=>{const files=Array.from(e.clipboardData.items).filter(item=>item.kind==='file'&&item.type.startsWith('image/')).map(item=>item.getAsFile()).filter((file):file is File=>Boolean(file));if(files.length){e.preventDefault();attachNewFiles(files);}}} onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();attachNewFiles(Array.from(e.dataTransfer.files));}} autoFocus value={newTitle} onChange={e=>setNewTitle(e.target.value)} placeholder="How does… or paste an image with ⌘V"/><div className="attachment-row"><input ref={newImageInput} hidden type="file" multiple accept="image/png,image/jpeg,image/webp" onChange={e=>{attachNewFiles(Array.from(e.target.files||[]));e.target.value='';}}/><button className="text-btn" disabled={newBusy||newImages.length>=4} onClick={()=>newImageInput.current?.click()}><Paperclip size={14}/> Attach images</button><small>Paste with ⌘V · up to 4 images</small>{newImages.map(image=><div className="draft-image" key={image.url}><img src={image.url} alt={image.file.name}/><button aria-label="Remove exploration image" onClick={()=>{setNewImages(old=>old.filter(i=>i!==image));URL.revokeObjectURL(image.url);}}><X size={12}/></button></div>)}</div>{newError&&<div className="error inline-error" role="alert">{newError}</div>}{newBusy&&<StreamingText stream={jobs.__new__.stream} className="creation-guide guide-prose"/>}{newBusy&&<div className="thinking-indicator" role="status"><span className="thinking-orbit"><span/><span/><span/></span><span>Reading your images and preparing a question…</span></div>}<div className="modal-actions"><button className="text-btn" onClick={()=>setShowNew(false)}>Cancel</button><button className="primary-btn" data-submit aria-keyshortcuts="Meta+Enter Control+Enter" title="Create exploration (⌘Enter)" disabled={(!newTitle.trim()&&!newImages.length)||newBusy} onClick={()=>action('web',{title:newTitle})}>{newBusy?<>Preparing <LoaderCircle className="spin" size={16}/></>:<>Create exploration <ArrowRight size={16}/></>}</button></div></dialog>
 <ResponseInspector open={diagnosticsOpen} onClose={()=>setDiagnosticsOpen(false)} activeId={lastTraceId}/></div>;
}
