import { useState } from "react";

export function StudioSelectionFrameScale({
  disabled = false,
  onScaleAlong,
}: {
  disabled?: boolean;
  onScaleAlong: (scaleX: number, scaleY: number, angleDeg: number) => void;
}) {
  const [angle, setAngle] = useState(0);
  return (
    <div className="flex flex-wrap items-center gap-1 [word-break:keep-all]" data-testid="selection-frame-scale">
      <label className="flex min-h-11 items-center gap-1 text-xs font-semibold text-fg">
        상자 각도
        <input
          aria-label="변형 상자 각도"
          type="number"
          min={-180}
          max={180}
          value={angle}
          disabled={disabled}
          className="h-11 w-16 rounded-lg border border-line bg-card px-1 text-xs text-fg"
          onChange={(event) => setAngle(Number(event.target.value))}
        />
      </label>
      <button
        type="button"
        className="min-h-11 rounded-lg border border-line bg-card px-2 text-xs font-semibold text-fg disabled:opacity-50"
        disabled={disabled}
        onClick={() => onScaleAlong(1.1, 1, angle)}
      >
        상자 가로로 키우기
      </button>
      <button
        type="button"
        className="min-h-11 rounded-lg border border-line bg-card px-2 text-xs font-semibold text-fg disabled:opacity-50"
        disabled={disabled}
        onClick={() => onScaleAlong(1, 1.1, angle)}
      >
        상자 세로로 키우기
      </button>
    </div>
  );
}
