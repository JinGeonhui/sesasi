import { HttpError, type Environment } from './http.ts';
import { NOTE_IMAGE_BYTES, NOTE_STORAGE_BYTES, imageMime, hashBytes, validateNote, noteTitle, noteId, type WorkNote, type NoteImage, type NoteRecord } from './work-note-model.ts';
import { createNoteDiscord, checkSource, sourceFingerprint, type NoteCandidate } from './work-note-discord.ts';
import { initialGraph, applyGraphAction, pruneGraph, type GraphAction } from './note-graph.ts';
import { createNoteStore, type NoteDatabase, type NoteStorage, type NoteSnapshot } from './work-note-store.ts';

async function readBytes(response:Response, max:number) {
  if (!response.ok || !response.body || Number(response.headers.get('content-length')) > max) throw new HttpError(422,'NOTE_IMAGE_TYPE');
  const reader=response.body.getReader(),chunks:Uint8Array[]=[];let length=0;
  try { for(;;){const {value,done}=await reader.read();if(done)break;length+=value.length;if(length>max){await reader.cancel();throw new HttpError(422,'NOTE_IMAGE_TYPE');}chunks.push(value);} }finally{reader.releaseLock();}
  const bytes=new Uint8Array(length);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}return bytes;
}
export function createWorkNotes(env:Environment,db:NoteDatabase,storage:NoteStorage,fetcher=fetch) {
  const owner=env('DISCORD_OWNER_USER_ID')??'';
  const store=createNoteStore(db,owner),discord=createNoteDiscord(env,fetcher);
  function setup(){if(!owner||!discord.configured)throw new HttpError(503,'NOTES_SETUP');}
  async function addImage(snapshot:NoteSnapshot,bytes:Uint8Array,name:string,description?:string):Promise<NoteImage> {
    const type=imageMime(bytes);
    if(!type||bytes.length<1||bytes.length>NOTE_IMAGE_BYTES||!name||name.length>255||/[\r\n\u0000]/.test(name))throw new HttpError(422,'NOTE_IMAGE_TYPE');
    const sha256=await hashBytes(bytes), ext=type.split('/')[1];
    const path=`${owner}/${sha256}.${ext}`;
    const limit=Number(env('WORK_NOTE_STORAGE_BYTES'))||NOTE_STORAGE_BYTES;
    if(!snapshot.state.assets[path]&&Object.values(snapshot.state.assets).reduce((n,a)=>n+a.size,0)+bytes.length>limit)throw new HttpError(422,'NOTE_QUOTA');
    const image:NoteImage={path,name,type,size:bytes.length,sha256,...(description?{description}:{})};
    if(!snapshot.state.assets[path]){
      const {error}=await storage.upload(path,bytes,{contentType:type,upsert:true});
      if(error)throw new HttpError(502,'NOTE_STORAGE');
      snapshot.state.assets[path]={...image,createdAt:new Date().toISOString()};
    }
    return image;
  }
  async function sourceImage(snapshot:NoteSnapshot,file:{url:string;size:number;filename:string;description?:string}){
    const url=new URL(file.url);
    if(url.protocol!=='https:'||url.hostname!=='cdn.discordapp.com'||!url.pathname.startsWith('/attachments/')||file.size>NOTE_IMAGE_BYTES)throw new HttpError(422,'NOTE_IMAGE_TYPE');
    const bytes=await readBytes(await fetcher(url,{redirect:'error',signal:AbortSignal.timeout(15000)}),NOTE_IMAGE_BYTES);
    if(bytes.length!==file.size)throw new HttpError(502,'NOTE_STORAGE');
    return addImage(snapshot,bytes,file.filename,file.description);
  }
  async function flushOne(snapshot:NoteSnapshot,commit:(changes?:NoteRecord[])=>Promise<void>,id:string) {
    const link=snapshot.state.links[id],record=snapshot.records.find(r=>r.key===id);
    if(!link||!record||!link.pending)return;
    try{
      await commit(); // Renew/check the lease before external side effects.
      if(record.value===null){
        if(link.message)await discord.remove(link.channel,link.message);
        if(link.source&&!link.source.removed){
          const source=await discord.message(link.channel,link.source.message.id);
          if(source){if(await sourceFingerprint(source)!==link.source.fingerprint)throw new HttpError(409,'NOTE_SOURCE_CHANGED');await discord.remove(link.channel,source.id);}
          link.source.removed=true;
        }
        link.deleted=true;link.pending=false;link.error='';await commit();return;
      }
      const note=record.value;
      if(link.uncertain&&!link.message){
        // A timed-out POST must never be blindly repeated. Only recover a single
        // exact, unbound bot message from the recorded attempt window.
        const bound=new Set(Object.values(snapshot.state.links).map(l=>l.message));
        const matches=(await discord.page(link.channel)).filter(m=>m.author?.id===discord.botId&&!bound.has(m.id)&&(!m.nonce||m.nonce===id.replaceAll('-','').slice(0,25))&&m.content===note.body&&Date.parse(m.timestamp)>=Date.parse(link.attemptAt!)-2000&&
          m.attachments.length===(note.images?.length??0)&&m.attachments.every((a,i)=>a.filename===note.images![i].name&&a.size===note.images![i].size));
        if(matches.length!==1)throw new HttpError(502,'NOTE_UNCERTAIN');
        link.message=matches[0].id;link.uncertain=false;link.deliveredRevision=record.revision;await commit();
      }
      if(link.deliveredRevision!==record.revision){
        const files:{image:NoteImage;bytes:Uint8Array}[]=[];
        for(const image of note.images??[]){
          const {data,error}=await storage.download(image.path);
          if(error||!data)throw new HttpError(502,'NOTE_STORAGE');
          const bytes=new Uint8Array(await data.arrayBuffer());
          if(bytes.length!==image.size||await hashBytes(bytes)!==image.sha256)throw new HttpError(502,'NOTE_STORAGE');
          files.push({image,bytes});
        }
        await discord.prepareChannel(link.channel);
        if(!link.message){link.uncertain=true;link.attemptAt=new Date().toISOString();}
        await commit();
        let sent;
        try{sent=await discord.publish(link.channel,note,files,link.message);}
        catch(error){if(error instanceof HttpError&&error.status>=400&&error.status<500)link.uncertain=false;throw error;}
        link.message=sent.id;link.uncertain=false;
        // Keep the human source if Discord did not preserve the full material.
        if(sent.content!==note.body||sent.attachments.length!==files.length||sent.attachments.some((a,i)=>a.size!==files[i].image.size||a.filename!==files[i].image.name)){
          link.error='NOTE_UNSUPPORTED';await commit();return;
        }
        link.deliveredRevision=record.revision;await commit();
      }
      if(link.source&&!link.source.removed){
        const source=await discord.message(link.channel,link.source.message.id);
        if(source){
          checkSource(source,discord.authorId);
          if(await sourceFingerprint(source)!==link.source.fingerprint)throw new HttpError(409,'NOTE_SOURCE_CHANGED');
          await commit();
          try{await discord.remove(link.channel,source.id);}catch{throw new HttpError(502,'NOTE_SOURCE_DELETE');}
        }
        link.source.removed=true;await commit();
      }
      link.error='';link.pending=false;await commit();
    }catch(error){
      link.pending=true;link.error=link.uncertain?'NOTE_UNCERTAIN':error instanceof HttpError?error.code:'NOTE_DISCORD';
      await commit();
    }
  }
  async function collectUnused(snapshot:NoteSnapshot,commit:(changes?:NoteRecord[])=>Promise<void>) {
    const used=new Set(snapshot.records.flatMap(r=>r.value?.images?.map(i=>i.path)??[]));
    // Recently uploaded images may still be in an open editor. Old orphan files
    // are reclaimed on the next explicit upload/save, without a scheduler.
    const stale=Object.entries(snapshot.state.assets).filter(([path,a])=>!used.has(path)&&Date.parse(a.createdAt)<Date.now()-86400000).map(([p])=>p);
    if(stale.length){const {error}=await storage.remove(stale);if(!error){for(const path of stale)delete snapshot.state.assets[path];await commit();}}
  }
  async function list(){
    if(!owner)throw new HttpError(503,'NOTES_SETUP');
    const {state,records}=await store.read();
    return {configured:discord.configured,records,groups:state.groups,graph:state.graph??initialGraph(records.flatMap(r=>r.value?[r.value]:[])),status:Object.entries(state.links).map(([id,l])=>({id,pending:l.pending,error:l.error,deleted:records.find(r=>r.key===id)?.value===null,url:l.message?`https://discord.com/channels/${discord.guildId}/${l.channel}/${l.message}`:null})),storageUsed:Object.values(state.assets).reduce((n,a)=>n+a.size,0)};
  }
  async function graph(action:GraphAction,revision:number){
    return store.locked(async(snapshot,commit)=>{
      const notes=snapshot.records.flatMap(r=>r.value?[r.value]:[]);
      const current=snapshot.state.graph??initialGraph(notes);
      if(current.revision!==revision)throw new HttpError(409,'NOTE_CONFLICT');
      snapshot.state.graph=applyGraphAction(current,action,notes);await commit();return snapshot.state.graph;
    });
  }
  async function save(input:{id:string;body:string;images:NoteImage[];groupId?:string;revision:number;threadIds?:string[];replyTo?:string;graphRevision?:number},remove=false){
    setup();if(!noteId(input.id)||!Number.isSafeInteger(input.revision)||input.revision<0)throw new HttpError(422,'NOTE_CONTENT');
    return store.locked(async(snapshot,commit)=>{
      const old=snapshot.records.find(r=>r.key===input.id);
      if((old?.revision??0)!==input.revision)throw new HttpError(409,'NOTE_CONFLICT');
      if(remove&&!old?.value)throw new HttpError(409,'NOTE_CONFLICT');
      const existing=snapshot.state.links[input.id];
      // Once linked, moving a record cannot silently leave an obsolete copy.
      const group=input.groupId?snapshot.state.groups.find(g=>g.id===input.groupId):undefined;
      if(input.groupId&&!group)throw new HttpError(422,'NOTE_SCOPE');
      const channel=group?.id??discord.channelId;
      if(existing&&existing.channel!==channel)throw new HttpError(409,'NOTE_CONFLICT');
      if(existing?.uncertain)throw new HttpError(409,'NOTE_UNCERTAIN');
      if(existing?.deleted)throw new HttpError(409,'NOTE_CONFLICT');
      if(!remove){
        if(!Array.isArray(input.images))throw new HttpError(422,'NOTE_IMAGE_TYPE');
        for(const image of input.images){const asset=snapshot.state.assets[image.path];if(!asset||image.sha256!==asset.sha256||image.size!==asset.size||image.type!==asset.type||!image.name||image.name.length>255||/[\r\n\u0000]/.test(image.name))throw new HttpError(422,'NOTE_IMAGE_TYPE');}
        validateNote(input.body,input.images);await discord.scope(channel);
      }
      const now=new Date().toISOString();
      const createdAt=old?.value?.createdAt??existing?.source?.message.timestamp??(!old?.value?now:undefined);
      const value:WorkNote|null=remove?null:{id:input.id,kind:'note',noteVersion:1,title:noteTitle(input.body,input.images),body:input.body,date:old?.value?.date??new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Seoul'}),...(createdAt?{createdAt}:{}),updatedAt:now,...(old?.value?.importedAt?{importedAt:old.value.importedAt}:{}),images:input.images,...(group?{group}:{})};
      const currentNotes=snapshot.records.flatMap(r=>r.value?[r.value]:[]);
      if(remove)snapshot.state.graph=pruneGraph(snapshot.state.graph??initialGraph(currentNotes),new Set([input.id]));
      else if(input.threadIds!==undefined||input.replyTo){
        const graphNotes=[...currentNotes.filter(n=>n.id!==input.id),value!];
        let graph=snapshot.state.graph??initialGraph(currentNotes);
        if(input.graphRevision!==graph.revision)throw new HttpError(409,'NOTE_CONFLICT');
        if(input.threadIds!==undefined)graph=applyGraphAction(graph,{type:'membership',note:input.id,threads:input.threadIds},graphNotes);
        if(input.replyTo){if(old?.value)throw new HttpError(422,'NOTE_GRAPH');graph=applyGraphAction(graph,{type:'connect',from:input.replyTo,to:input.id,kind:'reply'},graphNotes);}
        snapshot.state.graph=graph;
      }
      snapshot.state.links[input.id]={...(existing??{}),channel,pending:true,error:''};
      await commit([{key:input.id,revision:input.revision,value}]);
      await flushOne(snapshot,commit,input.id);
      await collectUnused(snapshot,commit);
      return {pending:snapshot.state.links[input.id].pending,error:snapshot.state.links[input.id].error};
    });
  }
  async function importSource(candidate:NoteCandidate){
    setup();return store.locked(async(snapshot,commit)=>{
      const bound=Object.entries(snapshot.state.links).find(([,l])=>l.source?.message.id===candidate.message.id&&l.channel===candidate.message.channel_id);
      if(bound){await flushOne(snapshot,commit,bound[0]);return {id:bound[0],pending:bound[1].pending,error:bound[1].error};}
      const channel=await discord.scope(candidate.message.channel_id);
      const message=await discord.message(channel.id,candidate.message.id);
      if(!message)throw new HttpError(409,'NOTE_CONFLICT');
      checkSource(message,discord.authorId);
      if(await sourceFingerprint(message)!==candidate.fingerprint)throw new HttpError(409,'NOTE_CONFLICT');
      // Validate every attachment before any source mutation. Text-only fallback
      // would silently discard a document, sticker, or an oversized image.
      const declared=message.attachments.map(a=>({path:'',name:a.filename,size:a.size,type:a.content_type??'',sha256:''}));
      validateNote(message.content,declared);
      const images:NoteImage[]=[];
      for(const file of message.attachments){images.push(await sourceImage(snapshot,file));await commit();}
      validateNote(message.content,images);
      const id=crypto.randomUUID(), group=channel.id===discord.channelId?undefined:{id:channel.id,name:channel.name};
      if(group&&!snapshot.state.groups.some(g=>g.id===group.id))snapshot.state.groups.push(group);
      const note:WorkNote={id,kind:'note',noteVersion:1,title:noteTitle(message.content,images),body:message.content,images,createdAt:message.timestamp,importedAt:new Date().toISOString(),date:new Date(message.timestamp).toLocaleDateString('en-CA',{timeZone:'Asia/Seoul'}),...(group?{group}:{})};
      snapshot.state.links[id]={channel:channel.id,source:{message,fingerprint:candidate.fingerprint,removed:false},pending:true,error:''};
      await commit([{key:id,value:note,revision:0}]);
      await flushOne(snapshot,commit,id);
      return {id,pending:snapshot.state.links[id].pending,error:snapshot.state.links[id].error};
    });
  }
  async function purgeAssets(paths:string[]){
    return store.locked(async(snapshot,commit)=>{
      const used=new Set(snapshot.records.flatMap(r=>r.value?.images?.map(i=>i.path)??[]));
      const unused=paths.filter(path=>snapshot.state.assets[path]&&!used.has(path));
      let freed=0;
      // Small batches keep retries bounded. Failed batches retain asset metadata.
      for(let start=0;start<unused.length;start+=50){
        const batch=unused.slice(start,start+50);
        const {error}=await storage.remove(batch);
        if(error)return {freed,pending:unused.slice(start).length};
        for(const path of batch){freed+=snapshot.state.assets[path].size;delete snapshot.state.assets[path];}
        await commit();
      }
      return {freed,pending:0};
    });
  }
  async function upload(bytes:Uint8Array,name:string){setup();return store.locked(async(snapshot,commit)=>{await collectUnused(snapshot,commit);const image=await addImage(snapshot,bytes,name);await commit();return image;});}
  async function retry(id:string){setup();return store.locked(async(snapshot,commit)=>{if(!snapshot.state.links[id])throw new HttpError(404,'NOTE_MISSING');await flushOne(snapshot,commit,id);return {pending:snapshot.state.links[id].pending,error:snapshot.state.links[id].error};});}
  async function refreshGroups(){setup();const groups=await discord.channels();await store.locked(async(s,commit)=>{s.state.groups=groups;await commit();});return groups;}
  return {list,save,importSource,upload,retry,refreshGroups,store,discord,graph,purgeAssets};
}
export type WorkNotesService=ReturnType<typeof createWorkNotes>;
