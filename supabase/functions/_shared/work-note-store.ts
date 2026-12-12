import { HttpError } from './http.ts';
import type { NoteRecord, NoteImage, NoteGroup } from './work-note-model.ts';
import type { SourceMessage } from './work-note-discord.ts';
import type { NoteGraph } from './note-graph.ts';
export type NoteLink = { channel: string; message?: string; source?: { message:SourceMessage; fingerprint:string; removed:boolean }; pending:boolean; error:string; deliveredRevision?:number; attemptAt?:string; uncertain?:boolean; deleted?:boolean };
export type NoteState = { links: Record<string,NoteLink>; groups:NoteGroup[]; assets:Record<string,NoteImage & {createdAt:string}>; graph?: NoteGraph };
export type NoteSnapshot = { state:NoteState; records:NoteRecord[] };
export type NoteDatabase = { rpc(name:string,args:Record<string,unknown>):PromiseLike<{data:unknown;error:{message:string}|null}> };
export type NoteStorage = {
  upload(path:string,data:Uint8Array,options:{contentType:string;upsert:boolean}):PromiseLike<{error:unknown}>;
  download(path:string):PromiseLike<{data:Blob|null;error:unknown}>;
  remove(paths:string[]):PromiseLike<{error:unknown}>;
};
export function createNoteStore(db: NoteDatabase, owner:string) {
  async function rpc(name:string,args:Record<string,unknown>={}) {
    const {data,error}=await db.rpc(`sesasi_work_notes_${name}`,{p_user:owner,...args});
    if(error) throw new HttpError(409, error.message.includes('NOTE_BUSY')?'NOTE_BUSY':error.message.includes('NOTE_CONFLICT')?'NOTE_CONFLICT':'NOTE_STORAGE');
    return data;
  }
  const read=async()=>await rpc('read') as NoteSnapshot;
  async function locked<T>(run:(snapshot:NoteSnapshot,commit:(changes?:NoteRecord[])=>Promise<void>)=>Promise<T>):Promise<T> {
    const token=crypto.randomUUID();
    const snapshot=await rpc('lock',{p_token:token}) as NoteSnapshot;
    const commit=async(changes:NoteRecord[]=[])=>{
      await rpc('commit',{p_token:token,p_state:snapshot.state,p_changes:changes});
      for(const change of changes){
        const next={...change,revision:change.revision+1};
        const at=snapshot.records.findIndex(r=>r.key===change.key);
        if(at<0)snapshot.records.push(next);else snapshot.records[at]=next;
      }
    };
    try{return await run(snapshot,commit);}finally{await rpc('unlock',{p_token:token}).catch(()=>{});}
  }
  async function session(id:string,channel:string,state?:unknown){
    const {data,error}=await db.rpc('sesasi_work_note_session',{p_user:owner,p_id:id,p_channel:channel,p_state:state??null});
    if(error)throw new HttpError(error.message.includes('NOTE_CONFLICT')?409:503,error.message.includes('NOTE_CONFLICT')?'NOTE_CONFLICT':'NOTE_STORAGE');
    if(state&&data&&typeof state==='object')Object.assign(state,data);
    return data;
  }
  return {read,locked,session};
}
