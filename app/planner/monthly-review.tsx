import { useMemo, useState } from "react";
import { eventHours, formatDay, todoCategory, type Entry, type Todo } from "./data";
import { memoDay, memoStatus } from "./discord-format";
import { Icon } from "./icons";
import { monthlySummary, shiftMonth, summarizeCategory, validMonth, workCategories } from "./monthly-summary";
import "./monthly-review.css";

const count = (value: number) => value.toLocaleString("ko-KR");
const won = (value: number) => `${count(value)}원`;
const calculation = (amounts: number[]) => amounts.map((value, index) =>
  index === 0 ? won(value) : `${value < 0 ? "−" : "+"} ${won(Math.abs(value))}`).join(" ");

function MemoText({ memo }: { memo: Todo }) {
  return <span className={memoStatus(memo) === "completed" ? "db-review-completed" : undefined}>- {todoCategory(memo) && <><span className="db-review-tag">[{todoCategory(memo)}]</span> </>}{memo.title}</span>;
}

function Progress({ value, total, label }: { value: number; total: number; label: string }) {
  const percent = total ? Math.round(value / total * 100) : 0;
  return <div className="db-review-progress" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100}
    aria-valuenow={percent} aria-valuetext={`${total}개 중 ${value}개, ${percent}%`}><span style={{ width: `${percent}%` }}/></div>;
}

