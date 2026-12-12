import { createDataArchive } from '../supabase/functions/_shared/data-archive.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { createWorkNotes } from '../supabase/functions/_shared/work-note-service.ts';
import { createNoteStore } from '../supabase/functions/_shared/work-note-store.ts';
import { createWorkNoteCommands } from '../supabase/functions/_shared/work-note-command.ts';
import { signedNoteHandler as createWorkNoteSignatureHandler } from '../supabase/functions/_shared/work-note-signature.ts';
import { workNoteEnvironment } from '../supabase/functions/_shared/work-note-env.ts';
import { sourceFingerprint } from '../supabase/functions/_shared/work-note-discord.ts';

const owner = '11111111-0000-0000-0000-000000000001';
const other = '11111111-0000-0000-0000-000000000002';
const channel = '1336524631124869182', forbidden = '1336524713593278566';
const author = '223456789012345678', bot = '323456789012345678', guild = '423456789012345678', thread = '523456789012345678';
const png = new Uint8Array([137,80,78,71,13,10,26,10,10,20]);
const source = (id = '623456789012345678', overrides = {}) => ({ id, channel_id:channel, content:'  아이디어\n\n```js\nx >> (1, 2)\n```\nhttps://example.com/?a=1&b=2  ', timestamp:'2025-01-01T01:00:00Z', author:{id:author}, attachments:[], ...overrides });
const settings = { DISCORD_OWNER_USER_ID:owner, DISCORD_NOTES_CHANNEL_ID:channel, DISCORD_GUILD_ID:guild, DISCORD_AUTHOR_ID:author, DISCORD_BOT_TOKEN:'NEW_BOT_ONLY', DISCORD_APPLICATION_ID:bot };
async function harness(t) {
  const db = new PGlite(); t.after(() => db.close());
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    grant usage on schema auth to authenticated;
    create schema storage; create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
    create table storage.objects(bucket_id text,name text); alter table storage.objects enable row level security;
    grant usage on schema storage to authenticated; grant select on storage.objects to authenticated;
    create function storage.foldername(text) returns text[] language sql as $$ select string_to_array($1,'/') $$;`);
  for (const name of ['20261118000100_discord_state.sql','20261119000100_account_records.sql','20261119000200_discord_records_access.sql','20261120000100_discord_import.sql','20261122000100_discord_actions.sql','20261207000100_work_notes.sql','20261212000100_notes_archive.sql']) await db.exec(await readFile(new URL(`../supabase/migrations/${name}`,import.meta.url),'utf8'));
  await db.query('insert into auth.users(id) values ($1),($2)',[owner,other]);
  await db.exec('set role service_role');
  const adapter = { rpc: async (name,args) => {
    const entries=Object.entries(args);
    try { const result=await db.query(`select public.${name}(${entries.map(([k],i)=>`${k}=>$${i+1}`).join(',')}) as data`,entries.map(([,v])=>v && typeof v==='object'?JSON.stringify(v):v)); return {data:result.rows[0].data,error:null}; }
    catch(error) { return {data:null,error:{message:error.message}}; }
  }};
  const files = new Map(), messages = new Map(), calls=[];
  const faults = { upload:false, post:0, delete:0, patch:0, afterPost:null, denied:false };
  const storage = {
    upload: async(path,bytes)=> { if(faults.upload)return {error:true}; files.set(path,bytes);return {error:null}; },
    download: async path=>({data:files.has(path)?new Blob([files.get(path)]):null,error:null}),
    remove: async paths=>{paths.forEach(p=>files.delete(p));return {error:null};},
  };
  let serial=723456789012345678n;
  const fetcher=async(raw,init={})=>{
    const url=new URL(raw),method=init.method??'GET'; calls.push({url:url.toString(),method});
    if(url.hostname==='cdn.discordapp.com')return new Response(png);
    assert.equal(new Headers(init.headers).get('Authorization'),'Bot NEW_BOT_ONLY');
    const p=url.pathname.replace('/api/v10/','');
    if(p===`guilds/${guild}/threads/active`)return Response.json({threads:[{id:thread,parent_id:channel,type:11,name:'앱 자료'}]});
    if(p.includes('threads/archived/'))return Response.json({threads:[],has_more:false});
    const parts=p.split('/');
    assert.equal(parts[0],'channels');
    const ch=parts[1],id=parts[3];
    if(parts.length===2){
      if(faults.denied)return Response.json({code:50001},{status:403});
      return Response.json({id:ch,guild_id:guild,name:ch===thread?'앱 자료':'임시노트',type:ch===thread?11:0,...(ch===thread?{parent_id:channel}:{})});
    }
    assert.notEqual(ch,forbidden,'Must never read or mutate the forbidden channel messages');
    if(method==='GET'&&!id){const before=url.searchParams.get('before');return Response.json([...messages.values()].filter(m=>m.channel_id===ch&&(!before||BigInt(m.id)<BigInt(before))).sort((a,b)=>BigInt(a.id)>BigInt(b.id)?-1:1).slice(0,100));}
    if(method==='GET')return messages.has(id)?Response.json(messages.get(id)):Response.json({code:10008},{status:404});
    if(method==='DELETE'){
      if(faults.delete)return Response.json({code:50013},{status:faults.delete});
      if(!messages.has(id))return Response.json({code:10008},{status:404});
      messages.delete(id);return new Response(null,{status:204});
    }
    if(method==='POST'||method==='PATCH'){
      if(method==='POST'&&faults.post>=400)return Response.json({},{status:faults.post});
      if(method==='PATCH'&&faults.patch)return Response.json({},{status:faults.patch});
      if(method==='PATCH'&&!messages.has(id))return Response.json({code:10008},{status:404});
      const payload=JSON.parse(init.body.get('payload_json'));
      assert.deepEqual(payload.allowed_mentions,{parse:[]});
      const attachments=[];
      for(const [index,a] of payload.attachments.entries()){
        const file=init.body.get(`files[${index}]`); assert.ok(file); const bytes=new Uint8Array(await file.arrayBuffer());
        assert.deepEqual(bytes,png,'Original image bytes must survive the round trip');
        attachments.push({id:String(index),filename:a.filename,size:file.size,content_type:file.type,url:`https://cdn.discordapp.com/attachments/${ch}/x/${a.filename}`});
      }
      const posted=source(id??String(serial++),{channel_id:ch,author:{id:bot,bot:true},content:payload.content,attachments,nonce:payload.nonce,timestamp:new Date().toISOString()});
      messages.set(posted.id,posted);
      faults.afterPost?.();
      if(faults.post===-1&&method==='POST')throw new TypeError('Response lost');
      return Response.json(posted);
    }
    throw Error(`Unexpected mock request: ${method} ${p}`);
  };
  const notes=createWorkNotes(k=>settings[k],adapter,storage,fetcher);
  const candidate=async message=>{messages.set(message.id,structuredClone(message));return {message:structuredClone(message),fingerprint:await sourceFingerprint(message)};};
  return {db,adapter,notes,files,messages,calls,faults,candidate};
}

