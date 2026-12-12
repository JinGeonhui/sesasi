import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { parseAction, actionMenu, createDiscordActions } from '../supabase/functions/_shared/discord-actions.ts';
const owner = '11111111-0000-0000-0000-000000000001', other = '11111111-0000-0000-0000-000000000002';
const id = '11111111-1111-4111-8111-111111111111';
const now = Date.parse('2026-11-21T15:10:00Z');
const env = key => key === 'DISCORD_OWNER_USER_ID' ? owner : undefined;
test('check and trash menus omit missing or retired category labels', () => {
  for (const mode of ['check', 'trash']) {
    const menu = actionMenu({ id, mode, day: '2026-12-12', items: [
      { key: 'one', title: '계획', category: '', planned: true, done: false },
      { key: 'two', title: '옛 메모', category: '미분류', planned: true, done: false },
    ] });
    assert.deepEqual(menu.components[0].components[0].options.map(option => option.label), ['1. 계획', '2. 옛 메모']);
  }
});
test('action requests use KST today, validate explicit dates and reject forged component shapes', () => {
  assert.deepEqual(parseAction(2, { name: 'check' }, now, '2026-11-20'), { kind: 'open', mode: 'check', day: '2026-11-22' });
  assert.equal(parseAction(2, { name: 'trash', options: [{ name: 'date', type: 3, value: '2026.11.21' }] }, now, '2026-11-20').day, '2026-11-21');
  for (const value of ['2026-02-30','2026-11-19','yesterday']) assert.throws(() => parseAction(2, { name: 'check', options: [{ name: 'date', type: 3, value }] }, now, '2026-11-20'));
  const data = { custom_id: `memoact:pick:${id}:0`, component_type: 3, values: ['25'] };
  assert.deepEqual(parseAction(3, data, now), { kind: 'pick', session: id, index: 25 });
  for (const change of [{ values: ['0','1'] }, { values: ['-1'] }, { values: ['entry-key'] }, { component_type: 2 }, { custom_id: 'invalid' }]) assert.throws(() => parseAction(3, { ...data, ...change }, now));
});
test('selection menus paginate beyond 25 records with short, distinct values and bounded labels', () => {
  const session = { id, mode: 'check', day: '2026-11-22', items: Array.from({ length: 51 }, (_, i) => ({ key: `key-${i}`, title: '가'.repeat(120), category: '작업', planned: true, done: false })) };
  for (let page = 0; page < 3; page++) {
    const menu = actionMenu(session, page);
    const select = menu.components[0].components[0];
    assert.equal(select.options.length, page === 2 ? 1 : 25);
    assert.equal(select.options[0].value, String(page * 25));
    assert.ok(select.options.every(option => option.label.length <= 100));
    assert.ok(select.custom_id.length <= 100);
    assert.equal(menu.dismiss, false);
  }
  assert.throws(() => actionMenu(session, 3));
});
test('real PostgreSQL: owner isolation, planned-only checks, confirmation, CAS, tombstones, expiry and replay', async t => {
  const db = new PGlite(); t.after(() => db.close());
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create schema private; create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    grant usage on schema auth to authenticated;`);
  for (const name of ['20261119000100_account_records.sql', '20261122000100_discord_actions.sql', '20261122000200_discord_pending_checks.sql']) await db.exec(await readFile(new URL(`../supabase/migrations/${name}`, import.meta.url), 'utf8'));
  await db.query('insert into auth.users values ($1),($2)', [owner, other]);
  const todo = (key, extra = {}) => ({ id: key, kind: 'todo', title: key, date: '2026-11-22', memoType: 'planned', done: false, createdOn: '2026-11-21', order: key, ...extra });
  for (const entry of [todo('a'), todo('b', { done: true }), todo('c', { memoType: 'recorded' }), todo('d', { date: '2026-11-23' })]) await db.query('insert into public.sesasi_records(user_id,collection,key,value) values($1,\'entries\',$2,$3)', [owner, entry.id, JSON.stringify(entry)]);
  const adapter = { rpc: async (name, args) => {
    const entries = Object.entries(args);
    try {
      const result = await db.query(`select public.${name}(${entries.map(([key], i) => `${key} => $${i+1}`).join(',')}) as data`, entries.map(([,value]) => typeof value === 'object' ? JSON.stringify(value) : value));
      return { data: result.rows[0].data, error: null };
    } catch (error) { return { data: null, error: { message: error.message } }; }
  } };
  let flushed = 0, failFlush = false;
  const run = createDiscordActions(env, adapter, async () => { flushed++; if (failFlush) throw Error(); return Response.json({ pending: false }); });
  const sessionOf = menu => menu.components[0].components[0].custom_id.split(':')[2];
  const open = async mode => run({ kind: 'open', mode, day: '2026-11-22' });
  const record = async key => (await db.query('select value,revision from public.sesasi_records where user_id=$1 and key=$2', [owner,key])).rows[0];
  await db.exec('set role service_role');
  let menu = await open('check'), session = sessionOf(menu);
  assert.equal(menu.components[0].components[0].options.length, 1);
  const otherRead = await adapter.rpc('sesasi_discord_action_read', { p_user: other, p_session: session });
  assert.equal(otherRead.data, null);
  const otherWrite = await adapter.rpc('sesasi_discord_action_apply', { p_user: other, p_session: session, p_action: 'check', p_index: 0 });
  assert.match(otherWrite.error.message, /ACTION_EXPIRED/);
  await run({ kind: 'pick', session, index: 0 });
  await db.exec('reset role');
  assert.equal((await record('a')).value.done, true);
  assert.equal((await record('a')).revision, 2);
  await db.exec('set role service_role');
  assert.equal((await adapter.rpc('sesasi_discord_action_apply', { p_user: owner, p_session: session, p_action: 'check', p_index: 0 })).data, 'duplicate');
  await assert.rejects(run({ kind: 'pick', session, index: 0 }), /ACTION_EXPIRED/);
  menu = await open('check');
  assert.deepEqual(menu.components, []);
  await db.exec('reset role'); assert.equal((await record('a')).value.done, true);
  // A pre-upgrade receipt for a completed plan must also fail in the database.
  const completed = await record('b');
  await db.exec('set role service_role');
  await adapter.rpc('sesasi_discord_action_create', { p_user: owner, p_session: id, p_mode: 'check', p_day: '2026-11-22', p_items: [{ key: 'b', revision: completed.revision, planned: true, done: true }] });
  await assert.rejects(run({ kind: 'pick', session: id, index: 0 }), /INVALID_ACTION/);
  const rejected = await adapter.rpc('sesasi_discord_action_apply', { p_user: owner, p_session: id, p_action: 'check', p_index: 0 });
  assert.match(rejected.error.message, /INVALID_ACTION/);
  menu = await open('trash'); session = sessionOf(menu);
  assert.equal(menu.components[0].components[0].options.length, 3);
  await assert.rejects(run({ kind: 'trash', session, index: 2 }), /INVALID_ACTION/);
  const beforeFlush = flushed;
  const confirm = await run({ kind: 'pick', session, index: 2 });
  assert.match(confirm.content, /삭제할까요/); assert.equal(flushed, beforeFlush);
  await assert.rejects(run({ kind: 'trash', session, index: 1 }), /INVALID_ACTION/);
  failFlush = true;
  const removed = await run({ kind: 'trash', session, index: 2 });
  assert.equal(removed.dismiss, false); assert.match(removed.content, /지연/);
  await db.exec('reset role'); assert.equal((await record('c')).value, null);
  await db.exec('set role service_role');
  menu = await open('trash'); session = sessionOf(menu);
  await run({ kind: 'pick', session, index: 0 });
  await db.exec('reset role');
  await db.query('update public.sesasi_records set revision=revision+1 where user_id=$1 and key=\'a\'', [owner]);
  await db.exec('set role service_role');
  await assert.rejects(run({ kind: 'trash', session, index: 0 }), /RECORD_CONFLICT/);
  await run({ kind: 'cancel', session, index: 0 });
  await assert.rejects(run({ kind: 'trash', session, index: 0 }), /ACTION_EXPIRED/);
  menu = await open('trash'); session = sessionOf(menu);
  await db.exec('reset role');
  await db.query('update private.sesasi_discord_actions set expires_at=now()-interval \'1 minute\' where id=$1', [session]);
  await db.exec('set role service_role'); await assert.rejects(run({ kind: 'pick', session, index: 0 }), /ACTION_EXPIRED/);
  const empty = await run({ kind: 'open', mode: 'check', day: '2026-11-24' });
  assert.deepEqual(empty.components, []); assert.match(empty.content, /없습니다/);
  for (const role of ['anon','authenticated']) {
    await db.exec(`reset role; set role ${role}`);
    for (const [name,args] of [
      ['records', { p_day: '2026-11-22' }], ['read', { p_session: session }],
      ['create', { p_session: id, p_mode: 'check', p_day: '2026-11-22', p_items: [] }],
      ['apply', { p_session: session, p_action: 'cancel', p_index: 0 }],
    ]) assert.match((await adapter.rpc(`sesasi_discord_action_${name}`, { p_user: owner, ...args })).error.message, /permission denied/);
  }
});

test('old check menus hide completed and recorded items while preserving selection IDs; trash shows explicit types', () => {
  const items = [
    { title: '계획 A', category: '작업', planned: true, done: false },
    { title: '완료 B', category: '작업', planned: true, done: true },
    { title: '기록 C', category: '일상', planned: false, done: false },
    { title: '계획 D', category: '작업', planned: true, done: false },
    { title: '옛 기록 E', category: '일상', planned: false, done: true },
  ];
  const check = actionMenu({ id, mode: 'check', day: '2026-11-22', items });
  const options = check.components[0].components[0].options;
  assert.deepEqual(options.map(x => x.value), ['0', '3']);
  assert.deepEqual(options.map(x => x.label), ['1. [작업] 계획 A', '2. [작업] 계획 D']);
  const trash = actionMenu({ id, mode: 'trash', day: '2026-11-22', items }).components[0].components[0].options;
  assert.deepEqual(trash.map(x => x.value), ['0','1','2','3','4']);
  assert.deepEqual(trash.map(x => x.label.split(' ')[0]), ['1.','-','-','2.','-']);
  assert.deepEqual(trash.map(x => x.description), ['미완료 계획','완료한 계획','수행 기록','미완료 계획','수행 기록']);
  assert.equal(parseAction(2, { name: 'trash' }, now, '2026-11-20').day, '2026-11-22');
});
