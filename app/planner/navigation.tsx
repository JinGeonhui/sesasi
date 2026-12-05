import Link from "next/link";
import FeatureLink from "./feature-link";
import { Icon } from "./icons";

const items = [
  { id: "home", label: "홈", href: "/planner/" },
  { id: "settings", label: "설정", href: "/planner/settings/" },
] as const;

const shortcuts = [
  { href: "/planner/calendar/", icon: "calendar", title: "캘린더" },
  { href: "/planner/todos/", icon: "todo", title: "할 일" },
  { href: "/planner/notes/", icon: "note", title: "작업 메모" },
  { href: "/planner/monthly/", icon: "monthly", title: "한 달 살이" },
] as const;

export default function PlannerNavigation({ active }: { active: typeof items[number]["id"] }) {
  return <header className="db-header">
    <div className="db-bar">
      <Link className="db-brand" href="/planner/" aria-label="작업 페이지 홈">Daybook</Link>
      <nav className="db-nav" aria-label="작업 페이지 메뉴">{items.map(item =>
        <Link key={item.id} href={item.href} aria-label={item.label} title={item.label}
          aria-current={active === item.id ? "page" : undefined}><Icon name={item.id} size={21} filled/></Link>
      )}</nav>
      <div className="db-header-actions">
        <nav className="db-shortcuts db-header-shortcuts" aria-label="작업 바로가기">
          {shortcuts.map(item => <FeatureLink key={item.href} {...item} iconOnly/>)}
        </nav>
        <Link href="/film/" className="db-return"><Icon name="prev" size={15}/>필름 보기</Link>
      </div>
    </div>
  </header>;
}
