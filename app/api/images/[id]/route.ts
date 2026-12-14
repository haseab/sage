import { getImage } from '@/lib/db';
export const runtime='nodejs';
export async function GET(_req:Request,{params}:{params:Promise<{id:string}>}){
 const image=getImage((await params).id);
 if(!image)return new Response('Image not found',{status:404});
 return new Response(new Uint8Array(image.data),{headers:{'Content-Type':image.mime,'Cache-Control':'private, max-age=86400','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; sandbox"}});
}
