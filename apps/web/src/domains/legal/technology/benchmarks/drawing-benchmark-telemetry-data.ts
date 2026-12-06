import type { BilingualText } from "../drawing-tool-comparison-profiles";

export type TelemetryChartTabId = "cumulative-stroke" | "wasm64-filters" | "pipeline-parity";

export interface CumulativeStrokeStageDatum {
  readonly strokes: number;
  readonly p50Ms: number;
  readonly p95Ms: number;
  readonly p95BandMaxMs: number;
  readonly bakedStrokes: number;
  readonly bakerMiB: number;
  readonly wasmLinearMiB: number;
}

export interface WasmFilterSpeedDatum {
  readonly id: string;
  readonly label: BilingualText;
  readonly beforeWasmMs: number;
  readonly afterWasmMs: number;
  readonly jsBaselineMs: number;
  readonly linearMemLabel: string;
}

export interface PipelineReadinessDatum {
  readonly id: string;
  readonly label: BilingualText;
  readonly summary: BilingualText;
  readonly numerator: number;
  readonly denominator: number;
  readonly unitLabel: BilingualText;
  readonly evidencePath: string;
}

export interface HonestyBoundaryItem {
  readonly id: string;
  readonly scope: "current" | "target";
  readonly title: BilingualText;
  readonly detail: BilingualText;
}

const bi = (ko: string, en: string): BilingualText => ({ ko, en });

export const TELEMETRY_CHART_PIGMENTS = {
  p50Stroke: "oklch(0.58 0.15 158)",
  p50Fill: "oklch(0.62 0.14 158 / 0.20)",
  p95Stroke: "oklch(0.56 0.14 232)",
  p95Fill: "oklch(0.58 0.14 232 / 0.18)",
  beforeStroke: "oklch(0.58 0.17 34)",
  afterStroke: "oklch(0.58 0.15 158)",
  jsStroke: "oklch(0.66 0.14 78)",
  budgetStroke: "oklch(0.54 0.014 72)",
} as const;

export const CUMULATIVE_STROKE_STAGES: readonly CumulativeStrokeStageDatum[] = [
  { strokes: 50, p50Ms: 0.315, p95Ms: 2.521, p95BandMaxMs: 2.522, bakedStrokes: 0, bakerMiB: 0, wasmLinearMiB: 4.46 },
  { strokes: 250, p50Ms: 0.237, p95Ms: 0.605, p95BandMaxMs: 0.605, bakedStrokes: 60, bakerMiB: 7.76, wasmLinearMiB: 4.46 },
  { strokes: 500, p50Ms: 0.157, p95Ms: 0.467, p95BandMaxMs: 0.467, bakedStrokes: 143, bakerMiB: 7.79, wasmLinearMiB: 4.46 },
  { strokes: 1000, p50Ms: 0.181, p95Ms: 0.595, p95BandMaxMs: 0.595, bakedStrokes: 310, bakerMiB: 7.81, wasmLinearMiB: 4.46 },
];

export const WASM64_FILTER_SPEEDUPS: readonly WasmFilterSpeedDatum[] = [
  {
    id: "cb-1024",
    label: bi("ColorBalance NoLum 1024px", "ColorBalance NoLum 1024px"),
    beforeWasmMs: 20.99,
    afterWasmMs: 4.36,
    jsBaselineMs: 11.90,
    linearMemLabel: "60.2→32.96 MiB",
  },
  {
    id: "clarity-1024",
    label: bi("Clarity+Dehaze 1024px", "Clarity+Dehaze 1024px"),
    beforeWasmMs: 119.30,
    afterWasmMs: 18.43,
    jsBaselineMs: 57.17,
    linearMemLabel: "60.2→32.96 MiB",
  },
  {
    id: "cb-512",
    label: bi("ColorBalance 512px", "ColorBalance 512px"),
    beforeWasmMs: 4.88,
    afterWasmMs: 2.07,
    jsBaselineMs: 2.45,
    linearMemLabel: "32.96 MiB ext",
  },
  {
    id: "clarity-512",
    label: bi("Clarity+Dehaze 512px", "Clarity+Dehaze 512px"),
    beforeWasmMs: 17.30,
    afterWasmMs: 6.73,
    jsBaselineMs: 13.73,
    linearMemLabel: "32.96 MiB ext",
  },
];

