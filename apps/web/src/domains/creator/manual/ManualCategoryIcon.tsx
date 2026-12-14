import { BookOpen, Box, Brush, Cpu, LifeBuoy, MessageSquareText, Rocket, Save } from "lucide-react";
import type { LucideIcon } from "lucide-react";

import { SpectrumNavIcon, type SpectrumNavDomain } from "@/shared/components/icons/SpectrumNavIcon";

const MANUAL_CATEGORY_META: Readonly<Record<string, {
  readonly icon: LucideIcon;
  readonly navId: string;
  readonly domain: SpectrumNavDomain;
}>> = {
  start: { icon: Rocket, navId: "make", domain: "draw" },
  drawing: { icon: Brush, navId: "studio", domain: "draw" },
  comic: { icon: MessageSquareText, navId: "comic", domain: "character" },
  three: { icon: Box, navId: "bg3d", domain: "3d" },
  "ai-tools": { icon: Cpu, navId: "technology", domain: "collab" },
  output: { icon: Save, navId: "publish", domain: "market" },
  help: { icon: LifeBuoy, navId: "help", domain: "market" },
};

/** 매뉴얼 분류 다층 컬러 아이콘(장식). 알 수 없는 분류는 책 아이콘으로 표시한다. */
export function ManualCategoryIcon({ categoryId, size = 16 }: { readonly categoryId: string; readonly size?: number }) {
  const meta = MANUAL_CATEGORY_META[categoryId];
  return (
    <SpectrumNavIcon
      id={meta?.navId ?? "learn"}
      domain={meta?.domain ?? "market"}
      fallbackIcon={meta?.icon ?? BookOpen}
      size={size}
      strokeWidth={1.7}
      bare
    />
  );
}
