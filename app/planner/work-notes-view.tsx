import { useEffect, useState } from 'react';
import { loadWorkNotes, retryWorkNote, type WorkNotesData } from './work-notes-client';
import { NoteImagePreview, workNoteBody } from './work-note-editor';
import { noteErrors, type WorkNote } from '../../supabase/functions/_shared/work-note-model';
import './work-notes.css';

export default function WorkNotesView({ notes, edit }: { notes: WorkNote[]; edit: (note: WorkNote) => void }) {
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState('*');
  const [data, setData] = useState<WorkNotesData | null>(null);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState('');
  const [retrying, setRetrying] = useState('');
  useEffect(() => {
    let alive = true;
    void loadWorkNotes().then(value => { if (alive) { setData(value); setError(''); } }).catch(err => { if (alive) setError(err.message); });
    return () => { alive = false; };
  }, [notes]);
  async function retry(id: string) {
    setRetrying(id);
    try { await retryWorkNote(id); setData(await loadWorkNotes()); setError(''); }
    catch (err) { setError((err as Error).message); } finally { setRetrying(''); }
  }
  async function copy(note: WorkNote) {
    try { await navigator.clipboard.writeText(workNoteBody(note)); setCopied(note.id); }
    catch { setError('클립보드에 복사하지 못했어요. 내용을 열어 직접 복사해 주세요.'); }
  }
  const groups = [...new Map(notes.flatMap(n => n.group ? [[n.group.id, n.group] as const] : [])).values()];
  const shown = notes.filter(n => (group === '*' || (n.group?.id ?? '') === group) && `${workNoteBody(n)}\n${n.images?.map(i => i.name).join('\n') ?? ''}`.toLocaleLowerCase().includes(query.toLocaleLowerCase()));
  const status = (id: string) => data?.status.find(s => s.id === id);
  const pendingView = (id: string, code: string) => <div className="wn-pending"><p>{noteErrors[code] ?? '디스코드 반영 대기 중입니다.'}</p><button disabled={Boolean(retrying)} onClick={() => void retry(id)}>{retrying === id ? '확인 중…' : '전송 다시 확인'}</button></div>;
  return <section className="wn-library" aria-label="작업 메모 자료실">
    <p className="wn-intro">디스코드에서 고른 글과 이미지, 작업 중 기억할 자료를 모아 둬요.</p>
    <div className="wn-filters"><input aria-label="작업 메모 검색" type="search" placeholder="내용·파일 이름 검색" value={query} onChange={e => setQuery(e.target.value)} /><select aria-label="보관 위치 필터" value={group} onChange={e => setGroup(e.target.value)}><option value="*">모든 자료</option><option value="">기본 목록</option>{groups.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}</select></div>
    {error && <p className="db-error" role="alert">{error}</p>}
    {data && !data.configured && <p role="status">유리 봇 연결을 준비 중입니다.</p>}
    {data?.status.filter(s => s.deleted && s.pending).map(s => <div key={s.id}>삭제 반영 대기{pendingView(s.id, s.error)}</div>)}
    {shown.length ? <ul className="wn-grid">{shown.map(note => <li key={note.id} className="wn-card">
      <header><span>{note.group?.name ?? '기본 목록'}</span><time>{note.date}</time></header>
      <button className="wn-body" onClick={() => edit(note)} aria-label={`${note.title} 열기`}><span>{workNoteBody(note) || '이미지 메모'}</span></button>
      {Boolean(note.images?.length) && <div className="wn-images">{note.images?.map((file,i) => <NoteImagePreview key={`${file.path}-${i}`} file={file} />)}</div>}
      <footer><button onClick={() => void copy(note)} disabled={!workNoteBody(note)}>{copied === note.id ? '복사됨' : '글 복사'}</button><button onClick={() => edit(note)}>수정 · 삭제</button>{status(note.id)?.url && <a href={status(note.id)!.url!} target="_blank" rel="noreferrer">디스코드</a>}</footer>
      {status(note.id)?.pending && pendingView(note.id, status(note.id)!.error)}
    </li>)}</ul> : <p className="db-empty">{notes.length ? '검색 결과가 없어요.' : '첫 작업 메모를 남기거나 디스코드에서 /save로 가져오세요.'}</p>}
  </section>;
}
