import test from 'node:test';
import assert from 'node:assert/strict';
process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://example.supabase.co';
process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = 'test-public';
let fail = false;
let records = new Map();
let events = [];
const client = {
  auth: { getSession: async () => ({ data: { session: { user: { id: 'owner' } } }, error: null }) },
  rpc: async (name, args) => {
    if (fail) return { data: null, error: { message: 'unavailable' } };
    const collection = records.get(args.p_collection) ?? new Map();
    records.set(args.p_collection, collection);
    if (name === 'sesasi_records_import') {
      for (const item of args.p_records) if (!collection.has(item.key)) collection.set(item.key, { ...item, revision: 1 });
      return { error: null };
    }
    if (name === 'sesasi_records_list') return { data: [...collection.values()], error: null };
    const old = collection.get(args.p_key);
    if ((old?.revision ?? 0) !== args.p_revision) return { error: { message: 'RECORD_CONFLICT' } };
    const revision = args.p_revision + 1;
    collection.set(args.p_key, { key: args.p_key, value: args.p_value, revision });
    return { data: revision, error: null };
  },
};
globalThis.window = { __sesasiCloud: { signature: 'https://example.supabase.co:test-public', client }, dispatchEvent: event => events.push(event.type) };
const { importLegacyPlanner } = await import('../app/planner/legacy-import.ts');
const { loadPlanner, saveEntry, deleteCategory, addCategory } = await import('../app/planner/planner-store.ts');
function fixture(values = {}) {
  records = new Map(); events = []; fail = false;
  const storage = { ...values };
  Object.defineProperties(storage, {
    getItem: { value: key => storage[key] ?? null },
    removeItem: { value: key => { delete storage[key]; } },
    setItem: { value: () => { throw new Error('Local writes are forbidden'); } },
  });
  window.localStorage = storage;
  return storage;
}
const memo = { id: 'memo1', kind: 'todo', date: '2026-11-19', title: 'preserved memo', done: false, category: '업무' };
test('paid-by-other choice survives saving, plan completion and category deletion, and can be cleared', async () => {
  fixture();
  const plan = { ...memo, title: '상품 50만원', memoType: 'planned', paidByOther: true };
  await saveEntry(plan, false, false, await loadPlanner());
  const saved = await loadPlanner();
  assert.equal(saved.entries[0].paidByOther, true);
  await saveEntry({ ...saved.entries[0], done: true }, false, false, saved);
  await deleteCategory('업무', await loadPlanner());
  const updated = await loadPlanner();
  const entry = updated.entries[0];
  assert.deepEqual([entry.title, entry.done, entry.category, entry.paidByOther], [plan.title, true, undefined, true]);
  await saveEntry({ ...entry, paidByOther: undefined }, false, false, updated);
  assert.equal((await loadPlanner()).entries[0].paidByOther, undefined);
});

test('retired routes do not block memo loading and remain untouched in account storage', async () => {
  const retired = { id: 'retired', kind: 'route', title: '이전 노선', mode: '버스', from: 'A', to: 'B' };
  fixture({ 'sesasi.planner.v1.memo1': JSON.stringify(memo), 'sesasi.planner.v1.retired': JSON.stringify(retired) });
  const snapshot = await loadPlanner();
  assert.deepEqual(snapshot.entries.map(item => item.id), ['memo1']);
  assert.deepEqual(snapshot.records.map(row => row.key), ['memo1']);
  await saveEntry({ ...memo, title: '수정한 메모' }, false, false, snapshot);
  assert.deepEqual(records.get('entries').get('retired'), { key: 'retired', value: retired, revision: 1 });
  assert.deepEqual((await loadPlanner()).entries.map(item => item.title), ['수정한 메모']);
});
test('failed migration keeps every legacy record; successful retry imports and clears only migrated keys', async () => {
  const raw = JSON.stringify(memo);
  const local = fixture({ 'sesasi.planner.v1.memo1': raw, 'sesasi.weather.city': '서울', 'sesasi.cloud.auth.v1': 'session-placeholder' });
  fail = true;
  await assert.rejects(importLegacyPlanner(), /서버/);
  assert.equal(local['sesasi.planner.v1.memo1'], raw);
  fail = false;
  await importLegacyPlanner();
  assert.deepEqual(records.get('entries').get('memo1').value, memo);
  assert.equal(local['sesasi.planner.v1.memo1'], undefined);
  assert.equal(local['sesasi.cloud.auth.v1'], 'session-placeholder');
  assert.equal(records.get('preferences').get('sesasi.weather.city').value, '서울');
});
test('server writes are awaited; stale device cannot overwrite or resurrect a deleted record', async () => {
  fixture({ 'sesasi.planner.v1.memo1': JSON.stringify(memo) });
  const first = await loadPlanner();
  const other = await loadPlanner();
  fail = true;
  await assert.rejects(saveEntry({ ...memo, done: true }, false, false, first), /서버/);
  assert.equal(records.get('entries').get('memo1').value.done, false);
  assert.deepEqual(events, []);
  fail = false;
  await saveEntry({ ...memo, done: true }, false, false, first);
  await assert.rejects(saveEntry(memo, false, false, other), /다른 화면/);
  const latest = await loadPlanner();
  await saveEntry(memo, true, false, latest);
  window.localStorage['sesasi.planner.v1.memo1'] = JSON.stringify(memo);
  assert.equal((await loadPlanner()).entries.length, 0);
});
test('deleted categories lose their label without losing memos or reviving on recreation', async () => {
  fixture({ 'sesasi.planner.v1.memo1': JSON.stringify(memo) });
  const snapshot = await loadPlanner();
  await deleteCategory('업무', snapshot);
  const next = await loadPlanner();
  assert.equal(next.entries[0].category, undefined);
  assert.equal(next.entries[0].title, memo.title);
  assert.equal(next.catalog.has('업무'), false);
  await addCategory('업무', next);
  assert.equal((await loadPlanner()).entries[0].category, undefined);
});

