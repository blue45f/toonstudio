"use no memo";

/**
 * 포즈 탭의 접는 웹툰 포즈 구역.
 *
 * 맨 위 지시문은 늦게 도착한 기계 번역이 제목에 닿게 한다(`StudioVrmPoseLibrarySection`과 같은 까닭).
 */
import { ChevronDown, PersonStanding } from "lucide-react";

import { useT } from "@/shared/lib/i18n";

import { StudioWebtoonPosePresetGrid } from "../scene-3d/StudioWebtoonPosePresetGrid";

export function StudioVrmWebtoonPoseSection({ hidden, disabled, onApply }: {
  readonly hidden: boolean;
  readonly disabled: boolean;
  readonly onApply: (presetId: string) => void;
}) {
  const t = useT();
  return (
    <details hidden={hidden} className="group rounded-xl border border-line bg-card/45 p-3">
      <summary className="mb-2 flex cursor-pointer list-none items-center gap-1.5 text-sm font-bold text-fg [&::-webkit-details-marker]:hidden">
        <PersonStanding size={15} className="text-accent" aria-hidden />
        {t("studio.webtoonPoseGrid.title")}
        <ChevronDown size={14} className="ml-auto text-fg-3 transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <StudioWebtoonPosePresetGrid onApplyPreset={onApply} applyDisabled={disabled} />
    </details>
  );
}
