import { CircleHelp } from "lucide-react";

import { useStudioDrawingClarity } from "../studio-cuttoon-editor/StudioDrawingClarityContext";

import { STUDIO_CANVAS_BOTTOM_HUD_CLASS, studioCanvasBottomHudStyle } from "./studio-canvas-bottom-hud";
import { localizeText } from "./studio-canvas-viewport-primitives";

import type { StudioCanvasViewportProps } from "./StudioCanvasViewportTypes";

import { cn } from "@/shared/lib/utils";

export interface StudioCanvasQuickStartHudButtonProps {
  readonly tool: StudioCanvasViewportProps["tool"];
  readonly canvasOnlyMode: boolean;
  readonly showQuickStart: StudioCanvasViewportProps["showQuickStart"];
  readonly onOpen: () => void;
  readonly t: (key: string, fallback?: string) => string;
}

/**
 * 캔버스 오른쪽 아래 "도구 빠른 실행" 단추. 심플 크롬에서는 캔버스 위에 띄우지 않는다.
 * 같은 일은 파일 메뉴 "빠른 시작"·보기/도움말 메뉴·F1 검색·? 단축키에서 그대로 연다.
 */
export function StudioCanvasQuickStartHudButton({
  tool,
  canvasOnlyMode,
  showQuickStart,
  onOpen,
  t,
}: StudioCanvasQuickStartHudButtonProps) {
  const quietCanvasHelp = Boolean(useStudioDrawingClarity()?.active);
  if (quietCanvasHelp) return null;
  const label = localizeText(t, "도구 빠른 실행", "studio.canvas.openQuickStart");
  return (
    <button
      type="button"
      onClick={onOpen}
      className={cn(
        "absolute right-3 z-30 hidden size-11 place-items-center rounded-lg border border-line bg-panel/90 text-xs font-bold text-fg-2 shadow-md backdrop-blur transition-colors hover:bg-raised hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent lg:grid",
        STUDIO_CANVAS_BOTTOM_HUD_CLASS,
        canvasOnlyMode && "!hidden",
      )}
      style={studioCanvasBottomHudStyle(tool === "draw" && !canvasOnlyMode)}
      aria-label={label}
      aria-expanded={Boolean(showQuickStart)}
      title={label}
    >
      <CircleHelp size={16} aria-hidden />
    </button>
  );
}
