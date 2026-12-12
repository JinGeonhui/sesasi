import type { Metadata } from 'next';
import PlannerNavigation from '../../navigation';
import ThreadSettings from './settings';

export const metadata: Metadata = { title: '스레드 관리 — 설정 | 세사시' };

export default function ThreadsPage() {
  return <div className="daybook">
    <PlannerNavigation active="settings" />
    <main className="db-main">
      <header className="db-heading thread-settings-heading"><h1>스레드 관리</h1><p>작업 메모를 묶는 스레드를 추가하고, 이름을 바꾸거나 삭제해요.</p></header>
      <ThreadSettings />
    </main>
  </div>;
}
