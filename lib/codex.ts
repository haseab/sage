import { spawnSync } from 'node:child_process';

export function codexReady(): boolean {
  const result = spawnSync('codex', ['login', 'status'], { encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'pipe'] });
  return result.status === 0;
}

export async function generateWithCodex(prompt:string,images:{data:Uint8Array;mime:string}[]=[]){const {streamWithCodex}=await import('./codex-stream');return streamWithCodex(prompt,images,()=>{});}
