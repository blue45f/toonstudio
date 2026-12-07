import { studioBrushFramePercentile } from "../studio-brush-frame-budget-policy";

import { studioSoakPointerLatencyIssues, type StudioSoakPointerLatency } from "./studio-soak-pointer-latency";

/** 초반·종료 검사의 입력·원고 상태를 수집 시점에 고정한다. 저장소에 내용을 쓰는 증거가 아니다. */
export interface StudioSoakLatencyRegressionStroke {
  readonly brushId: string;
  readonly routeKey: string;
  readonly documentStateKey: string;
  readonly acceptedByDocument: boolean;
  readonly pointerLatency: StudioSoakPointerLatency;
}

export interface StudioSoakLatencyRegressionInput {
  readonly requested: boolean;
  readonly sessionId: string;
  readonly pageEpoch: number;
  readonly sessionStartedAt: number;
  readonly requestedDurationMs: number;
  readonly warmupMs: number;
  readonly workload: "bounded-churn" | "accumulate";
  readonly baseline: readonly StudioSoakLatencyRegressionStroke[];
  readonly terminal: readonly StudioSoakLatencyRegressionStroke[];
}

export const STUDIO_SOAK_LATENCY_REGRESSION_POLICY = Object.freeze({
  minimumStrokes: 4,
  minimumMoves: 112,
  maximumRatio: 1.2,
});

interface ProbeSummary {
  readonly strokeCount: number;
  readonly sampleCount: number;
  readonly firstStrokeAgeMs: number;
  readonly lastStrokeAgeMs: number;
  readonly p95Ms: number;
  readonly p99Ms: number;
}

const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const text = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0;
const nonnegative = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value) && value >= 0;
const positiveCount = (value: unknown): value is number =>
  nonnegative(value) && Number.isSafeInteger(value) && value > 0;

/** JSON으로 다시 읽은 보고서도 NaN·누락·변조된 latency 값으로 통과시키지 않는다. */
function validStroke(value: unknown): value is StudioSoakLatencyRegressionStroke {
  if (!record(value) || !text(value.brushId) || !text(value.routeKey)
    || !text(value.documentStateKey) || value.acceptedByDocument !== true) return false;
  const sample = value.pointerLatency;
  if (!record(sample) || !text(sample.sessionId) || !nonnegative(sample.pageEpoch)
    || !positiveCount(sample.cycle) || !text(sample.documentUrl)
    || !["mouse", "pen", "touch"].includes(String(sample.inputMode))
    || !positiveCount(sample.expectedMoves) || sample.expectedMoves > 240
    || sample.observedMoves !== sample.expectedMoves || sample.pendingMoves !== 0
    || sample.cancelled !== false || !nonnegative(sample.pointerDownAtMs)
    || !nonnegative(sample.pointerUpAtMs) || sample.pointerUpAtMs < sample.pointerDownAtMs
    || !Array.isArray(sample.observedPointerTypes) || sample.observedPointerTypes.length !== 1
    || sample.observedPointerTypes[0] !== sample.inputMode
    || !Array.isArray(sample.errors) || sample.errors.length !== 0
    || !Array.isArray(sample.events) || sample.events.length !== sample.expectedMoves) return false;
  let previousObserved = sample.pointerDownAtMs;
  let previousRaf = sample.pointerDownAtMs;
  for (const event of sample.events) {
    if (!record(event) || !nonnegative(event.observedAtMs) || !nonnegative(event.nextRafAtMs)
      || !nonnegative(event.latencyMs) || event.observedAtMs < previousObserved
      || event.observedAtMs > sample.pointerUpAtMs || event.nextRafAtMs < event.observedAtMs
      || event.nextRafAtMs < previousRaf
      || Math.abs(event.nextRafAtMs - event.observedAtMs - event.latencyMs) >= 0.001) return false;
    previousObserved = event.observedAtMs;
    previousRaf = event.nextRafAtMs;
  }
  return true;
}

function comparableKey(stroke: StudioSoakLatencyRegressionStroke): string {
  const sample = stroke.pointerLatency;
  return JSON.stringify([stroke.brushId, stroke.routeKey, stroke.documentStateKey,
    sample.inputMode, sample.documentUrl, sample.expectedMoves]);
}

function summarize(strokes: readonly StudioSoakLatencyRegressionStroke[], startedAt: number): ProbeSummary | null {
  if (strokes.length === 0) return null;
  const values = strokes.flatMap((stroke) => stroke.pointerLatency.events.map((event) => event.latencyMs));
  const ages = strokes.map(({ pointerLatency: sample }) => sample.pageEpoch + sample.pointerDownAtMs! - startedAt);
  return {
    strokeCount: strokes.length, sampleCount: values.length,
    firstStrokeAgeMs: Math.min(...ages), lastStrokeAgeMs: Math.max(...ages),
    p95Ms: studioBrushFramePercentile(values, 0.95), p99Ms: studioBrushFramePercentile(values, 0.99),
  };
}

