import { readImage } from '@/lib/images';
import { NextResponse } from 'next/server';
import { getNode, saveImage } from '@/lib/db';
export const runtime='nodejs';
export async function POST(req:Request){
 try{
  if(Number(req.headers.get('content-length'))>9*1024*1024)return NextResponse.json({error:'Images must be under 8 MB.'},{status:413});
  const form=await req.formData(),file=form.get('image'),nodeId=String(form.get('nodeId')||'');
  if(!getNode(nodeId))return NextResponse.json({error:'Topic not found.'},{status:404});
  if(!(file instanceof File)||file.size>8*1024*1024)return NextResponse.json({error:'Choose an image under 8 MB.'},{status:400});
  let image:Awaited<ReturnType<typeof readImage>>;try{image=await readImage(file);}catch(e){return NextResponse.json({error:e instanceof Error?e.message:'Choose a valid image.'},{status:400});}
  return NextResponse.json(saveImage(nodeId,image.name,image.mime,image.data));
 }catch{return NextResponse.json({error:'Could not attach the image. Please try again.'},{status:500});}
}
