import { Clapperboard, Compass, Cpu, SlidersHorizontal } from "lucide-react";
import type { LucideIcon } from "lucide-react";

import { AI_STUDIO_SURFACES } from "./ai-studio-hub";
import type { AiStudioSurfaceId } from "./ai-studio-hub";

import type { MoreItem } from "@/shared/components/scene/MoreMenu";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

export const AI_STUDIO_SURFACE_ICONS: Readonly<Record<AiStudioSurfaceId, LucideIcon>> = {
  director: Compass,
  generate: Clapperboard,
  runtime: Cpu,
  settings: SlidersHorizontal,
};

/** 쪽 머리 더보기에 넣을 AI 화면들. 순서와 이름은 이동 막대와 같고, 지금 화면은 켜진 항목으로 남는다. */
export function useAiStudioSurfaceItems(current: AiStudioSurfaceId): MoreItem[] {
  const bt = useBilingual("AiStudioSurfaceNav");
  return AI_STUDIO_SURFACES.map((surface) => ({
    id: surface.id,
    to: surface.href,
    label: bt(surface.title.ko, surface.title.en),
    icon: AI_STUDIO_SURFACE_ICONS[surface.id],
    active: surface.id === current,
  }));
}
