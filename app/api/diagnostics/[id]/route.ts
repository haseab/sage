import { readTraces, updateTrace } from '@/lib/db';
export const runtime='nodejs';
export async function GET(_req:Request,{params}:{params:Promise<{id:string}>}){const trace=readTraces((await params).id)[0];return trace?Response.json(trace,{headers:{'Cache-Control':'no-store'}}):new Response('Request not found',{status:404});}
export async function POST(req:Request,{params}:{params:Promise<{id:string}>}){
 const id=(await params).id,trace=readTraces(id)[0];if(!trace)return new Response('Request not found',{status:404});
 const data=await req.json();const keys=['headersMs','firstGuideMs','guideDoneMs','responseDoneMs','stateReloadMs','nextReadyMs','continueMs','nextShownMs'];
 for(const key of keys){const value=data[key];if(typeof value==='number'&&Number.isFinite(value)&&value>=0&&value<86_400_000)trace.client[key]=Math.round(value*10)/10;}
 updateTrace(id,'client',JSON.stringify(trace.client));return Response.json({ok:true});
}
