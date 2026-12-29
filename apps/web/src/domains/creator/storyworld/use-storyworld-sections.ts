import { AlertTriangle, BookOpenCheck, Compass, FileJson, GitBranch, Globe2, ListChecks, Network, Settings2, TrendingUp, Users, type LucideIcon } from "lucide-react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

export type StoryworldTab =
  | "plausibility"
  | "overview"
  | "settings"
  | "universe"
  | "issues"
  | "multiverse"
  | "knowledge"
  | "contracts"
  | "ip-expansion"
  | "capabilities"
  | "json";

export interface StoryworldSection {
  readonly label: string;
  readonly icon: LucideIcon;
}

export interface StoryworldSectionGroup {
  readonly label: string;
  readonly short: string;
  readonly icon: LucideIcon;
  readonly tabs: readonly [StoryworldTab, ...StoryworldTab[]];
}

export function useStoryworldSections(active: StoryworldTab) {
  const t = useBilingual("storyworld");
  const tabs: Record<StoryworldTab, StoryworldSection> = {
    plausibility: { label: t("개연성 점검", "Plausibility"), icon: ListChecks },
    overview: { label: t("대시보드", "Overview"), icon: Network },
    settings: { label: t("설정 관리", "Edit details"), icon: Settings2 },
    universe: { label: t("공유 세계관", "Shared world"), icon: Globe2 },
    issues: { label: t("모순·위험", "Issues"), icon: AlertTriangle },
    multiverse: { label: t("다른 전개", "Branches"), icon: GitBranch },
    knowledge: { label: t("인물 지식", "Knowledge"), icon: Users },
    contracts: { label: t("복선 약속", "Foreshadowing"), icon: BookOpenCheck },
    "ip-expansion": { label: t("IP 확장 스튜디오", "Adaptations"), icon: TrendingUp },
    capabilities: { label: t("창의 기능 지도", "Creative tools"), icon: Compass },
    json: { label: t("설정 파일", "Settings file"), icon: FileJson },
  };
  const groups: StoryworldSectionGroup[] = [
    { label: tabs.plausibility.label, short: t("점검", "Check"), icon: ListChecks, tabs: ["plausibility"] },
    { label: t("플롯·타임라인", "Plot and timeline"), short: t("줄거리", "Plot"), icon: Network, tabs: ["overview", "issues", "multiverse"] },
    { label: t("캐릭터·관계", "Cast and relationships"), short: t("인물", "Cast"), icon: Users, tabs: ["settings", "knowledge"] },
    { label: t("세계관·복선", "World and hints"), short: t("세계관", "World"), icon: Globe2, tabs: ["contracts", "universe"] },
  ];
  return { tabs, groups, current: tabs[active], group: groups.find((item) => item.tabs.includes(active)) };
}