test('SQL: isolation, lease fencing, session CAS, image RLS and old-browser protection',async t=>{
  const h=await harness(t), {db,notes}=h;
  const token=crypto.randomUUID(),stale=crypto.randomUUID(),id=crypto.randomUUID();
  await db.query('select public.sesasi_work_notes_lock($1,$2)',[owner,token]);
  await assert.rejects(db.query('select public.sesasi_work_notes_lock($1,$2)',[owner,stale]),/NOTE_BUSY/);
  await assert.rejects(db.query('select public.sesasi_work_notes_commit($1,$2,$3,$4)',[owner,stale,'{}','[]']),/NOTE_BUSY/);
  await db.query('select public.sesasi_work_notes_unlock($1,$2)',[owner,token]);
  const session={mode:'save'};await notes.store.session(id,channel,session);
  const old=structuredClone(session);await notes.store.session(id,channel,{...session,done:true});
  await assert.rejects(notes.store.session(id,channel,old),/NOTE_CONFLICT/);
  assert.equal(await notes.store.session(id,thread),null);
  assert.equal(await createNoteStore(h.adapter,other).session(id,channel),null);
  const result=await notes.importSource(await h.candidate(source()));
  assert.equal((await createNoteStore(h.adapter,other).read()).records.length,0);
  await db.exec(`reset role; insert into storage.objects values('work-note-images','${owner}/a.png'),('work-note-images','${other}/a.png'); set role authenticated; select set_config('request.jwt.claim.sub','${owner}',false);`);
  assert.equal((await db.query('select * from storage.objects')).rows.length,1);
  await assert.rejects(notes.store.read(),/NOTE_STORAGE/);
  await assert.rejects(db.query('select public.sesasi_record_save($1,$2,$3,$4)',['entries',result.id,'null',1]),/RECORD_CONFLICT/);
  assert.equal((await db.query('select public.sesasi_records_list($1) as data',['entries'])).rows[0].data.length,1);
  // Daily memos remain writable through their original path.
  await db.query('select public.sesasi_record_save($1,$2,$3,$4)',['entries','daily',JSON.stringify({kind:'todo',id:'daily',title:'계획'}),0]);
  await db.exec('reset role;set role service_role');
  await assert.rejects(notes.store.locked(async(s,commit)=>commit([{key:'daily',revision:1,value:null}])) ,/NOTE_CONFLICT/);
});

