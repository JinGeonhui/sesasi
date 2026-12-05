import type { ReactNode } from "react";
import { CalendarDays, ChartColumnBig, NotebookText, Settings, SquareCheck } from "lucide-react";

const lucideIcons = {
  calendar: CalendarDays,
  todo: SquareCheck,
  note: NotebookText,
  monthly: ChartColumnBig,
  settings: Settings,
};

const paths = {
  next: <path d="m9 5 7 7-7 7"/>, prev: <path d="m15 5-7 7 7 7"/>,
  close: <path d="m6 6 12 12M6 18 18 6"/>,
  home: <><path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1Z"/></>,
  history: <><path d="M3 11a9 9 0 1 1 2 7M3 5v6h6M12 7v5l3 2"/></>,
  tag: <><path d="M3 3h8l10 10-8 8L3 11Z"/><circle cx="7.5" cy="7.5" r="1"/></>,
  plus: <path d="M12 5v14M5 12h14"/>,
} satisfies Record<string, ReactNode>;

export type IconName = keyof typeof paths | keyof typeof lucideIcons;
export function Icon({ name, size = 20, filled = false }: { name: IconName; size?: number; filled?: boolean }) {
  if (name in lucideIcons) {
    const LucideIcon = lucideIcons[name as keyof typeof lucideIcons];
    return <LucideIcon size={size} strokeWidth={filled ? 1.5 : 1.8} fill={filled ? "currentColor" : "none"}
      className={filled ? "db-icon-filled" : undefined} data-icon={name} aria-hidden="true"/>;
  }
  return <svg width={size} height={size} viewBox="0 0 24 24" fill={filled ? "currentColor" : "none"}
    className={filled ? "db-icon-filled" : undefined} data-icon={name} stroke="currentColor" strokeWidth={filled ? 1.5 : 1.7}
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name as keyof typeof paths]}</svg>;
}
