/**
 * StudioDrawOptionsBar — 크기 미리보기 및 프리셋 칩 표시 부품.
 *
 * `StudioDrawOptionsBar.tsx`에서 분리한 순수 표시 계층이다. 상수·프리셋은 `studio-draw-options-bar-constants.ts`.
 */

import type { ReactElement, ReactNode } from "react";

import { STUDIO_FOCUS_RING } from "../studio-panel-ui";
import { triggerTactileTick } from "../studio-shell/studio-tactile-feedback";

import { cn } from "@/shared/lib/utils";

const PRESET_CHIP_MOTION =
  "transition-[background-color,border-color,color,scale] duration-150 motion-safe:enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none";

interface StudioDrawPresetChipButtonProps {
  readonly active: boolean;
  readonly ariaLabel: string;
  readonly onSelect: () => void;
  readonly children: ReactNode;
  readonly className?: string;
  readonly disabled?: boolean;
}

/** 브러시 크기·불투명도·손떨림 보정 프리셋 공용 44px 촉각 칩 버튼. */
export function StudioDrawPresetChipButton({
  active,
  ariaLabel,
  onSelect,
  children,
  className,
  disabled = false,
}: StudioDrawPresetChipButtonProps): ReactElement {
  return (
    <button
      type="button"
      disabled={disabled}
      aria-label={ariaLabel}
      aria-pressed={active}
      onClick={() => {
        triggerTactileTick();
        onSelect();
      }}
      className={cn(
        "inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg px-2 text-xs font-bold tabular-nums",
        PRESET_CHIP_MOTION,
        STUDIO_FOCUS_RING,
        active ? "bg-accent text-on-accent" : "text-fg-3 hover:bg-raised hover:text-fg",
        className
      )}
    >
      {children}
    </button>
  );
}

export function SizePreview({
  size,
  color,
  opacity,
}: {
  size: number;
  color: string;
  opacity: number;
}): ReactElement {
  const d = Math.min(26, Math.max(4, size * 0.42));
  const halo = Math.min(30, d + 6);
  return (
    <span
      aria-hidden
      data-studio-draw-size-preview="true"
      data-studio-size-preview="true"
      className="relative grid size-9 shrink-0 place-items-center overflow-hidden rounded-lg border border-line/80 bg-canvas/90 tabular-nums shadow-[inset_0_1px_0_oklch(0.97_0.01_85/0.06)]"
    >
      <span
        className="absolute rounded-full opacity-25 blur-[1.5px]"
        style={{ width: halo, height: halo, background: color }}
      />
      <span
        className="relative rounded-full shadow-[0_1px_3px_oklch(0.1_0.01_70/0.35)] ring-1 ring-scrim/15"
        style={{
          width: d,
          height: d,
          backgroundColor: color,
          opacity: Math.max(0.2, opacity),
        }}
      />
    </span>
  );
}
