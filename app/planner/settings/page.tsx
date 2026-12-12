import CloudAccount from "../cloud-account";
import type { Metadata } from "next";
import PlannerNavigation from "../navigation";
import FeatureLink from "../feature-link";

export const metadata: Metadata = { title: "설정 — 작업 페이지 | 세사시" };

export default function SettingsPage() {
  return <div className="daybook">
    <PlannerNavigation active="settings" />
    <main className="db-main">
      <header className="db-heading"><h1>설정</h1></header>
      <CloudAccount/>
      <div className="db-shortcuts db-settings-links">
        <FeatureLink href="/planner/settings/character/" icon="home" title="캐릭터" description="캐릭터 선택과 표시 설정을 바꿔요."/>
        <FeatureLink href="/planner/settings/data/" icon="history" title="데이터 내보내기·정리" description="파일로 보관하고 서버 공간을 비워요."/>
        <FeatureLink href="/planner/settings/history/" icon="history" title="기록" description="날짜별 일정과 메모를 돌아보세요."/>
        <FeatureLink href="/planner/settings/categories/" icon="tag" title="카테고리 관리" description="메모 카테고리를 추가하거나 삭제하세요."/>
        <FeatureLink href="/planner/settings/threads/" icon="note" title="스레드 관리" description="작업 메모 스레드를 추가·수정·삭제하세요."/>
      </div>
    </main>
  </div>;
}
