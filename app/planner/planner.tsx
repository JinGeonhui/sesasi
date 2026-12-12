"use client";

import Link from "next/link";
import CategoryManager from "./category-manager";
import { addCategory, deleteCategory, loadPlanner, saveEntry, type PlannerSnapshot } from "./planner-store";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import Calendar, { weekdays } from "./calendar";
import { compareTodos, todoCategory, type Todo, dateKey, formatDay, kindNames, localDate, onDay, shift, type Entry, type Kind } from "./data";
import { EventAgenda, TodoList, TodosView } from "./entry-lists";
import EntryEditor from "./entry-editor";
import { compareWorkNotes } from '../../supabase/functions/_shared/note-graph';
import WorkNotesView from './work-notes-view';
import WeatherCard from "./weather";
import PlannerNavigation from "./navigation";
import { Icon } from "./icons";
import { DiscordMemoStatus } from "./discord-sync";
import DeleteMemoDialog from "./delete-memo-dialog";
import { memoStatus } from "./discord-format";
import MonthlyReview from "./monthly-review";
import { useCharacterPreference } from './character-preference';
import { characterThemes } from './character-themes';
import HomeAssistant from "./home-assistant";
import { HomeWeatherProvider } from "./home-weather";
import "./home-lobby.css";

type Tab = "overview" | "history" | "categories" | "monthly" | Kind;
const tabs: Record<Tab, string> = { overview: "홈", event: "캘린더", todo: "할 일", note: "작업 메모", history: "기록", categories: "카테고리 관리", monthly: "한 달 살이" };
function WeekPicker({ day, today, onSelect }: { day: string; today: string; onSelect: (day: string) => void }) {
  const date = localDate(day);
  const sunday = shift(date, -date.getDay());
  return <div className="db-week" role="group" aria-label="주간 날짜 선택">{weekdays.map((w, i) => {
    const item = shift(sunday, i), key = dateKey(item);
    return <button key={w} data-weekday={i} aria-label={key} aria-current={key === today ? "date" : undefined} aria-pressed={key === day} onClick={() => onSelect(key)}>
      <span>{key === today ? "오늘" : w}</span><b>{item.getDate()}</b>
    </button>;
  })}</div>;
}