/** 같은 문서 규모의 명시적 probe만 비교한다. 픽셀 표시·append·물리 펜 지연은 판정하지 않는다. */
export function evaluateStudioSoakLatencyRegression(input: StudioSoakLatencyRegressionInput) {
  const incomplete: string[] = [];
  const failed: string[] = [];
  const base = {
    requested: input.requested, metric: "pointermove-capture-to-next-raf" as const,
    physicalDeviceCertified: false, pixelPresentationMeasured: false, appendCompletionMeasured: false,
    policy: STUDIO_SOAK_LATENCY_REGRESSION_POLICY,
  };
  if (!input.requested) return {
    ...base, status: "not-requested" as const, ok: false, baseline: null, terminal: null, incomplete, failed,
  };
  const validSession = text(input.sessionId) && nonnegative(input.pageEpoch)
    && nonnegative(input.sessionStartedAt) && input.sessionStartedAt >= input.pageEpoch
    && nonnegative(input.requestedDurationMs) && input.requestedDurationMs > 0
    && nonnegative(input.warmupMs) && input.warmupMs < input.requestedDurationMs;
  if (!validSession) incomplete.push("session-timing");
  if (input.workload !== "bounded-churn") incomplete.push("comparable-workload");
  const cycles = new Set<number>();
  let expectedKey: string | null = null;
  const collect = (phase: "baseline" | "terminal", rows: readonly StudioSoakLatencyRegressionStroke[]) => {
    const accepted: StudioSoakLatencyRegressionStroke[] = [];
    if (!Array.isArray(rows)) { incomplete.push(phase + ":missing-probe"); return accepted; }
    let lastPointerUp = -1;
    for (const [index, row] of rows.entries()) {
      const issue = (reason: string) => incomplete.push(`${phase}:${index}:${reason}`);
      if (!validStroke(row)) { issue("invalid-stroke"); continue; }
      const sample = row.pointerLatency;
      if (studioSoakPointerLatencyIssues(sample).length > 0) { issue("invalid-pointer-evidence"); continue; }
      if (cycles.has(sample.cycle)) { issue("duplicate-cycle"); continue; }
      cycles.add(sample.cycle);
      if (sample.sessionId !== input.sessionId || sample.pageEpoch !== input.pageEpoch) {
        issue("session-identity"); continue;
      }
      const startAge = sample.pageEpoch + sample.pointerDownAtMs! - input.sessionStartedAt;
      const endAge = sample.pageEpoch + Math.max(sample.pointerUpAtMs!, ...sample.events.map((event) => event.nextRafAtMs))
        - input.sessionStartedAt;
      if (!validSession || (phase === "baseline"
        ? startAge < input.warmupMs || endAge >= input.requestedDurationMs
        : startAge < input.requestedDurationMs)) { issue("probe-age"); continue; }
      if (sample.pointerDownAtMs! < lastPointerUp) { issue("overlapping-strokes"); continue; }
      lastPointerUp = sample.pointerUpAtMs!;
      const key = comparableKey(row);
      expectedKey ??= key;
      if (key !== expectedKey) { issue("probe-identity"); continue; }
      accepted.push(row);
    }
    return accepted;
  };
  const baseline = summarize(collect("baseline", input.baseline), input.sessionStartedAt);
  const terminal = summarize(collect("terminal", input.terminal), input.sessionStartedAt);
  const enough = (phase: "baseline" | "terminal", summary: ProbeSummary | null): summary is ProbeSummary => {
    if (!summary || summary.strokeCount < base.policy.minimumStrokes || summary.sampleCount < base.policy.minimumMoves) {
      incomplete.push(phase + ":sample-coverage"); return false;
    }
    return true;
  };
  const baselineReady = enough("baseline", baseline);
  const terminalReady = enough("terminal", terminal);
  if (baselineReady && (baseline.p95Ms <= 0 || baseline.p99Ms <= 0)) incomplete.push("baseline:zero-latency");
  if (validSession && input.workload === "bounded-churn" && baselineReady && terminalReady
    && baseline.p95Ms > 0 && baseline.p99Ms > 0) {
    if (terminal.p95Ms > baseline.p95Ms * base.policy.maximumRatio) failed.push("p95-regression");
    if (terminal.p99Ms > baseline.p99Ms * base.policy.maximumRatio) failed.push("p99-regression");
  }
  const status: "fail" | "incomplete" | "pass" = failed.length > 0 ? "fail" : incomplete.length > 0 ? "incomplete" : "pass";
  return { ...base, status, ok: status === "pass", baseline, terminal, incomplete, failed };
}
