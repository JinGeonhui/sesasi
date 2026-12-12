import { HttpError } from './http.ts';
import { initialGraph, type NoteGraph } from './note-graph.ts';
import { hashBytes, type NoteImage, type WorkNote } from './work-note-model.ts';
import type { NoteState, NoteDatabase } from './work-note-store.ts';

export type ArchiveScope = 'notes'|'calendar'|'memos'|'stories'|'other';
export type ArchiveSelection = { scopes: ArchiveScope[]; from: string; to: string; thread: string; includeRelated: boolean };
export type ArchiveRow = { collection: string; key: string; revision: number; value: unknown };
export type ArchiveStory = { id: string; title: string; date: string; body: string; images: string[]; parentId: string|null; [key: string]: unknown };
export type ArchiveSnapshot = { records: ArchiveRow[]; workState: NoteState; workFingerprint: string };
export type ArchiveData = {
  format: 'sesasi-archive'; version: 1; id: string; createdAt: string; selection: ArchiveSelection;
  records: ArchiveRow[]; graph: NoteGraph; assets: NoteImage[]; boundary: { from: string; to: string; kind: string }[];
  noteSources: Record<string, { channel: string; message?: string; originalAt?: string }>;
};
export type ArchivePrepared = { data: ArchiveData; hash: string; count: number; bytes: number; expiresAt: string; pendingNotes: number };
export const objectValue = (value: unknown): Record<string, unknown> => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string,unknown> : {};
const validDay = (s: string) => s === '' || /^\d{4}-\d{2}-\d{2}$/.test(s) && Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0,10) === s;
export function selectArchive(snapshot: ArchiveSnapshot, selection: ArchiveSelection, id = crypto.randomUUID(), now = new Date().toISOString()): ArchiveData {
  if (!selection || !Array.isArray(selection.scopes) || !selection.scopes.length || selection.scopes.some(s=>!['notes','calendar','memos','stories','other'].includes(s)) || typeof selection.from !== 'string' || typeof selection.to !== 'string' || !validDay(selection.from) || !validDay(selection.to) || selection.from && selection.to && selection.from > selection.to || typeof selection.thread !== 'string' || typeof selection.includeRelated !== 'boolean') throw new HttpError(422,'ARCHIVE_SELECTION');
  const within = (start: string, end = start) => (!selection.from || end >= selection.from) && (!selection.to || start <= selection.to);
  const entries=snapshot.records.filter(r=>r.collection==='entries'&&r.value), notes=entries.filter(r=>objectValue(r.value).kind==='note').map(r=>r.value as WorkNote);
  const graph=snapshot.workState.graph??initialGraph(notes);
  if(selection.thread&&!graph.threads.some(t=>t.id===selection.thread))throw new HttpError(422,'ARCHIVE_SELECTION');
  const selected = new Set(entries.filter(r=>{
    const value=objectValue(r.value),kind=value.kind;
    if (kind==='note') return selection.scopes.includes('notes') && within(String(value.date)) && (!selection.thread || graph.threads.find(t=>t.id===selection.thread)!.members.includes(r.key));
    if (kind==='event') return selection.scopes.includes('calendar') && within(String(value.date),String(value.end || value.date));
    if (kind==='todo') return selection.scopes.includes('memos') && within(String(value.date));
    return selection.scopes.includes('other') && (!value.date || within(String(value.date)));
  }).map(r=>r.key));
  if(selection.includeRelated&&selection.scopes.includes('notes')) {
    let changed=true;
    while(changed){changed=false;for(const e of graph.edges)if(selected.has(e.from)!==selected.has(e.to)){selected.add(e.from);selected.add(e.to);changed=true;}}
  }
  const records=entries.filter(r=>selected.has(r.key));
  const stories=snapshot.records.find(r=>r.collection==='archive'&&r.key==='stories');
  const selectedStories=selection.scopes.includes('stories')&&Array.isArray(stories?.value)?(stories.value as ArchiveStory[]).filter(s=>within(s.date)):[];
  if(stories&&selectedStories.length)records.push({...stories,value:selectedStories});
  // Include interpretation metadata without deleting account preferences/categories.
  records.push(...snapshot.records.filter(r=>['categories','preferences'].includes(r.collection)&&r.value!==null));
  const selectedNotes=notes.filter(n=>selected.has(n.id)),noteIds=new Set(selectedNotes.map(n=>n.id));
  const boundary:{from:string;to:string;kind:string}[]=graph.edges.filter(e=>noteIds.has(e.from)!==noteIds.has(e.to)).map(({from,to,kind})=>({from,to,kind}));
  for(const story of selectedStories)if(story.parentId&&!selectedStories.some(s=>s.id===story.parentId))boundary.push({from:story.parentId,to:story.id,kind:'story'});
  const filteredGraph:NoteGraph={revision:graph.revision,threads:graph.threads.filter(t=>t.members.some(id=>noteIds.has(id))).map(t=>({...t,members:t.members.filter(id=>noteIds.has(id)),positions:Object.fromEntries(Object.entries(t.positions).filter(([id])=>noteIds.has(id)))})),edges:graph.edges.filter(e=>noteIds.has(e.from)||noteIds.has(e.to))};
  const assets=[...new Map(selectedNotes.flatMap(n=>n.images??[]).map(file=>[file.path,file])).values()];
  return {format:'sesasi-archive',version:1,id,createdAt:now,selection,records,graph:filteredGraph,assets,boundary,
    noteSources:Object.fromEntries(selectedNotes.flatMap(n=>{const link=snapshot.workState.links[n.id];return link?[[n.id,{channel:link.channel,message:link.message,originalAt:link.source?.message.timestamp}]]:[];}))};
}
export function archiveCount(data:ArchiveData){return data.records.reduce((sum,r)=>sum+(r.collection==='entries'?1:r.collection==='archive'&&Array.isArray(r.value)?r.value.length:0),0);}
export function createDataArchive(db:NoteDatabase,owner:string){
  async function rpc(name:string,args:Record<string,unknown>={}){
    const result=await db.rpc(`sesasi_archive_${name}`,{p_user:owner,...args});
    if(result.error){const code=['ARCHIVE_BUSY','ARCHIVE_CONFLICT','ARCHIVE_PENDING'].find(code=>result.error!.message.includes(code))??'ARCHIVE_STORAGE';throw new HttpError(code==='ARCHIVE_STORAGE'?503:409,code);}
    return result.data;
  }
  async function prepare(selection:ArchiveSelection):Promise<ArchivePrepared>{
    const snapshot=await rpc('snapshot',{p_scopes:selection?.scopes??[]}) as ArchiveSnapshot;
    const data=selectArchive(snapshot,selection);
    const count=archiveCount(data);
    if(!count)throw new HttpError(422,'ARCHIVE_EMPTY');
    const hash=await hashBytes(JSON.stringify(data));
    const entries=data.records.filter(r=>r.collection==='entries');
    const noteIds=entries.filter(r=>objectValue(r.value).kind==='note').map(r=>r.key);
    const pendingNotes=noteIds.filter(id=>snapshot.workState.links[id]?.pending).length;
    const receipt={rows:entries.map(r=>({key:r.key,revision:r.revision})),noteIds,
      stories:data.records.filter(r=>r.collection==='archive').map(r=>({key:r.key,revision:r.revision,ids:(r.value as ArchiveStory[]).map(s=>s.id)})),
      days:[...new Set(entries.filter(r=>objectValue(r.value).kind==='todo').map(r=>objectValue(r.value).date))],
      assets:data.assets.map(a=>a.path),workFingerprint:snapshot.workFingerprint};
    const expiresAt=await rpc('register',{p_id:data.id,p_hash:hash,p_receipt:receipt}) as string;
    return {data,hash,count,pendingNotes,bytes:data.assets.reduce((n,a)=>n+a.size,0)+new TextEncoder().encode(JSON.stringify(data)).length,expiresAt};
  }
  async function purge(id:string,hash:string){
    if(!/^[\da-f-]{36}$/i.test(id)||! /^[\da-f]{64}$/i.test(hash))throw new HttpError(422,'ARCHIVE_SELECTION');
    return await rpc('purge',{p_id:id,p_hash:hash}) as {paths:string[];already:boolean};
  }
  return {prepare,purge};
}
