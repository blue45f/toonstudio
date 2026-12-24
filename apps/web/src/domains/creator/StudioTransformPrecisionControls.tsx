import { r3c07StatusText } from "./studio-panel-extended-status-i18n";
import { Link2, Unlink2 } from "lucide-react";

import { selectionReason } from "./selection/selection-reason-copy";

import type { StudioSelectionResizeAnchor } from "./selection/selection-transform-advanced";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

const RESIZE_ANCHOR_OPTIONS: readonly {
  readonly value: StudioSelectionResizeAnchor;
  readonly label: string;
  readonly labelEn: string;
}[] = [
  { value: "top-left", label: "↖ 왼쪽 위", labelEn: "↖ Top left" },
  { value: "top-center", label: "↑ 위", labelEn: "↑ Top" },
  { value: "top-right", label: "↗ 오른쪽 위", labelEn: "↗ Top right" },
  { value: "middle-left", label: "← 왼쪽", labelEn: "← Left" },
  { value: "center", label: "• 가운데", labelEn: "• Center" },
  { value: "middle-right", label: "→ 오른쪽", labelEn: "→ Right" },
  { value: "bottom-left", label: "↙ 왼쪽 아래", labelEn: "↙ Bottom left" },
  { value: "bottom-center", label: "↓ 아래", labelEn: "↓ Bottom" },
  { value: "bottom-right", label: "↘ 오른쪽 아래", labelEn: "↘ Bottom right" },
];

export interface StudioTransformPrecisionControlsProps {
  readonly disabled: boolean;
  readonly interactionDisabledReason: string | null;
  readonly supportsWidth: boolean;
  readonly supportsHeight: boolean;
  readonly sizeDisabledReason?: string | null;
  readonly resizeAnchor: StudioSelectionResizeAnchor;
  readonly onResizeAnchorChange: (anchor: StudioSelectionResizeAnchor) => void;
  readonly showAspectLockControl: boolean;
  readonly aspectLocked: boolean;
  readonly multi: boolean;
  readonly supportsAspectLock: boolean;
  readonly onToggleAspectLock: () => void;
  readonly showStrokeWidthControl: boolean;
  readonly scaleStrokeWidth: boolean;
  readonly onToggleStrokeWidth: () => void;
}

export function StudioTransformPrecisionControls({
  disabled,
  interactionDisabledReason,
  supportsWidth,
  supportsHeight,
  sizeDisabledReason,
  resizeAnchor,
  onResizeAnchorChange,
  showAspectLockControl,
  aspectLocked,
  multi,
  supportsAspectLock,
  onToggleAspectLock,
  showStrokeWidthControl,
  scaleStrokeWidth,
  onToggleStrokeWidth,
}: StudioTransformPrecisionControlsProps) {
  const bt = useBilingual("studio.selectionGeometry");
  const aspectLockLabel = aspectLocked ? bt("가로세로 비율 잠금 해제", "Unlock aspect ratio") : bt("가로세로 비율 잠금", "Lock aspect ratio");
  return (
    <div className="mb-2 flex items-end gap-1.5">
      <label className="grid min-w-0 flex-1 gap-0.5">
        <span className="text-xs font-bold tracking-tight text-fg-3">{bt("크기 기준점", "Resize from")}</span>
        <select
          value={resizeAnchor}
          disabled={disabled || (!supportsWidth && !supportsHeight)}
          title={
            interactionDisabledReason
            ?? ((!supportsWidth && !supportsHeight)
              ? selectionReason(bt, sizeDisabledReason) ?? r3c07StatusText("studio.panelStatus.r3c07.transformPrecision.sizeUnsupported", "이 선택은 수치 크기 조절을 지원하지 않아요.")
              : bt("W/H 입력 시 고정할 기준점", "The point that stays put when you type W/H"))
          }
          aria-label={bt("크기 조절 기준점", "Resize from")}
          data-inspector-control-id="selection.resize-anchor"
          data-inspector-priority="advanced"
          onChange={(event) => onResizeAnchorChange(event.currentTarget.value as StudioSelectionResizeAnchor)}
          className="h-9 min-w-0 rounded-lg border border-line bg-card px-2 text-[0.75rem] font-semibold text-fg outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50 pointer-coarse:h-11"
        >
          {RESIZE_ANCHOR_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>{bt(option.label, option.labelEn)}</option>
          ))}
        </select>
      </label>
      {showAspectLockControl ? (
        <button
          type="button"
          aria-pressed={aspectLocked}
          aria-label={aspectLockLabel}
          disabled={disabled || multi || !supportsAspectLock}
          title={
            disabled
              ? interactionDisabledReason ?? r3c07StatusText("studio.panelStatus.r3c07.transformPrecision.ratioLockUnavailable", "현재 편집 상태에서는 비율 잠금을 바꿀 수 없어요.")
              : multi
                ? bt("여러 개를 고르면 배치가 흐트러지지 않게 항상 같은 비율로 크기를 조절해요.", "Several items always resize in proportion, so their layout stays intact.")
                : supportsAspectLock
                  ? aspectLockLabel
                  : bt("이 요소는 가로세로 크기를 함께 저장하지 않아요.", "This item doesn't store both a width and a height.")
          }
          data-inspector-control-id="selection.lock-aspect"
          data-inspector-priority="advanced"
          onClick={onToggleAspectLock}
          className={buttonClass({
            size: "sm",
            variant: "quiet",
            className: cn("size-9 gap-0 px-0 pointer-coarse:size-11", aspectLocked && "bg-accent-soft/60 text-accent"),
          })}
        >
          {aspectLocked ? <Link2 size={14} aria-hidden /> : <Unlink2 size={14} aria-hidden />}
        </button>
      ) : null}
      {showStrokeWidthControl ? (
        <button
          type="button"
          aria-pressed={scaleStrokeWidth}
          aria-label={bt("선 굵기도 함께 확대", "Scale line weight too")}
          disabled={disabled}
          title={
            interactionDisabledReason
            ?? (scaleStrokeWidth ? bt("선 굵기도 크기와 함께 키워요", "Line weight grows with the size") : bt("선 굵기는 그대로 두고 배치와 크기만 바꿔요", "Line weight stays the same; only position and size change"))
          }
          data-inspector-control-id="selection.scale-stroke-width"
          data-inspector-priority="advanced"
          onClick={onToggleStrokeWidth}
          className={buttonClass({
            size: "sm",
            variant: "quiet",
            className: cn("h-9 min-w-9 px-2 text-xs pointer-coarse:h-11", scaleStrokeWidth && "bg-accent-soft/60 text-accent"),
          })}
        >
          {bt("선 굵기", "Line weight")}
        </button>
      ) : null}
    </div>
  );
}
