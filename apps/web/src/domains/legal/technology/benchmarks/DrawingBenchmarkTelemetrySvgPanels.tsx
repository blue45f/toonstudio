import type { ReactElement } from "react";

import type { BilingualText } from "../drawing-tool-comparison-profiles";
import {
  CUMULATIVE_STROKE_STAGES,
  PIPELINE_READINESS_METRICS,
  TELEMETRY_CHART_PIGMENTS,
  WASM64_FILTER_SPEEDUPS,
  buildPolylinePoints,
  computeChartBarWidth,
} from "./drawing-benchmark-telemetry-data";

function pick(text: BilingualText, locale: "ko" | "en"): string {
  return locale === "ko" ? text.ko : text.en;
}

export function CumulativeStrokeSvg({ locale }: { readonly locale: "ko" | "en" }): ReactElement {
  const chartW = 640;
  const chartH = 228;
  const padL = 62;
  const padR = 54;
  const padT = 26;
  const padB = 46;
  const plotW = chartW - padL - padR;
  const plotH = chartH - padT - padB;
  const maxMs = 3.0;
  const stepX = plotW / Math.max(1, CUMULATIVE_STROKE_STAGES.length - 1);

  const p50Pts = CUMULATIVE_STROKE_STAGES.map((stage, i) => ({
    x: padL + i * stepX,
    y: padT + plotH - (stage.p50Ms / maxMs) * plotH,
    stage,
  }));
  const p95Pts = CUMULATIVE_STROKE_STAGES.map((stage, i) => ({
    x: padL + i * stepX,
    y: padT + plotH - (stage.p95Ms / maxMs) * plotH,
    stage,
  }));

  return (
    <svg
      role="img"
      data-testid="telemetry-svg-cumulative-stroke"
      aria-label={
        locale === "ko"
          ? "50에서 1,000획 누적 무리셋 p50·p95 프레임 지연 SVG 차트"
          : "50 to 1,000 cumulative no-reset p50 and p95 latency SVG chart"
      }
      viewBox={`0 0 ${chartW} ${chartH}`}
      className="block h-auto w-full max-w-full"
      focusable="false"
    >
      {[0, 1.0, 2.0, 3.0].map((tick) => {
        const y = padT + plotH - (tick / maxMs) * plotH;
        return (
          <g key={tick}>
            <line
              x1={padL}
              y1={y}
              x2={chartW - padR}
              y2={y}
              stroke="var(--color-line)"
              strokeDasharray={tick === 0 ? undefined : "4 4"}
              strokeWidth="1"
            />
            <text
              x={padL - 8}
              y={y + 4}
              textAnchor="end"
              fill="var(--color-fg-3)"
              fontSize="11"
              style={{ fontVariantNumeric: "tabular-nums" }}
            >
              {tick.toFixed(1)}ms
            </text>
          </g>
        );
      })}
      <polyline
        fill="none"
        stroke={TELEMETRY_CHART_PIGMENTS.p95Stroke}
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={buildPolylinePoints(p95Pts)}
      />
      <polyline
        fill="none"
        stroke={TELEMETRY_CHART_PIGMENTS.p50Stroke}
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={buildPolylinePoints(p50Pts)}
      />
      {p95Pts.map(({ x, y, stage }) => (
        <g key={`p95-${stage.strokes}`}>
          <circle cx={x} cy={y} r="5.5" fill={TELEMETRY_CHART_PIGMENTS.p95Stroke} stroke="var(--color-card)" strokeWidth="2" />
          <text
            x={x}
            y={Math.max(14, y - 10)}
            textAnchor="middle"
            fill={TELEMETRY_CHART_PIGMENTS.p95Stroke}
            fontSize="10.5"
            fontWeight="700"
            style={{ fontVariantNumeric: "tabular-nums" }}
          >
            p95 {stage.p95Ms.toFixed(3)}ms
          </text>
        </g>
      ))}
      {p50Pts.map(({ x, y, stage }) => (
        <g key={`p50-${stage.strokes}`}>
          <circle cx={x} cy={y} r="5.5" fill={TELEMETRY_CHART_PIGMENTS.p50Stroke} stroke="var(--color-card)" strokeWidth="2" />
          <text
            x={x}
            y={y + 18}
            textAnchor="middle"
            fill={TELEMETRY_CHART_PIGMENTS.p50Stroke}
            fontSize="10.5"
            fontWeight="700"
            style={{ fontVariantNumeric: "tabular-nums" }}
          >
            p50 {stage.p50Ms.toFixed(3)}ms
          </text>
          <text
            x={x}
            y={chartH - 12}
            textAnchor="middle"
            fill="var(--color-fg-2)"
            fontSize="11"
            fontWeight="700"
            style={{ fontVariantNumeric: "tabular-nums" }}
          >
            {locale === "ko"
              ? `${stage.strokes.toLocaleString("en-US")}획 (베이크 ${stage.bakedStrokes})`
              : `${stage.strokes} (baked ${stage.bakedStrokes})`}
          </text>
        </g>
      ))}
    </svg>
  );
}