test('original text and images preserved; web edit/delete reach the same bot message; stale edits rejected',async t=>{
  const h=await harness(t);
  const m=source(undefined,{attachments:[{id:'1',filename:'SPOILER_자료.png',size:png.length,content_type:'image/png',url:'https://cdn.discordapp.com/attachments/1/2/image.png'}]});
  const selected=await h.candidate(m),result=await h.notes.importSource(selected);
  assert.equal(result.pending,false);assert.equal(h.messages.has(m.id),false);assert.equal(h.messages.size,1);
  const data=await h.notes.list(),record=data.records[0];
  assert.equal(record.value.body,m.content);assert.equal(record.value.images.length,1);assert.equal(h.files.size,1);
  assert.equal((await h.notes.importSource(selected)).id,result.id);assert.equal(h.messages.size,1);
  await h.notes.save({id:result.id,revision:1,body:'변경\n@everyone',images:record.value.images});
  assert.equal([...h.messages.values()][0].content,'변경\n@everyone');
  await assert.rejects(h.notes.save({id:result.id,revision:1,body:'stale',images:[]}),/NOTE_CONFLICT/);
  await h.notes.save({id:result.id,revision:2,images:[],body:''},true);
  assert.equal(h.messages.size,0);assert.equal((await h.notes.list()).records[0].value,null);
  await h.notes.importSource(selected);assert.equal(h.messages.size,0);
});

test('failed image storage, unsupported files and changed selections never delete originals',async t=>{
  const h=await harness(t);
  const m=source(undefined,{attachments:[{id:'1',filename:'x.png',size:png.length,content_type:'image/png',url:'https://cdn.discordapp.com/attachments/1/2/x.png'}]});
  h.faults.upload=true;
  await assert.rejects(h.notes.importSource(await h.candidate(m)),/NOTE_STORAGE/);
  h.faults.upload=false;
  const c=await h.candidate(source());h.messages.get(c.message.id).content='수정된 원문';
  await assert.rejects(h.notes.importSource(c),/NOTE_CONFLICT/);
  await assert.rejects(h.notes.importSource(await h.candidate(source(undefined,{attachments:[{id:'1',filename:'x.pdf',size:5,content_type:'application/pdf',url:'https://cdn.discordapp.com/attachments/1/2/x.pdf'}]}))),/NOTE_IMAGE_TYPE/);
  assert.equal(h.calls.filter(c=>c.method==='DELETE'||c.method==='POST').length,0);
  assert.equal((await h.notes.list()).records.length,0);
});

test('lost POST responses recover without duplicate posts; definite rejections can retry; source races stay safe',async t=>{
  const h=await harness(t);h.faults.post=-1;
  const c=await h.candidate(source()),r=await h.notes.importSource(c);
  assert.equal(r.error,'NOTE_UNCERTAIN');assert.equal(h.messages.size,2);
  assert.equal((await h.notes.retry(r.id)).pending,false);assert.equal(h.messages.size,1);
  assert.equal(h.calls.filter(c=>c.method==='POST').length,1);
  h.faults.post=403;
  const second=await h.candidate(source('623456789012345679'));
  const rejected=await h.notes.importSource(second);assert.equal(rejected.error,'NOTE_DISCORD');
  h.faults.post=0;assert.equal((await h.notes.retry(rejected.id)).pending,false);
  const third=await h.candidate(source('623456789012345680'));
  h.faults.afterPost=()=>{h.messages.get(third.message.id).content='저장 도중 원문 변경';};
  const changed=await h.notes.importSource(third);
  assert.equal(changed.error,'NOTE_SOURCE_CHANGED');assert.equal(h.messages.has(third.message.id),true);
});

