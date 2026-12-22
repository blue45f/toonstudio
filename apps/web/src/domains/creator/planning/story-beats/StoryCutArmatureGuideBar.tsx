/**
 * 비주얼 컷 프리뷰 하단 피보나치 황금 나선($\varphi = 1.618$) 구도 아마추어 배지 및 SVG 가이드 출고 리프 바.
 */
import { Compass, Download } from "lucide-react";
import { useMemo } from "react";
import type { PlotrCutCard } from "./story-beat-types";
import {
  auditCutGoldenSpiralArmature,
  exportCutGoldenArmatureSvg,
} from "./story-cut-golden-spiral-armature-composer";
import { triggerStoryTextDownload } from "./story-motion-and-layered-export";

export interface StoryCutArmatureGuideBarProps {
  readonly cut: PlotrCutCard;
}

export function StoryCutArmatureGuideBar({ cut }: StoryCutArmatureGuideBarProps) {
  const armature = useMemo(() => auditCutGoldenSpiralArmature(cut), [cut]);

  return (
    <div className="flex flex-wrap items-center justify-between gap-1.5 rounded-lg border border-line bg-panel px-2.5 py-1 text-xs [word-break:keep-all]">
      <span
        data-testid={`story-cut-golden-armature-badge-${cut.id}`}
        className="inline-flex items-center gap-1 font-semibold text-fg-2 tabular-nums"
      >
        <Compass className="size-3.5 text-accent" aria-hidden="true" />
        <span>{armature.summaryKo}</span>
      </span>
      <button
        type="button"
        data-testid={`story-cut-export-armature-svg-btn-${cut.id}`}
        onClick={() => {
          triggerStoryTextDownload(
            `cut-${cut.orderIndex + 1}-golden-armature.armature.svg`,
            exportCutGoldenArmatureSvg(cut),
            "image/svg+xml;charset=utf-8",
          );
        }}
        className="plotr-btn-tactile inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-card px-2.5 text-xs font-semibold text-fg hover:bg-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
      >
        <Download className="size-3.5 text-accent" aria-hidden="true" />
        <span>황금 나선 가이드(.svg)</span>
      </button>
    </div>
  );
}
