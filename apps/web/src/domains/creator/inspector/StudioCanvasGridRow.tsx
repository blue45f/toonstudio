/** 캔버스 패널의 격자 한 줄: 보이기, 격자·안내선 색, 간격, 줄 방향. */

import { useSyncExternalStore } from "react";

import { localizeText } from "../canvas/studio-canvas-viewport-primitives";
import { readStudioGuideColor, requestStudioGuideColor, subscribeStudioGuideColor } from "../canvas/studio-guide-color";
import { readStudioRectGridAxis, requestStudioRectGridAxis, subscribeStudioRectGridAxis, type StudioRectGridAxis } from "../canvas/studio-rect-grid-axis";

import { useT } from "@/shared/lib/i18n";

import "../localization/studio-panel-labels-i18n";

export interface StudioCanvasGridRowProps {
  readonly checkboxClass: string;
  readonly disabled: boolean;
  readonly gridSize: number;
  readonly rowClass: string;
  readonly showGrid: boolean;
  readonly onGridSizeChange: (size: number) => void;
  readonly onShowGridChange: (visible: boolean) => void;
}

export function StudioCanvasGridRow({
  checkboxClass, disabled, gridSize, rowClass, showGrid, onGridSizeChange, onShowGridChange,
}: StudioCanvasGridRowProps) {
  const t = useT();
  const gridAxis = useSyncExternalStore(subscribeStudioRectGridAxis, readStudioRectGridAxis, readStudioRectGridAxis);
  const guideColor = useSyncExternalStore(subscribeStudioGuideColor, readStudioGuideColor, readStudioGuideColor);
  return (
    <label className={rowClass}>
      {localizeText(t, "그리드 격자 표시", "studio.canvas.showGrid")}
      <span className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={showGrid}
          onChange={(event) => onShowGridChange(event.currentTarget.checked)}
          disabled={disabled}
          className={checkboxClass}
        />
        <input
          type="color"
          value={guideColor}
          aria-label={localizeText(t, "격자·안내선 색", "studio.canvas.guideColor")}
          disabled={disabled}
          onChange={(event) => requestStudioGuideColor(event.currentTarget.value)}
          className="h-11 w-11 cursor-pointer rounded border border-line bg-card disabled:cursor-not-allowed disabled:opacity-60"
        />
        {showGrid && (
          <select
            value={gridSize}
            onChange={(event) => onGridSizeChange(Number(event.currentTarget.value))}
            disabled={disabled}
            aria-label={localizeText(t, "그리드 간격", "studio.canvas.gridSize")}
            className="min-h-9 rounded border border-line bg-card px-1 text-xs focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-60"
          >
            {[20, 30, 40, 50, 60, 80].map((size) => (
              <option key={size} value={size}>
                {size}px
              </option>
            ))}
          </select>
        )}
        {showGrid && (
          <select
            value={gridAxis}
            onChange={(event) => requestStudioRectGridAxis(event.currentTarget.value as StudioRectGridAxis)}
            disabled={disabled}
            aria-label={localizeText(t, "격자 줄 방향", "studio.canvas.gridAxis")}
            className="min-h-11 rounded border border-line bg-card px-1 text-[11px] focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-60"
          >
            <option value="both">{localizeText(t, "가로·세로", "studio.canvas.gridAxis.both")}</option>
            <option value="horizontal">{localizeText(t, "가로줄만", "studio.canvas.gridAxis.horizontal")}</option>
            <option value="vertical">{localizeText(t, "세로줄만", "studio.canvas.gridAxis.vertical")}</option>
          </select>
        )}
      </span>
    </label>
  );
}
