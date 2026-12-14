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

const wonNumber = String.raw`(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?`;
const wonValue = String.raw`${wonNumber}(?:\s*만(?:\s*${wonNumber}(?:\s*천)?)?|\s*천)?`;
const wonPattern = new RegExp(String.raw`(?<![\d.+\-−₩￦만천억조백십])(?<!\d,)(?:[+\-−]?\s*[₩￦]\s*[+\-−]?\s*${wonValue}(?!\d|[.,]\d)(?:\s*원)?|[+\-−]?\s*${wonValue}\s*원)`, "g");
const wonMarker = /[₩￦]\s*[+\-−]?\s*\d|\d\s*(?:[만천백십억조]\s*)?원/;

function parseWon(value: string) {
  let text = value.replace(/[₩￦원,\s]/g, "");
  const sign = /^[-−]/.test(text) ? -1 : 1;
  text = text.replace(/^[+\-−]/, "");
  const parts = text.match(/^(\d+(?:\.\d+)?)(만|천)?(?:(\d+(?:\.\d+)?)(천)?)?$/);
  if (!parts) return null;
  const amount = sign * (Number(parts[1]) * (parts[2] === "만" ? 10000 : parts[2] === "천" ? 1000 : 1)
    + Number(parts[3] ?? 0) * (parts[4] ? 1000 : 1));
  return Number.isSafeInteger(amount) ? amount : null;
}

// Keep each amount in source order so the review can explain the subtotal.
function memoSpending(title: string) {
  if (!wonMarker.test(title)) return null;
  const amounts: number[] = [];
  const invalid = { amounts: [], amount: null };
  let amount = 0;
  let end = 0;
  for (const match of title.matchAll(wonPattern)) {
    const before = title.slice(end, match.index);
    // Don't silently omit malformed prices or count just the tail of a compound.
    if (wonMarker.test(before) || /\d[\d.,]*\s*[억조만천백십]$/.test(before.trimEnd())) return invalid;
    const price = parseWon(match[0]);
    if (price === null || !Number.isSafeInteger(amount + price)) return invalid;
    amount += price;
    amounts.push(price);
    end = match.index + match[0].length;
  }
  if (!amounts.length || wonMarker.test(title.slice(end))) return invalid;
  return { amounts, amount };
}

export function memoAmount(title: string): number | null {
  return memoSpending(title)?.amount ?? null;
}

export const workCategories = ["작업", "업무"];

export function summarizeCategory(name: string, memos: Todo[]) {
  const completed = memos.filter(memo => memoStatus(memo) === "completed").length;
  const recorded = memos.filter(memo => memoStatus(memo) === "recorded").length;
  return { name, memos, total: memos.length, completed, recorded,
    performed: completed + recorded, pending: memos.length - completed - recorded };
}

export function summarizeSpending(memos: Todo[]) {
  const items = memos.flatMap(memo => {
    if (memoStatus(memo) === "pending") return [];
    const spending = memoSpending(memo.title);
    return spending ? [{ memo, ...spending }] : [];
  });
  const personal = items.filter(item => !item.memo.paidByOther);
  const counted = personal.filter(item => item.amount !== null);
  return { items, count: items.length, counted: counted.length, uncounted: personal.length - counted.length,
    excluded: items.length - personal.length,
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
  return { ...summarizeCategory("전체", memos), month, days, categories, spending: summarizeSpending(memos),
    activeDays: new Set(performed.map(memo => memo.date)).size,
    scenes: [...scenes].sort(([a], [b]) => a.localeCompare(b)).map(([date, items]) => ({ date, items })) };
}
