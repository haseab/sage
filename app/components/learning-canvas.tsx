'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { startUndoTimer } from '../../lib/map-undo';
import { ArrowLeft, Trash2, MessageCircle, Check, Compass, Focus, Minus, Plus, Sparkles } from 'lucide-react';
type Topic={replies:number;id:string;parent_id:string|null;title:string;description:string;question:string;status:string;confidence:number|null};
type Placed={topic:Topic;x:number;y:number;depth:number};
type Camera={x:number;y:number;scale:number};
const CARD_WIDTH=248,CARD_HEIGHT=130;
export default function LearningCanvas({split,nodes,selected,onSelect,thinking,removed,error,disabled,onEdit,onDismiss}:{onDismiss:()=>void;split:boolean;removed?:{id:string;title:string};error:string;disabled:boolean;onEdit:(id:string,remove:boolean)=>void;nodes:Topic[];selected:string;onSelect:(id:string)=>void;thinking:boolean}){
 const toast=useRef<HTMLDivElement>(null);
 useEffect(()=>{
  if(removed&&toast.current)return startUndoTimer(toast.current,onDismiss);
 },[removed?.id,onDismiss]);
 const stage=useRef<HTMLDivElement>(null);
 const drag=useRef<{x:number;y:number;camera:Camera}|null>(null);
 const [size,setSize]=useState({width:800,height:700});
 const [camera,setCamera]=useState<Camera>({x:0,y:0,scale:.8});
 const [dragging,setDragging]=useState(false),[wheeling,setWheeling]=useState(false),[overview,setOverview]=useState(false);
 const wheelTimer=useRef<ReturnType<typeof setTimeout>|null>(null);
 const layout=useMemo(()=>{
  const placed:Placed[]=[];let leaf=0;const seen=new Set<string>();
  const visit=(topic:Topic,depth:number):number=>{if(seen.has(topic.id))return 0;seen.add(topic.id);const kids=nodes.filter(n=>n.parent_id===topic.id);const positions=kids.map(k=>visit(k,depth+1));const y=positions.length?(positions[0]+positions[positions.length-1])/2:leaf++*190;placed.push({topic,x:depth*390,y,depth});return y;};
  nodes.filter(n=>!n.parent_id).forEach(n=>visit(n,0));return placed;
 },[nodes]);
 const target=layout.find(n=>n.topic.id===selected);
 useEffect(()=>{const el=stage.current;if(!el)return;const observer=new ResizeObserver(([entry])=>setSize({width:entry.contentRect.width,height:entry.contentRect.height}));observer.observe(el);return()=>observer.disconnect();},[]);
 const frameTopics=useCallback((points:Placed[])=>{
  const width=Math.max(...points.map(p=>p.x))+CARD_WIDTH;
  const height=Math.max(...points.map(p=>p.y))+CARD_HEIGHT;
  const top=split?12:110,bottom=split?64:90;
  const scale=Math.max(.01,Math.min(.85,(size.width-40)/width,(size.height-top-bottom)/height));
  return {x:(size.width-width*scale)/2,y:top+(size.height-top-bottom-height*scale)/2,scale};
 },[size,split]);
 const center=useCallback((id:string)=>{
  const point=layout.find(n=>n.topic.id===id);
  if(!point)return;
  setOverview(false);
  if(point.depth===0&&layout.length>1){
   const nearby=frameTopics(layout.filter(p=>p.depth<=1));
   // Don't shrink a large tree to unreadable cards in the lesson pane.
   if(!split||nearby.scale>=.5){setCamera(nearby);return;}
  }
  const scale=split?Math.max(.18,Math.min(1,(size.width-40)/CARD_WIDTH,(size.height-60)/CARD_HEIGHT)):Math.min(1,Math.max(.65,size.width/700));
  setCamera({x:size.width/2-(point.x+CARD_WIDTH/2)*scale,y:(split?(size.height-44)/2:size.height*.44)-(point.y+CARD_HEIGHT/2)*scale,scale});
 },[layout,size,split,frameTopics]);
 useEffect(()=>{center(selected);},[selected,center]);
 function fit(){if(layout.length){setOverview(true);setCamera(frameTopics(layout));}}
 function zoom(factor:number){setCamera(c=>{const scale=Math.min(1.8,Math.max(.18,c.scale*factor));return {x:size.width/2-(size.width/2-c.x)*scale/c.scale,y:size.height/2-(size.height/2-c.y)*scale/c.scale,scale};});}
 useEffect(()=>{const el=stage.current;if(!el)return;const wheel=(event:WheelEvent)=>{event.preventDefault();setWheeling(true);if(wheelTimer.current)clearTimeout(wheelTimer.current);wheelTimer.current=setTimeout(()=>setWheeling(false),150);setCamera(c=>{if(event.ctrlKey||event.metaKey){const bounds=el.getBoundingClientRect(),px=event.clientX-bounds.left,py=event.clientY-bounds.top,scale=Math.min(1.8,Math.max(.18,c.scale*Math.exp(-event.deltaY*.006)));return {x:px-(px-c.x)*scale/c.scale,y:py-(py-c.y)*scale/c.scale,scale};}return {...c,x:c.x-event.deltaX,y:c.y-event.deltaY};});};el.addEventListener('wheel',wheel,{passive:false});return()=>{el.removeEventListener('wheel',wheel);if(wheelTimer.current)clearTimeout(wheelTimer.current);};},[]);
 return <div ref={stage} className={`canvas-stage ${dragging?'dragging':''}`} aria-label="Interactive learning canvas" onPointerDown={event=>{if((event.target as HTMLElement).closest('button')||event.button!==0)return;drag.current={x:event.clientX,y:event.clientY,camera};setDragging(true);event.currentTarget.setPointerCapture(event.pointerId);}} onPointerMove={event=>{if(!drag.current)return;const d=drag.current;setCamera({...d.camera,x:d.camera.x+event.clientX-d.x,y:d.camera.y+event.clientY-d.y});}} onPointerUp={()=>{drag.current=null;setDragging(false);}} onPointerCancel={()=>{drag.current=null;setDragging(false);}}>
  <div className="canvas-heading"><div className="canvas-eyebrow"><Compass size={13}/> A LANDSCAPE OF IDEAS</div><h2>{overview?'See how it all connects.':target?.depth?'A little deeper.':'Follow your curiosity.'}</h2><p>{overview?'Choose any topic to move into it.':'Each question opens another way in.'}</p></div>
  <div className="canvas-world" style={{transform:`translate(${camera.x}px, ${camera.y}px) scale(${camera.scale})`,transition:dragging||wheeling?'none':undefined}}>
   <svg className="canvas-links" width={Math.max(2000,...layout.map(p=>p.x+600))} height={Math.max(2000,...layout.map(p=>p.y+500))} aria-hidden="true"><defs><linearGradient id="path-green"><stop stopColor="#8bbca0"/><stop offset="1" stopColor="#3b9066"/></linearGradient></defs>{layout.map(p=>{const parent=layout.find(a=>a.topic.id===p.topic.parent_id);if(!parent)return null;const x=parent.x+CARD_WIDTH,y=parent.y+CARD_HEIGHT/2;return <path key={p.topic.id} className={`${p.topic.status==='complete'?'understood-path':''} ${p.topic.id===selected?'selected-path':''}`} d={`M ${x} ${y} C ${x+80} ${y}, ${p.x-80} ${p.y+CARD_HEIGHT/2}, ${p.x} ${p.y+CARD_HEIGHT/2}`}/>;})}</svg>
   {layout.map(({topic,x,y,depth})=>{
    const count=topic.replies;
    return <div key={topic.id} className="map-node" style={{left:x,top:y}}>
     <button className={`canvas-topic ${topic.id===selected?'focused':''} ${topic.status==='complete'?'understood':''} ${depth===0?'origin-topic':''} ${count?'discussed':''}`}
       onClick={()=>onSelect(topic.id)} title={topic.question} aria-pressed={topic.id===selected}>
      <div className="topic-top">
       <span className="conversation-count"><MessageCircle size={16} fill={count?'currentColor':'none'}/>
        {count?`${count} ${count===1?'reply':'replies'}`:'No replies'}
       </span>
       {topic.id===selected&&thinking&&<Sparkles className="spin" size={14}/>}
      </div>
      <strong>{topic.title}</strong>
      <div className="topic-bottom"><span>{depth===0?'Main question':topic.id===selected?'Current':''}</span>
       {topic.status==='complete'?<span><Check size={12}/> Understood</span>:topic.confidence!=null&&<span>{topic.confidence}% confident</span>}
      </div>
     </button>
     {depth>0&&<button className="remove-topic" disabled={disabled} aria-label={`Remove ${topic.title} from map`}
       title="Remove from map and keep child topics" onClick={()=>onEdit(topic.id,true)}><Trash2 size={17}/></button>}
    </div>;
   })}
  </div>
  {(removed||error)&&<div ref={toast} className="map-undo" role="status">
   {error&&<span role="alert">{error}</span>}
   {removed&&<><span title={removed.title}>Removed · {removed.title}</span><button disabled={disabled} aria-keyshortcuts="Meta+Z Control+Z" title="Undo removal (⌘Z)" onClick={()=>onEdit(removed.id,false)}>Undo</button></>}
  </div>}
  <div className="canvas-bottom"><div className="camera-controls">{target?.topic.parent_id&&<button aria-label="Go up one layer" title="Go up one layer" onClick={()=>onSelect(target.topic.parent_id!)}><ArrowLeft size={16}/></button>}<button aria-label="Zoom out" title="Zoom out" onClick={()=>zoom(.8)}><Minus size={16}/></button><span>{Math.round(camera.scale*100)}%</span><button aria-label="Zoom in" title="Zoom in" onClick={()=>zoom(1.25)}><Plus size={16}/></button><i/><button title="Show whole web" aria-label="Show whole web" onClick={fit}><Compass size={16}/></button><button title="Focus current topic" aria-label="Focus current topic" onClick={()=>center(selected)}><Focus size={16}/></button></div></div>
  <div className="canvas-gesture">Drag to wander · Scroll to pan · Pinch to zoom</div>
 </div>;
}