test('channel permissions failure is retryable; deletion stays in outbox until confirmed',async t=>{
  const h=await harness(t),r=await h.notes.importSource(await h.candidate(source()));
  h.faults.delete=403;
  await h.notes.save({id:r.id,revision:1,images:[],body:''},true);
  const pending=(await h.notes.list()).status[0];assert.equal(pending.pending,true);assert.equal(pending.deleted,true);
  h.faults.delete=0;assert.equal((await h.notes.retry(r.id)).pending,false);
  await assert.rejects(h.notes.discord.scope(forbidden),/NOTE_SCOPE/);
  assert.equal(h.calls.some(c=>c.url.includes(`${forbidden}/messages`)),false);
});

test('commands paginate old messages, confirm before replacing, isolate authors/channels and reject session replays',async t=>{
  const h=await harness(t);let serial=900000000000000000n;
  for(let i=0;i<125;i++)await h.candidate(source(String(serial++),{content:`자료 ${i}`}));
  const replies=[],background=[];
  const handler=createWorkNoteCommands({env:k=>settings[k],notes:h.notes,waitUntil:p=>background.push(p),sleep:async()=>{},fetcher:async(_url,init)=>{if(init.method==='PATCH')replies.push(JSON.parse(init.body));return new Response(null,{status:204});}});
  const base={id:'823456789012345678',token:'INTERACTION_TOKEN',guild_id:guild,channel_id:channel,member:{user:{id:author}}};
  const invoke=async(data,type=3,overrides={})=>{const response=await handler({...base,type,data,...overrides});await Promise.all(background.splice(0));return response.json();};
  assert.equal((await invoke({name:'save'},2)).type,5);
  assert.equal((await h.notes.list()).records.length,0);
  let page=replies.at(-1);assert.equal(page.components[0].components[0].options.length,20);
  // Reach messages older than Discord's first 100 results, with no date cutoff.
  for(let p=0;p<5;p++){const next=page.components.at(-1).components.find(b=>b.label==='다음');await invoke({custom_id:next.custom_id});page=replies.at(-1);}
  const select=page.components[0].components[0];await invoke({custom_id:select.custom_id,values:['0']});
  assert.equal((await h.notes.list()).records.length,0);
  const apply=replies.at(-1).components[0].components[0].custom_id;
  await invoke({custom_id:apply});assert.equal((await h.notes.list()).records.length,1);
  await invoke({custom_id:apply});assert.equal((await h.notes.list()).records.length,1);
  await invoke({name:'save'},2,{channel_id:forbidden});assert.match(replies.at(-1).content,/지정한 임시노트/);
  const rejected=await invoke({name:'save'},2,{member:{user:{id:bot}}});assert.equal(rejected.type,4);
});

test('new app credentials never fall back to the daily bot; signatures bind the correct application',async()=>{
  const mapped=workNoteEnvironment(k=>({DISCORD_BOT_TOKEN:'OLD',DISCORD_APPLICATION_PUBLIC_KEY:'OLD_KEY'})[k]);
  assert.equal(mapped('DISCORD_BOT_TOKEN'),undefined);assert.equal(mapped('DISCORD_APPLICATION_PUBLIC_KEY'),undefined);
  const keys=await crypto.subtle.generateKey({name:'Ed25519'},true,['sign','verify']);
  const pub=Buffer.from(await crypto.subtle.exportKey('raw',keys.publicKey)).toString('hex');
  let called=0;const handler=createWorkNoteSignatureHandler(k=>({DISCORD_APPLICATION_ID:bot,DISCORD_APPLICATION_PUBLIC_KEY:pub})[k],async()=>{called++;return Response.json({type:4});});
  async function request(value,tamper=false){const body=JSON.stringify(value),timestamp=String(Math.floor(Date.now()/1000));const sig=Buffer.from(await crypto.subtle.sign('Ed25519',keys.privateKey,new TextEncoder().encode(timestamp+body))).toString('hex');return handler(new Request('https://example.com',{method:'POST',headers:{'Content-Type':'application/json','x-signature-timestamp':timestamp,'x-signature-ed25519':tamper?'0'.repeat(128):sig},body}));}
  assert.equal((await request({application_id:bot,type:1})).status,200);
  assert.equal((await request({application_id:author,type:2})).status,403);
  assert.equal((await request({application_id:bot,type:2},true)).status,401);
  assert.equal(called,0);
});

