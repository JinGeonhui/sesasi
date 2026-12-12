import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { selectArchive, archiveCount } from '../supabase/functions/_shared/data-archive.ts';
import { compareWorkNotes } from '../supabase/functions/_shared/note-graph.ts';
import { buildArchive, verifyArchive, attachmentPath } from '../app/planner/archive-file.ts';
import { unzipFiles, zipFiles } from '../app/planner/archive-zip.ts';
import { hashBytes } from '../supabase/functions/_shared/work-note-model.ts';
const note=(id,extra={})=>({id,kind:'note',noteVersion:1,title:id,body:id,date:'2026-12-12',...extra});
const row=value=>({collection:'entries',key:value.id,revision:1,value});
const empty={links:{},groups:[],assets:{}};
const selection={scopes:['notes'],from:'',to:'',thread:'',includeRelated:false};
test('chronology uses full timestamp, never text length or edit time; legacy ties stay stable',()=>{
 const a=note('a',{createdAt:'2026-12-12T00:00:00Z',body:'short',updatedAt:'2026-12-12T12:00:00Z'}),b=note('b',{createdAt:'2026-12-12T09:00:00Z',body:'long'.repeat(100)});
 assert.deepEqual([a,note('z'),b,note('c')].sort(compareWorkNotes).map(n=>n.id),['b','a','c','z']);
});
test('selection preserves connected boundaries, expands on request and includes overlapping calendar events',()=>{
 const a=note('a'),b=note('b',{date:'2026-12-01'}),c=note('c');
 const snapshot={records:[a,b,c].map(row),workState:{...empty,graph:{revision:2,threads:[{id:'t',name:'스레드',members:['a','b'],positions:{a:{x:10,y:20}}}],edges:[{id:'e',from:'a',to:'b',kind:'reply'}]}},workFingerprint:'x'};
 const data=selectArchive(snapshot,{...selection,from:'2026-12-12',thread:'t'});
 assert.equal(archiveCount(data),1);assert.equal(data.boundary.length,1);
 assert.equal(archiveCount(selectArchive(snapshot,{...selection,from:'2026-12-12',thread:'t',includeRelated:true})),2);
 assert.throws(()=>selectArchive(snapshot,{...selection,from:'2026-02-30'}));
});
test('ZIP opens in Python, preserves Unicode and all original bytes, and rejects missing/corrupt attachments',async()=>{
 const bytes=new Uint8Array([137,80,78,71,13,10,26,10,0,255,99]),sha=await hashBytes(bytes),asset={path:'owner/file.png',name:'원본.png',type:'image/png',size:bytes.length,sha256:sha};
 const entry=note('a',{body:'  <script>alert(1)</script>\n\n원문 (1, 2) >> 8,000원  ',images:[asset]});
 const data=selectArchive({records:[row(entry)],workState:empty,workFingerprint:''},selection),hash=await hashBytes(JSON.stringify(data));
 const archive=await buildArchive({data,hash,count:1,bytes:bytes.length,expiresAt:''},async()=>bytes,async()=>{throw Error('unexpected');});
 const checked=await verifyArchive(archive);assert.deepEqual(checked.data.records[0].value,entry);
 const files=unzipFiles(archive);assert.deepEqual(files.get(attachmentPath(sha,'image/png')),bytes);
 assert.match(new TextDecoder().decode(files.get('index.html')),/&lt;script&gt;/);
 await writeFile('/private/tmp/sesasi-archive-test.zip',archive);
 execFileSync('python3',['-c',"import zipfile; z=zipfile.ZipFile('/private/tmp/sesasi-archive-test.zip'); assert z.testzip() is None; assert 'index.html' in z.namelist()"]);
 files.delete(attachmentPath(sha,'image/png'));await assert.rejects(verifyArchive(zipFiles(files)));
 const corrupt=archive.slice();corrupt[70]^=1;await assert.rejects(verifyArchive(corrupt));
 await assert.rejects(buildArchive({data,hash,count:1,bytes:bytes.length,expiresAt:''},async()=>new Uint8Array([1]),async()=>bytes));
});
