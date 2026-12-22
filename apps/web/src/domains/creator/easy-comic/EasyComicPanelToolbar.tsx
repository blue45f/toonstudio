import {
  ChevronLeft,
  ChevronRight,
  CopyPlus,
  LayoutGrid,
  Plus,
  Rows3,
  Square,
  Trash2,
  Volume2,
} from "lucide-react";

import { AudioSpectrumMeter } from "@/shared/components/AudioSpectrumMeter";

export interface EasyComicPanelToolbarProps {
  readonly panelCount: number;
  readonly maxPanels: number;
  readonly safeSelectedIndex: number;
  readonly rehearsing: boolean;
  readonly rehearsalPulse: number;
  readonly previewMode: "grid" | "vertical";
  readonly onToggleCutRehearsal: () => void;
  readonly onAddPanel: () => void;
  readonly onDuplicatePanel: () => void;
  readonly onSplitVerticalPanel: () => void;
  readonly onMovePanel: (direction: -1 | 1) => void;
  readonly onRemovePanel: () => void;
  readonly onSelectPreviewMode: (mode: "grid" | "vertical") => void;
}

/**
 * 쉬운 웹툰 제작실 컷 순서·리허설·배치 조절 도구 막대 순수 UI 슬라이스.
 */
export function EasyComicPanelToolbar({
  panelCount,
  maxPanels,
  safeSelectedIndex,
  rehearsing,
  rehearsalPulse,
  previewMode,
  onToggleCutRehearsal,
  onAddPanel,
  onDuplicatePanel,
  onSplitVerticalPanel,
  onMovePanel,
  onRemovePanel,
  onSelectPreviewMode,
}: EasyComicPanelToolbarProps) {
  return (
    <div
      className="atelier-surface-card flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-line px-3 py-2.5"
      aria-label="컷 순서 및 보기 조절"
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="inline-flex items-center gap-2 rounded-lg bg-raised px-2.5 py-1 text-xs font-semibold tabular-nums text-fg">
          <span aria-hidden="true" className="inline-flex items-center gap-0.5">
            {Array.from({ length: maxPanels }, (_, idx) => (
              <span
                key={idx}
                className={`h-2.5 w-1.5 rounded-sm ${
                  idx === safeSelectedIndex
                    ? "bg-accent"
                    : idx < panelCount
                      ? "bg-fg-2"
                      : "bg-line"
                }`}
              />
            ))}
          </span>
          <span>
            {panelCount} / {maxPanels}컷
          </span>
        </span>
        <button
          type="button"
          data-testid="easy-comic-rehearsal-btn"
          aria-pressed={rehearsing}
          onClick={onToggleCutRehearsal}
          className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
            rehearsing
              ? "border-accent bg-accent-soft text-accent"
              : "border-line bg-panel text-fg hover:border-line-strong"
          }`}
        >
          {rehearsing ? (
            <Square size={12} aria-hidden="true" />
          ) : (
            <Volume2 size={14} aria-hidden="true" />
          )}
          <span>{rehearsing ? "리허설 정지" : "대사 듣기"}</span>
          <AudioSpectrumMeter
            mode="speech"
            size="compact"
            bars={4}
            active={rehearsing}
            pulseKey={rehearsalPulse}
          />
        </button>
        <button
          type="button"
          onClick={onAddPanel}
          disabled={panelCount >= maxPanels}
          className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-panel px-3 text-xs font-semibold text-fg transition-colors duration-150 hover:border-line-strong disabled:opacity-45 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          <Plus size={14} aria-hidden="true" />
          컷 추가
        </button>
        <button
          type="button"
          onClick={onDuplicatePanel}
          disabled={panelCount >= maxPanels}
          className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-panel px-3 text-xs font-medium text-fg-2 transition-colors duration-150 hover:border-line-strong hover:text-fg disabled:opacity-45 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          <CopyPlus size={14} aria-hidden="true" />
          복제
        </button>
        <button
          type="button"
          data-testid="easy-comic-split-vertical-btn"
          onClick={onSplitVerticalPanel}
          disabled={panelCount >= maxPanels}
          className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-panel px-3 text-xs font-medium text-fg-2 transition-colors duration-150 hover:border-line-strong hover:text-fg disabled:opacity-45 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          <Rows3 size={14} aria-hidden="true" />
          세로 2분할
        </button>
        <button
          type="button"
          aria-label="선택한 컷 앞으로 이동"
          onClick={() => onMovePanel(-1)}
          disabled={safeSelectedIndex === 0}
          className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-line bg-panel text-fg-2 transition-colors duration-150 hover:border-line-strong hover:text-fg disabled:opacity-45 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          <ChevronLeft size={16} aria-hidden="true" />
        </button>
        <button
          type="button"
          aria-label="선택한 컷 뒤로 이동"
          onClick={() => onMovePanel(1)}
          disabled={safeSelectedIndex >= panelCount - 1}
          className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-line bg-panel text-fg-2 transition-colors duration-150 hover:border-line-strong hover:text-fg disabled:opacity-45 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          <ChevronRight size={16} aria-hidden="true" />
        </button>
        <button
          type="button"
          aria-label="선택한 컷 삭제"
          onClick={onRemovePanel}
          disabled={panelCount <= 1}
          className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-line bg-panel text-fg-2 transition-colors duration-150 hover:border-line-strong hover:text-fg disabled:opacity-45 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          <Trash2 size={15} aria-hidden="true" />
        </button>
      </div>

      <div className="inline-flex items-center gap-1" role="group" aria-label="미리보기 배치">
        <button
          type="button"
          aria-pressed={previewMode === "grid"}
          onClick={() => onSelectPreviewMode("grid")}
          className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
            previewMode === "grid"
              ? "border-accent bg-accent/15 text-accent"
              : "border-line bg-panel text-fg-2 hover:text-fg"
          }`}
        >
          <LayoutGrid size={14} aria-hidden="true" />
          격자 보기
        </button>
        <button
          type="button"
          aria-pressed={previewMode === "vertical"}
          onClick={() => onSelectPreviewMode("vertical")}
          className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
            previewMode === "vertical"
              ? "border-accent bg-accent/15 text-accent"
              : "border-line bg-panel text-fg-2 hover:text-fg"
          }`}
        >
          <Rows3 size={14} aria-hidden="true" />
          세로 스크롤
        </button>
      </div>
    </div>
  );
}
