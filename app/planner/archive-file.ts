import { memoCategory } from '../../supabase/functions/_shared/memo-category.ts';
import { zipFiles, unzipFiles } from './archive-zip.ts';
import { hashBytes } from '../../supabase/functions/_shared/work-note-model.ts';
import { archiveCount, objectValue, type ArchiveData, type ArchivePrepared, type ArchiveStory } from '../../supabase/functions/_shared/data-archive.ts';
const enc=new TextEncoder();
const json=(value:unknown)=>enc.encode(JSON.stringify(value,null,2));
const escape=(value:unknown)=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
export const attachmentPath=(hash:string,type:string)=>`attachments/${hash}.${type.split('/')[1].replace(/[^a-z0-9]/gi,'')}`;
export async function buildArchive(prepared:ArchivePrepared,download:(path:string)=>Promise<Uint8Array>,local:(path:string)=>Promise<Uint8Array>,progress:(message:string)=>void=()=>{}){
 const {data}=prepared,files=new Map<string,Uint8Array>(),storyImages=new Map<string,string[]>();
 if(await hashBytes(JSON.stringify(data))!==prepared.hash)throw Error('내보내기 정보가 바뀌었어요. 다시 준비해 주세요.');
 let total=0;
 for(const [i,asset] of data.assets.entries()){
  progress(`첨부 파일 ${i+1}/${data.assets.length} 확인 중…`);
  const bytes=await download(asset.path);
  if(bytes.length!==asset.size||await hashBytes(bytes)!==asset.sha256)throw Error(`${asset.name} 원본 확인에 실패했어요. 서버 자료는 유지합니다.`);
  files.set(attachmentPath(asset.sha256,asset.type),bytes);total+=bytes.length;
  if(total>384*1024*1024)throw Error('한 번에 내보낼 용량이 커요. 기간이나 스레드를 나눠 주세요. 서버 자료는 유지합니다.');
 }
 const stories=data.records.filter(r=>r.collection==='archive').flatMap(r=>r.value as ArchiveStory[]);
 for(const story of stories){const paths:string[]=[];for(const [i,source] of story.images.entries()){
  let bytes:Uint8Array,type:string;
  if(source.startsWith('data:image/')){const match=/^data:(image\/(?:png|jpeg|webp));base64,([\s\S]+)$/.exec(source);if(!match)throw Error('이야기 이미지를 확인하지 못했어요.');type=match[1];bytes=Uint8Array.from(atob(match[2]),c=>c.charCodeAt(0));}
  else{if(!/^\/images\/[a-z]+\.jpg$/.test(source))throw Error('이야기 이미지 경로를 확인하지 못했어요.');type='image/jpeg';bytes=await local(source);}
  const path=attachmentPath(await hashBytes(bytes),type);files.set(path,bytes);paths.push(path);progress(`이야기 이미지 ${story.title} · ${i+1} 확인 중…`);
 }storyImages.set(story.id,paths);}
 files.set('data.json',json(data));
 const kindOrder:Record<string,number>={note:0,event:1,todo:2};
 const entries=data.records.filter(r=>r.collection==='entries').map(r=>objectValue(r.value)).sort((a,b)=>(kindOrder[String(a.kind)]??3)-(kindOrder[String(b.kind)]??3)||String(b.createdAt??b.date??'').localeCompare(String(a.createdAt??a.date??''))||String(a.id).localeCompare(String(b.id)));
 const graph=data.graph;
 const render=(entry:Record<string,unknown>,story=false)=>{
  const id=String(entry.id),kind=String(entry.kind??'story'),images=story?storyImages.get(id)??[]:Array.isArray(entry.images)?entry.images.map(i=>{const image=objectValue(i);return attachmentPath(String(image.sha256),String(image.type));}):[];
  const category=kind==='todo'?memoCategory({category:typeof entry.category==='string'?entry.category:undefined}):entry.category;
  const names=graph.threads.filter(t=>t.members.includes(id)).map(t=>t.name).join(' · ');
  const related=graph.edges.filter(e=>e.from===id||e.to===id).map(e=>{const other=e.from===id?e.to:e.from;const target=entries.find(n=>n.id===other);return `<li>${e.kind==='reply'?(e.from===id?'이어진 메모':'이전 메모'):'관련 메모'}: ${target?`<a href="#${escape(other)}">${escape(target.title)}</a>`:`범위 밖 메모 (${escape(other)})`}</li>`;}).join('');
  return `<article id="${escape(id)}"><p class="meta">${escape(kind==='note'?'작업 메모':kind==='todo'?'날짜별 메모':kind==='event'?'일정':'이야기')} · ${escape(entry.createdAt??entry.date)} ${entry.end?`~ ${escape(entry.end)}`:''} ${escape(entry.time??'')} ${escape(entry.endTime??'')} ${category?`· ${escape(category)}`:''} ${names?`· ${escape(names)}`:''}</p><h2>${escape(entry.title)}</h2>${kind==='todo'?`<p>${escape(entry.memoType??'기존 메모')} · ${entry.done?'완료':'미완료'}</p>`:''}<pre>${escape(entry.body??'')}</pre>${entry.summary?`<p>${escape(entry.summary)}</p>`:''}${Array.isArray(entry.facts)?entry.facts.map(f=>{const fact=objectValue(f);return `<p>${escape(fact.label)}: ${escape(fact.value)}</p>`;}).join(''):''}${images.map(p=>`<a href="${escape(p)}"><img src="${escape(p)}" alt="첨부 원본"></a>`).join('')}${related?`<ul>${related}</ul>`:''}${story&&entry.parentId?`<p>이전 이야기: <a href="#${escape(entry.parentId)}">${escape(stories.find(s=>s.id===entry.parentId)?.title??entry.parentId)}</a></p>`:''}</article>`;
 };
 const html=`<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"><title>세사시 보관 자료</title><style>body{max-width:1000px;margin:40px auto;padding:0 24px;background:#f7f4fa;color:#342a40;font:16px/1.8 system-ui}a{color:#785092}article{background:white;padding:28px;border:1px solid #e6dceb;border-radius:14px;margin:20px 0}pre{font:inherit;white-space:pre-wrap;overflow-wrap:anywhere}img{max-width:100%;max-height:600px;object-fit:contain}.meta{color:#85768e;font-size:13px}nav{display:flex;gap:12px;flex-wrap:wrap}</style></head><body><h1>세사시 보관 자료</h1><p>${escape(data.createdAt)} · ${archiveCount(data)}개 자료</p><p>압축을 푼 뒤 이 파일을 열면 인터넷 없이 볼 수 있어요. 원본 데이터는 <a href="data.json">data.json</a>에 있습니다.</p><nav>${[...entries,...stories].map(n=>`<a href="#${escape(n.id)}">${escape(n.title)}</a>`).join('')}</nav>${entries.map(n=>render(n)).join('')}${stories.map(n=>render(n,true)).join('')}${data.boundary.length?`<h2>범위 밖 연결</h2><p>${data.boundary.map(e=>`${escape(e.from)} → ${escape(e.to)}`).join('<br>')}</p>`:''}</body></html>`;
 files.set('index.html',enc.encode(html));
 const inventory=[];for(const [path,bytes] of files)inventory.push({path,size:bytes.length,sha256:await hashBytes(bytes)});
 files.set('manifest.json',json({format:'sesasi-archive-manifest',version:1,id:data.id,payloadHash:prepared.hash,files:inventory}));
 progress('ZIP 파일을 구성하는 중…');return zipFiles(files);
}
export async function verifyArchive(bytes:Uint8Array):Promise<{data:ArchiveData;hash:string}> {
 const files=unzipFiles(bytes),decode=(name:string)=>{const value=files.get(name);if(!value)throw Error(`${name} 파일이 빠졌어요.`);return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(value));};
 const manifest=decode('manifest.json'),data=decode('data.json') as ArchiveData;
 if(manifest.format!=='sesasi-archive-manifest'||manifest.version!==1||data.format!=='sesasi-archive'||data.version!==1||data.id!==manifest.id||!Array.isArray(manifest.files)||files.size!==manifest.files.length+1||!files.has('index.html'))throw Error('세사시 내보내기 파일을 확인해 주세요.');
 const seen=new Set<string>();
 for(const item of manifest.files){const file=files.get(item.path);if(seen.has(item.path)||!file||file.length!==item.size||await hashBytes(file)!==item.sha256)throw Error('빠지거나 변경된 파일이 있어요. 서버 자료는 유지합니다.');seen.add(item.path);}
 const hash=await hashBytes(JSON.stringify(data));if(hash!==manifest.payloadHash)throw Error('자료 내용이 변경됐어요. 서버 자료는 유지합니다.');
 for(const asset of data.assets){const file=files.get(attachmentPath(asset.sha256,asset.type));if(!file||file.length!==asset.size||await hashBytes(file)!==asset.sha256)throw Error(`${asset.name} 원본이 빠졌어요. 서버 자료는 유지합니다.`);}
 return {data,hash};
}