test('legacy default labels stay out of the catalog; unlabelled memos save and custom categories still work', async () => {
  fixture({ 'sesasi.planner.v1.memo1': JSON.stringify({ ...memo, category: '미분류' }) });
  let snapshot = await loadPlanner();
  assert.equal(snapshot.catalog.has('미분류'), false);
  assert.equal(snapshot.entries[0].category, undefined);
  assert.equal(snapshot.entries[0].title, memo.title);
  await saveEntry({ ...snapshot.entries[0], done: true }, false, false, snapshot);
  snapshot = await loadPlanner();
  assert.equal(snapshot.entries[0].done, true);
  assert.equal(snapshot.entries[0].categoryVersion, undefined);
  await saveEntry({ ...snapshot.entries[0], category: '운동' }, false, true, snapshot);
  snapshot = await loadPlanner();
  assert.equal(snapshot.entries[0].category, '운동');
  assert.equal(snapshot.entries[0].categoryVersion, snapshot.catalog.get('운동'));
  await saveEntry({ ...snapshot.entries[0], category: undefined }, false, false, snapshot);
  assert.equal((await loadPlanner()).entries[0].categoryVersion, undefined);
});
test('corrupt migration is retained and never presented as an empty successful load', async () => {
  const local = fixture({ 'sesasi.planner.v1.bad': 'broken json' });
  await assert.rejects(loadPlanner());
  assert.equal(local['sesasi.planner.v1.bad'], 'broken json');
});

test('deleting a selected date memo preserves other dates and failed deletion keeps the item', async () => {
  fixture();
  let snapshot = await loadPlanner();
  const tomorrow = { ...memo, id: 'tomorrow', date: '2026-11-20', createdOn: '2026-11-19' };
  await saveEntry(memo, false, false, snapshot);
  await saveEntry(tomorrow, false, false, await loadPlanner());
  snapshot = await loadPlanner();
  fail = true;
  await assert.rejects(saveEntry(tomorrow, true, false, snapshot), /서버/);
  fail = false;
  assert.deepEqual((await loadPlanner()).entries.map(item => item.id).sort(), ['memo1', 'tomorrow']);
  await saveEntry(tomorrow, true, false, snapshot);
  const reopened = await loadPlanner();
  assert.deepEqual(reopened.entries.map(item => [item.id, item.date]), [['memo1', '2026-11-19']]);
  assert.ok(events.includes('sesasi-planner-change'));
});

test('explicit memo type survives server reload, completion and date moves', async () => {
  fixture();
  const planned = { ...memo, createdOn: memo.date, memoType: 'planned' };
  await saveEntry(planned, false, false, await loadPlanner());
  let snapshot = await loadPlanner();
  assert.equal(snapshot.entries[0].memoType, 'planned');
  await saveEntry({ ...snapshot.entries[0], done: true, date: '2026-11-18' }, false, false, snapshot);
  snapshot = await loadPlanner();
  assert.equal(snapshot.entries[0].memoType, 'planned');
  assert.equal(snapshot.entries[0].done, true);
  await saveEntry({ ...snapshot.entries[0], memoType: 'recorded', done: false }, false, false, snapshot);
  assert.equal((await loadPlanner()).entries[0].memoType, 'recorded');
});
