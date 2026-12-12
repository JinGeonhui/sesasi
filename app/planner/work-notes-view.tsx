import { useEffect, useState } from 'react';
import Link from 'next/link';
import { loadWorkNotes, retryWorkNote, saveWorkNote, updateNoteGraph, type WorkNotesData } from './work-notes-client';
import WorkNoteEditor, { NoteImagePreview, workNoteBody } from './work-note-editor';
import { noteErrors, type WorkNote } from '../../supabase/functions/_shared/work-note-model';
import { compareWorkNotes, type GraphAction } from '../../supabase/functions/_shared/note-graph';
import NoteDialog from './note-dialog';
import NoteMasonry from './note-masonry';
import NoteBoard from './note-board';
import './work-notes.css';

function writtenAt(note: WorkNote) {
  return note.createdAt ? new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(note.createdAt)) : `${note.date} · 시간 미상`;
}
export default function WorkNotesView({ notes: supplied, edit }: { notes: WorkNote[]; edit: (note: WorkNote) => void }) {
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState('*');
  const [view, setView] = useState<'list' | 'board'>('list');
  const [data, setData] = useState<WorkNotesData | null>(null);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState('');
  const [busy, setBusy] = useState(false);
  const [threadEditor, setThreadEditor] = useState<{ id: string; name: string } | null>(null);
  const [threadRemoval, setThreadRemoval] = useState<{ id: string; name: string; count: number } | null>(null);
  const [notice, setNotice] = useState('');
  const [relations, setRelations] = useState<string | null>(null);
  const [target, setTarget] = useState('');
  const [edgeKind, setEdgeKind] = useState<'related'|'reply'>('related');
  const [reply, setReply] = useState<WorkNote | null>(null);
  const notes = (data ? data.records.flatMap(r => r.value ? [r.value] : []) : supplied).sort(compareWorkNotes);
  const graph = data?.graph;
  const thread = graph?.threads.find(t => t.id === group);
  const selected = notes.find(n => n.id === relations);
  async function reload() { setData(await loadWorkNotes()); }
  useEffect(() => {
    let alive = true;
    void loadWorkNotes().then(value => { if (alive) { setData(value); setError(''); } }).catch(err => { if (alive) setError(err.message); });
    return () => { alive = false; };
  }, [supplied]);
  useEffect(() => {
    const read = () => setGroup(new URLSearchParams(location.hash.slice(1)).get('thread') || '*');
    read(); window.addEventListener('hashchange', read); return () => window.removeEventListener('hashchange', read);
  }, []);
  function chooseThread(id: string) { location.hash = id === '*' ? '' : new URLSearchParams({ thread: id }).toString(); setGroup(id); }
  async function change(action: GraphAction) {
    if (!graph || busy) return false;
    setBusy(true); setError('');
    try { const updated = await updateNoteGraph(action, graph.revision); setData(current => current ? { ...current, graph: updated } : current); return true; }
    catch (err) { setError((err as Error).message); await reload().catch(() => {}); return false; }
    finally { setBusy(false); }
  }
  async function retry(id: string) {
    setBusy(true);
    try { await retryWorkNote(id); await reload(); setError(''); }
    catch (err) { setError((err as Error).message); } finally { setBusy(false); }
  }
  async function copy(note: WorkNote) {
    try { await navigator.clipboard.writeText(workNoteBody(note)); setCopied(note.id); }
    catch { setError('클립보드에 복사하지 못했어요. 내용을 열어 직접 복사해 주세요.'); }
  }
  const shown = notes.filter(n => (group === '*' || (group === 'unassigned' ? !graph?.threads.some(t => t.members.includes(n.id)) : thread?.members.includes(n.id))) && `${workNoteBody(n)}\n${n.images?.map(i => i.name).join('\n') ?? ''}`.toLocaleLowerCase().includes(query.toLocaleLowerCase()));
  const status = (id: string) => data?.status.find(s => s.id === id);
  const pendingView = (id: string, code: string) => <div className="wn-pending"><p>{noteErrors[code] ?? '디스코드 반영 대기 중입니다.'}</p><button disabled={busy} onClick={() => void retry(id)}>전송 다시 확인</button></div>;
  return <section className="wn-library" aria-label="작업 메모 자료실">
    <div className="wn-library-heading"><p className="wn-intro">생각을 모으고, 스레드로 묶고, 서로 연결해요.</p><span className="wn-count">{notes.length}개의 메모 · 최신 작성순</span></div>
    <div className="wn-filters"><input aria-label="작업 메모 검색" type="search" placeholder="내용·파일 이름 검색" value={query} onChange={e => setQuery(e.target.value)} /><select aria-label="스레드 필터" value={group} onChange={e => chooseThread(e.target.value)}><option value="*">모든 메모</option><option value="unassigned">스레드 없는 메모</option>{graph?.threads.map(t => <option key={t.id} value={t.id}>{t.name} ({t.members.length})</option>)}</select><button disabled={!graph || busy} onClick={() => setThreadEditor({ id: crypto.randomUUID(), name: '' })}>+ 스레드</button><Link className="wn-manage-link" href="/planner/settings/threads/">스레드 관리</Link></div>
    {thread && <div className="wn-thread-toolbar"><div><strong>{thread.name}</strong><button disabled={busy} onClick={() => setThreadEditor({ id: thread.id, name: thread.name })}>이름 변경</button><button className="wn-danger" disabled={busy} onClick={() => setThreadRemoval({ id: thread.id, name: thread.name, count: thread.members.length })}>스레드 삭제</button></div><div className="wn-view-switch" aria-label="보기 방식"><button aria-pressed={view === 'list'} onClick={() => setView('list')}>목록</button><button aria-pressed={view === 'board'} onClick={() => setView('board')}>연결 보드</button></div></div>}
    {notice && <p role="status">{notice}</p>}
    {error && <p className="db-error" role="alert">{error}</p>}
    {data && !data.configured && <p role="status">죠안 봇 연결을 준비 중입니다.</p>}
    {data?.status.filter(s => s.deleted && s.pending).map(s => <div key={s.id}>삭제 반영 대기{pendingView(s.id, s.error)}</div>)}
    {shown.length ? <>{view === 'board' && thread && graph ? <NoteBoard notes={shown} thread={thread} graph={graph} busy={busy} change={change} edit={note => { setRelations(note.id); setTarget(''); }}/>
      : <NoteMasonry>{shown.map(note => <li key={note.id} className="wn-card">
        <header><div className="wn-tags">{graph?.threads.filter(t => t.members.includes(note.id)).map(t => <button key={t.id} onClick={() => chooseThread(t.id)}>{t.name}</button>)}</div><time dateTime={note.createdAt || note.date} title={note.createdAt ? `최초 작성 · ${writtenAt(note)} (한국 시간)` : '기존 자료에 작성 시각이 남아 있지 않아요'}>{writtenAt(note)}</time></header>
        <button className="wn-body" onClick={() => edit(note)} aria-label={`${note.title} 열기`}><span>{workNoteBody(note) || '이미지 메모'}</span></button>
        {Boolean(note.images?.length) && <div className="wn-images">{note.images?.map((file,i) => <NoteImagePreview key={`${file.path}-${i}`} file={file} />)}</div>}
        <footer><button onClick={() => { setRelations(note.id); setTarget(''); }} disabled={!graph}>연결 {graph?.edges.filter(e => e.from === note.id || e.to === note.id).length || ''}</button><button onClick={() => void copy(note)} disabled={!workNoteBody(note)}>{copied === note.id ? '복사됨' : '복사'}</button><button onClick={() => edit(note)}>수정 · 삭제</button>{status(note.id)?.url && <a href={status(note.id)!.url!} target="_blank" rel="noreferrer">디스코드</a>}</footer>
        {status(note.id)?.pending && pendingView(note.id, status(note.id)!.error)}
      </li>)}</NoteMasonry>}</> : <p className="db-empty">{notes.length ? '이 조건에 맞는 메모가 없어요.' : '첫 작업 메모를 남기거나 디스코드에서 /save로 가져오세요.'}</p>}
    {threadEditor && <NoteDialog label="thread-dialog-title" busy={busy} onClose={() => setThreadEditor(null)}>
      <h2 id="thread-dialog-title">스레드 {graph?.threads.some(t => t.id === threadEditor.id) ? '이름 변경' : '만들기'}</h2>
      <form onSubmit={async e => { e.preventDefault(); if(await change({type:'thread',...threadEditor})) setThreadEditor(null); }}>
        <label>이름<input autoFocus value={threadEditor.name} maxLength={60} required onChange={e => setThreadEditor({...threadEditor,name:e.target.value})}/></label>
        <p>디스코드 방과 별개로, 메모를 주제별로 묶어요.</p>
        <footer><button type="button" disabled={busy} onClick={() => setThreadEditor(null)}>취소</button><button disabled={busy || !threadEditor.name.trim()}>저장</button></footer>
      </form>
    </NoteDialog>}
    {threadRemoval && <NoteDialog label="thread-remove-title" busy={busy} onClose={() => setThreadRemoval(null)}>
      <h2 id="thread-remove-title">스레드 삭제</h2>
      <p><strong>‘{threadRemoval.name}’</strong> 스레드를 삭제할까요?</p>
      <p>이 스레드의 묶음과 보드 배치만 삭제돼요. 포함된 메모 {threadRemoval.count}개와 메모 사이 연결, 다른 스레드는 그대로 남아요.</p>
      <footer><button autoFocus disabled={busy} onClick={() => setThreadRemoval(null)}>취소</button><button className="wn-danger" disabled={busy} onClick={async () => {
        if(await change({type:'delete-thread',id:threadRemoval.id})) {
          if(group === threadRemoval.id) chooseThread('*');
          setNotice(`‘${threadRemoval.name}’ 스레드를 삭제했어요. 메모와 연결은 그대로 남아 있어요.`);
          setThreadRemoval(null);
        }
      }}>{busy ? '삭제 중…' : '스레드 삭제 확인'}</button></footer>
    </NoteDialog>}
    {selected && graph && <NoteDialog label="note-connections-title" busy={busy} onClose={() => setRelations(null)} className="wn-connections"><header><h2 id="note-connections-title">메모 연결</h2><button onClick={() => setRelations(null)} aria-label="연결 창 닫기">×</button></header><p className="wn-connection-preview">{workNoteBody(selected) || '이미지 메모'}</p><div className="wn-connection-actions"><button onClick={() => { setRelations(null); edit(selected); }}>본문 · 이미지 열기</button><button onClick={() => { setReply(selected); setRelations(null); }}>이어쓰기</button></div>
      <fieldset disabled={busy}><legend>스레드</legend>{graph.threads.length ? graph.threads.map(t => <label key={t.id}><input type="checkbox" checked={t.members.includes(selected.id)} onChange={e => { const ids=graph.threads.filter(g=>g.members.includes(selected.id)).map(g=>g.id); void change({type:'membership',note:selected.id,threads:e.target.checked?[...ids,t.id]:ids.filter(id=>id!==t.id)}); }}/>{t.name}</label>) : <p>목록에서 스레드를 먼저 만들어 주세요.</p>}</fieldset>
      <ul className="wn-edge-list">{graph.edges.filter(e => e.from === selected.id || e.to === selected.id).map(edge => { const linked = notes.find(n => n.id === (edge.from === selected.id ? edge.to : edge.from)); return <li key={edge.id}><button onClick={() => { setRelations(linked?.id ?? null); setTarget(''); }}>{edge.kind === 'reply' ? (edge.from === selected.id ? '이어진 메모 → ' : '← 이전 메모 ') : '관련 메모 · '}{linked?.title ?? '메모 없음'}</button><button aria-label={`${linked?.title} 연결 해제`} disabled={busy} onClick={() => void change({type:'disconnect',id:edge.id})}>연결 해제</button></li>; })}</ul>
      <form className="wn-link-form" onSubmit={async e => { e.preventDefault(); await change({type:'connect',from:selected.id,to:target,kind:edgeKind}); setTarget(''); }}><label>연결할 메모<select value={target} required onChange={e => setTarget(e.target.value)}><option value="">메모 선택</option>{notes.filter(n => n.id !== selected.id).map(n => <option key={n.id} value={n.id}>{n.date} · {n.title}</option>)}</select></label><label>관계<select value={edgeKind} onChange={e => setEdgeKind(e.target.value as typeof edgeKind)}><option value="related">관련 메모</option><option value="reply">현재 메모에서 이어짐 →</option></select></label><button disabled={busy || !target}>연결 추가</button></form>
    </NoteDialog>}
    {reply && <WorkNoteEditor replyTo={reply.id} initialThreads={graph?.threads.filter(t=>t.members.includes(reply.id)).map(t=>t.id)} onClose={() => setReply(null)} onSave={async note => { await saveWorkNote(note,0); await reload(); window.dispatchEvent(new Event('sesasi-planner-change')); }}/ >}
  </section>;
}
