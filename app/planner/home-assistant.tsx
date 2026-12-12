"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import SmokeyModel from './smokey-model';
import { characterNames, type CharacterId } from './character-preference';
import LabelModel, { type LabelModelHandle } from "./label-model";
import type { CalendarEvent, Todo } from "./data";
import { assistantTopics, nextAssistantMessage, type AssistantCursor, type AssistantMessage } from "./home-assistant-messages";
import { useHomeWeather } from "./home-weather";
import "./home-assistant.css";

export default function HomeAssistant({ todos, events, day, character = "label" }: { character?: CharacterId | "off"; todos: Todo[]; events: CalendarEvent[]; day: string }) {
  const [selected, setSelected] = useState<AssistantMessage | null>(null);
  const cursor = useRef<AssistantCursor>({ ids: {} });
  const { city, cityPreference, weather } = useHomeWeather();
  const stage = useRef<HTMLElement>(null);
  const model = useRef<LabelModelHandle>(null);
  const messageText = useRef<HTMLParagraphElement>(null);
  const hideTimer = useRef<number | undefined>(undefined);
  const open = selected !== null;

  useEffect(() => () => window.clearTimeout(hideTimer.current), []);

  useLayoutEffect(() => {
    const text = messageText.current;
    const bubble = text?.parentElement;
    if (!selected || !text || !bubble) return;
    let active = true;
    const fitText = () => {
      if (!active) return;
      text.style.width = "fit-content";
      const range = document.createRange();
      range.selectNodeContents(text);
      // Center the actual longest line, not the unused width left after wrapping.
      const width = range.getBoundingClientRect().width;
      const scrollbar = text.offsetWidth - text.clientWidth;
      text.style.width = `${Math.ceil(width) + scrollbar + 1}px`;
    };
    fitText();
    let previousWidth = bubble.clientWidth;
    const resize = new ResizeObserver(() => {
      if (bubble.clientWidth === previousWidth) return;
      previousWidth = bubble.clientWidth;
      fitText();
    });
    resize.observe(bubble);
    void document.fonts.ready.then(fitText);
    return () => { active = false; resize.disconnect(); };
  }, [selected]);

  useEffect(() => {
    if (!open) return;
    const dismissOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !stage.current?.contains(event.target)) setSelected(null);
    };
    const dismissWithEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSelected(null);
    };
    document.addEventListener("pointerdown", dismissOutside);
    document.addEventListener("keydown", dismissWithEscape);
    return () => {
      document.removeEventListener("pointerdown", dismissOutside);
      document.removeEventListener("keydown", dismissWithEscape);
    };
  }, [open]);

  function showMessage() {
    model.current?.react();
    const next = nextAssistantMessage(assistantTopics({ todos, events, day,
      weather: !cityPreference.disabled && !cityPreference.error ? { city, snapshot: weather } : undefined,
    }), cursor.current);
    cursor.current = next.cursor;
    setSelected(next.message);
    window.clearTimeout(hideTimer.current);
    if (character === 'off') return;
    hideTimer.current = window.setTimeout(() => {
      hideTimer.current = undefined;
      setSelected(null);
    }, 3000);
  }

  if (character === 'off') return <section ref={stage} className="db-assistant-compact" aria-label="일상 안내"><div><strong>일상 안내</strong><button type="button" onClick={showMessage}>다음 안내</button></div><p role="status">{selected ? <>{selected.category && <span>[{selected.category}] </span>}{selected.text}</> : '계획·이번 주 일정·날씨를 확인해 보세요.'}</p></section>;
  return <section ref={stage} className="db-assistant" data-character={character} aria-label="캐릭터 비서">
    <button type="button" className="db-assistant-character" aria-label="캐릭터를 눌러 계획·약속·날씨 보기" aria-expanded={open} aria-controls="home-character-bubble" aria-describedby={open ? "home-character-bubble" : undefined} onClick={showMessage}>
      {character === 'label' ? <LabelModel ref={model}/> : <SmokeyModel/>}
    </button>
    <div id="home-character-bubble" className="db-assistant-bubble" role="status" aria-atomic="true">
      {open && <>
        <svg className="db-assistant-bubble-frame" viewBox="0 0 300 140" preserveAspectRatio="none" aria-hidden="true" focusable="false">
          <path d="M16 13 285 4 296 121 54 128 7 139 20 112Z" fill="#151319" fillOpacity=".96" stroke="#08070a" strokeWidth="10" vectorEffect="non-scaling-stroke"/>
          <path d="M16 13 285 4 296 121 54 128 7 139 20 112Z" fill="none" stroke="#fff" strokeWidth="2.5" vectorEffect="non-scaling-stroke"/>
        </svg>
        <span className="db-assistant-speaker" aria-hidden="true">{characterNames[character]}</span>
        <p ref={messageText}>{selected?.category && <span>[{selected.category}] </span>}{selected?.text}</p>
      </>}
    </div>
  </section>;
}
