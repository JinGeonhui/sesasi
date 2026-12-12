import { compareTodos, todoCategory, type CalendarEvent, type Entry, type Todo } from "./data.ts";
import { memoStatus } from "./discord-format.ts";

export function validMonth(value: string) {
  return /^(?!0000)\d{4}-(0[1-9]|1[0-2])$/.test(value);
}

export function shiftMonth(month: string, offset: number) {
  if (!validMonth(month)) return month;
  const [year, number] = month.split("-").map(Number);
  const index = year * 12 + number - 1 + offset;
  const result = `${String(Math.floor(index / 12)).padStart(4, "0")}-${String(index % 12 + 1).padStart(2, "0")}`;
  return validMonth(result) ? result : month;
}

// Read a single, explicit KRW amount for the review only. The memo remains plain
// text; multiple amounts (prices, discounts, totals) need the author's review.
export function memoAmount(title: string): number | null {
  const number = String.raw`(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?`;
  const value = String.raw`${number}(?:\s*만(?:\s*${number}(?:\s*천)?)?|\s*천)?`;
  const pattern = new RegExp(String.raw`(?<![\d.,+\-−₩￦만천억조백십])(?:[+\-−]?\s*[₩￦]\s*[+\-−]?\s*${value}(?![\d.,])(?:\s*원)?|[+\-−]?\s*${value}\s*원)`, "g");
  const matches = [...title.matchAll(pattern)];
  if (matches.length !== 1) return null;
  // An unsupported compound amount must not turn into its last numeric part.
  if (/\d[\d.,]*\s*[억조만천백십]$/.test(title.slice(0, matches[0].index).trimEnd())) return null;
  let text = matches[0][0].replace(/[₩￦원,\s]/g, "");
  const sign = /^[-−]/.test(text) ? -1 : 1;
  text = text.replace(/^[+\-−]/, "");
  const parts = text.match(/^(\d+(?:\.\d+)?)(만|천)?(?:(\d+(?:\.\d+)?)(천)?)?$/);
  if (!parts) return null;
  const amount = sign * (Number(parts[1]) * (parts[2] === "만" ? 10000 : parts[2] === "천" ? 1000 : 1)
    + Number(parts[3] ?? 0) * (parts[4] ? 1000 : 1));
  return Number.isSafeInteger(amount) ? amount : null;
}

export const spendingCategories = ["소비", "지출"];
export const workCategories = ["작업", "업무"];

export function summarizeCategory(name: string, memos: Todo[]) {
  const completed = memos.filter(memo => memoStatus(memo) === "completed").length;
  const recorded = memos.filter(memo => memoStatus(memo) === "recorded").length;
  return { name, memos, total: memos.length, completed, recorded,
    performed: completed + recorded, pending: memos.length - completed - recorded };
}

export function summarizeSpending(memos: Todo[]) {
  const items = memos.filter(memo => memoStatus(memo) !== "pending")
    .map(memo => ({ memo, amount: memoAmount(memo.title) }));
  const counted = items.filter(item => item.amount !== null);
  return { items, count: items.length, counted: counted.length, uncounted: items.length - counted.length,
    total: counted.reduce((sum, item) => sum + item.amount!, 0) };
}

export function monthlySummary(entries: Entry[], month: string) {
  if (!validMonth(month)) throw new Error("올바른 월을 선택해 주세요.");
  const start = `${month}-01`;
  const [year, number] = month.split("-").map(Number);
  const days = number === 2 ? (year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0) ? 29 : 28)
    : [4, 6, 9, 11].includes(number) ? 30 : 31;
  const end = `${month}-${days}`;
  const memos = entries.filter((entry): entry is Todo => entry.kind === "todo" && entry.date >= start && entry.date <= end).sort(compareTodos);
  const groups = new Map<string, Todo[]>();
  for (const memo of memos) {
    const category = todoCategory(memo);
    if (!category) continue;
    groups.set(category, [...(groups.get(category) ?? []), memo]);
  }
  const categories = [...groups].map(([name, items]) => summarizeCategory(name, items))
    .sort((a, b) => b.performed - a.performed || b.total - a.total || a.name.localeCompare(b.name, "ko"));
  const performed = memos.filter(memo => memoStatus(memo) !== "pending");
  const events = entries.filter((entry): entry is CalendarEvent => entry.kind === "event" && entry.date <= end && entry.end >= start
    && !(entry.end === start && entry.date < start && entry.endTime === "00:00"));
  const notes = entries.filter((entry): entry is Extract<Entry, { kind: "note" }> => entry.kind === "note" && entry.date >= start && entry.date <= end);
  const scenes = new Map<string, Entry[]>();
  for (const entry of [...performed, ...events, ...notes]) {
    const date = entry.date < start ? start : entry.date;
    scenes.set(date, [...(scenes.get(date) ?? []), entry]);
  }
  return { ...summarizeCategory("전체", memos), month, days, categories, activeDays: new Set(performed.map(memo => memo.date)).size,
    scenes: [...scenes].sort(([a], [b]) => a.localeCompare(b)).map(([date, items]) => ({ date, items })) };
}
