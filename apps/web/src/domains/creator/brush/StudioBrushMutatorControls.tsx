import { useSyncExternalStore } from "react";

import {
  planStudioBrushMutation,
  readStudioBrushMutationRanges,
  setStudioBrushMutationRanges,
  subscribeStudioBrushMutationRanges,
} from "./studio-brush-mutator";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

export function StudioBrushMutatorControls({
  strokeWidth,
  tipAngle,
  color,
  onStrokeWidth,
  onTipAngle,
  onColor,
}: {
  readonly strokeWidth: number;
  readonly tipAngle: number;
  readonly color: string;
  readonly onStrokeWidth: (width: number) => void;
  readonly onTipAngle: (angle: number) => void;
  readonly onColor: (color: string) => void;
}) {
  const bt = useBilingual("studio.brushVariation");
  const ranges = useSyncExternalStore(
    subscribeStudioBrushMutationRanges,
    readStudioBrushMutationRanges,
    readStudioBrushMutationRanges,
  );

  return (
    <div className="space-y-1.5">
      <button
        type="button"
        aria-label={bt("붓 흔들기", "Vary the brush")}
        className="min-h-11 w-full rounded-lg border border-line bg-panel px-2.5 text-xs font-medium text-fg hover:bg-raised"
        onClick={() => {
          const next = planStudioBrushMutation({ strokeWidth, tipAngle, color, ranges });
          onStrokeWidth(next.strokeWidth);
          onTipAngle(next.tipAngle);
          onColor(next.color);
        }}
      >
        {bt("붓 흔들기", "Vary the brush")}
      </button>
      <label className="flex items-center justify-between gap-2 text-[11px] text-fg-2">
        <span>{bt("크기 폭", "Size range")}</span>
        <input
          type="range"
          min={0}
          max={50}
          aria-label={bt("크기 폭", "Size range")}
          value={Math.round(ranges.sizeRatio * 100)}
          onChange={(event) => setStudioBrushMutationRanges({ sizeRatio: Number(event.currentTarget.value) / 100 })}
          className="h-11 w-24 accent-accent"
        />
      </label>
      <label className="flex items-center justify-between gap-2 text-[11px] text-fg-2">
        <span>{bt("기울기 폭", "Tilt range")}</span>
        <input
          type="range"
          min={0}
          max={90}
          aria-label={bt("기울기 폭", "Tilt range")}
          value={ranges.rotationDeg}
          onChange={(event) => setStudioBrushMutationRanges({ rotationDeg: Number(event.currentTarget.value) })}
          className="h-11 w-24 accent-accent"
        />
      </label>
      <label className="flex items-center justify-between gap-2 text-[11px] text-fg-2">
        <span>{bt("색 폭", "Color range")}</span>
        <input
          type="range"
          min={0}
          max={40}
          aria-label={bt("색 폭", "Color range")}
          value={ranges.hueDeg}
          onChange={(event) => setStudioBrushMutationRanges({ hueDeg: Number(event.currentTarget.value) })}
          className="h-11 w-24 accent-accent"
        />
      </label>
    </div>
  );
}
