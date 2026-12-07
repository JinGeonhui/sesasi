import Image from 'next/image';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { cloudClient } from './cloud';
import { loadWorkNotes, refreshNoteGroups, uploadNoteImage } from './work-notes-client';
import { NOTE_BUCKET, NOTE_IMAGE_BYTES, NOTE_IMAGE_LIMIT, NOTE_TOTAL_IMAGE_BYTES, NOTE_TEXT_LIMIT, noteTitle, type WorkNote, type NoteGroup, type NoteImage } from '../../supabase/functions/_shared/work-note-model';
import './work-notes.css';

export const workNoteBody = (note: WorkNote) => note.noteVersion === 1 ? note.body : [note.title, note.body].filter(Boolean).join('\n\n');
export function NoteImagePreview({ file }: { file: NoteImage }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    let alive = true;
    const refresh = () => { void cloudClient()?.storage.from(NOTE_BUCKET).createSignedUrl(file.path, 3600).then(({ data }) => { if (alive) setUrl(data?.signedUrl ?? ''); }); };
    refresh(); const timer = setInterval(refresh, 3000000);
    return () => { alive = false; clearInterval(timer); };
  }, [file.path]);
  return url ? <a href={url} target="_blank" rel="noreferrer" title={`${file.name} 원본 보기`}><Image src={url} alt={file.description || file.name} width={240} height={160} unoptimized /></a> : <span className="wn-image-loading">{file.name}</span>;
}
export default function WorkNoteEditor({ note, onClose, onSave }: { note?: WorkNote; onClose: () => void; onSave: (note: WorkNote, remove?: boolean) => Promise<void> }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useRef(note?.id ?? crypto.randomUUID());
  const uploadingRef = useRef(false);
  const [body, setBody] = useState(note ? workNoteBody(note) : '');
  const [images, setImages] = useState<NoteImage[]>(note?.images ?? []);
  const [groups, setGroups] = useState<NoteGroup[]>(note?.group ? [note.group] : []);
  const [groupId, setGroupId] = useState(note?.group?.id ?? '');
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  useEffect(() => {
    const el = dialog.current; el?.showModal(); let alive = true;
    void loadWorkNotes().then(data => { if (alive) setGroups(current => [...new Map([...current, ...data.groups].map(g => [g.id, g])).values()]); }).catch(err => { if (alive) setError(err.message); });
    return () => { alive = false; el?.close(); };
  }, []);
  async function attach(files: File[]) {
    if (!files.length || uploadingRef.current || busy) return;
    if (images.length + files.length > NOTE_IMAGE_LIMIT || files.some(f => f.size > NOTE_IMAGE_BYTES) || [...images, ...files].reduce((n,f) => n + f.size, 0) > NOTE_TOTAL_IMAGE_BYTES) { setError('이미지는 장당 8MB, 최대 10장·합계 20MB까지 첨부할 수 있어요.'); return; }
    uploadingRef.current = true; setUploading(true); setError('');
    try { for (const file of files) { const image = await uploadNoteImage(file); setImages(current => [...current, image]); } }
    catch (err) { setError((err as Error).message); }
    finally { uploadingRef.current = false; setUploading(false); }
  }
  async function save(remove = false) {
    if (busy || uploadingRef.current) return;
    if (!remove && (body.length > NOTE_TEXT_LIMIT || (!body.trim() && !images.length))) { setError('글이나 이미지를 추가해 주세요. 글은 2,000자까지 저장할 수 있어요.'); return; }
    setBusy(true); setError('');
    try {
      const group = groups.find(g => g.id === groupId);
      await onSave(remove && note ? note : { id: id.current, kind: 'note', noteVersion: 1, title: noteTitle(body, images), body, images, date: note?.date ?? new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Seoul' }), ...(group ? { group } : {}) }, remove);
      onClose();
    } catch (err) { setError((err as Error).message); } finally { setBusy(false); }
  }
  async function refresh() {
    setRefreshing(true);
    try { const result = await refreshNoteGroups(); setGroups(current => [...new Map([...current, ...result.groups].map(g => [g.id, g])).values()]); }
    catch (err) { setError((err as Error).message); } finally { setRefreshing(false); }
  }
  return <dialog ref={dialog} className="db-dialog wn-editor" aria-labelledby="wn-editor-title" onCancel={e => { if (busy || uploading) e.preventDefault(); else onClose(); }}>
    <header><h2 id="wn-editor-title">작업 메모 {note ? '수정' : '추가'}</h2><button onClick={onClose} disabled={busy || uploading} aria-label="닫기">×</button></header>
    <form onSubmit={(e: FormEvent) => { e.preventDefault(); void save(); }}><fieldset className="db-saving-fields" disabled={busy || uploading}>
      <label>내용<textarea autoFocus rows={9} value={body} onChange={e => setBody(e.target.value)} onPaste={e => { const files = Array.from(e.clipboardData.files); if (files.length) { e.preventDefault(); void attach(files); } }} placeholder="기억할 글, 링크, 복사해 둘 내용…" /></label>
      <p className="db-field-hint">{body.length.toLocaleString()} / 2,000자 · 글과 이미지는 디스코드에도 함께 저장돼요.</p>
      <div className="wn-group-field"><label>보관 위치<select value={groupId} onChange={e => setGroupId(e.target.value)} disabled={note?.noteVersion === 1}><option value="">임시노트 · 기본 목록</option>{groups.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}</select></label>{note?.noteVersion !== 1 && <button type="button" disabled={refreshing} onClick={() => void refresh()}>{refreshing ? '불러오는 중…' : '스레드 불러오기'}</button>}</div>
      <div className="wn-images">{images.map((file,i) => <figure key={`${file.path}-${i}`}><NoteImagePreview file={file} /><figcaption>{file.name}<button type="button" onClick={() => setImages(current => current.filter((_, index) => index !== i))} aria-label={`${file.name} 첨부 제거`}>제거</button></figcaption></figure>)}</div>
      <label className="wn-file">이미지 추가<input type="file" multiple accept="image/png,image/jpeg,image/gif,image/webp" onChange={e => { void attach(Array.from(e.target.files ?? [])); e.target.value = ''; }} /></label>
      <p className="db-field-hint">PNG·JPG·GIF·WebP · 장당 8MB, 최대 10장·합계 20MB. 붙여넣기도 가능해요.</p>
      {error && <p role="alert" className="db-error">{error}</p>}
      {confirmDelete ? <footer><span>서사시와 디스코드에서 삭제할까요?</span><button type="button" onClick={() => setConfirmDelete(false)}>취소</button><button type="button" className="db-danger" onClick={() => void save(true)}>양쪽에서 삭제</button></footer> : <footer>{note && <button type="button" className="db-delete" onClick={() => setConfirmDelete(true)}>삭제</button>}<button type="button" onClick={onClose}>취소</button><button type="submit" className="db-primary">{busy ? '저장 중…' : uploading ? '이미지 저장 중…' : '저장'}</button></footer>}
    </fieldset></form>
  </dialog>;
}
