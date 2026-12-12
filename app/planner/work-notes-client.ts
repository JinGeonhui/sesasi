import type { NoteGraph, GraphAction } from '../../supabase/functions/_shared/note-graph.ts';
import { cloudRequest } from './cloud.ts';
import { noteErrors, type WorkNote, type NoteGroup, type NoteImage, type NoteRecord } from '../../supabase/functions/_shared/work-note-model.ts';

export type WorkNotesData = { configured: boolean; records: NoteRecord[]; groups: NoteGroup[]; graph: NoteGraph; storageUsed: number; status: { id: string; pending: boolean; error: string; deleted: boolean; url: string | null }[] };
async function request<T>(init: RequestInit = {}, params: Record<string,string> = {}): Promise<T> {
  const response = await cloudRequest('work-notes', params, { ...init, signal: AbortSignal.timeout(120000) });
  const result = await response.json().catch(() => null);
  if (!response.ok) throw new Error(noteErrors[result?.code] ?? '작업 메모 서버에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.');
  return result;
}
const post = <T>(value: unknown) => request<T>({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value) });
export const updateNoteGraph = (change: GraphAction, revision: number) => post<NoteGraph>({ action: 'graph', change, revision });
export const loadWorkNotes = () => request<WorkNotesData>();
export const refreshNoteGroups = () => post<{ groups: NoteGroup[] }>({ action: 'groups' });
export const retryWorkNote = (id: string) => post<{ pending: boolean; error: string }>({ action: 'retry', id });
export async function uploadNoteImage(file: File) {
  const form = new FormData(); form.append('file', file);
  return request<NoteImage>({ method: 'POST', body: form }, { action: 'upload' });
}
export type EditableWorkNote = WorkNote & { threadIds?: string[]; replyTo?: string; graphRevision?: number };
export function saveWorkNote(note: EditableWorkNote, revision: number, remove = false) {
  return post<{ pending: boolean; error: string }>({ action: remove ? 'delete' : 'save', note: { id: note.id, body: note.body, images: note.images ?? [], groupId: note.group?.id, revision, threadIds: note.threadIds, replyTo: note.replyTo, graphRevision: note.graphRevision } });
}