export function WasmFiltersSvg({ locale }: { readonly locale: "ko" | "en" }): ReactElement {
  const chartW = 640;
  const chartH = 232;
  const labelW = 166;
  const barMaxW = 340;
  const maxMs = 100;

  return (
    <svg
      role="img"
      data-testid="telemetry-svg-wasm64-filters"
      aria-label={
        locale === "ko"
          ? "WASM64 필터 최적화 전후 및 JS 대비 처리 시간 비교 SVG 차트"
          : "WASM64 filter latency before, after, and JS baseline SVG chart"
      }
      viewBox={`0 0 ${chartW} ${chartH}`}
      className="block h-auto w-full max-w-full"
      focusable="false"
    >
      {WASM64_FILTER_SPEEDUPS.map((row, idx) => {
        const y0 = 12 + idx * 54;
        const wBefore = computeChartBarWidth(row.beforeWasmMs, maxMs, barMaxW);
        const wJs = computeChartBarWidth(row.jsBaselineMs, maxMs, barMaxW);
        const wAfter = computeChartBarWidth(row.afterWasmMs, maxMs, barMaxW);
        return (
          <g key={row.id}>
            <text x="0" y={y0 + 14} fill="var(--color-fg)" fontSize="11.5" fontWeight="700">
              {pick(row.label, locale)}
            </text>
            <text x="0" y={y0 + 30} fill="var(--color-fg-3)" fontSize="10.5" style={{ fontVariantNumeric: "tabular-nums" }}>
              {row.linearMemLabel}
            </text>
            <rect x={labelW} y={y0 + 2} width={barMaxW} height="9" rx="4.5" fill="var(--color-raised)" />
            <rect x={labelW} y={y0 + 2} width={wBefore} height="9" rx="4.5" fill={TELEMETRY_CHART_PIGMENTS.beforeStroke} />
            <text x={labelW + wBefore + 6} y={y0 + 10} fill="var(--color-fg-3)" fontSize="10.5" style={{ fontVariantNumeric: "tabular-nums" }}>
              {locale === "ko" ? `전 ${row.beforeWasmMs.toFixed(2)}ms` : `Before ${row.beforeWasmMs.toFixed(2)}ms`}
            </text>
            <rect x={labelW} y={y0 + 15} width={barMaxW} height="9" rx="4.5" fill="var(--color-raised)" />
            <rect x={labelW} y={y0 + 15} width={wJs} height="9" rx="4.5" fill={TELEMETRY_CHART_PIGMENTS.jsStroke} />
            <text x={labelW + wJs + 6} y={y0 + 23} fill="var(--color-fg-3)" fontSize="10.5" style={{ fontVariantNumeric: "tabular-nums" }}>
              JS {row.jsBaselineMs.toFixed(2)}ms
            </text>
            <rect x={labelW} y={y0 + 28} width={barMaxW} height="10" rx="5" fill="var(--color-raised)" />
            <rect x={labelW} y={y0 + 28} width={wAfter} height="10" rx="5" fill={TELEMETRY_CHART_PIGMENTS.afterStroke} />
            <text
              x={labelW + wAfter + 6}
              y={y0 + 37}
              fill={TELEMETRY_CHART_PIGMENTS.afterStroke}
              fontSize="11"
              fontWeight="700"
              style={{ fontVariantNumeric: "tabular-nums" }}
            >
              {`WASM64 ${row.afterWasmMs.toFixed(2)}ms`}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

export function PipelineParitySvg({ locale }: { readonly locale: "ko" | "en" }): ReactElement {
  const chartW = 640;
  const chartH = 200;
  const barX = 210;
  const barMaxW = 300;
  return (
    <svg
      role="img"
      data-testid="telemetry-svg-pipeline-parity"
      aria-label={
        locale === "ko"
          ? "194종 브러시 정합, 24종 3D 소품 glbforge 100/100, 6단계 인계 검증 SVG 차트"
          : "194-brush dedupe, 24 glbforge 100/100 3D props, and 6-stage handoff SVG chart"
      }
      viewBox={`0 0 ${chartW} ${chartH}`}
      className="block h-auto w-full max-w-full"
      focusable="false"
    >
      {PIPELINE_READINESS_METRICS.map((item, idx) => {
        const y = 12 + idx * 46;
        const fillW = computeChartBarWidth(item.numerator, item.denominator, barMaxW);
        return (
          <g key={item.id}>
            <text x="0" y={y + 13} fill="var(--color-fg)" fontSize="11.5" fontWeight="700">
              {pick(item.label, locale)}
            </text>
            <text x="0" y={y + 29} fill="var(--color-fg-3)" fontSize="10.5">
              {pick(item.summary, locale)}
            </text>
            <rect x={barX} y={y + 6} width={barMaxW} height="14" rx="7" fill="var(--color-raised)" />
            <rect x={barX} y={y + 6} width={fillW} height="14" rx="7" fill={TELEMETRY_CHART_PIGMENTS.p50Stroke} />
            <text
              x={barX + barMaxW + 10}
              y={y + 17}
              fill="var(--color-fg)"
              fontSize="11.5"
              fontWeight="700"
              style={{ fontVariantNumeric: "tabular-nums" }}
            >
              {pick(item.unitLabel, locale)}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
