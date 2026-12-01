import type { Metadata } from "next";
import Planner from "../planner";

export const metadata: Metadata = {
  title: "한 달 살이 — 작업 페이지 | 세사시",
  description: "카테고리별로 한 일과 소비, 작업, 일상의 기록을 한 달씩 돌아봅니다.",
};

export default function MonthlyPage() {
  return <Planner tab="monthly" />;
}
