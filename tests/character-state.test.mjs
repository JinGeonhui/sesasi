import test from 'node:test';
import assert from 'node:assert/strict';
import { createCharacterState } from '../app/planner/character-state.ts';
const label = { enabled: true, character: 'label' };
const smokey = { enabled: true, character: 'smokey' };
const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };

test('selection changes before saving and survives subscriber changes between routes', async () => {
  const ack = deferred(); let writes = 0;
  const state = createCharacterState({ load: async () => ({ value: JSON.stringify(label), revision: 2 }), save: async () => { writes++; return ack.promise; } });
  await state.load();
  const unsubscribe = state.subscribe(() => {});
  const save = state.save(smokey);
  unsubscribe();
  assert.deepEqual(state.getSnapshot().selection, smokey);
  assert.equal(state.getSnapshot().pending, true);
  await state.load();
  assert.equal(await state.save(label), false);
  assert.equal(writes, 1);
  ack.resolve(3);
  assert.equal(await save, true);
  assert.equal(state.getSnapshot().revision, 3);
  assert.equal(state.getSnapshot().pending, false);
});

test('failure restores the previous figure, retains an explanation after route reload, and supports retry', async () => {
  let fail = true;
  const state = createCharacterState({ load: async () => ({ value: JSON.stringify(label), revision: 2 }), save: async () => { if (fail) throw Error('offline'); return 3; } });
  await state.load();
  assert.equal(await state.save(smokey), false);
  assert.deepEqual(state.getSnapshot().selection, label);
  await state.load();
  assert.match(state.getSnapshot().error, /이전 모습/);
  fail = false;
  assert.equal(await state.save(smokey), true);
  assert.equal(state.getSnapshot().error, '');
});

test('a stale in-flight read cannot replace the just-selected character', async () => {
  let slow = false;
  const read = deferred(), ack = deferred();
  const state = createCharacterState({ load: async () => slow ? read.promise : { value: JSON.stringify(label), revision: 1 }, save: () => ack.promise });
  await state.load(); slow = true;
  const stale = state.load(), save = state.save(smokey);
  read.resolve({ value: JSON.stringify(label), revision: 1 });
  await stale;
  assert.deepEqual(state.getSnapshot().selection, smokey);
  ack.resolve(2); await save;
  assert.deepEqual(state.getSnapshot().selection, smokey);
});
