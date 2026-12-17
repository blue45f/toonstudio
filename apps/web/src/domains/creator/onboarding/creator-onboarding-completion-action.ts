import type { CreatorRoleUsageGoal } from "@/shared/lib/creator-role-workspace-contract";

/** 완료 직후의 단일 다음 행동(first-run F2.2 잔여·F2.3 판정: 전 목적 완료 지점에 다음 행동 1개).
 * 우선순위가 높은 목적 하나만 도착지를 정하고, 목적이 없으면 "새 작품 만들기"가 기본 CTA다. */
export function completionActionForGoals(
  goals: readonly CreatorRoleUsageGoal[],
): { href: string; labelKo: string; labelEn: string } {
  if (goals.includes("learning") || goals.includes("education")) {
    return { href: "/learn", labelKo: "웹툰 제작 배우러 가기", labelEn: "Start learning webtoon production" };
  }
  if (goals.includes("story-writing")) {
    return { href: "/story-lab", labelKo: "스토리 쓰러 가기", labelEn: "Start writing your story" };
  }
  if (goals.includes("team-production") || goals.includes("studio-management") || goals.includes("outsourcing")) {
    return { href: "/production", labelKo: "연재 관리 보러 가기", labelEn: "Open series management" };
  }
  return { href: "/create", labelKo: "작품 시작하기", labelEn: "Start a work" };
}
