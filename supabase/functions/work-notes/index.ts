import { adminClient, authenticate, env } from '../_shared/runtime.ts';
import { protectedHandler, HttpError, jsonBody } from '../_shared/http.ts';
import { createWorkNotes } from '../_shared/work-note-service.ts';
import { NOTE_BUCKET, NOTE_IMAGE_BYTES } from '../_shared/work-note-model.ts';
import { workNoteEnvironment } from '../_shared/work-note-env.ts';

const db=adminClient();
const notes=createWorkNotes(workNoteEnvironment(env),db,db.storage.from(NOTE_BUCKET));
Deno.serve(protectedHandler(env,authenticate,async(req,user)=>{
  if(user.id!==env('DISCORD_OWNER_USER_ID'))throw new HttpError(403,'OWNER_REQUIRED');
  if(req.method==='GET')return Response.json(await notes.list());
  if(new URL(req.url).searchParams.get('action')==='upload'){
    const max=NOTE_IMAGE_BYTES+65536;
    if(!req.body||Number(req.headers.get('content-length'))>max)throw new HttpError(413,'NOTE_IMAGE_TYPE');
    const reader=req.body.getReader();let size=0;const chunks:Uint8Array[]=[];
    try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>max){await reader.cancel();throw new HttpError(413,'NOTE_IMAGE_TYPE');}chunks.push(value);}}finally{reader.releaseLock();}
    const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
    const form=await new Response(bytes,{headers:{'Content-Type':req.headers.get('content-type')??''}}).formData();
    const file=form.get('file');
    if(!(file instanceof File)||form.getAll('file').length!==1)throw new HttpError(422,'NOTE_IMAGE_TYPE');
    return Response.json(await notes.upload(new Uint8Array(await file.arrayBuffer()),file.name));
  }
  const input=await jsonBody(req,100000) as Record<string,unknown>;
  if(input?.action==='graph')return Response.json(await notes.graph(input.change as Parameters<typeof notes.graph>[0],input.revision as number));
  if(input?.action==='groups')return Response.json({groups:await notes.refreshGroups()});
  if(input?.action==='retry'&&typeof input.id==='string')return Response.json(await notes.retry(input.id));
  if(input?.action==='save'||input?.action==='delete'){
    const note=input.note as Parameters<typeof notes.save>[0];
    if(!note||typeof note!=='object')throw new HttpError(422,'NOTE_CONTENT');
    return Response.json(await notes.save(note,input.action==='delete'));
  }
  throw new HttpError(400,'INVALID_REQUEST');
}));
