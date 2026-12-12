import test from 'node:test';
import assert from 'node:assert/strict';
import { memoAmount, monthlySummary, shiftMonth, summarizeSpending, validMonth } from '../app/planner/monthly-summary.ts';
import { memoDay } from '../app/planner/discord-format.ts';

const memo = (id, overrides = {}) => ({ id, kind: 'todo', title: id, date: '2026-12-02', category: '작업', done: false, memoType: 'recorded', ...overrides });

test('month selection crosses years, respects the Korean month boundary and rejects invalid input', () => {
  assert.equal(shiftMonth('2026-12', 1), '2027-01');
  assert.equal(shiftMonth('2027-01', -1), '2026-12');
  assert.equal(shiftMonth('0001-01', -1), '0001-01');
  assert.equal(shiftMonth('9999-12', 1), '9999-12');
  for (const month of ['', '2026-13', '2026-00', '2026-2', '0000-01']) assert.equal(validMonth(month), false);
  assert.equal(memoDay(new Date('2026-11-30T15:00:00Z')).slice(0, 7), '2026-12');
});

test('only performed memos count as activity; pending plans stay in the category denominator', () => {
  const summary = monthlySummary([
    memo('done', { memoType: 'planned', done: true }),
    memo('pending', { memoType: 'planned' }),
    memo('record', { category: '일상', done: true }),
    memo('next-day', { date: '2026-12-03', category: '일상' }),
    memo('previous-month', { date: '2026-11-30' }),
    memo('next-month', { date: '2027-01-01' }),
  ], '2026-12');
  assert.deepEqual([summary.total, summary.performed, summary.completed, summary.recorded, summary.pending, summary.activeDays], [4, 3, 1, 2, 1, 2]);
  const work = summary.categories.find(item => item.name === '작업');
  assert.deepEqual([work.total, work.performed, work.pending], [2, 1, 1]);
  assert.deepEqual(summary.scenes.flatMap(scene => scene.items.map(item => item.id)), ['done', 'record', 'next-day']);
});

test('legacy creation dates and explicit types use the same classification as the app and Discord', () => {
  const summary = monthlySummary([
    memo('old-plan', { memoType: undefined, createdOn: '2026-12-01' }),
    memo('old-record', { memoType: undefined, createdOn: '2026-12-02' }),
    memo('explicit-record', { createdOn: '2026-12-01' }),
    memo('explicit-plan', { memoType: 'planned', createdOn: '2026-12-02', done: true }),
    memo('uncategorized', { category: undefined }),
  ], '2026-12');
  assert.deepEqual([summary.performed, summary.pending, summary.completed, summary.recorded], [4, 1, 1, 3]);
  assert.deepEqual(summary.categories.map(item => item.name), ['작업']);
  assert.equal(summary.total, 5);
  assert.ok(summary.scenes.some(scene => scene.items.some(item => item.id === 'uncategorized')));
});

test('KRW amounts support commas, shorthand, currency signs, zero and refunds without changing text', () => {
  for (const [text, expected] of [
    ['점심 12,000원', 12000], ['선물(42680원 소비), 추가 기록 >> 문자', 42680],
    ['책 1.2만원', 12000], ['택시 1만 2천원', 12000], ['음식 2만 3500원', 23500],
    ['커피 4.5천원', 4500], ['₩12,000 결제', 12000], ['무료 0원', 0],
    ['환불 -5,000원', -5000], ['환불 ₩-12,000', -12000],
    ['환불 -₩12,000원', -12000], ['점심 12,000원, 식사 완료', 12000],
  ]) assert.equal(memoAmount(text), expected, text);
});

test('missing or ambiguous amounts are excluded rather than guessing or double-counting a total', () => {
  for (const title of ['3개 구입', '점심 12000', '$12.00', '정가 20,000원, 할인 5,000원', '커피 4,000원 + 점심 8,000원 = 12,000원', '12,34원', '₩12,34', '0.5원', '9007199254740992원', '1억 2,000만원', '1만 2천 300원']) {
    assert.equal(memoAmount(title), null, title);
  }
});

test('spending excludes pending purchases, counts unknown amounts separately and preserves zero', () => {
  const items = [
    memo('lunch', { title: '점심 12,000원' }),
    memo('book', { title: '책 1.5만원', memoType: 'planned', done: true }),
    memo('plan', { title: '노트북 150만원', memoType: 'planned' }),
    memo('refund', { title: '환불 -2,000원' }),
    memo('unknown', { title: '식료품' }),
    memo('free', { title: '쿠폰 0원' }),
  ];
  const original = structuredClone(items);
  const result = summarizeSpending(items);
  assert.deepEqual([result.total, result.count, result.counted, result.uncounted], [25000, 5, 4, 1]);
  assert.deepEqual(items, original);
});

test('month boundaries include overlapping events once, excluding midnight endings at the first day', () => {
  const summary = monthlySummary([
    { kind: 'event', id: 'trip', title: '여행', date: '2026-11-29', end: '2026-12-03', time: '' },
    { kind: 'event', id: 'ended', title: '이전 일정', date: '2026-11-30', end: '2026-12-01', time: '10:00', endTime: '00:00' },
    { kind: 'event', id: 'later', title: '다음 달', date: '2027-01-01', end: '2027-01-02', time: '' },
    { kind: 'note', id: 'note', title: '작업 회고', date: '2026-12-31', body: '내용' },
  ], '2026-12');
  assert.deepEqual(summary.scenes.map(scene => [scene.date, scene.items.map(item => item.id)]), [['2026-12-01', ['trip']], ['2026-12-31', ['note']]]);
  assert.equal(summary.activeDays, 0);
});

test('leap years, empty months and invalid months have explicit results', () => {
  assert.equal(monthlySummary([], '2024-02').days, 29);
  assert.equal(monthlySummary([], '2100-02').days, 28);
  const empty = monthlySummary([], '2026-12');
  assert.equal(empty.performed, 0);
  assert.deepEqual(empty.categories, []);
  assert.deepEqual(empty.scenes, []);
  assert.throws(() => monthlySummary([], '2026-13'), /올바른 월/);
});