test('new web notes preserve exact creation time; independent threads and reply links never move Discord posts',async t=>{
 const h=await harness(t),first=crypto.randomUUID(),second=crypto.randomUUID();
 await h.notes.save({id:first,revision:0,body:'늦게 작성한 긴 메모',images:[]});
 const created=(await h.notes.list()).records.find(r=>r.key===first).value.createdAt;
 assert.ok(Number.isFinite(Date.parse(created)));
 await h.notes.save({id:first,revision:1,body:'수정한 긴 메모',images:[]});
 assert.equal((await h.notes.list()).records.find(r=>r.key===first).value.createdAt,created);
 const before=h.calls.length;
 let graph=await h.notes.graph({type:'thread',id:'topic-one',name:'주말 개발'},0);
 graph=await h.notes.graph({type:'thread',id:'topic-two',name:'자료'},graph.revision);
 graph=await h.notes.graph({type:'membership',note:first,threads:['topic-one','topic-two']},graph.revision);
 assert.equal(h.calls.length,before);
 assert.equal(graph.threads.filter(t=>t.members.includes(first)).length,2);
 await assert.rejects(h.notes.graph({type:'delete-thread',id:'topic-one'},0),/NOTE_CONFLICT/);
 await h.notes.save({id:second,revision:0,body:'이어진 내용',images:[],threadIds:['topic-one'],replyTo:first,graphRevision:graph.revision});
 graph=(await h.notes.list()).graph;
 assert.deepEqual(graph.edges.map(e=>[e.from,e.to,e.kind]),[[first,second,'reply']]);
 await assert.rejects(h.notes.graph({type:'connect',from:second,to:first,kind:'reply'},graph.revision),/NOTE_GRAPH/);
 graph=await h.notes.graph({type:'position',thread:'topic-one',note:first,x:130,y:77},graph.revision);
 assert.deepEqual((await h.notes.list()).graph.threads[0].positions[first],{x:130,y:77});
 await h.notes.graph({type:'delete-thread',id:'topic-one'},graph.revision);
 assert.equal((await h.notes.list()).records.filter(r=>r.value).length,2);
 assert.equal((await h.notes.list()).graph.edges.length,1);
});

test('archive CAS prevents data loss; successful purge detaches Discord, clears source copies and preserves shared images',async t=>{
 const h=await harness(t),archive=createDataArchive(h.adapter,owner);
 const m=source(undefined,{attachments:[{id:'1',filename:'원본.png',size:png.length,content_type:'image/png',url:'https://cdn.discordapp.com/attachments/1/2/image.png'}]});
 const first=await h.notes.importSource(await h.candidate(m));
 const row=(await h.notes.list()).records.find(r=>r.key===first.id),image=row.value.images[0];
 const second=crypto.randomUUID();await h.notes.save({id:second,revision:0,body:'같은 이미지를 쓰는 메모',images:[image]});
 const select={scopes:['notes'],from:'2025-01-01',to:'2025-01-01',thread:'',includeRelated:false};
 const before=await archive.prepare(select);
 await h.notes.save({id:first.id,revision:1,body:'내보낸 후 수정',images:[image]});
 await assert.rejects(archive.purge(before.data.id,before.hash),/ARCHIVE_CONFLICT/);
 assert.equal((await h.notes.list()).records.filter(r=>r.value).length,2);
 const prepared=await archive.prepare(select),calls=h.calls.length;
 const purge=await archive.purge(prepared.data.id,prepared.hash);
 assert.equal(h.calls.length,calls,'Archiving never deletes Discord messages');
 assert.equal(h.messages.size,2);
 const state=await h.notes.store.read();
 assert.equal(state.records.find(r=>r.key===first.id).value,null);
 assert.equal(state.state.links[first.id].source,undefined);
 assert.equal(state.state.links[first.id].archived,true);
 assert.deepEqual(await h.notes.purgeAssets(purge.paths),{freed:0,pending:0});
 assert.equal(h.files.size,1,'Another note still owns the image');
 assert.equal((await archive.purge(prepared.data.id,prepared.hash)).already,true);
 await assert.rejects(h.notes.save({id:first.id,revision:2,body:'stale',images:[]}),/NOTE_CONFLICT/);
 const all=await archive.prepare({...select,from:'',to:''});
 const final=await archive.purge(all.data.id,all.hash);
 assert.deepEqual(await h.notes.purgeAssets(final.paths),{freed:png.length,pending:0});
 assert.equal(h.files.size,0);
});

