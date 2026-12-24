import { StudioPressureCurveGraph } from "../workspace/StudioPressureCurveGraph";

import { cx } from "@/shared/lib/cx";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

export interface StudioBrushInputControlsProps {
  useVelocityPressure: boolean;
  onUseVelocityPressureChange: (value: boolean) => void;
  velocitySensitivity: number;
  onVelocitySensitivityChange: (value: number) => void;
  pressureCurve: number;
  onPressureCurveChange: (value: number) => void;
  pressureMinSize?: number;
  onPressureMinSizeChange?: (value: number) => void;
  density?: "compact" | "touch";
}
export function StudioBrushInputControls({
  useVelocityPressure,
  onUseVelocityPressureChange,
  velocitySensitivity,
  onVelocitySensitivityChange,
  pressureCurve,
  onPressureCurveChange,
  pressureMinSize = 0,
  onPressureMinSizeChange,
  density = "compact",
}: StudioBrushInputControlsProps) {
  const bt = useBilingual("studio.pressureSettings");
  const touch = density === "touch";

  return (
    <section
      aria-label={bt("필압 입력", "Pen pressure")}
      className={cx("border-t border-line/35", touch ? "mt-2.5 space-y-2.5 pt-2.5" : "space-y-2 pt-2")}
    >
      <label
        className={cx(
          "flex cursor-pointer items-center justify-between gap-3 text-fg-2",
          touch ? "min-h-11 rounded-lg bg-card/45 px-2.5 text-xs" : "text-sm"
        )}
      >
        <span>
          <span className="block font-medium">{bt("마우스·터치 속도 필압", "Pressure from mouse or touch speed")}</span>
          {touch ? (
            <span className="block text-xs leading-relaxed text-fg-3">
              {bt("스타일러스 필압이 없을 때 CSS 화면 속도로 굵기를 보완", "Without pen pressure, stroke width follows how fast you move.")}
            </span>
          ) : null}
        </span>
        <input
          type="checkbox"
          checked={useVelocityPressure}
          onChange={(event) => onUseVelocityPressureChange(event.target.checked)}
          className={cx("shrink-0 rounded accent-accent", touch ? "size-5" : "size-4")}
        />
      </label>

      {useVelocityPressure ? (
        <label className={cx("flex items-center justify-between gap-2 text-fg-3", touch ? "text-xs" : "text-xs")}>
          <span>{bt("속도 감도", "Speed sensitivity")}</span>
          <span className="flex min-w-0 flex-1 items-center justify-end gap-1.5">
            <input
              type="range"
              min={0.1}
              max={1}
              step={0.05}
              value={velocitySensitivity}
              onChange={(event) => onVelocitySensitivityChange(Number(event.target.value))}
              aria-label={bt("마우스와 터치 속도 필압 감도", "Speed sensitivity for mouse and touch")}
              className={cx("cursor-pointer accent-accent", touch ? "h-10 w-full max-w-52" : "w-20")}
            />
            <span className="w-9 text-right tabular-nums">{Math.round(velocitySensitivity * 100)}%</span>
          </span>
        </label>
      ) : null}

      <StudioPressureCurveGraph
        pressureCurve={pressureCurve}
        onPressureCurveChange={onPressureCurveChange}
        pressureMinSize={pressureMinSize}
        density={density}
      />

      <div className={cx("space-y-1.5", touch ? "pt-0.5" : "")}>
        <label className={cx("flex items-center justify-between gap-2 text-fg-3", touch ? "text-xs" : "text-xs")}>
          <span className="font-medium text-fg-2">{bt("최소 굵기", "Smallest width")}</span>
          <span className="flex min-w-0 flex-1 items-center justify-end gap-1.5">
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={pressureMinSize}
              onChange={(event) => onPressureMinSizeChange?.(Number(event.target.value))}
              aria-label={bt("필압 최소 굵기 비율", "Smallest width at the lightest pressure")}
              className={cx("cursor-pointer accent-accent", touch ? "h-10 w-full max-w-52" : "w-24")}
            />
            <span className="w-9 text-right tabular-nums">{Math.round(pressureMinSize * 100)}%</span>
          </span>
        </label>
        <p className={cx("leading-relaxed text-fg-3", touch ? "text-xs" : "text-xs")}>
          {bt("필압 0에서도 남는 굵기 비율이에요. 0%면 아주 약한 필압은 거의 안 그려지고, CSP의 Size Min과 같은 역할이에요.", "How much width stays even with almost no pressure. At 0%, very light strokes barely show. It works like Size Min in CSP.")}
        </p>
        <div className="flex flex-wrap gap-1">
          {[0, 0.1, 0.25, 0.5].map((value) => (
            <button
              key={value}
              type="button"
              className={cx(
                "rounded-md border px-2 py-1 text-xs tabular-nums transition-colors",
                Math.abs(pressureMinSize - value) < 0.001
                  ? "border-accent/50 bg-accent-soft text-accent"
                  : "border-line bg-card/50 text-fg-3 hover:bg-card"
              )}
              onClick={() => onPressureMinSizeChange?.(value)}
            >
              {Math.round(value * 100)}%
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