export default function Planner({ tab }: { tab: Tab }) {
  const character = useCharacterPreference();
  const [today, setToday] = useState("");
  const [selectedDay, setDay] = useState("");
  const day = selectedDay || today;
  const [snapshot, setSnapshot] = useState<PlannerSnapshot | null>(null);
  const entries = snapshot?.entries ?? [];
  const catalog = snapshot?.catalog ?? new Map<string, string>();
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const loadSequence = useRef(0);
  const [editor, updateEditor] = useState<{kind: Kind; entry?: Entry; after?: Todo} | null>(null);
  const editorSnapshot = useRef<PlannerSnapshot | null>(null);
  const [deleting, setDeleting] = useState<{ todo: Todo; snapshot: PlannerSnapshot } | null>(null);
  const setEditor = (value: typeof editor) => { if (value) editorSnapshot.current = snapshot; updateEditor(value); };
  const [error, setError] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<string | null>(null);
  const [eventFilter, setEventFilter] = useState("선택한 날짜");
  async function reload() {
    const sequence = ++loadSequence.current;
    const next = await loadPlanner();
    if (sequence === loadSequence.current) { setSnapshot(next); setError(""); }
  }
  useEffect(() => {
    const updateDay = () => setToday(dateKey(new Date()));
    let alive = true;
    const sequenceRef = loadSequence;
    queueMicrotask(() => { if (alive) updateDay(); });
    const load = () => { if (!savingRef.current) void reload().catch(err => setError(err.message)); };
    const visible = () => { if (document.visibilityState === "visible") load(); };
    load();
    const timer = setInterval(() => { updateDay(); visible(); }, 30000);
    window.addEventListener("sesasi-planner-change", load);
    window.addEventListener("focus", load);
    window.addEventListener("online", load);
    document.addEventListener("visibilitychange", visible);
    return () => { alive = false; ++sequenceRef.current; clearInterval(timer); window.removeEventListener("sesasi-planner-change", load); window.removeEventListener("focus", load); window.removeEventListener("online", load); document.removeEventListener("visibilitychange", visible); };
  }, []);

  async function mutate(operation: (current: PlannerSnapshot) => Promise<unknown>) {
    if (!snapshot || savingRef.current) throw new Error("저장이 끝날 때까지 기다려 주세요.");
    savingRef.current = true; setSaving(true); ++loadSequence.current;
    try {
      await operation(snapshot);
      // A successful write stays successful even if the following refresh fails.
      try { await reload(); } catch { setError("서버에 저장됐지만 목록을 갱신하지 못했어요. 새로고침해 주세요."); }
    } finally { savingRef.current = false; setSaving(false); }
  }
  async function save(entry: Entry, remove = false, customCategory = false) {
    await mutate(current => saveEntry(entry, remove, customCategory, current));
  }
  async function toggle(entry: Entry) {
    if (entry.kind !== "todo" || memoStatus(entry) === "recorded") return;
    try { await save({ ...entry, done: !entry.done }); }
    catch (err) { setError((err as Error).message); }
  }
  const events = entries.filter(e => e.kind === "event").sort((a,b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time));
  const todos = entries.filter(e => e.kind === "todo").sort(compareTodos);
  const notes = entries.filter(e => e.kind === "note").sort(compareWorkNotes);
  const pickedEvents = events.filter(e => onDay(e, day));
  const longEvents = events.filter(e => e.end > e.date);
  const addKind = tab === "history" || tab === "overview" || tab === "categories" || tab === "monthly" ? null : tab;
  const edit = (entry: Entry) => setEditor({ kind: entry.kind, entry });
  const todoActions = { edit, toggle, insert: (after: Todo) => setEditor({ kind: "todo", after }),
    remove: (todo: Todo) => { if (snapshot && !savingRef.current) setDeleting({ todo, snapshot }); } };
  const categories = [...catalog.keys()].sort((a,b) => a.localeCompare(b, "ko"));

  const selectedCategory = tab === "todo" && categoryFilter && categories.includes(categoryFilter) ? categoryFilter : null;
  const categoryControls = { categories, selected: selectedCategory, onSelect: setCategoryFilter };
  const overview = tab === "overview";
  const history = tab === "history";
  const dayTodos = todos.filter(e => e.date === day);
  const heading = overview && day ? day.replaceAll("-", ".") : tabs[tab];

  // Bind the home palette to the same snapshot that renders its model, including
  // during Fast Refresh and navigation through a retained parent layout.
  return <div className={overview ? `daybook daybook-home${character.selection.enabled && character.ready ? "" : " daybook-home-compact"}` : "daybook"}
    data-character={overview && character.selection.enabled ? character.selection.character : undefined}
    data-theme={character.selection.character} style={characterThemes[character.selection.character] as CSSProperties}>
    <PlannerNavigation active={history || tab === "categories" ? "settings" : "home"}/>
    <main className="db-main">
      <header className="db-heading">
        <div className="db-heading-content">
          <h1 className={overview ? "db-date-heading" : undefined}>{heading}</h1>
          {tab === "monthly" && <p>얼마나 했는지, 무엇을 쓰고 어떤 날들을 보냈는지.</p>}
          {overview && day && <div className="db-home-date-picker" role="group" aria-label="홈 메모 날짜 선택">
            <button type="button" aria-label="이전 날짜" onClick={() => setDay(dateKey(shift(localDate(day), -1)))}><Icon name="prev"/></button>
            <input type="date" aria-label="메모 날짜" value={day} onChange={e => { if (e.target.value) setDay(e.target.value); }}/>
            <button type="button" aria-label="다음 날짜" onClick={() => setDay(dateKey(shift(localDate(day), 1)))}><Icon name="next"/></button>
            <button type="button" className="db-text-action" onClick={() => setDay("")} disabled={!selectedDay}>오늘</button>
          </div>}
        </div>
        {addKind && <button className="db-primary" disabled={!day || !snapshot || saving} onClick={() => setEditor({ kind: addKind })}>{kindNames[addKind]} 추가</button>}
      </header>
      {error && <div className="db-error" role="alert">{error} <button onClick={() => void reload().catch(err => setError(err.message))}>다시 불러오기</button></div>}
      {overview && character.error && <div className="db-error" role="alert">{character.error} <Link href="/planner/settings/character/">캐릭터 다시 선택</Link></div>}
      {saving && <p role="status">서버에 저장 중…</p>}
      {!day || !snapshot ? <p role="status">서버에서 기록을 불러오는 중…</p> : <>
        {(overview || history) && <div className={overview ? "db-overview" : "db-history"}>
          <div className="db-agenda">
            {history && <section className="db-history-picker" aria-label="기록 날짜 선택">
              <Link href="/planner/settings/" className="db-text-action">설정으로 돌아가기</Link>
              <div className="db-history-controls">
                <label>날짜<input type="date" value={day} onInput={e => { if (e.currentTarget.value) setDay(e.currentTarget.value); }} onChange={e => { if (e.target.value) setDay(e.target.value); }}/></label>
                <div><button className="db-text-action" onClick={() => setDay(dateKey(shift(localDate(day), -7)))}>이전 주</button>
                  <button className="db-text-action" onClick={() => setDay(today)}>오늘</button>
                  <button className="db-text-action" onClick={() => setDay(dateKey(shift(localDate(day), 7)))}>다음 주</button></div>
              </div>
              <WeekPicker day={day} today={today} onSelect={setDay}/>
              <p>{formatDay(day, { year: "numeric", month: "long", day: "numeric", weekday: "long" })}</p>
            </section>}
            {history && <EventAgenda title="일정" day={day} events={pickedEvents} edit={edit}/>}
            <section className="db-list-panel" aria-label="메모"><div className="db-section-head">
              <h2>메모</h2><button className="db-memo-add" aria-label="메모 추가" title="메모 추가" onClick={() => setEditor({ kind: "todo" })}><Icon name="plus" size={22}/></button>
            </div><TodoList items={dayTodos} itemName="메모" compact {...todoActions}/><DiscordMemoStatus/></section>
          </div>
          {overview && <HomeWeatherProvider>
          <HomeAssistant character={character.selection.enabled && character.ready ? character.selection.character : "off"} key={`${day}-${character.selection.character}-${character.selection.enabled}`} todos={dayTodos} events={events} day={day}/>
          <aside className="db-context" aria-label="날씨 정보">
            <WeatherCard/>
          </aside>
          </HomeWeatherProvider>}
        </div>}
        {tab === "event" && <><Calendar day={day} today={today} entries={events} onSelect={d => { setDay(d); setEventFilter("선택한 날짜"); }}/><div className="db-segments">{["선택한 날짜", "장기 일정"].map(f => <button key={f} aria-pressed={eventFilter === f} onClick={() => setEventFilter(f)}>{f}</button>)}</div><EventAgenda title={eventFilter === "장기 일정" ? "장기 일정" : "일정"} day={eventFilter === "장기 일정" ? undefined : day} events={eventFilter === "장기 일정" ? longEvents : pickedEvents} edit={edit} add={eventFilter === "장기 일정" ? undefined : () => setEditor({kind: "event"})}/></>}
        {tab === "categories" && <>
          <Link href="/planner/settings/" className="db-text-action db-category-back">설정으로 돌아가기</Link>
          <CategoryManager embedded categories={categories} todos={todos}
            onAdd={name => mutate(current => addCategory(name, current))}
            onDelete={name => mutate(current => deleteCategory(name, current))}/>
        </>}
        {tab === "todo" && <TodosView items={todos} {...categoryControls} {...todoActions}/>}
        {tab === "monthly" && <MonthlyReview entries={entries} edit={edit}/>}
        {tab === "note" && <WorkNotesView notes={notes} edit={edit} />}
      </>}
    </main>
    {deleting && <DeleteMemoDialog todo={deleting.todo} onClose={() => setDeleting(null)} onDelete={async () => {
      await mutate(() => saveEntry(deleting.todo, true, false, deleting.snapshot));
      setDeleting(null);
    }}/>}
    {editor && <EntryEditor kind={editor.kind} kindLabel={(overview || history) && editor.kind === "todo" ? "메모" : undefined} longTerm={tab === "event" && eventFilter === "장기 일정"} day={editor.after?.date ?? day} after={editor.after} categories={categories} selectedCategory={selectedCategory} entry={editor.entry} onClose={() => setEditor(null)} onChange={async (entry, remove, customCategory) => {
      await mutate(current => saveEntry(entry, remove ?? false, customCategory ?? false, editorSnapshot.current ?? current));
      if (!remove && entry.kind === "todo" && selectedCategory) setCategoryFilter(todoCategory(entry));
      if (!remove && entry.kind === "event" && tab === "event") setDay(entry.date);
    }}/>}
  </div>;
}
