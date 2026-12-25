import type { ReactElement } from "react";

import { STUDIO_FOCUS_RING } from "../studio-panel-ui";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

/** Seed reshuffle row shared between the smart-filter panel and filter modal. */
export function StudioFilterSeedButton({
  seed,
  maxSeed,
  onReshuffle,
  compact = false,
}: {
  seed: number;
  maxSeed: number;
  onReshuffle: (nextSeed: number) => void;
  compact?: boolean;
}): ReactElement {
  const bt = useBilingual("studio.filterSeed");
  return (
    <div className={cn("flex items-center justify-between", compact ? "gap-2" : "gap-3")}>
      <span className="text-xs font-semibold text-fg-2">{bt("무늬 변화", "Pattern")}</span>
      <div className="flex items-center gap-2">
        <span className="text-xs tabular-nums text-fg-3">#{seed}</span>
        <button
          type="button"
          onClick={() => onReshuffle((seed + 7_919) % maxSeed)}
          className={cn(
            compact
              ? "min-h-8 rounded-lg border border-line bg-card px-2.5 text-xs font-semibold text-fg-2 hover:bg-raised hover:text-fg"
              : "min-h-11 rounded-xl border border-line bg-card px-3 text-xs font-semibold text-fg-2 hover:bg-raised hover:text-fg",
            STUDIO_FOCUS_RING,
          )}
        >
          {bt("무늬 다시 섞기", "Shuffle")}
        </button>
      </div>
    </div>
  );
}

/** Interactive 2D focus/center pad shared between blur controls in panel and modal. */
export function StudioFilterFocusPad({
  label,
  ariaLabel,
  xRatio,
  yRatio,
  onSelectRatio,
  compact = false,
}: {
  label: string;
  ariaLabel: string;
  xRatio: number;
  yRatio: number;
  onSelectRatio: (rx: number, ry: number) => void;
  compact?: boolean;
}): ReactElement {
  return (
    <div
      className={cn(
        "flex items-center justify-between border border-line/70 bg-card/55",
        compact ? "gap-2 rounded-lg px-2.5 py-1.5" : "gap-3 rounded-xl px-3 py-2",
      )}
    >
      <span className={compact ? "text-xs text-fg-3" : "text-xs font-semibold text-fg-2"}>
        {label} ({Math.round(xRatio * 100)}%, {Math.round(yRatio * 100)}%)
      </span>
      <button
        type="button"
        aria-label={ariaLabel}
        onClick={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          if (rect.width <= 0 || rect.height <= 0) return;
          const rx = Math.max(0, Math.min(1, Number(((e.clientX - rect.left) / rect.width).toFixed(2))));
          const ry = Math.max(0, Math.min(1, Number(((e.clientY - rect.top) / rect.height).toFixed(2))));
          onSelectRatio(rx, ry);
        }}
        className={cn(
          "relative shrink-0 cursor-crosshair border border-line bg-canvas",
          compact ? "h-10 w-14 rounded" : "h-12 w-16 rounded-lg",
          STUDIO_FOCUS_RING,
        )}
      >
        <span
          className={cn(
            "pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 rounded-full bg-accent ring-2 ring-card",
            compact ? "size-2.5" : "size-3",
          )}
          style={{ left: `${xRatio * 100}%`, top: `${yRatio * 100}%` }}
        />
      </button>
    </div>
  );
}