test('archive retains settings, reparents remaining stories, fences other users and all selected revisions atomically',async t=>{
 const h=await harness(t),archive=createDataArchive(h.adapter,owner);
 await h.db.exec('reset role');
 const put=async(collection,key,value)=>h.db.query('insert into public.sesasi_records(user_id,collection,key,value) values($1,$2,$3,$4)',[owner,collection,key,JSON.stringify(value)]);
 await put('entries','calendar',{id:'calendar',kind:'event',title:'기간 일정',date:'2026-12-01',end:'2026-12-20',time:'',endTime:''});
 await put('entries','memo',{id:'memo',kind:'todo',title:'계획',date:'2026-12-10',memoType:'planned',done:false});
 await put('preferences','sesasi.character.v1','{"character":"smokey","enabled":false}');
 await put('archive','stories',[{id:'parent',title:'부모',date:'2026-12-10',body:'parent',images:[],parentId:null},{id:'child',title:'자식',date:'2026-12-20',body:'child',images:[],parentId:'parent'}]);
 await h.db.query('insert into private.sesasi_discord(user_id,state) values($1,$2)',[owner,JSON.stringify({desired:{'2026-12-10':['계획']},messages:{'2026-12-10':[{id:'discord',hash:'old'}]}})]);
 const selection={scopes:['calendar','memos','stories'],from:'2026-12-10',to:'2026-12-10',thread:'',includeRelated:false};
 const prepared=await archive.prepare(selection);assert.equal(prepared.count,3);
 await assert.rejects(createDataArchive(h.adapter,other).purge(prepared.data.id,prepared.hash),/ARCHIVE_CONFLICT/);
 await h.db.query("update public.sesasi_records set revision=revision+1 where key='memo'");
 await assert.rejects(archive.purge(prepared.data.id,prepared.hash),/ARCHIVE_CONFLICT/);
 assert.ok((await h.db.query("select value from public.sesasi_records where key='calendar'")).rows[0].value);
 const latest=await archive.prepare(selection);await archive.purge(latest.data.id,latest.hash);
 const stories=(await h.db.query("select value from public.sesasi_records where key='stories'")).rows[0].value;
 assert.equal(stories.length,1);assert.equal(stories[0].id,'child');assert.equal(stories[0].parentId,null);
 assert.ok((await h.db.query("select value from public.sesasi_records where collection='preferences'")).rows[0].value);
 const discord=(await h.db.query('select state from private.sesasi_discord')).rows[0].state;assert.deepEqual(discord.messages,{});assert.deepEqual(discord.desired,{});
 await h.db.exec('reset role; set role authenticated;');
 await assert.rejects(archive.prepare(selection),/ARCHIVE_STORAGE/);
});

test('pending Discord deliveries can be exported but cannot be purged; graph membership changes preserve saved positions',async t=>{
 const h=await harness(t),archive=createDataArchive(h.adapter,owner);h.faults.post=403;
 const a=crypto.randomUUID(),b=crypto.randomUUID();await h.notes.save({id:a,revision:0,body:'전송을 기다리는 메모',images:[]});
 const selection={scopes:['notes'],from:'',to:'',thread:'',includeRelated:false};
 const backup=await archive.prepare(selection);assert.equal(backup.pendingNotes,1);assert.equal(backup.count,1);
 await assert.rejects(archive.purge(backup.data.id,backup.hash),/ARCHIVE_PENDING/);
 h.faults.post=0;await h.notes.retry(a);
 let graph=await h.notes.graph({type:'thread',id:'stable',name:'위치 유지'},0);
 graph=await h.notes.graph({type:'membership',note:a,threads:['stable']},graph.revision);
 graph=await h.notes.graph({type:'position',thread:'stable',note:a,x:440,y:130},graph.revision);
 await h.notes.save({id:b,revision:0,body:'새 메모',images:[],threadIds:['stable'],graphRevision:graph.revision});
 graph=(await h.notes.list()).graph;
 assert.deepEqual(graph.threads[0].positions[a],{x:440,y:130});
 assert.ok(graph.threads[0].positions[b].y>=350);
});
