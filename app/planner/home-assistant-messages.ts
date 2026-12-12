import { todoCategory, type CalendarEvent, type Todo } from "./data.ts";
import { memoDay, memoStatus } from "./discord-format.ts";
import { condition, weatherStale, weatherTime, type City } from "./weather-data.ts";
import type { WeatherSnapshot } from "./weather-resource.ts";

type Topic = "plan" | "event" | "weather";
export type AssistantMessage = { id: string; text: string; category?: string };
export type AssistantTopics = { groups: { topic: Topic; messages: AssistantMessage[] }[]; fallback: AssistantMessage };
export type AssistantCursor = { topic?: Topic; ids: Partial<Record<Topic, string>> };

function dayName(day: string, today: string) {
  return day === today ? "오늘" : `${Number(day.slice(5, 7))}월 ${Number(day.slice(8, 10))}일`;
}
function clockLabel(time: string) {
  const [hour, minute] = time.split(":").map(Number);
  return `${hour}시${minute ? ` ${minute}분` : ""}`;
}

export function assistantTopics({ todos, events, day, weather, now = Date.now() }: {
  todos: Todo[]; events: CalendarEvent[]; day: string;
  weather?: { city: City; snapshot: WeatherSnapshot }; now?: number;
}): AssistantTopics {
  const today = memoDay(new Date(now));
  // Use calendar dates in UTC for weekday arithmetic; `today` is already Korean time.
  const saturday = new Date(`${today}T00:00:00Z`);
  saturday.setUTCDate(saturday.getUTCDate() + 6 - saturday.getUTCDay());
  const weekEnd = saturday.toISOString().slice(0, 10);
  const dayLabel = dayName(day, today);
  const plans = todos.filter(todo => todo.date === day && memoStatus(todo) === "pending")
    .map(todo => ({ id: todo.id, text: todo.title, category: todoCategory(todo) || undefined }));
  const appointments = events.filter(event => {
    // Reminders cover this calendar week (Sunday–Saturday), independently of the memo date.
    if (event.date > weekEnd) return false;
    // An all-day entry stays relevant through its inclusive final date.
    if (!event.time) return (event.end || event.date) >= today;
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(event.time)) return false;
    return Date.parse(`${event.date}T${event.time}:00+09:00`) > now;
  }).sort((a, b) => {
    const aDay = a.date < today ? today : a.date, bDay = b.date < today ? today : b.date;
    return aDay.localeCompare(bDay) || (a.time || "24:00").localeCompare(b.time || "24:00") || a.id.localeCompare(b.id);
  }).map(event => {
    const startLabel = dayName(event.date, today), end = event.end || event.date;
    let text: string;
    if (event.time) text = `${startLabel} ${clockLabel(event.time)}에 ‘${event.title}’ 약속이 있어요.`;
    else if (event.date < today) text = `${dayName(end, today)}까지 ‘${event.title}’ 일정이 이어져요.`;
    else if (end > event.date) text = `${startLabel}부터 ${dayName(end, today)}까지 ‘${event.title}’ 일정이 있어요.`;
    else text = `${startLabel} 캘린더에 ‘${event.title}’ 종일 일정이 있어요.`;
    return { id: event.id, text };
  });
  const weatherMessages: AssistantMessage[] = [];
  const snapshot = weather?.snapshot;
  const w = snapshot?.data;
  if (weather && snapshot && w && "temp" in w && !snapshot.error && !snapshot.stale
    && !weatherStale("weather", w, snapshot.fetchedAt, now)) {
    weatherMessages.push({ id: `${weather.city}:current`, text: `지금 ${weather.city} 기온은 ${w.temp}°예요. (${condition(w.code)})` });
    if (w.humidity !== null) weatherMessages.push({ id: `${weather.city}:humidity`, text: `지금 ${weather.city} 습도는 ${w.humidity}%예요.` });
    for (const notice of w.outlook) {
      const ahead = weatherTime(notice.at) - now;
      if (ahead <= 0 || ahead > 6 * 60 * 60 * 1000) continue;
      weatherMessages.push({ id: `${weather.city}:${notice.at}:${notice.label}`,
        text: `${dayName(notice.at.slice(0, 10), today)} ${clockLabel(notice.at.slice(11, 16))}에 ${notice.label} 예보가 있어요.` });
    }
  }
  return {
    groups: [{ topic: "plan", messages: plans }, { topic: "event", messages: appointments }, { topic: "weather", messages: weatherMessages }],
    fallback: { id: "empty", text: `${dayLabel}의 남은 계획과 이번 주에 안내할 일정이 없어요.` },
  };
}

export function nextAssistantMessage(topics: AssistantTopics, cursor: AssistantCursor) {
  const available = topics.groups.filter(group => group.messages.length);
  if (!available.length) return { message: topics.fallback, cursor };
  const group = available[(available.findIndex(group => group.topic === cursor.topic) + 1) % available.length];
  const message = group.messages[(group.messages.findIndex(item => item.id === cursor.ids[group.topic]) + 1) % group.messages.length];
  return { message, cursor: { topic: group.topic, ids: { ...cursor.ids, [group.topic]: message.id } } };
}
