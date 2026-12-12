import type { Metadata } from 'next';
import PlannerNavigation from '../../navigation';
import CharacterSettings from './settings';
export const metadata: Metadata = { title: '캐릭터 — 설정 | 세사시' };
export default function Page() { return <div className="daybook"><PlannerNavigation active="settings"/><main className="db-main"><header className="db-heading"><h1>캐릭터</h1><p>같은 안내를, 마음에 드는 모습으로.</p></header><CharacterSettings/></main></div>; }
