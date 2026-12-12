import { adminClient, authenticate, env } from '../_shared/runtime.ts';
import { protectedHandler, HttpError, jsonBody } from '../_shared/http.ts';
import { createDataArchive, type ArchiveSelection } from '../_shared/data-archive.ts';
import { createWorkNotes } from '../_shared/work-note-service.ts';
import { workNoteEnvironment } from '../_shared/work-note-env.ts';
import { NOTE_BUCKET } from '../_shared/work-note-model.ts';
const db=adminClient();
Deno.serve(protectedHandler(env,authenticate,async(req,user)=>{
 if(user.id!==env('DISCORD_OWNER_USER_ID'))throw new HttpError(403,'OWNER_REQUIRED');
 if(req.method!=='POST')throw new HttpError(405,'INVALID_REQUEST');
 const input=await jsonBody(req,100000) as Record<string,unknown>,archive=createDataArchive(db,user.id);
 if(input.action==='prepare')return Response.json(await archive.prepare(input.selection as ArchiveSelection));
 if(input.action==='purge'&&typeof input.id==='string'&&typeof input.hash==='string'){
  const result=await archive.purge(input.id,input.hash);
  let cleanup={freed:0,pending:result.paths.length};
  if(result.paths.length){
   if(user.id!==env('DISCORD_OWNER_USER_ID'))throw new HttpError(403,'OWNER_REQUIRED');
   try{cleanup=await createWorkNotes(workNoteEnvironment(env),db,db.storage.from(NOTE_BUCKET)).purgeAssets(result.paths);}catch{/* A retry uses the durable receipt and rechecks live image references. */}
  }
  return Response.json({...cleanup,already:result.already});
 }
 throw new HttpError(400,'INVALID_REQUEST');
}));
