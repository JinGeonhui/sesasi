import type { Metadata } from 'next';
import PlannerNavigation from '../../navigation';
import DataSettings from './settings';
export const metadata: Metadata = { title: '데이터 내보내기·정리 — 설정 | 세사시' };
export default function Page() { return <div className="daybook"><PlannerNavigation active="settings"/><main className="db-main"><header className="db-heading"><h1>데이터 내보내기·정리</h1><p>기록을 파일로 보관하고, 저장 공간을 비워요.</p></header><DataSettings/></main></div>; }
