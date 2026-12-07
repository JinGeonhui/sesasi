import type { Environment } from './http.ts';
import { jsonBody } from './http.ts';
export function signedNoteHandler(env:Environment,run:(value:unknown)=>Promise<Response|null>,now=Date.now){
  return async(req:Request)=>{
    if(req.method!=='POST')return new Response(null,{status:405});
    const signature=req.headers.get('x-signature-ed25519')??'',timestamp=req.headers.get('x-signature-timestamp')??'',publicKey=env('DISCORD_APPLICATION_PUBLIC_KEY')??'';
    if(!/^[a-f\d]{64}$/i.test(publicKey))return new Response(null,{status:503});
    if(!/^[a-f\d]{128}$/i.test(signature)||!/^\d+$/.test(timestamp)||Math.abs(now()-Number(timestamp)*1000)>300000)return new Response(null,{status:401});
    // Limit the body before buffering, preserving the exact bytes for Ed25519.
    const clone=req.clone();let value;
    try{value=await jsonBody(clone,65536);}catch{return new Response(null,{status:400});}
    const body=await req.text(),bytes=(hex:string)=>Uint8Array.from(hex.match(/../g)!,pair=>parseInt(pair,16));
    try{
      const key=await crypto.subtle.importKey('raw',bytes(publicKey),{name:'Ed25519'},false,['verify']);
      if(!await crypto.subtle.verify('Ed25519',key,bytes(signature),new TextEncoder().encode(timestamp+body)))return new Response(null,{status:401});
    }catch{return new Response(null,{status:401});}
    const interaction=value as {type?:number;application_id?:string};
    if(!interaction||interaction.application_id!==env('DISCORD_APPLICATION_ID'))return new Response(null,{status:403});
    if(interaction.type===1)return Response.json({type:1});
    return await run(value)??Response.json({type:4,data:{content:'임시노트 채널에서 /save, /edit, /trash를 사용해 주세요.',flags:64}});
  };
}
