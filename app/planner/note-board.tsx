import { useRef, useState } from 'react';
import type { WorkNote } from '../../supabase/functions/_shared/work-note-model';
import type { NoteGraph, NoteThread, GraphAction } from '../../supabase/functions/_shared/note-graph';
import { workNoteBody } from './work-note-editor';

export default function NoteBoard({ notes, thread, graph, busy, change, edit }: {
  notes: WorkNote[]; thread: NoteThread; graph: NoteGraph; busy: boolean;
  change: (action: GraphAction) => Promise<unknown>; edit: (note: WorkNote) => void;
}) {
  const [zoom, setZoom] = useState(1);
  const [selected, setSelected] = useState('');
  const [draft, setDraft] = useState<{ id: string; x: number; y: number } | null>(null);
  const drag = useRef<{ id: string; startX: number; startY: number; x: number; y: number } | null>(null);
  const positions = Object.fromEntries(notes.map(note => { const i=thread.members.indexOf(note.id); return [note.id, draft?.id === note.id ? draft : thread.positions[note.id] ?? { x: 30 + (i % 3) * 300, y: 30 + Math.floor(i / 3) * 220 }]; }));
  const width = Math.max(950, ...Object.values(positions).map(p => p.x + 320));
  const height = Math.max(600, ...Object.values(positions).map(p => p.y + 260));
  const edges = graph.edges.filter(e => positions[e.from] && positions[e.to]);
  return <section className="wn-board" aria-label={`${thread.name} 연결 보드`}>
    <div className="wn-board-tools"><span>카드 머리글을 끌어 배치하세요. 위치는 계정에 저장돼요.</span><label>확대 <select value={zoom} onChange={e => setZoom(Number(e.target.value))}>{[.5,.75,1,1.25,1.5].map(z => <option key={z} value={z}>{z * 100}%</option>)}</select></label></div>
    <div className="wn-board-scroll"><div style={{ width: width * zoom, height: height * zoom }}><div className="wn-board-canvas" style={{ width, height, transform: `scale(${zoom})` }}>
      <svg className="wn-board-lines" width={width} height={height} aria-hidden="true"><defs><marker id="note-arrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0 0 8 4 0 8" fill="#be545f"/></marker></defs>{edges.map(edge => {
        const a = positions[edge.from], b = positions[edge.to];
        return <line key={edge.id} x1={a.x + 130} y1={a.y + 80} x2={b.x + 130} y2={b.y + 80} stroke="#be545f" strokeWidth={selected && [edge.from,edge.to].includes(selected) ? 4 : 2} opacity={!selected || [edge.from,edge.to].includes(selected) ? .9 : .2} markerEnd={edge.kind === 'reply' ? 'url(#note-arrow)' : undefined}/>;
      })}</svg>
      {notes.map(note => <article key={note.id} className="wn-board-card" data-selected={selected === note.id} style={{ left: positions[note.id].x, top: positions[note.id].y }}>
        <button className="wn-board-handle" disabled={busy} aria-label={`${note.title} 위치 이동, 방향키로도 이동 가능`} onFocus={() => setSelected(note.id)}
          onPointerDown={e => { if (e.button !== 0) return; e.currentTarget.setPointerCapture(e.pointerId); drag.current = { id: note.id, startX: e.clientX, startY: e.clientY, ...positions[note.id] }; setSelected(note.id); }}
          onPointerMove={e => { const d = drag.current; if (d?.id === note.id) setDraft({ id: note.id, x: Math.max(0,Math.min(20000,d.x + (e.clientX-d.startX)/zoom)), y: Math.max(0,Math.min(20000,d.y+(e.clientY-d.startY)/zoom)) }); }}
          onPointerUp={async e => { if (!drag.current) return; drag.current = null; e.currentTarget.releasePointerCapture(e.pointerId); if (draft) { try { await change({ type: 'position', thread: thread.id, note: note.id, x: draft.x, y: draft.y }); } finally { setDraft(null); } } }}
          onPointerCancel={() => { drag.current = null; setDraft(null); }}
          onKeyDown={e => { const delta: Record<string,[number,number]> = { ArrowLeft:[-20,0],ArrowRight:[20,0],ArrowUp:[0,-20],ArrowDown:[0,20] }; if (!delta[e.key]) return; e.preventDefault(); const p=positions[note.id]; void change({type:'position',thread:thread.id,note:note.id,x:Math.max(0,Math.min(20000,p.x+delta[e.key][0])),y:Math.max(0,Math.min(20000,p.y+delta[e.key][1]))}); }}>
          <span className="wn-pin"/> {note.date} <span aria-hidden="true">⠿</span>
        </button>
        <button className="wn-board-body" onClick={() => edit(note)}>{workNoteBody(note) || '이미지 메모'}</button>
        <small>{note.images?.length ? `이미지 ${note.images.length}장 · ` : ''}{graph.edges.filter(e => e.from === note.id || e.to === note.id).length}개 연결</small>
      </article>)}
    </div></div></div>
  </section>;
}
