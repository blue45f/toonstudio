/**
 * 컷 부분 편집 드로어 내 직전 리비전 ΔE_OK 지각 히트맵 & 이전 컷 청·적연필 어니언스킨 투과 검수 바.
 */
import { Eye, Flame, X } from "lucide-react";
import { useState } from "react";
import type { PlotrCutCard, PlotrDocumentState } from "./story-beat-types";
import {
  inspectCutRevisionOrOnionSkin,
  type CutRevisionDiffReport,
} from "./story-cut-revision-diff-inspector";

export interface StoryCutRevisionDiffBarProps {
  readonly document: PlotrDocumentState;
  readonly cut: PlotrCutCard;
  readonly disabled?: boolean;
}

const BTN =
  "plotr-btn-tactile inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-semibold [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-40";

export function StoryCutRevisionDiffBar({
  document: storyDoc,
  cut,
  disabled = false,
}: StoryCutRevisionDiffBarProps) {
  const [report, setReport] = useState<CutRevisionDiffReport | null>(null);

  const handleOpenHeatmap = () => {
    if (disabled) return;
    setReport(
      inspectCutRevisionOrOnionSkin(storyDoc, cut, {
        reference: "previous-revision",
        mode: "deltae-heatmap",
      }),
    );
  };

  const handleOpenOnionSkin = () => {
    if (disabled) return;
    setReport(
      inspectCutRevisionOrOnionSkin(storyDoc, cut, {
        reference: "previous-cut",
        mode: "onion-skin",
      }),
    );
  };

  return (
    <div className="space-y-2 border-t border-line pt-2 text-xs [word-break:keep-all]">
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          data-testid={`story-cut-diff-heatmap-btn-${cut.id}`}
          disabled={disabled}
          onClick={handleOpenHeatmap}
          className={`${BTN} border-line bg-card text-fg hover:bg-raised`}
        >
          <Flame className="size-3.5 text-accent" aria-hidden="true" />
          <span>변경점 ΔE 히트맵</span>
        </button>

        <button
          type="button"
          data-testid={`story-cut-onion-prevcut-btn-${cut.id}`}
          disabled={disabled}
          onClick={handleOpenOnionSkin}
          className={`${BTN} border-line bg-card text-fg hover:bg-raised`}
        >
          <Eye className="size-3.5 text-accent" aria-hidden="true" />
          <span>이전 컷 청·적 어니언스킨</span>
        </button>

        {report ? (
          <button
            type="button"
            onClick={() => setReport(null)}
            className={`${BTN} border-line bg-panel text-fg-2 hover:text-fg`}
          >
            <X className="size-3.5" aria-hidden="true" />
            <span>비교 닫기</span>
          </button>
        ) : null}
      </div>

      {report ? (
        <figure
          data-testid={`story-cut-diff-preview-${cut.id}`}
          className="flex flex-wrap items-center gap-3 rounded-xl border border-line bg-card p-2.5"
        >
          <img
            src={report.compositePngDataUrl}
            alt={`${cut.sceneTitle} 시각 비교 프리뷰`}
            className="max-h-32 w-28 rounded border border-line object-contain"
          />
          <figcaption className="min-w-0 flex-1 space-y-1 tabular-nums">
            <p className="font-bold text-fg">
              {report.mode === "deltae-heatmap" ? "OKLab ΔE_OK 변경 히트맵" : "원화실 청·적연필 어니언스킨"}
            </p>
            <p className="text-fg-2">{report.summaryKo}</p>
          </figcaption>
        </figure>
      ) : null}
    </div>
  );
}
