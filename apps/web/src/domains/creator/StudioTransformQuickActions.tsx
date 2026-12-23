import { FlipHorizontal2, FlipVertical2, RotateCw, ScanSearch } from "lucide-react";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

export interface StudioTransformQuickActionsProps {
  readonly disabled: boolean;
  readonly disabledReason: string | null;
  readonly onZoomToSelection?: () => void;
  readonly onFlipHorizontal?: () => void;
  readonly onFlipVertical?: () => void;
  readonly onRotateQuarter?: () => void;
  readonly onShear?: () => void;
}

export function StudioTransformQuickActions({
  disabled,
  disabledReason,
  onZoomToSelection,
  onFlipHorizontal,
  onFlipVertical,
  onRotateQuarter,
  onShear,
}: StudioTransformQuickActionsProps) {
  const bt = useBilingual("studio.selectionTransform");
  const className = "size-9 gap-0 px-0 pointer-coarse:size-11";
  return (
    <div className="flex items-end justify-end gap-1">
      {onZoomToSelection ? (
        <button
          type="button"
          disabled={disabled}
          onClick={onZoomToSelection}
          title={disabledReason ?? bt("선택 영역으로 확대 (⇧F)", "Zoom to selection (⇧F)")}
          aria-label={bt("선택 영역으로 확대", "Zoom to selection")}
          data-inspector-control-id="selection.zoom"
          data-inspector-priority="advanced"
          className={buttonClass({ size: "sm", variant: "quiet", className })}
        >
          <ScanSearch size={14} aria-hidden />
        </button>
      ) : null}
      {onRotateQuarter ? (
        <button
          type="button"
          disabled={disabled}
          onClick={onRotateQuarter}
          title={disabledReason ?? bt("선택한 레이어를 90° 돌리기", "Turn the selected layer 90°")}
          aria-label={bt("선택 90도 회전", "Turn selection 90 degrees")}
          data-inspector-control-id="selection.rotate-quarter"
          data-inspector-priority="advanced"
          className={buttonClass({ size: "sm", variant: "quiet", className })}
        >
          <RotateCw size={14} aria-hidden />
        </button>
      ) : null}
      {onShear ? (
        <button
          type="button"
          disabled={disabled}
          onClick={onShear}
          title={disabledReason ?? bt("선택한 레이어를 가로로 15° 기울이기", "Slant the selected layer 15°")}
          aria-label={bt("선택 가로 기울이기", "Slant selection")}
          data-inspector-control-id="selection.shear"
          data-inspector-priority="advanced"
          className={buttonClass({ size: "sm", variant: "quiet", className })}
        >
          <span aria-hidden className="text-[0.7rem] font-bold leading-none">/</span>
        </button>
      ) : null}
      {onFlipHorizontal ? (
        <button
          type="button"
          disabled={disabled}
          onClick={onFlipHorizontal}
          title={disabledReason ?? bt("좌우 반전 (⇧H)", "Flip left to right (⇧H)")}
          aria-label={bt("선택 좌우 반전", "Flip selection left to right")}
          data-inspector-control-id="selection.flip-horizontal"
          data-inspector-priority="advanced"
          className={buttonClass({ size: "sm", variant: "quiet", className })}
        >
          <FlipHorizontal2 size={14} aria-hidden />
        </button>
      ) : null}
      {onFlipVertical ? (
        <button
          type="button"
          disabled={disabled}
          onClick={onFlipVertical}
          title={disabledReason ?? bt("상하 반전 (⇧V)", "Flip top to bottom (⇧V)")}
          aria-label={bt("선택 상하 반전", "Flip selection top to bottom")}
          data-inspector-control-id="selection.flip-vertical"
          data-inspector-priority="advanced"
          className={buttonClass({ size: "sm", variant: "quiet", className })}
        >
          <FlipVertical2 size={14} aria-hidden />
        </button>
      ) : null}
    </div>
  );
}
