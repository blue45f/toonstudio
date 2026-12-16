import { ArrowLeftRight, Eraser, MoreHorizontal, Palette, Pencil, Undo2 } from "lucide-react";

import { StudioActionButton } from "./StudioActionButton";
import type { ThumbArcSide } from "./studio-thumb-arc-geometry";

export interface StudioThumbArcDockProps {
  readonly side: ThumbArcSide;
  readonly activeTool: "draw" | "eraser" | string;
  readonly canUndo: boolean;
  readonly locale?: string;
  readonly onSelectBrush: () => void;
  readonly onSelectEraser: () => void;
  readonly onToggleColor: () => void;
  readonly onUndo: () => void;
  readonly onOpenMore: () => void;
  readonly onToggleSide: (nextSide: ThumbArcSide) => void;
}

/**
 * 엄지 도달 반경에 맞춘 모바일 플로팅 아크 독.
 * 좌·우 오른손/왼손 대칭 Switch, 44x44px 터치 보장, 88% 이상 캔버스 면적 보존.
 */
export function StudioThumbArcDock({
  side,
  activeTool,
  canUndo,
  locale = "ko",
  onSelectBrush,
  onSelectEraser,
  onToggleColor,
  onUndo,
  onOpenMore,
  onToggleSide,
}: StudioThumbArcDockProps) {
  const isKo = locale.startsWith("ko");
  const isLeft = side === "left";

  return (
    <aside
      aria-label={isKo ? "엄지 빠른 도구" : "Thumb arc quick dock"}
      data-studio-thumb-arc-dock="true"
      data-side={side}
      className="studio-thumb-arc-dock"
    >
      <StudioActionButton
        active={activeTool === "draw"}
        pressed={activeTool === "draw"}
        aria-label={isKo ? "브러시" : "Brush"}
        data-thumb-arc-action="brush"
        onClick={onSelectBrush}
      >
        <Pencil size={18} aria-hidden="true" />
      </StudioActionButton>

      <StudioActionButton
        active={activeTool === "eraser"}
        pressed={activeTool === "eraser"}
        aria-label={isKo ? "지우개" : "Eraser"}
        data-thumb-arc-action="eraser"
        onClick={onSelectEraser}
      >
        <Eraser size={18} aria-hidden="true" />
      </StudioActionButton>

      <StudioActionButton
        aria-label={isKo ? "색상 고르기" : "Pick color"}
        data-thumb-arc-action="color"
        onClick={onToggleColor}
      >
        <Palette size={18} aria-hidden="true" />
      </StudioActionButton>

      <StudioActionButton
        aria-label={isKo ? "되돌리기" : "Undo"}
        unavailableReason={canUndo ? undefined : (isKo ? "되돌릴 작업이 아직 없어요" : "Nothing to undo yet")}
        data-thumb-arc-action="undo"
        onClick={onUndo}
      >
        <Undo2 size={18} aria-hidden="true" />
      </StudioActionButton>

      <StudioActionButton
        aria-label={isKo ? "도구 서랍 더보기" : "More tools"}
        data-thumb-arc-action="more"
        onClick={onOpenMore}
      >
        <MoreHorizontal size={18} aria-hidden="true" />
      </StudioActionButton>

      <button
        type="button"
        role="switch"
        aria-checked={isLeft}
        aria-label={isKo ? "왼손잡이 배치 전환" : "Left-handed layout switch"}
        data-thumb-arc-handedness="true"
        onClick={() => onToggleSide(isLeft ? "right" : "left")}
        className="studio-action-btn px-2 text-xs"
      >
        <ArrowLeftRight size={15} aria-hidden="true" />
      </button>
    </aside>
  );
}