export const PIPELINE_READINESS_METRICS: readonly PipelineReadinessDatum[] = [
  {
    id: "brush-dedupe-194",
    label: bi("감사 세트 194종 브러시 정합 (전체 404종)", "194 Audited Brushes (404 Catalog Total)"),
    summary: bi("이름·질감·64×32 지문 100% 일치, 중복 쌍 46→5", "100% name-to-64×32 fingerprint parity; duplicate pairs 46→5"),
    numerator: 194,
    denominator: 194,
    unitLabel: bi("194/194", "194/194"),
    evidencePath: "apps/web/src/domains/creator/brush/studio-brush-library-dedupe-view.ts",
  },
  {
    id: "meshy-props-24",
    label: bi("24종 Meshy 3D 소품 (glbforge)", "24 Meshy 3D Props (glbforge)"),
    summary: bi("desktop-hero · mobile-hero 24/24 (100/100)", "desktop-hero & mobile-hero 24/24 at 100/100"),
    numerator: 100,
    denominator: 100,
    unitLabel: bi("24/24 · 100점", "24/24 · 100/100"),
    evidencePath: "apps/web/src/domains/creator/bg3d/studio-stage-mcp-prop-catalog.ts",
  },
  {
    id: "handoff-6-stages",
    label: bi("6단계 원클릭 연재 인계", "6-Stage One-Click Serialization Handoff"),
    summary: bi("기획·쉬운컷·본편작화·모션·홍보·발행 문맥 유지", "Context-preserving flow from story beats to publish"),
    numerator: 6,
    denominator: 6,
    unitLabel: bi("6/6 연결", "6/6 wired"),
    evidencePath: "apps/web/src/domains/creator/studio-shell/studio-production-handoff.ts",
  },
  {
    id: "wasm64-exports-110",
    label: bi("WASM64 단일 부트스트랩 커널", "WASM64 Single-Bootstrap Kernels"),
    summary: bi("110개 Rust exports + 3대 브리지 1회 마운트", "110 Rust exports wired once across 3 bridges"),
    numerator: 110,
    denominator: 110,
    unitLabel: bi("110 exports", "110 exports"),
    evidencePath: "apps/web/src/domains/creator/wasm64-runtime-bridge/studio-wasm64-studio-bootstrap.ts",
  },
];

export const TELEMETRY_HONESTY_BOUNDARIES: readonly HonestyBoundaryItem[] = [
  {
    id: "current-node-headless",
    scope: "current",
    title: bi("현재 실측 (Current Measured)", "Current Measured Scope"),
    detail: bi(
      "Node/Vitest 실측에서 1,000획 누적 무리셋 p50=0.181ms / p95=0.595ms(인스레드 256×256 타일 베이킹 310획·7.81 MiB 추적), WASM64 NoLum ColorBalance 4.36ms·Clarity+Dehaze 18.43ms(maxDiff=0, 코어 4.46 / 확장 32.96 MiB), 194종 감사 브러시 지문 100%, 24종 3D 소품 glbforge 100/100, 6단계 인계를 검증했습니다.",
      "Verified in Node/Vitest benchmarks: 1,000-stroke cumulative no-reset p50=0.181ms / p95=0.595ms (310 baked strokes on 256×256 tiles, 7.81 MiB tracked), WASM64 NoLum ColorBalance 4.36ms & Clarity+Dehaze 18.43ms (maxDiff=0, 4.46 core / 32.96 MiB ext), 194/194 audited brush parity, 24/24 glbforge 100/100 props, and 6-stage handoff.",
    ),
  },
  {
    id: "target-real-device",
    scope: "target",
    title: bi("향후 목표 (Target Verification)", "Target Roadmap Scope"),
    detail: bi(
      "실기기 iPad 120Hz Apple Pencil / Windows Wintab 연속 필압 체감 지연 비교, Canvas2D에서 WebGPU 1차 커밋 권위로의 전면 전환, 30인+ 원격 WAN Yjs 동시 드로잉 부하 검증은 별도 실브라우저·다중 기기 실측 목표입니다.",
      "Live hardware 120Hz Apple Pencil / Wintab latency parity, promoting WebGPU to sole primary commit authority over Canvas2D, and 30+ artist WAN Yjs jam stress tests remain target validation milestones.",
    ),
  },
];

export function computeChartBarWidth(value: number, maxValue: number, maxWidth: number): number {
  if (maxValue <= 0 || value <= 0) return 0;
  return Math.max(4, Math.min(maxWidth, Number(((value / maxValue) * maxWidth).toFixed(2))));
}

export function buildPolylinePoints(
  points: readonly { readonly x: number; readonly y: number }[],
): string {
  return points.map((pt) => `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`).join(" ");
}
