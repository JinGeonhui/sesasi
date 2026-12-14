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

test('multiple explicit amounts are added in order, including refunds and repeated prices', () => {
  for (const [text, expected] of [
    ['결제(상품 40만원, 배송 1600원)', 401600],
    ['커피 4,000원 + 점심 8,000원', 12000],
    ['교통비 1,600원,1,600원', 3200],
    ['₩12,000, 2천원 / 환불 -500원', 13500],
    ['정가 20,000원, 할인 -5,000원', 15000],
    ['구입 1.2만원 환불 −12,000원', 0],
  ]) assert.equal(memoAmount(text), expected, text);
});

test('missing or malformed amounts are excluded without silently summing only part of a memo', () => {
  for (const title of ['3개 구입', '점심 12000', '$12.00', '12,34원', '₩12,34', '0.5원', '9007199254740992원', '1억 2,000만원', '1만 2천 300원', '2천원, 12,34원', '1억 2,000만원 + 500원', '9007199254740991원 + 1원']) {
    assert.equal(memoAmount(title), null, title);
  }
});

test('monthly spending uses completed plans and records across all categories, including no category', () => {
  const day = '2026-12-14';
  const entries = [
    memo('a', { date: day, category: '개인', title: '결제(50만원, 카드)' }),
    memo('b', { date: day, category: undefined, title: '식사(점심 18200원)' }),
    memo('c', { date: day, category: '업무', title: '결제(상품 40만원, 배송 1600원)', memoType: 'planned', done: true }),
    memo('d', { date: day, category: '업무', title: '회의 2시' }),
    memo('e', { date: day, title: '장보기 3만원', memoType: 'planned' }),
    memo('f', { date: '2026-11-30', title: '책 2만원' }),
    { kind: 'note', id: 'g', date: day, title: '참고 자료 5만원', body: '' },
    { kind: 'event', id: 'h', date: day, end: day, title: '예약 3만원', time: '' },
  ];
  const { spending } = monthlySummary(entries, '2026-12');
  assert.deepEqual(spending.items.map(({ memo, amount }) => [memo.id, amount]), [['a', 500000], ['b', 18200], ['c', 401600]]);
  assert.deepEqual(spending.items[2].amounts, [400000, 1600]);
  assert.equal(spending.items[2].memo, entries[2]);
  assert.deepEqual([spending.total, spending.count, spending.uncounted], [919800, 3, 0]);

  const reopened = entries.map(entry => entry.id === 'c' ? { ...entry, done: false } : entry);
  assert.equal(monthlySummary(reopened, '2026-12').spending.total, 518200);

  const paidByOther = entries.map(entry => entry.id === 'a' ? { ...entry, paidByOther: true } : entry);
  const review = monthlySummary(paidByOther, '2026-12');
  assert.deepEqual([review.spending.total, review.spending.counted, review.spending.excluded, review.spending.uncounted], [419800, 2, 1, 0]);
  assert.equal(review.spending.items[0].amount, 500000);
  assert.equal(review.spending.items[0].memo, paidByOther[0]);
  assert.equal(review.performed, 4);
  assert.equal(review.categories.find(group => group.name === '개인').performed, 1);
  assert.ok(review.scenes[0].items.includes(paidByOther[0]));
  assert.equal(monthlySummary(entries, '2026-12').spending.total, 919800);
});

test('paid-by-other plans and records remain visible without contributing to totals or missing-price warnings', () => {
  const entries = [
    memo('a', { title: '결제 40만원, 배송 1,600원', paidByOther: true, memoType: 'planned', done: true }),
    memo('b', { title: '환불 -2천원', paidByOther: true, category: undefined }),
    memo('c', { title: '가격 12,34원', paidByOther: true }),
    memo('d', { title: '예약 5천원', paidByOther: true, memoType: 'planned' }),
    memo('e', { title: '산책 30분', paidByOther: true }),
  ];
  const spending = summarizeSpending(entries);
  assert.deepEqual([spending.total, spending.count, spending.counted, spending.excluded, spending.uncounted], [0, 3, 0, 3, 0]);
  assert.deepEqual(spending.items.map(item => item.amount), [401600, -2000, null]);
  assert.deepEqual(spending.items[0].amounts, [400000, 1600]);
  assert.equal(summarizeSpending([{ ...entries[0], paidByOther: false }]).total, 401600);
  assert.equal(summarizeSpending([memo('f', { title: '엄마 카드 대신 계산 1만원' })]).total, 10000);
});

test('ordinary records do not become purchases or amount warnings', () => {
  const { spending } = monthlySummary([
    memo('walk', { title: '산책 30분' }),
    memo('meeting', { title: '오후 3시 회의' }),
    memo('reading', { title: '독서' }),
    memo('count', { title: '회원 2명, 12,000보' }),
  ], '2026-12');
  assert.deepEqual([spending.items, spending.count, spending.uncounted, spending.total], [[], 0, 0, 0]);
});

test('spending excludes pending purchases, flags invalid amounts separately and preserves zero', () => {
  const items = [
    memo('lunch', { title: '점심 12,000원' }),
    memo('book', { title: '책 1.5만원', memoType: 'planned', done: true }),
    memo('plan', { title: '노트북 150만원', memoType: 'planned' }),
    memo('refund', { title: '환불 -2,000원' }),
    memo('unknown', { title: '식료품 12,34원' }),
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
