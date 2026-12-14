import { readTraces } from '@/lib/db';
export const runtime='nodejs';
export function GET(){return Response.json(readTraces(),{headers:{'Cache-Control':'no-store'}});}
