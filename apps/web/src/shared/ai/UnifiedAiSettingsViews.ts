import { Activity, Coins, KeyRound, ListOrdered, Settings2, Workflow } from "lucide-react";
import type { LucideIcon } from "lucide-react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import type { UnifiedAiSettingsView } from "./UnifiedAiSettingsShared";

export interface UnifiedAiSettingsViewItem {
  readonly id: UnifiedAiSettingsView;
  readonly label: string;
  readonly icon: LucideIcon;
}

/** 쪽 머리 이름표에 들어갈 AI 설정 화면들. */
export function useUnifiedAiSettingsViews(): readonly UnifiedAiSettingsViewItem[] {
  const t = useBilingual("UnifiedAiSettings");
  return [
    { id: "home", label: t("한눈에", "Overview"), icon: Workflow },
    { id: "keys", label: t("내 키", "My keys"), icon: KeyRound },
    { id: "order", label: t("AI 사용 순서", "AI order"), icon: ListOrdered },
    { id: "cost", label: t("유료 사용", "Paid use"), icon: Coins },
    { id: "status", label: t("기능별 상태", "By feature"), icon: Activity },
    { id: "advanced", label: t("고급 설정", "Advanced"), icon: Settings2 },
  ];
}
