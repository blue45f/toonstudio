/**
 * 적합 미터: 받은 축만 12×6 칸으로 그린다. 꽉 참 = 맞음 · 왼쪽 절반 = 조금 · 빈 테두리 + 사선 = 안 맞음 · 점선 테두리 = 모름.
 * 그림은 aria-hidden, 같은 내용을 sr-only 문장과 title로 준다. 점수 숫자는 없다.
 */

import { METER_AXIS_KEY, METER_LEVEL_KEY, usePlazaCopy } from "./plaza-copy";
import type { FitAxis, FitLevel, PlazaFit } from "./plaza-types";

export interface PlazaFitMeterProps {
  readonly fit: PlazaFit;
  /** 그릴 축. 셸이 `visibleAxes()`로 정해 넘긴다(보이는 후보 전부가 모름인 축은 빠진다). */
  readonly axes: readonly FitAxis[];
  readonly className?: string;
}

function MeterCell({ level, fillColor }: { readonly level: FitLevel; readonly fillColor: string }) {
  return (
    <svg width={12} height={6} viewBox="0 0 12 6" data-plaza-meter-level={level} focusable="false">
      {level === "fits" ? <rect x={0} y={0} width={12} height={6} style={{ fill: fillColor }} /> : null}
      {level === "partly" ? (
        <>
          <rect x={0.5} y={0.5} width={11} height={5} strokeWidth={1} style={{ fill: "none", stroke: "var(--color-line-strong)" }} />
          <rect x={0} y={0} width={6} height={6} style={{ fill: fillColor }} />
        </>
      ) : null}
      {level === "no" ? (
        <>
          <rect x={0.5} y={0.5} width={11} height={5} strokeWidth={1} style={{ fill: "none", stroke: "var(--color-line-strong)" }} />
          <line x1={1} y1={5.5} x2={11} y2={0.5} strokeWidth={1} style={{ stroke: "var(--color-line-strong)" }} />
        </>
      ) : null}
      {level === "unknown" ? (
        <rect
          x={0.5}
          y={0.5}
          width={11}
          height={5}
          strokeWidth={1}
          strokeDasharray="2 1.5"
          style={{ fill: "none", stroke: "var(--color-line-strong)" }}
        />
      ) : null}
    </svg>
  );
}

export function PlazaFitMeter({ fit, axes, className }: PlazaFitMeterProps) {
  const { pc } = usePlazaCopy();
  if (axes.length === 0) return null;
  const count = axes.reduce((acc, axis) => acc + (fit[axis] === "fits" ? 1 : 0), 0);
  const fillColor = count >= 3 ? "var(--color-good)" : count >= 2 ? "var(--color-accent)" : "var(--color-warn)";
  const sentence = axes
    .map((axis) => pc("meter.item", { axis: pc(METER_AXIS_KEY[axis]), level: pc(METER_LEVEL_KEY[fit[axis]]) }))
    .join(", ");
  return (
    <span className={`inline-flex items-center${className ? ` ${className}` : ""}`} title={sentence} data-plaza-fit-meter="">
      <span aria-hidden="true" className="inline-flex items-center gap-0.5" data-plaza-meter-cells="">
        {axes.map((axis) => (
          <MeterCell key={axis} level={fit[axis]} fillColor={fillColor} />
        ))}
      </span>
      <span className="sr-only">{sentence}</span>
    </span>
  );
}
