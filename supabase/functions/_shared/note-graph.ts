import { HttpError } from './http.ts';
import type { WorkNote } from './work-note-model.ts';

export type NoteThread = { id: string; name: string; members: string[]; positions: Record<string, { x: number; y: number }> };
export type NoteEdge = { id: string; from: string; to: string; kind: 'related' | 'reply' };
export type NoteGraph = { revision: number; threads: NoteThread[]; edges: NoteEdge[] };
export type GraphAction =
  | { type: 'thread'; id: string; name: string }
  | { type: 'delete-thread'; id: string }
  | { type: 'membership'; note: string; threads: string[] }
  | { type: 'connect'; from: string; to: string; kind: NoteEdge['kind'] }
  | { type: 'disconnect'; id: string }
  | { type: 'position'; thread: string; note: string; x: number; y: number };

export function initialGraph(notes: WorkNote[]): NoteGraph {
  const threads = new Map<string, NoteThread>();
  for (const note of [...notes].sort(compareWorkNotes)) if (note.group) {
    const id = `discord-${note.group.id}`;
    const thread = threads.get(id) ?? { id, name: note.group.name, members: [], positions: {} };
    const index=thread.members.length; thread.positions[note.id]={x:30+(index%3)*300,y:30+Math.floor(index/3)*220};
    thread.members.push(note.id); threads.set(id, thread);
  }
  return { revision: 0, threads: [...threads.values()], edges: [] };
}

export function pruneGraph(graph: NoteGraph, removed: Set<string>): NoteGraph {
  return { revision: graph.revision + 1, threads: graph.threads.map(t => ({ ...t,
    members: t.members.filter(id => !removed.has(id)),
    positions: Object.fromEntries(Object.entries(t.positions).filter(([id]) => !removed.has(id))),
  })), edges: graph.edges.filter(e => !removed.has(e.from) && !removed.has(e.to)) };
}

export function applyGraphAction(current: NoteGraph, action: GraphAction, notes: WorkNote[]): NoteGraph {
  const graph = structuredClone(current), ids = new Set(notes.map(n => n.id));
  const valid = (condition: unknown) => { if (!condition) throw new HttpError(422, 'NOTE_GRAPH'); };
  valid(action && typeof action === 'object');
  for(const thread of graph.threads)for(const [index,id] of thread.members.entries())thread.positions[id]??={x:30+(index%3)*300,y:30+Math.floor(index/3)*220};
  if (action.type === 'thread') {
    valid(typeof action.id === 'string' && /^[\w-]{1,100}$/.test(action.id));
    valid(typeof action.name === 'string' && action.name.trim().length > 0 && action.name.trim().length <= 60);
    const existing = graph.threads.find(t => t.id === action.id);
    if (existing) existing.name = action.name.trim();
    else { valid(graph.threads.length < 500); graph.threads.push({ id: action.id, name: action.name.trim(), members: [], positions: {} }); }
  } else if (action.type === 'delete-thread') {
    valid(graph.threads.some(t => t.id === action.id));
    graph.threads = graph.threads.filter(t => t.id !== action.id);
  } else if (action.type === 'membership') {
    valid(ids.has(action.note) && Array.isArray(action.threads) && action.threads.every(id => graph.threads.some(t => t.id === id)));
    for (const t of graph.threads) {
      if (action.threads.includes(t.id)) {
        if(!t.members.includes(action.note)){
          const y=t.members.length?Math.max(...Object.values(t.positions).map(p=>p.y))+220:30;
          t.members.push(action.note);t.positions[action.note]={x:30,y};
        }
      } else { t.members=t.members.filter(id=>id!==action.note);delete t.positions[action.note]; }
    }
  } else if (action.type === 'connect') {
    valid(ids.has(action.from) && ids.has(action.to) && action.from !== action.to && ['related', 'reply'].includes(action.kind));
    if (action.kind === 'reply') {
      valid(!graph.edges.some(e => e.kind === 'reply' && e.to === action.to));
      const visited = new Set<string>(), queue = [action.to];
      while (queue.length) { const id = queue.pop()!; if (visited.has(id)) continue; visited.add(id); queue.push(...graph.edges.filter(e => e.kind === 'reply' && e.from === id).map(e => e.to)); }
      valid(!visited.has(action.from));
    }
    valid(!graph.edges.some(e => e.kind === action.kind && (e.from === action.from && e.to === action.to || action.kind === 'related' && e.from === action.to && e.to === action.from)));
    valid(graph.edges.length < 10000);
    graph.edges.push({ id: crypto.randomUUID(), from: action.from, to: action.to, kind: action.kind });
  } else if (action.type === 'disconnect') {
    valid(graph.edges.some(e => e.id === action.id)); graph.edges = graph.edges.filter(e => e.id !== action.id);
  } else if (action.type === 'position') {
    const thread = graph.threads.find(t => t.id === action.thread);
    valid(thread?.members.includes(action.note) && Number.isFinite(action.x) && Number.isFinite(action.y) && action.x >= 0 && action.y >= 0 && action.x <= 20000 && action.y <= 20000);
    thread!.positions[action.note] = { x: Math.round(action.x), y: Math.round(action.y) };
  } else valid(false);
  graph.revision++; return graph;
}

export function compareWorkNotes(a: WorkNote, b: WorkNote) {
  // Unknown historical times stay explicitly unknown, with a stable ID tie-break.
  return b.date.localeCompare(a.date) || (Date.parse(b.createdAt ?? '') || 0) - (Date.parse(a.createdAt ?? '') || 0) || a.id.localeCompare(b.id);
}
