import { Lock, Minus, Plus } from "lucide-react";
import { memo } from "react";

import { viewActionHint } from "../workspace/view-action-hints";
import { stepStudioViewZoom } from "../studio-view-controls";
import { StudioToolHintTarget } from "../inspector/StudioToolHint";

import { localizeText } from "./studio-canvas-viewport-primitives";

import type { StudioAppSettings } from "../studio-app-settings";

import { useT } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

export interface StudioCanvasControlsProps {
  canvasOnlyMode: boolean;
  /** 휠 방식은 캔버스만 보기에서 쓰지 않는다(도구막대를 복원하면 행2 배율 메뉴·설정에서 바꾼다). 호출부 호환을 위해 받기만 한다. */
  wheelMode: StudioAppSettings["mouse"]["wheel"];
  zoomLocked: boolean;
  toggleWheelCanvasMode: () => void;
  setZoomLocked: import("react").Dispatch<import("react").SetStateAction<boolean>>;
  zoomOutUnavailableReason?: string;
  viewTransformSuppressed: boolean;
  zoomOutAtLimit: boolean;
  setZoom: import("react").Dispatch<import("react").SetStateAction<number>>;
  viewBusyReason?: string;
  zoomLockedReason?: string;
  setActualPixelView: () => void;
  effScale: number;
  zoomInUnavailableReason?: string;
  zoomInAtLimit: boolean;
}

export const StudioCanvasControls = memo(function StudioCanvasControls({
  canvasOnlyMode,
  zoomLocked,
  setZoomLocked,
  zoomOutUnavailableReason,
  viewTransformSuppressed,
  zoomOutAtLimit,
  setZoom,
  viewBusyReason,
  zoomLockedReason,
  setActualPixelView,
  effScale,
  zoomInUnavailableReason,
  zoomInAtLimit,
}: StudioCanvasControlsProps) {
  const t = useT();
  const bt = useBilingual("studio.viewAction");

  return (
    <div
      role="group"
      aria-label={localizeText(t, "캔버스 보기 조작", "studio.canvas.viewInputControls")}
      data-studio-canvas-only-zoom="true"
      className={cn(
        // 캔버스만 보기에서 남는 둘 중 하나(다른 하나는 '도구막대 복원'). 떠 있는 면: 불투명 면·선 하나·그림자 하나, 반경 8px.
        "absolute bottom-3 left-3 z-30 hidden items-center gap-1 rounded-lg border border-line bg-panel p-1 shadow-[var(--elevation-2)]",
        canvasOnlyMode && "lg:flex"
      )}
    >
      {zoomLocked ? (
        // 배율이 잠겨 있으면 −·+가 왜 안 되는지 보이게 잠금 해제만 남긴다. 휠 방식은 도구막대를 복원한 뒤 바꾼다.
        <button
          type="button"
          aria-pressed
          aria-label={localizeText(t, "캔버스 배율 잠금 해제", "studio.canvas.zoomLock.unlock")}
          data-studio-canvas-only-zoom-unlock="true"
          onClick={() => setZoomLocked(false)}
          className="grid size-11 shrink-0 place-items-center rounded-md bg-warning-soft text-warning transition-colors hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent motion-reduce:transition-none"
        >
          <Lock className="size-4" aria-hidden />
        </button>
      ) : null}
      <StudioToolHintTarget
        hint={viewActionHint("zoomOut", bt)}
        unavailableReason={zoomOutUnavailableReason}
        preferredSide="top"
      >
        <button
          type="button"
          onClick={() => {
            if (!viewTransformSuppressed && !zoomLocked && !zoomOutAtLimit) {
              setZoom((current) => stepStudioViewZoom(current, -1));
            }
          }}
          aria-disabled={viewTransformSuppressed || zoomLocked || zoomOutAtLimit ? true : undefined}
          className={cn(
            "grid size-11 min-h-11 min-w-11 place-items-center rounded-md text-fg-2 transition-colors hover:bg-raised hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent motion-reduce:transition-none",
            (viewTransformSuppressed || zoomLocked || zoomOutAtLimit) && "cursor-not-allowed opacity-40"
          )}
          aria-label={t("studio.shortcuts.row.view.zoomOut")}
        >
          <Minus className="size-4" aria-hidden />
        </button>
      </StudioToolHintTarget>
      <StudioToolHintTarget
        hint={viewActionHint("actualSize", bt)}
        unavailableReason={viewBusyReason ?? zoomLockedReason}
        preferredSide="top"
      >
        <button
          type="button"
          onClick={() => {
            if (!viewTransformSuppressed && !zoomLocked) setActualPixelView();
          }}
          aria-disabled={viewTransformSuppressed || zoomLocked ? true : undefined}
          className={cn(
            "inline-flex min-h-11 min-w-[3.5rem] items-center justify-center rounded-md px-2.5 text-center text-xs font-semibold tabular-nums text-fg transition-colors hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent motion-reduce:transition-none",
            (viewTransformSuppressed || zoomLocked) && "cursor-not-allowed opacity-40"
          )}
          aria-label={localizeText(t, "실제 픽셀 100% 보기", "studio.canvas.actualPixelAria")}
          data-studio-zoom-percent={Math.round(effScale * 100)}
        >
          {Math.round(effScale * 100)}%
        </button>
      </StudioToolHintTarget>
      <StudioToolHintTarget
        hint={viewActionHint("zoomIn", bt)}
        unavailableReason={zoomInUnavailableReason}
        preferredSide="top"
      >
        <button
          type="button"
          onClick={() => {
            if (!viewTransformSuppressed && !zoomLocked && !zoomInAtLimit) {
              setZoom((current) => stepStudioViewZoom(current, 1));
            }
          }}
          aria-disabled={viewTransformSuppressed || zoomLocked || zoomInAtLimit ? true : undefined}
          className={cn(
            "grid size-11 min-h-11 min-w-11 place-items-center rounded-md text-fg-2 transition-colors hover:bg-raised hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent motion-reduce:transition-none",
            (viewTransformSuppressed || zoomLocked || zoomInAtLimit) && "cursor-not-allowed opacity-40"
          )}
          aria-label={t("studio.shortcuts.row.view.zoomIn")}
        >
          <Plus className="size-4" aria-hidden />
        </button>
      </StudioToolHintTarget>
    </div>
  );
});
