import { createTrace } from '@/lib/diagnostics';
import { streamWithCodex } from '@/lib/codex-stream';
import { partialGuide } from '@/lib/partial-reply';
export const runtime='nodejs';
export async function POST(req:Request){
 if(req.headers.get('sec-fetch-site')==='cross-site')return new Response('Open the inspector in Sage to run a test.',{status:403});
 const started=performance.now(),encoder=new TextEncoder();let closed=false;
 return new Response(new ReadableStream<Uint8Array>({async start(controller){
  const emit=(event:Record<string,unknown>)=>{if(!closed)controller.enqueue(encoder.encode(JSON.stringify(event)+'\n'));};
  const trace=createTrace('benchmark',null,started,emit);trace.meta({baseline:true,description:'Text-only session test. Repeats reuse the same synthetic conversation; no learning history is read or changed.'});
  let guideStarted=false,guideDone=false;
  try{await streamWithCodex('A learner says: "I think a smaller switch uses less energy because less charge moves." Briefly respond as a Socratic tutor, then ask one open-ended question that tests their reasoning. Output JSON with message, question, options (empty array), branches (empty array). Do not use tools or access files.',[],text=>{const guide=partialGuide(text);if(guide?.text&&!guideStarted){guideStarted=true;trace.mark('first_guide_text');}if(guide?.complete&&!guideDone){guideDone=true;trace.mark('guide_complete');}},{observe:trace.mark,input:trace.input,meta:trace.meta},{key:'benchmark:v2'});trace.finish('complete');emit({type:'done',traceId:trace.id});}
  catch{trace.finish('failed');emit({type:'error',error:'The test request failed. Its timings were kept in the inspector.'});}
  finally{if(!closed){closed=true;controller.close();}}
 },cancel(){closed=true;}}),{headers:{'Content-Type':'application/x-ndjson','Cache-Control':'no-cache, no-transform','X-Accel-Buffering':'no'}});
}
