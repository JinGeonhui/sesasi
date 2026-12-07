import { HttpError, type Environment } from './http.ts';
import { noteError, type NoteRecord, type NoteGroup } from './work-note-model.ts';
import { isNoteSource, sourceFingerprint, type NoteCandidate, type SourceMessage } from './work-note-discord.ts';
import type { WorkNotesService } from './work-note-service.ts';

type Mode='save'|'edit'|'trash';
type Item={candidate?:NoteCandidate;record?:NoteRecord};
type Cursor={id:string;group?:NoteGroup;before?:string;done:boolean;buffer:SourceMessage[]};
type Session={id:string;mode:Mode;query:string;pages:Item[][];cursors:Cursor[];more:boolean;selected?:Item[];done?:boolean;result?:string;pending?:string[]};
type Component={type:number;custom_id?:string;value?:string;components?:Component[];component?:Component};
type Interaction={type:number;id:string;token:string;guild_id:string;channel_id:string;member?:{user?:{id:string}};data:{name?:string;custom_id?:string;values?:string[];options?:{name:string;type:number;value:unknown}[];components?:Component[]}};
const reply=(content:string)=>Response.json({type:4,data:{content,flags:64,allowed_mentions:{parse:[]}}});
const escape=(s:string)=>s.replace(/[\\`*_~|\[\]<>]/g,'\\$&');
const label=(item:Item)=>item.candidate?.message.content||item.record?.value?.body||item.candidate?.message.attachments[0]?.filename||item.record?.value?.images?.[0]?.name||'이미지 메모';
const cid=(action:string,s:Session,page=0)=>`wn:${action}:${s.id}:${page}`;
const button=(label:string,id:string,style=2)=>({type:2,label,custom_id:id,style});
function view(s:Session,page:number){
  const items=s.pages[page]??[];
  const nav=[...(page>0?[button('이전',cid('page',s,page-1))]:[]),...(page+1<s.pages.length||s.more?[button('다음',cid('page',s,page+1))]:[]),button('닫기',cid('cancel',s))];
  return {content:`${s.mode==='save'?'서사시에 연동할 자료':s.mode==='edit'?'수정할 작업 메모':'삭제할 작업 메모'}를 선택하세요. · ${page+1}쪽${s.query?` · 검색: ${escape(s.query)}`:''}\n${s.mode==='save'?'선택 후 확인하면 원문을 같은 내용의 서사시 메시지로 교체합니다.':''}${!items.length?`\n${s.more?'이 범위에 일치하는 글이 없습니다. 다음을 눌러 더 오래된 자료를 확인하세요.':'더 이상 표시할 자료가 없습니다.'}`:''}`,
    components:[...(items.length?[{type:1,components:[{type:3,custom_id:cid('pick',s,page),placeholder:'자료 선택',min_values:1,max_values:s.mode==='edit'?1:Math.min(5,items.length),options:items.map((item,i)=>{
      const date=item.candidate?.message.timestamp??item.record?.value?.date??'';
      const group=item.candidate?.group?.name??item.record?.value?.group?.name??'기본 목록';
      const count=item.candidate?.message.attachments.length??item.record?.value?.images?.length??0;
      return {label:label(item).replace(/\s+/g,' ').slice(0,100),value:String(i),description:`${group} · ${date.slice(0,10)}${count?` · 이미지 ${count}장`:''}`.slice(0,100)};
    })}]}]:[]),{type:1,components:nav}]};
}
async function advance(s:Session,notes:WorkNotesService){
  const snapshot=await notes.store.read();
  const linked=new Set(Object.values(snapshot.state.links).flatMap(l=>[l.message,l.source?.message.id].filter(Boolean)));
  const items:Item[]=[];let requests=0;
  const deadline=Date.now()+45000;
  while(items.length<20){
    const empty=s.cursors.filter(c=>!c.done&&!c.buffer.length);
    // Bound each network batch; older pages stay in the persistent cursor.
    for(const cursor of empty){
      if(requests++>=8||Date.now()>deadline)break;
      const page=await notes.discord.page(cursor.id,cursor.before);
      const oldest=page.at(-1)?.id;
      if(oldest&&oldest===cursor.before)throw new HttpError(502,'NOTE_DISCORD');
      cursor.before=oldest??cursor.before;cursor.done=page.length<100;
      cursor.buffer=page.filter(m=>isNoteSource(m,notes.discord.authorId)&&!linked.has(m.id)&&(!s.query||`${m.content}\n${m.attachments.map(a=>a.filename).join('\n')}`.toLocaleLowerCase().includes(s.query.toLocaleLowerCase())));
    }
    // An unscanned cursor may still contain newer matches. Keep buffered hits
    // until every cursor has a head or is exhausted, preserving global order.
    if(s.cursors.some(c=>!c.done&&!c.buffer.length)){
      if(requests>=8||Date.now()>deadline)break;
      continue;
    }
    const available=s.cursors.filter(c=>c.buffer.length).sort((a,b)=>BigInt(a.buffer[0].id)>BigInt(b.buffer[0].id)?-1:1);
    if(!available.length){if(s.cursors.every(c=>c.done))break;continue;}
    const cursor=available[0],message=cursor.buffer.shift()!;
    items.push({candidate:{message,group:cursor.group,fingerprint:await sourceFingerprint(message)}});
  }
  s.more=s.cursors.some(c=>!c.done||c.buffer.length>0);s.pages.push(items);
}
export function createWorkNoteCommands({env,notes,waitUntil,fetcher=fetch,sleep=(ms:number)=>new Promise<void>(r=>setTimeout(r,ms))}:{env:Environment;notes:WorkNotesService;waitUntil:(task:Promise<void>)=>void;fetcher?:typeof fetch;sleep?:(ms:number)=>Promise<void>}){
  return async(raw:unknown):Promise<Response|null>=>{
    const i=raw as Interaction;
    const isOpen=i.type===2&&['save','edit','trash'].includes(i.data?.name??'');
    const match=i.data?.custom_id?.match(/^wn:(page|pick|apply|cancel|modal|submit|retry):([a-f\d-]{36}):(\d{1,6})$/);
    if(!isOpen&&!match)return null;
    if(i.guild_id!==env('DISCORD_GUILD_ID')||i.member?.user?.id!==env('DISCORD_AUTHOR_ID'))return reply(noteError('NOTE_SCOPE'));
    if(!/^\d{17,20}$/.test(i.id)||!/^[-A-Za-z0-9._]{1,512}$/.test(i.token))return new Response(null,{status:400});
    const read=async()=>{
      const s=await notes.store.session(match![2],i.channel_id) as Session|null;
      if(!s)throw new HttpError(409,'NOTE_EXPIRED');return s;
    };
    // Opening a modal requires an immediate type-9 response; it cannot follow a
    // deferred response. The preceding selection stores the full edit snapshot.
    if(match?.[1]==='modal'&&i.type===3){
      try{
        const s=await read(),record=s.selected?.[0]?.record;
        if(s.mode!=='edit'||s.done||!record?.value)throw new HttpError(409,'NOTE_EXPIRED');
        return Response.json({type:9,data:{custom_id:cid('submit',s),title:'작업 메모 수정',components:[{type:18,label:'내용',description:'첨부 이미지는 유지됩니다. 이미지 변경은 웹에서 할 수 있어요.',component:{type:4,custom_id:'body',style:2,required:!(record.value.images?.length),max_length:2000,value:record.value.body}}]}});
      }catch(error){return reply(noteError(error));}
    }
    const run=async()=>{
      let result:{content:string;components:unknown[]};let dismiss=false;
      try{
        await notes.discord.scope(i.channel_id);
        if(isOpen){
          const options=i.data.options??[];
          if(options.some(o=>o.name!=='query'||o.type!==3||typeof o.value!=='string'||o.value.length>100)||options.length>1)throw new HttpError(422,'NOTE_CONTENT');
          const s:Session={id:crypto.randomUUID(),mode:i.data.name as Mode,query:String(options[0]?.value??''),pages:[],cursors:[],more:false};
          if(s.mode==='save'){
            const groups=await notes.refreshGroups();
            s.cursors=[{id:notes.discord.channelId,done:false,buffer:[]},...groups.map(group=>({id:group.id,group,done:false,buffer:[]}))];
            await advance(s,notes);
          }else{
            const snapshot=await notes.store.read();
            const records=snapshot.records.filter(r=>r.value&&snapshot.state.links[r.key]&&!snapshot.state.links[r.key].deleted&&(!s.query||`${r.value.title}\n${r.value.body}`.toLocaleLowerCase().includes(s.query.toLocaleLowerCase()))).sort((a,b)=>b.value!.date.localeCompare(a.value!.date));
            for(let n=0;n<records.length;n+=20)s.pages.push(records.slice(n,n+20).map(record=>({record})));
            if(!s.pages.length)s.pages.push([]);
          }
          await notes.store.session(s.id,i.channel_id,s);result=view(s,0);
        }else{
          const s=await read(),action=match![1],page=Number(match![3]);
          if(s.done){result={content:s.result??'이미 처리한 선택창입니다.',components:s.pending?.length?[{type:1,components:[button('전송 다시 확인',cid('retry',s))]}]:[]};if(action!=='retry')return await respond(result,false);}
          if(action==='cancel'){s.done=true;s.result='닫았습니다.';result={content:s.result,components:[]};dismiss=true;}
          else if(action==='page'){
            if(page===s.pages.length&&s.more&&s.mode==='save')await advance(s,notes);
            if(!s.pages[page])throw new HttpError(409,'NOTE_EXPIRED');result=view(s,page);
          }else if(action==='pick'){
            const values=i.data.values;
            if(!values?.length||values.length>(s.mode==='edit'?1:5)||new Set(values).size!==values.length||values.some(v=>!/^\d{1,2}$/.test(v)||!s.pages[page]?.[Number(v)]))throw new HttpError(409,'NOTE_EXPIRED');
            s.selected=values.map(v=>s.pages[page][Number(v)]);
            const preview=s.selected.map((item,n)=>`${n+1}. ${escape(label(item).slice(0,180))}`).join('\n');
            result={content:`${preview}\n\n${s.mode==='save'?'선택한 원문을 동일한 글·이미지의 서사시 메시지로 교체할까요? 작성자·작성 시각·메시지 링크가 바뀝니다.':s.mode==='trash'?'선택한 작업 메모를 서사시와 디스코드에서 삭제할까요?':'수정창을 열어 내용을 편집하세요.'}`,components:[{type:1,components:[button(s.mode==='save'?'원문을 교체하고 연동':s.mode==='trash'?'양쪽에서 삭제':'수정창 열기',cid(s.mode==='edit'?'modal':'apply',s),s.mode==='trash'?4:1),button('취소',cid('cancel',s))]}]};
          }else if(action==='retry'){
            const pending:string[]=[];
            for(const id of s.pending??[]){const r=await notes.retry(id);if(r.pending)pending.push(id);}
            s.pending=pending;s.result=pending.length?'일부 전송이 아직 대기 중입니다. 서사시 작업 메모에서 오류를 확인해 주세요.':'디스코드 반영을 완료했습니다.';
            result={content:s.result,components:pending.length?[{type:1,components:[button('전송 다시 확인',cid('retry',s))]}]:[]};dismiss=!pending.length;
          }else if((action==='apply'&&i.type===3)||(action==='submit'&&i.type===5)){
            if(!s.selected?.length||s.done)throw new HttpError(409,'NOTE_EXPIRED');
            if(action==='submit'&&s.mode!=='edit'||action==='apply'&&s.mode==='edit')throw new HttpError(409,'NOTE_EXPIRED');
            const fields:Component[]=[];const visit=(c:Component)=>{if(c.custom_id)fields.push(c);for(const child of c.components??[])visit(child);if(c.component)visit(c.component);};
            for(const c of i.data.components??[])visit(c);
            if(s.mode==='edit'&&(fields.length!==1||fields[0].custom_id!=='body'||typeof fields[0].value!=='string'))throw new HttpError(422,'NOTE_CONTENT');
            // Mark the session consumed before mutation; a replay cannot apply a
            // stale selection twice. Imported sources also have durable bindings.
            s.done=true;s.pending=[];await notes.store.session(s.id,i.channel_id,s);
            let success=0;const failures:string[]=[];
            for(const item of s.selected){
              try{
                if(s.mode==='save'){
                  const r=await notes.importSource(item.candidate!);success++;if(r.pending)s.pending.push(r.id);
                }else{
                  const row=item.record!,note=row.value!;
                  const r=await notes.save({id:row.key,revision:row.revision,body:s.mode==='edit'?fields[0].value!:note.body,images:note.images??[],groupId:note.group?.id},s.mode==='trash');
                  success++;if(r.pending)s.pending.push(row.key);
                }
              }catch(error){failures.push(noteError(error));}
            }
            s.result=`작업 메모 ${success}개를 ${s.mode==='save'?'저장':s.mode==='edit'?'수정':'삭제'}했습니다.${s.pending.length?'\n디스코드 반영이 대기 중입니다. 원문 교체가 끝나기 전에는 원문을 보존합니다.':''}${failures.length?'\n'+[...new Set(failures)].join('\n'):''}`;
            result={content:s.result,components:s.pending.length?[{type:1,components:[button('전송 다시 확인',cid('retry',s))]}]:[]};dismiss=!s.pending.length&&!failures.length;
          }else throw new HttpError(409,'NOTE_EXPIRED');
          await notes.store.session(s.id,i.channel_id,s);
        }
      }catch(error){result={content:noteError(error),components:[]};}
      await respond(result,dismiss);
    };
    const respond=async(result:{content:string;components:unknown[]},dismiss:boolean)=>{
      const url=`https://discord.com/api/v10/webhooks/${env('DISCORD_APPLICATION_ID')}/${i.token}/messages/@original`;
      const r=await fetcher(url,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({...result,allowed_mentions:{parse:[]}}),redirect:'error',signal:AbortSignal.timeout(10000)});
      if(r.ok&&dismiss){await sleep(5000);await fetcher(url,{method:'DELETE',redirect:'error',signal:AbortSignal.timeout(10000)});}
    };
    waitUntil(run().catch(()=>console.error('Work note command response failed.')));
    return Response.json(i.type===3?{type:6}:{type:5,data:{flags:64}});
  };
}
