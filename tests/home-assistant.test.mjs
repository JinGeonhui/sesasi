import test from 'node:test';
import assert from 'node:assert/strict';
import { assistantTopics, nextAssistantMessage } from '../app/planner/home-assistant-messages.ts';

const day = '2026-12-05';
const now = Date.parse(`${day}T21:00:00+09:00`);
const todo = (id, extra = {}) => ({ id, kind: 'todo', title: id, date: day, done: false, memoType: 'planned', ...extra });
const event = (id, time, extra = {}) => ({ id, kind: 'event', title: id, date: day, end: day, time, ...extra });
const weather = (extra = {}) => ({ city: '광주', snapshot: {
  data: { temp: 4, code: 61, humidity: 85, high: 8, low: -1, time: `${day}T21:00`, outlook: [] },
  fetchedAt: now, pending: false, slow: false, stale: false, error: null, retryAt: null, ...extra,
} });
const topics = (extra = {}) => assistantTopics({ todos: [], events: [], day, now, ...extra });
const messages = (result, topic) => result.groups.find(group => group.topic === topic).messages;

test('plan messages preserve text and include only the selected day’s pending plans', () => {
  const result = topics({ todos: [
    todo('pending', { title: '책 (20쪽), 정리 >> 복습', category: '공부' }),
    todo('done', { done: true }), todo('record', { memoType: 'recorded' }),
    todo('tomorrow', { date: '2026-12-06' }),
  ] });
  assert.deepEqual(messages(result, 'plan'), [{ id: 'pending', text: '책 (20쪽), 정리 >> 복습', category: '공부' }]);
});

test('at 21:00 timed appointments exclude passed starts and next-week Sunday', () => {
  const result = topics({ events: [
    event('22시 약속', '22:00'), event('21시 반 약속', '21:30'),
    event('지난 약속', '20:00'), event('지금 시작', '21:00'),
    event('진행 중', '20:00', { endTime: '23:00' }),
    event('여행 중', '10:00', { date: '2026-12-04', end: '2026-12-06' }),
    event('잘못된 시간', '29:00'), event('내일 약속', '22:00', { date: '2026-12-06', end: '2026-12-06' }),
  ] });
  assert.deepEqual(messages(result, 'event').map(item => item.id), ['21시 반 약속', '22시 약속']);
  assert.equal(messages(result, 'event')[0].text, '오늘 21시 30분에 ‘21시 반 약속’ 약속이 있어요.');
  const later = topics({ now: now + 31 * 60000, events: [event('past', '21:30'), event('future', '22:00')] });
  assert.deepEqual(messages(later, 'event').map(item => item.id), ['future']);
});

test('default all-day calendar entries and ongoing all-day periods are not silently skipped', () => {
  const events = [event('종일 일정', ''), event('기간 일정', '', { date: '2026-12-04', end: '2026-12-06' }),
    event('끝난 일정', '', { date: '2026-12-03', end: '2026-12-04' }),
    event('내일 종일 일정', '', { date: '2026-12-06', end: '2026-12-06' })];
  const result = messages(topics({ events }), 'event');
  assert.deepEqual(new Set(result.map(item => item.id)), new Set(['종일 일정', '기간 일정']));
  assert.equal(result.find(item => item.id === '종일 일정').text, '오늘 캘린더에 ‘종일 일정’ 종일 일정이 있어요.');
  assert.match(result.find(item => item.id === '기간 일정').text, /12월 6일까지.*일정이 이어져요/);
  assert.equal(result.some(item => item.id === '내일 종일 일정'), false);
  assert.deepEqual(messages(topics({ events, now: now + 2 * 86400000 }), 'event'), []);
});

test('calendar reminders follow real time independently of the memo date selection', () => {
  const events = [event('오늘 밤', '22:00'), event('내일 점심', '12:00', { date: '2026-12-06', end: '2026-12-06' })];
  for (const selectedDay of ['2026-12-04', '2026-12-05', '2026-12-06', '2026-12-10']) {
    const result = messages(topics({ day: selectedDay, events }), 'event');
    assert.deepEqual(result.map(item => item.id), ['오늘 밤']);
    assert.match(result[0].text, /^오늘 22시/);
  }
});

test('the Korean midnight boundary is independent of the browser timezone', () => {
  const result = topics({ day: '2026-12-06', now: Date.parse('2026-12-05T15:00:00Z'),
    events: [event('자정', '00:00', { date: '2026-12-06' }), event('자정 이후', '00:01', { date: '2026-12-06' })],
  });
  assert.deepEqual(messages(result, 'event').map(item => item.id), ['자정 이후']);
  assert.match(messages(result, 'event')[0].text, /^오늘 0시 1분/);
});

