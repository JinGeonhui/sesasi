import { HttpError, type Environment } from './http.ts';
import { validDay } from './discord-contract.ts';
import { memoDay, memoRows, memoType, memoStatus, type Todo } from './discord-format.ts';
import { memoCategory, resolvedMemoCategory } from './memo-category.ts';

type Mode = 'check' | 'trash';
type Item = { key: string; revision: number; title: string; category: string; planned: boolean; done: boolean };
type Session = { id: string; mode: Mode; day: string; items: Item[] };
type Database = { rpc(name: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: { message: string } | null }> };
export type ActionRequest = { kind: 'open'; mode: Mode; day: string } | { kind: 'page' | 'pick' | 'trash' | 'cancel'; session: string; index: number };
export type ActionResult = { content: string; components: unknown[]; dismiss: boolean };
const invalid = () => { throw new HttpError(400, 'INVALID_ACTION'); };
export function parseAction(type: number, data: { name?: string; options?: { name: string; type: number; value: unknown }[]; custom_id?: string; values?: unknown; component_type?: number }, now: number, since: string | undefined): ActionRequest {
  if (type === 2 && (data.name === 'check' || data.name === 'trash')) {
    const options = data.options ?? [];
    if (!Array.isArray(options) || options.length > 1 || options.some(o => o.name !== 'date' || o.type !== 3 || typeof o.value !== 'string')) return invalid();
    const day = options.length ? (options[0].value as string).trim().replaceAll('.', '-') : memoDay(new Date(now));
    if (!validDay(day) || !since || !validDay(since) || day < since) throw new HttpError(400, 'INVALID_DATE');
    return { kind: 'open', mode: data.name, day };
  }
  const match = data.custom_id?.match(/^memoact:(page|pick|trash|cancel):([a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}):(\d{1,6})$/);
  if (type !== 3 || !match) return invalid();
  const kind = match[1] as 'page' | 'pick' | 'trash' | 'cancel';
  if (kind === 'pick') {
    if (data.component_type !== 3 || !Array.isArray(data.values) || data.values.length !== 1 || typeof data.values[0] !== 'string' || !/^\d{1,6}$/.test(data.values[0])) return invalid();
    return { kind, session: match[2], index: Number(data.values[0]) };
  }
  if (data.component_type !== 2) return invalid();
  return { kind, session: match[2], index: Number(match[3]) };
}
const custom = (kind: string, s: Session, index = 0) => `memoact:${kind}:${s.id}:${index}`;
const button = (label: string, id: string, style = 2) => ({ type: 2, style, label, custom_id: id });
const escaped = (text: string) => text.replace(/[\\`*_~|\[\]<>]/g, '\\$&').replace(/[\r\n]/g, ' ');
export function actionMenu(s: Session, page = 0): ActionResult {
  let number = 0;
  const visible = s.items.map((item, index) => ({ item, index }))
    .filter(({ item }) => s.mode !== 'check' || (item.planned && !item.done))
    .map(row => ({ ...row, marker: row.item.planned && !row.item.done ? `${++number}.` : '-' }));
  if (!visible.length) return { content: `${s.day}에 ${s.mode === 'check' ? '완료할 미완료 계획이' : '삭제할 메모가'} 없습니다.`, components: [], dismiss: true };
  const pages = Math.ceil(visible.length / 25);
  if (page < 0 || page >= pages) return invalid();
  const navigation = [
    ...(page > 0 ? [button('이전', custom('page', s, page - 1))] : []),
    ...(page + 1 < pages ? [button('다음', custom('page', s, page + 1))] : []),
    button('닫기', custom('cancel', s)),
  ];
  return { content: `${s.day} · ${s.mode === 'check' ? '완료할 미완료 계획을 선택하세요.' : '삭제할 메모를 선택하세요.'} (${page + 1}/${pages})`, dismiss: false, components: [
    { type: 1, components: [{ type: 3, custom_id: custom('pick', s, page), placeholder: '메모 선택', min_values: 1, max_values: 1,
      options: visible.slice(page * 25, (page + 1) * 25).map(({ item, index, marker }) => ({
        label: `${marker} ${memoCategory(item) ? `[${memoCategory(item)}] ` : ''}${item.title}`.slice(0, 100), value: String(index),
        description: item.planned ? (item.done ? '완료한 계획' : '미완료 계획') : '수행 기록',
      })),
    }] }, { type: 1, components: navigation },
  ] };
}

export function createDiscordActions(env: Environment, db: Database, flush: (owner: string) => Promise<Response>) {
  return async (request: ActionRequest): Promise<ActionResult> => {
    const owner = env('DISCORD_OWNER_USER_ID');
    if (!owner) throw new HttpError(503, 'SETUP_REQUIRED');
    const rpc = async (name: string, args: Record<string, unknown>) => {
      const { data, error } = await db.rpc(`sesasi_discord_action_${name}`, { p_user: owner, ...args });
      if (error) throw new HttpError(409, ['RECORD_CONFLICT', 'ACTION_EXPIRED', 'INVALID_ACTION'].find(code => error.message.includes(code)) ?? 'STATE_UNAVAILABLE');
      return data;
    };
    if (request.kind === 'open') {
      const { entries, categories } = await rpc('records', { p_day: request.day }) as { entries: { key: string; revision: number; value: Todo & { categoryVersion?: string } }[]; categories: Record<string, string> };
      const catalog = new Map(Object.entries(categories));
      const records = new Map(entries.map(entry => [entry.key, entry]));
      const rows = memoRows(entries.map(entry => ({ ...entry.value, id: entry.key })).filter(todo => request.mode !== 'check' || memoStatus(todo) === 'pending'));
      const items = rows.map(({ todo }) => ({ key: todo.id, revision: records.get(todo.id)!.revision, title: todo.title,
        category: resolvedMemoCategory(todo, catalog),
        planned: memoType(todo) === 'planned', done: todo.done }));
      if (!items.length) return { content: `${request.day}에 ${request.mode === 'check' ? '완료할 미완료 계획이' : '삭제할 메모가'} 없습니다.`, components: [], dismiss: true };
      const session: Session = { id: crypto.randomUUID(), mode: request.mode, day: request.day, items };
      await rpc('create', { p_session: session.id, p_mode: session.mode, p_day: session.day, p_items: items });
      return actionMenu(session);
    }
    const session = await rpc('read', { p_session: request.session }) as Session | null;
    if (!session) throw new HttpError(409, 'ACTION_EXPIRED');
    if (request.kind === 'page') return actionMenu(session, request.index);
    const apply = (action: string) => rpc('apply', { p_session: session.id, p_action: action, p_index: request.index });
    if (request.kind === 'cancel') {
      await apply('cancel'); return { content: '닫았습니다.', components: [], dismiss: true };
    }
    const item = session.items[request.index];
    if (!item || (session.mode === 'check' && (!item.planned || item.done))) return invalid();
    if (request.kind === 'pick' && session.mode === 'trash') {
      await apply('select');
      return { content: `${session.day}\n${memoCategory(item) ? `[${escaped(memoCategory(item))}] ` : ''}${escaped(item.title)}\n\n이 메모를 서사시와 디스코드 목록에서 삭제할까요?`, dismiss: false, components: [
        { type: 1, components: [button('삭제', custom('trash', session, request.index), 4), button('취소', custom('cancel', session))] },
      ] };
    }
    if (!(request.kind === 'pick' && session.mode === 'check') && !(request.kind === 'trash' && session.mode === 'trash')) return invalid();
    const result = await apply(session.mode);
    if (result !== 'applied') return { content: '이미 처리한 요청입니다.', components: [], dismiss: true };
    let pending = false;
    try {
      const response = await flush(owner);
      if (!response.ok) pending = true;
      else { const status = await response.json(); pending = Boolean(status.pending || status.error); }
    } catch { pending = true; }
    return { content: `${session.mode === 'trash' ? '메모를 삭제했습니다.' : '완료로 표시했습니다.'}${pending ? '\n서사시에는 저장됐으며 디스코드 목록 갱신은 지연되고 있습니다.' : ''}`, components: [], dismiss: !pending };
  };
}
