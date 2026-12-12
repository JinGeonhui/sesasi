'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { loadWorkNotes, updateNoteGraph } from '../../work-notes-client';
import type { GraphAction, NoteGraph, NoteThread } from '../../../../supabase/functions/_shared/note-graph';
import NoteDialog from '../../note-dialog';
import '../../work-notes.css';
import './settings.css';

export default function ThreadSettings() {
  const [graph, setGraph] = useState<NoteGraph | null>(null);
  const [name, setName] = useState('');
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const [removing, setRemoving] = useState<NoteThread | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let active = true;
    void loadWorkNotes().then(data => { if (active) setGraph(data.graph); })
      .catch(err => { if (active) setError((err as Error).message); });
    return () => { active = false; };
  }, []);

  async function reload() {
    setBusy(true); setError('');
    try { setGraph((await loadWorkNotes()).graph); }
    catch (err) { setError((err as Error).message); }
    finally { setBusy(false); }
  }

  async function change(action: GraphAction, message: string) {
    if (!graph || busy) return false;
    setBusy(true); setError(''); setNotice('');
    try {
      setGraph(await updateNoteGraph(action, graph.revision));
      setNotice(message);
      window.dispatchEvent(new Event('sesasi-planner-change'));
      return true;
    } catch (err) {
      setError((err as Error).message);
      // A failed delete must be reviewed again against the refreshed membership.
      setRemoving(null);
      try { setGraph((await loadWorkNotes()).graph); } catch { /* Keep the last known list and the error. */ }
      return false;
    } finally { setBusy(false); }
  }

  const threads = [...(graph?.threads ?? [])].sort((a, b) => a.name.localeCompare(b.name, 'ko'));
  return <section className="thread-settings" aria-label="작업 메모 스레드 관리">
    <nav className="thread-settings-links" aria-label="스레드 관리 바로가기"><Link href="/planner/settings/">설정으로 돌아가기</Link><Link href="/planner/notes/">작업 메모 보기</Link></nav>
    <form className="thread-create" onSubmit={async e => {
      e.preventDefault();
      const trimmed = name.trim();
      if (trimmed && await change({ type: 'thread', id: crypto.randomUUID(), name: trimmed }, `‘${trimmed}’ 스레드를 추가했어요.`)) setName('');
    }}>
      <label>새 스레드 이름<input value={name} maxLength={60} required placeholder="예: 주말 개발" disabled={!graph || busy} onChange={e => setName(e.target.value)} /></label>
      <button className="db-primary" disabled={!graph || busy || !name.trim()}>추가</button>
    </form>
    {error && <p className="db-error" role="alert">{error}</p>}
    {!graph && (error ? <button disabled={busy} onClick={() => void reload()}>다시 불러오기</button> : <p role="status">스레드를 불러오는 중…</p>)}
    {notice && <p role="status" className="thread-notice">{notice}</p>}
    {graph && <>
      <p className="thread-count">전체 스레드 {threads.length}개</p>
      {threads.length ? <ul className="thread-list">{threads.map(thread => <li key={thread.id}>
        <div className="thread-info"><strong>{thread.name}</strong><small>메모 {thread.members.length}개</small></div>
        <div className="thread-actions">
          <Link href={`/planner/notes/#thread=${encodeURIComponent(thread.id)}`} aria-label={`${thread.name} 메모 보기`}>메모 보기</Link>
          <button disabled={busy} aria-label={`${thread.name} 이름 변경`} onClick={() => { setEditing({ id: thread.id, name: thread.name }); setError(''); }}>이름 변경</button>
          <button className="thread-danger" disabled={busy} aria-label={`${thread.name} 삭제`} onClick={() => { setRemoving(thread); setError(''); }}>삭제</button>
        </div>
      </li>)}</ul> : <p className="db-empty">아직 스레드가 없어요. 위에서 새 스레드를 만들어 보세요.</p>}
      <p className="thread-help">스레드를 삭제해도 메모와 메모 사이 연결은 남아요. 스레드의 묶음과 보드 배치만 삭제됩니다.</p>
    </>}
    {editing && <NoteDialog label="thread-settings-edit-title" busy={busy} onClose={() => setEditing(null)}>
      <h2 id="thread-settings-edit-title">스레드 이름 변경</h2>
      <form onSubmit={async e => {
        e.preventDefault();
        if (await change({ type: 'thread', ...editing }, '스레드 이름을 변경했어요.')) setEditing(null);
      }}>
        <label>이름<input autoFocus value={editing.name} maxLength={60} required disabled={busy} onChange={e => setEditing({ ...editing, name: e.target.value })} /></label>
        {error && <p className="db-error" role="alert">{error}</p>}
        <footer><button type="button" disabled={busy} onClick={() => setEditing(null)}>취소</button><button disabled={busy || !editing.name.trim()}>{busy ? '저장 중…' : '저장'}</button></footer>
      </form>
    </NoteDialog>}
    {removing && <NoteDialog label="thread-settings-remove-title" busy={busy} onClose={() => setRemoving(null)}>
      <h2 id="thread-settings-remove-title">스레드 삭제</h2>
      <p><strong>‘{removing.name}’</strong> 스레드를 삭제할까요?</p>
      <p>묶음과 보드 배치만 삭제돼요. 메모 {removing.members.length}개와 메모 사이 연결, 다른 스레드는 그대로 남아요.</p>
      <footer><button autoFocus disabled={busy} onClick={() => setRemoving(null)}>취소</button><button className="wn-danger" disabled={busy} onClick={async () => {
        if (await change({ type: 'delete-thread', id: removing.id }, `‘${removing.name}’ 스레드를 삭제했어요. 메모와 연결은 그대로 남아 있어요.`)) setRemoving(null);
      }}>{busy ? '삭제 중…' : '스레드 삭제 확인'}</button></footer>
    </NoteDialog>}
  </section>;
}
