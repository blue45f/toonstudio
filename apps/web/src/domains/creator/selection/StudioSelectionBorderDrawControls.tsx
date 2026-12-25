/**
 * 선택 워크벤치 테두리 상자의 "현재 색으로 테두리 그리기" 줄. 위치·두께는 테두리 선택과 같은 값을 쓰고,
 * 캔버스 가장자리에도 그릴지만 따로 고른다. 선택·그림·잠금이 바뀌면 진행 중인 그리기를 취소한다.
 */
import { LoaderCircle, PenLine } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

import { STUDIO_SELECTION_BORDER_DRAW_I18N_KO } from "./studio-selection-border-draw-i18n";

import { useT } from "@/shared/lib/i18n";

import type { StudioSelectionBorderDrawOutcome } from "./studio-selection-border-draw-apply";
import type { StudioSelectionBorderDrawHandler } from "./useStudioSelectionBorderDraw";
import type { StudioSelectionBorderPlacement } from "./selection-border";
import type { PixelSelection } from "../studio-selection-tools";

type Key = keyof typeof STUDIO_SELECTION_BORDER_DRAW_I18N_KO;

export interface StudioSelectionBorderDrawControlsProps {
  readonly selection: PixelSelection | null;
  readonly imageSource: string | null;
  readonly widthPx: number;
  readonly placement: StudioSelectionBorderPlacement;
  readonly color: string;
  readonly disabled: boolean;
  readonly onDraw: StudioSelectionBorderDrawHandler;
  readonly onRunningChange: (running: boolean) => void;
  /** `warn`은 하지 못한 일이라는 뜻이다. */
  readonly onStatus: (text: string, warn?: boolean) => void;
}

const OUTCOME_KEYS: Readonly<Record<Exclude<StudioSelectionBorderDrawOutcome, "applied" | "cancelled">, Key>> = {
  empty: "studio.selectionBorderDraw.empty",
  stale: "studio.selectionBorderDraw.stale",
  locked: "studio.selectionBorderDraw.locked",
  refused: "studio.selectionBorderDraw.locked",
  failed: "studio.selectionBorderDraw.failed",
};

export function StudioSelectionBorderDrawControls({
  selection,
  imageSource,
  widthPx,
  placement,
  color,
  disabled,
  onDraw,
  onRunningChange,
  onStatus,
}: StudioSelectionBorderDrawControlsProps) {
  const t = useT();
  const text = (key: Key, params?: Readonly<Record<string, string | number>>) =>
    params ? t(key, params, STUDIO_SELECTION_BORDER_DRAW_I18N_KO[key]) : t(key, STUDIO_SELECTION_BORDER_DRAW_I18N_KO[key]);
  const canvasEdgeId = useId();
  const [canvasEdge, setCanvasEdge] = useState(true);
  const [running, setRunning] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const runningChangeRef = useRef(onRunningChange);
  useEffect(() => {
    runningChangeRef.current = onRunningChange;
  });

  useEffect(() => () => {
    if (!abortRef.current) return;
    abortRef.current.abort();
    abortRef.current = null;
    setRunning(false);
    runningChangeRef.current(false);
  }, [selection, imageSource]);

  const draw = async () => {
    if (disabled || running) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setRunning(true);
    onRunningChange(true);
    onStatus(text("studio.selectionBorderDraw.drawing"));
    try {
      const outcome = await onDraw({ widthPx, placement, canvasEdge, color }, controller.signal);
      // 반영하면 그림이 바뀌어 위 정리가 먼저 돌 수 있으므로, 반영 알림은 취소 여부와 상관없이 남긴다.
      if (outcome === "applied") {
        onStatus(text("studio.selectionBorderDraw.applied", {
          placement: text(`studio.selectionBorderDraw.placement.${placement}`),
          width: widthPx,
        }));
      } else if (outcome !== "cancelled" && abortRef.current === controller) {
        onStatus(text(OUTCOME_KEYS[outcome]), true);
      }
    } catch {
      if (abortRef.current === controller) onStatus(text("studio.selectionBorderDraw.failed"), true);
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
        setRunning(false);
        onRunningChange(false);
      }
    }
  };

  return (
    <div className="space-y-1.5 border-t border-line/60 pt-2" data-studio-selection-border-draw="true">
      <label htmlFor={canvasEdgeId} className="flex items-center gap-2 text-xs text-fg-3 pointer-coarse:min-h-11 max-lg:min-h-11">
        <input
          id={canvasEdgeId}
          type="checkbox"
          className="size-3.5 accent-accent"
          checked={canvasEdge}
          disabled={running}
          onChange={(event) => setCanvasEdge(event.currentTarget.checked)}
        />
        <span>{text("studio.selectionBorderDraw.canvasEdge")}</span>
      </label>
      <button
        type="button"
        className="inline-flex min-h-9 w-full items-center justify-center gap-1.5 rounded-lg border border-line bg-card px-2 text-xs font-medium text-fg-2 transition hover:border-accent/50 disabled:cursor-not-allowed disabled:opacity-45 pointer-coarse:min-h-11 max-lg:min-h-11"
        disabled={disabled || running}
        onClick={() => void draw()}
        aria-label={text("studio.selectionBorderDraw.drawAria", { color })}
      >
        {running
          ? <LoaderCircle className="size-3.5 animate-spin" aria-hidden="true" />
          : <PenLine className="size-3.5" aria-hidden="true" />}
        <span className="size-3 rounded-sm border border-line" style={{ backgroundColor: color }} aria-hidden="true" />
        {text("studio.selectionBorderDraw.draw")}
      </button>
      <p className="text-xs leading-relaxed text-fg-3">{text("studio.selectionBorderDraw.hint")}</p>
    </div>
  );
}
