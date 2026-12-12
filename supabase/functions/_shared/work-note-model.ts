import { HttpError } from './http.ts';

export const NOTE_TEXT_LIMIT = 2000;
export const NOTE_IMAGE_LIMIT = 10;
export const NOTE_IMAGE_BYTES = 8 * 1024 * 1024;
export const NOTE_TOTAL_IMAGE_BYTES = 20 * 1024 * 1024;
export const NOTE_STORAGE_BYTES = 256 * 1024 * 1024;
export const NOTE_BUCKET = 'work-note-images';
export type NoteImage = { path: string; name: string; type: string; size: number; sha256: string; description?: string };
export type NoteGroup = { id: string; name: string };
export type WorkNote = { id: string; kind: 'note'; title: string; date: string; createdAt?: string; updatedAt?: string; importedAt?: string; body: string; images?: NoteImage[]; group?: NoteGroup; noteVersion?: 1 };
export type NoteRecord = { key: string; revision: number; value: WorkNote | null };
export const noteId = (s: unknown): s is string => typeof s === 'string' && /^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i.test(s);
export const snowflake = (s: unknown): s is string => typeof s === 'string' && /^\d{17,20}$/.test(s);
export function noteTitle(body: string, images: NoteImage[] = []) {
  return (body.split(/\r?\n/).find(line => line.trim())?.trim() || images[0]?.name || '작업 메모').slice(0, 120);
}
export function validateNote(body: unknown, images: NoteImage[]) {
  if (typeof body !== 'string' || body.length > NOTE_TEXT_LIMIT || (!body.trim() && !images.length)) throw new HttpError(422, 'NOTE_CONTENT');
  if (images.length > NOTE_IMAGE_LIMIT || images.reduce((sum, file) => sum + file.size, 0) > NOTE_TOTAL_IMAGE_BYTES) throw new HttpError(422, 'NOTE_IMAGE_LIMIT');
  if (images.some(file => !['image/png', 'image/jpeg', 'image/gif', 'image/webp'].includes(file.type) || file.size < 1 || file.size > NOTE_IMAGE_BYTES)) throw new HttpError(422, 'NOTE_IMAGE_TYPE');
}
export function imageMime(bytes: Uint8Array): string | null {
  if (bytes.length >= 8 && [137,80,78,71,13,10,26,10].every((b,i) => bytes[i] === b)) return 'image/png';
  if (bytes.length >= 3 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return 'image/jpeg';
  const head = new TextDecoder().decode(bytes.slice(0, 12));
  if (head.startsWith('GIF87a') || head.startsWith('GIF89a')) return 'image/gif';
  if (head.startsWith('RIFF') && head.slice(8) === 'WEBP') return 'image/webp';
  return null;
}
export async function hashBytes(data: Uint8Array | string) {
  const digest = await crypto.subtle.digest('SHA-256', typeof data === 'string' ? new TextEncoder().encode(data) : new Uint8Array(data));
  return [...new Uint8Array(digest)].map(n => n.toString(16).padStart(2, '0')).join('');
}
export const noteErrors: Record<string,string> = {
  NOTE_GRAPH: '스레드나 연결 정보를 확인해 주세요.',
  ARCHIVE_CONFLICT: '내보낸 뒤 자료가 바뀌었어요. 다시 내보낸 후 정리해 주세요.',
  NOTES_SETUP: '임시노트 채널 연결을 준비 중입니다.', NOTE_CONTENT: '내용은 2,000자 이내로 입력해 주세요. 이미지가 있다면 글 없이 저장할 수 있어요.',
  NOTE_IMAGE_LIMIT: '이미지는 최대 10장, 합계 20MB까지 저장할 수 있어요.', NOTE_IMAGE_TYPE: 'PNG·JPG·GIF·WebP 이미지(장당 8MB 이하)만 원본 그대로 저장할 수 있어요.',
  NOTE_QUOTA: '작업 메모 이미지 저장 공간이 부족해요.', NOTE_CONFLICT: '선택 이후 내용이 바뀌었습니다. 최신 자료를 다시 확인해 주세요.',
  NOTE_BUSY: '다른 작업 메모를 처리하고 있어요. 잠시 후 다시 시도해 주세요.', NOTE_EXPIRED: '선택창이 만료됐어요. 명령어를 다시 실행해 주세요.',
  NOTE_DISCORD: '디스코드 전송을 완료하지 못했어요. 저장한 자료는 유지되며 전송을 다시 시도할 수 있어요.',
  NOTE_UNCERTAIN: '디스코드 게시 결과를 확인 중입니다. 원문은 보존했으며 중복 게시하지 않습니다. 전송 확인을 다시 실행해 주세요.',
  NOTE_SOURCE_CHANGED: '원문이 변경되어 교체를 멈췄어요. 원문을 보존했습니다. 웹의 전송 상태에서 확인해 주세요.',
  NOTE_SOURCE_DELETE: '자료 연동은 완료했지만 원문을 삭제하지 못했어요. 봇의 메시지 관리 권한을 확인한 뒤 다시 시도해 주세요.',
  NOTE_SCOPE: '지정한 임시노트 채널과 그 안의 스레드에서 본인만 사용할 수 있어요.',
  NOTE_UNSUPPORTED: '이 메시지는 그대로 옮길 수 없는 첨부나 형식이 있어요. 원문은 변경하지 않았습니다.',
  NOTE_STORAGE: '이미지 저장을 완료하지 못했어요. 원문은 보존됩니다.', NOTE_MISSING: '연결된 디스코드 메시지가 없습니다. 서사시에서 삭제하거나 복구 방법을 확인해 주세요.',
};
export const noteError = (error: unknown) => noteErrors[error instanceof HttpError ? error.code : String(error)] ?? '작업 메모 처리를 완료하지 못했어요. 잠시 후 다시 시도해 주세요.';