export default function MonthlyReview({ entries, edit }: { entries: Entry[]; edit: (entry: Entry) => void }) {
  const currentMonth = memoDay().slice(0, 7);
  const [pickedMonth, setMonth] = useState("");
  const month = pickedMonth || currentMonth;
  const [workCategory, setWorkCategory] = useState("");
  const summary = useMemo(() => monthlySummary(entries, month), [entries, month]);
  const { spending } = summary;
  const needsAmount = spending.uncounted > 0 && !spending.counted;
  const availableCategories = [...new Set(entries.flatMap(entry => entry.kind === "todo" && todoCategory(entry) ? [todoCategory(entry)] : []))].sort((a, b) => a.localeCompare(b, "ko"));
  const selectedWork = availableCategories.includes(workCategory) ? workCategory : "";
  const work = summarizeCategory("작업", summary.memos.filter(memo => (selectedWork ? [selectedWork] : workCategories).includes(todoCategory(memo))));
  const monthLabel = `${Number(month.slice(0, 4))}년 ${Number(month.slice(5))}월`;

  return <div className="db-review">
    <section className="db-review-intro" aria-labelledby="db-review-month">
      <div className="db-review-month-row">
        <div><p className="db-review-eyebrow">나의 한 달 돌아보기</p><h2 id="db-review-month">{monthLabel}</h2></div>
        <div className="db-review-month-picker" role="group" aria-label="회고 월 선택">
          <button aria-label="이전 달" disabled={month === "0001-01"} onClick={() => setMonth(shiftMonth(month, -1))}><Icon name="prev" size={18}/></button>
          <input type="month" aria-label="회고 월" min="0001-01" max="9999-12" value={month} onChange={event => { if (validMonth(event.target.value)) setMonth(event.target.value); }}/>
          <button aria-label="다음 달" disabled={month === "9999-12"} onClick={() => setMonth(shiftMonth(month, 1))}><Icon name="next" size={18}/></button>
          <button className="db-text-action" disabled={month === currentMonth} onClick={() => setMonth("")}>이번 달</button>
        </div>
      </div>
      <p className="db-review-lead">{summary.total
        ? <>작은 기록이 모여 한 달이 되었어요.<br/><strong>{count(summary.performed)}개의 한 일</strong>과 <strong>{count(summary.pending)}개의 남은 계획</strong>을 돌아보세요.</>
        : "아직 이 달에 남긴 메모가 없어요. 기록이 쌓이면 나의 한 달이 여기에 모여요."}</p>
      <div className="db-review-stats">
        <div><span>한 일</span><strong>{count(summary.performed)}<small>개</small></strong><p>완료한 계획 {count(summary.completed)} · 수행 기록 {count(summary.recorded)}</p></div>
        <div><span>소비 합계</span><strong>{needsAmount ? "미집계" : won(spending.total)}</strong>
          <p>메모 {count(spending.counted)}개 합산{spending.excluded ? ` · 대신 계산 ${count(spending.excluded)}개 제외` : ""}{spending.uncounted ? ` · ${count(spending.uncounted)}개 금액 확인` : ""}</p>
        </div>
        <div><span>한 작업</span><strong>{count(work.performed)}<small>개</small></strong><p>{selectedWork || "작업·업무"} · 남은 계획 {count(work.pending)}개</p></div>
        <div><span>활동한 날</span><strong>{summary.activeDays}<small>일 / {summary.days}일</small></strong><p>한 일을 메모로 남긴 날짜</p></div>
      </div>
    </section>

    <section className="db-review-section" aria-labelledby="db-review-categories">
      <div className="db-section-head"><h2 id="db-review-categories">카테고리별 한 달</h2><span className="db-review-caption">{summary.categories.length}개 카테고리</span></div>
      <p className="db-review-caption">막대는 전체 메모 중 한 일의 비율이에요. 완료한 계획과 수행 기록을 함께 세어요.</p>
      {summary.categories.length ? <div className="db-review-categories">{summary.categories.map(category => <article className="db-review-category" key={category.name}>
        <div className="db-review-category-heading"><h3>{category.name}</h3><span><strong>{count(category.performed)}</strong> / {count(category.total)}개 <b>{Math.round(category.performed / category.total * 100)}%</b></span></div>
        <Progress value={category.performed} total={category.total} label={`${category.name} 한 일 비율`}/>
        <p className="db-review-caption">완료한 계획 {count(category.completed)} · 수행 기록 {count(category.recorded)} · 남은 계획 {count(category.pending)}</p>
      </article>)}</div> : <p className="db-review-empty">카테고리를 지정한 메모가 있으면 여기에 모아 보여 드려요.</p>}
    </section>

    <div className="db-review-focus">
      <section className="db-review-focus-card" aria-labelledby="db-review-spending">
        <div className="db-section-head"><h2 id="db-review-spending">이달의 소비</h2><span className="db-review-caption">메모 {count(spending.count)}개</span></div>
        <p className="db-review-focus-number">{needsAmount ? "금액 확인 필요" : won(spending.total)}</p>
        <p className="db-review-caption">완료한 계획과 수행 기록에서 직접 결제한 금액만 더해요.</p>
        <details className="db-review-explainer"><summary>금액은 어떻게 계산하나요?</summary>
          <p>다른 사람이 결제했다면 메모를 눌러 ‘대신 계산’을 체크하세요. 이 메모의 모든 금액이 내역에 남고 합계에서 빠져요.</p>
          <p>카테고리와 관계없이 12,000원, 1.2만원, ₩12,000처럼 적은 원화 금액을 더해요. 한 메모에 항목별 금액과 합계를 함께 적으면 중복으로 더해져요. 환불이나 할인은 -2,000원처럼 적어 주세요. 금액을 읽을 수 없는 메모는 ‘금액 확인’으로 표시하고 합계에서 제외해요.</p>
        </details>
        {spending.count ? <ul className="db-review-detail-list db-review-spending-list" aria-label="소비 메모">{spending.items.map(({ memo, amount, amounts }) =>
          <li key={memo.id}><button title="메모 열기" onClick={() => edit(memo)}>
            <span>
              <span className="db-review-caption"><time dateTime={memo.date}>{formatDay(memo.date, { month: "long", day: "numeric" })}</time> · {memoStatus(memo) === "completed" ? "완료한 계획" : "수행 기록"}</span>
              <MemoText memo={memo}/>
            </span>
            <strong className={memo.paidByOther ? "db-review-excluded" : amount === null ? "db-review-unparsed" : undefined}>
              {memo.paidByOther && <span className="db-review-caption">대신 계산 · 합계 제외 </span>}
              {amounts.length > 1 && <span className="db-review-caption">{calculation(amounts)} = </span>}
              {amount !== null ? won(amount) : !memo.paidByOther && "금액 확인"}
            </strong>
          </button></li>
        )}</ul> : <p className="db-review-empty">이달에 원화 금액을 적은 메모가 없어요.</p>}
      </section>
      <section className="db-review-focus-card" aria-labelledby="db-review-work">
        <div className="db-section-head"><h2 id="db-review-work">이달의 작업</h2><select aria-label="작업 집계 카테고리" value={selectedWork} onChange={event => setWorkCategory(event.target.value)}><option value="">작업·업무</option>{availableCategories.map(name => <option key={name} value={name}>{name}</option>)}</select></div>
        <p className="db-review-focus-number">{count(work.performed)}<small> / {count(work.total)}개</small></p>
        <p className="db-review-caption">완료한 계획 {count(work.completed)} · 수행 기록 {count(work.recorded)} · 남은 계획 {count(work.pending)}</p>
        <Progress value={work.performed} total={work.total} label="작업 한 일 비율"/>
        {work.performed ? <ul className="db-review-detail-list">{work.memos.filter(memo => memoStatus(memo) !== "pending").map(memo => <li key={memo.id}><button onClick={() => edit(memo)}>
          <span><time dateTime={memo.date}>{formatDay(memo.date, { month: "numeric", day: "numeric" })}</time><MemoText memo={memo}/></span><span className="db-review-caption">{memoStatus(memo) === "completed" ? "완료" : "수행 기록"}</span>
        </button></li>)}</ul> : <p className="db-review-empty">이 달에 완료하거나 기록한 작업이 없어요.</p>}
      </section>
    </div>

    <section className="db-review-section" aria-labelledby="db-review-scenes">
      <div className="db-section-head"><h2 id="db-review-scenes">한 달의 장면들</h2><span className="db-review-caption">{summary.scenes.length}일의 기록</span></div>
      <p className="db-review-caption">일상의 메모와 완료한 일, 캘린더 일정, 작업 메모를 날짜순으로 모았어요.</p>
      {summary.scenes.length ? <div className="db-review-timeline">{summary.scenes.map(scene => <article key={scene.date} className="db-review-day">
        <h3><time dateTime={scene.date}>{formatDay(scene.date, { month: "long", day: "numeric" })}<small>{formatDay(scene.date, { weekday: "long" })}</small></time></h3>
        <ul>{scene.items.map(entry => <li key={entry.id}><button className="db-review-scene" onClick={() => edit(entry)}>
          {entry.kind === "todo" ? <><span className="db-review-caption">{memoStatus(entry) === "completed" ? "완료한 계획" : "수행 기록"}</span><MemoText memo={entry}/></>
            : entry.kind === "event" ? <><span className="db-review-caption">일정 · {entry.date}{entry.end !== entry.date ? ` ~ ${entry.end}` : ""} · {eventHours(entry)}</span><span>{entry.title}</span></>
              : entry.kind === "note" ? <><span className="db-review-caption">작업 메모</span><span>{entry.title}</span>{entry.body && <p className="db-review-note-body">{entry.body}</p>}</> : null}
        </button></li>)}</ul>
      </article>)}</div> : <p className="db-review-empty">기억할 장면이 아직 없어요. 메모와 일정을 남기면 이곳에서 함께 돌아볼 수 있어요.</p>}
    </section>
  </div>;
}