test('Thursday reminders stop at this Saturday, not seven days later', () => {
  const current = Date.parse('2026-12-03T21:00:00+09:00');
  const events = [
    event('목요일 밤', '22:00', { date: '2026-12-03', end: '2026-12-03' }),
    event('토요일 밤', '23:59', { date: '2026-12-05', end: '2026-12-05' }),
    event('다음 주 일요일', '00:00', { date: '2026-12-06', end: '2026-12-06' }),
    event('다음 주 월요일', '00:00', { date: '2026-12-07', end: '2026-12-07' }),
    event('다음 주 수요일', '12:00', { date: '2026-12-09', end: '2026-12-09' }),
    event('다음 주 종일', '', { date: '2026-12-07', end: '2026-12-07' }),
  ];
  const result = messages(topics({ day: '2026-12-09', now: current, events }), 'event');
  assert.deepEqual(result.map(item => item.id), ['목요일 밤', '토요일 밤']);
});

test('the week advances at Korean Sunday midnight, including the month boundary', () => {
  const events = [
    event('토요일 종일', '', { date: '2026-11-28', end: '2026-11-28' }),
    event('일요일 종일', '', { date: '2026-11-29', end: '2026-11-29' }),
    event('새 주 토요일', '12:00', { date: '2026-12-05', end: '2026-12-05' }),
    event('다다음 주', '12:00', { date: '2026-12-06', end: '2026-12-06' }),
  ];
  const saturday = messages(topics({ now: Date.parse('2026-11-28T14:59:59Z'), events }), 'event');
  assert.deepEqual(saturday.map(item => item.id), ['토요일 종일']);
  const sunday = messages(topics({ now: Date.parse('2026-11-28T15:00:00Z'), events }), 'event');
  assert.deepEqual(sunday.map(item => item.id), ['일요일 종일', '새 주 토요일']);
});

test('ongoing all-day periods that overlap this week remain included across year boundaries', () => {
  const events = [
    event('이번 주에 걸친 여행', '', { date: '2026-12-27', end: '2027-01-06' }),
    event('이번 주 토요일', '', { date: '2027-01-02', end: '2027-01-02' }),
    event('다음 주 시작', '', { date: '2027-01-03', end: '2027-01-08' }),
    event('끝난 기간', '', { date: '2026-12-25', end: '2026-12-30' }),
  ];
  const result = messages(topics({ now: Date.parse('2026-12-31T21:00:00+09:00'), events }), 'event');
  assert.deepEqual(result.map(item => item.id), ['이번 주에 걸친 여행', '이번 주 토요일']);
});

test('weather uses actual values and only forecasts still within the next six hours', () => {
  const current = weather();
  current.snapshot.data.outlook = [
    { at: `${day}T20:00`, label: '눈', hour: 20, tomorrow: false },
    { at: `${day}T22:00`, label: '비', hour: 22, tomorrow: false },
    { at: '2026-12-06T01:00', label: '눈', hour: 1, tomorrow: true },
    { at: '2026-12-06T08:00', label: '안개', hour: 8, tomorrow: true },
  ];
  const result = messages(topics({ day: '2026-12-10', weather: current }), 'weather');
  assert.deepEqual(result.map(item => item.text), [
    '지금 광주 기온은 4°예요. (비)', '지금 광주 습도는 85%예요.',
    '오늘 22시에 비 예보가 있어요.', '12월 6일 1시에 눈 예보가 있어요.',
  ]);
});

test('unavailable, failed or aged weather is skipped instead of being presented as current', () => {
  for (const item of [undefined, weather({ data: null }), weather({ error: 'network' }), weather({ stale: true })]) {
    assert.deepEqual(messages(topics({ weather: item }), 'weather'), []);
  }
  assert.deepEqual(messages(topics({ weather: weather(), now: now + 16 * 60000 }), 'weather'), []);
  const current = weather();
  current.snapshot.data.humidity = null;
  assert.equal(messages(topics({ weather: current }), 'weather').length, 1);
});

test('topics alternate and retain their own next item even when many plans remain', () => {
  const result = topics({ todos: [todo('plan-1'), todo('plan-2')], events: [event('event-1', '22:00'), event('event-2', '23:00')], weather: weather() });
  let cursor = { ids: {} };
  const ids = [];
  for (let i = 0; i < 7; i++) {
    const next = nextAssistantMessage(result, cursor);
    ids.push(next.message.id);
    cursor = next.cursor;
  }
  assert.deepEqual(ids, ['plan-1', 'event-1', '광주:current', 'plan-2', 'event-2', '광주:humidity', 'plan-1']);
  const changed = topics({ events: [event('event-2', '23:00')] });
  assert.equal(nextAssistantMessage(changed, cursor).message.id, 'event-2');
});

test('an empty day still has a truthful fallback', () => {
  assert.equal(nextAssistantMessage(topics(), { ids: {} }).message.text, '오늘의 남은 계획과 이번 주에 안내할 일정이 없어요.');
});
