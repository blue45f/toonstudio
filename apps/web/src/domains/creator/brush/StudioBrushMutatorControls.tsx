import { useSyncExternalStore } from "react";

import {
  planStudioBrushMutation,
  readStudioBrushMutationRanges,
  setStudioBrushMutationRanges,
  subscribeStudioBrushMutationRanges,
} from "./studio-brush-mutator";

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
  const ranges = useSyncExternalStore(
    subscribeStudioBrushMutationRanges,
    readStudioBrushMutationRanges,
    readStudioBrushMutationRanges,
  );

  return (
    <div className="space-y-1.5">
      <button
        type="button"
        aria-label="붓 흔들기"
        className="min-h-11 w-full rounded-lg border border-line bg-panel px-2.5 text-xs font-medium text-fg hover:bg-raised"
        onClick={() => {
          const next = planStudioBrushMutation({ strokeWidth, tipAngle, color, ranges });
          onStrokeWidth(next.strokeWidth);
          onTipAngle(next.tipAngle);
          onColor(next.color);
        }}
      >
        붓 흔들기
      </button>
      <label className="flex items-center justify-between gap-2 text-[11px] text-fg-2">
        <span>크기 폭</span>
        <input
          type="range"
          min={0}
          max={50}
          aria-label="크기 폭"
          value={Math.round(ranges.sizeRatio * 100)}
          onChange={(event) => setStudioBrushMutationRanges({ sizeRatio: Number(event.currentTarget.value) / 100 })}
          className="h-11 w-24 accent-accent"
        />
      </label>
      <label className="flex items-center justify-between gap-2 text-[11px] text-fg-2">
        <span>기울기 폭</span>
        <input
          type="range"
          min={0}
          max={90}
          aria-label="기울기 폭"
          value={ranges.rotationDeg}
          onChange={(event) => setStudioBrushMutationRanges({ rotationDeg: Number(event.currentTarget.value) })}
          className="h-11 w-24 accent-accent"
        />
      </label>
      <label className="flex items-center justify-between gap-2 text-[11px] text-fg-2">
        <span>색 폭</span>
        <input
          type="range"
          min={0}
          max={40}
          aria-label="색 폭"
          value={ranges.hueDeg}
          onChange={(event) => setStudioBrushMutationRanges({ hueDeg: Number(event.currentTarget.value) })}
          className="h-11 w-24 accent-accent"
        />
      </label>
    </div>
  );
}
