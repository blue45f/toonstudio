import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import {
  createStudioSoakBrushSelection, evaluateStudioSoakCompletion, parseStudioSoakWorkload, readStudioSoakBuildEvidence,
  shouldChurnStudioSoakHistory, studioSoakDocumentAdvanced, studioSoakOrdinaryBrush, summarizeStudioSoakAccumulation,
} from "./studio-soak-evidence";

import type { StudioSoakPointerLatency } from "./studio-soak-pointer-latency";
import type { HeapSample } from "./studio-soak-telemetry";

const minute = 60_000;
const sourceCommit = "a".repeat(40);
const validStroke = {
  acceptedByDocument: true, historyTotalAppendsBefore: 20, historyTotalAppendsAfter: 21,
  historyEvictedStepsBefore: 10, historyEvictedStepsAfter: 11, historyRetainedBytesAfter: 1_024,
  rejectedStrokeCountBefore: 0, rejectedStrokeCountAfter: 0,
};
const heap = (atMs: number): HeapSample => ({
  atMs, usedBytes: 200 * 1024 * 1024, totalBytes: 300 * 1024 * 1024,
  embedderBytes: 1_024, backingStorageBytes: 2_048, documents: 1, nodes: 200, jsEventListeners: 30,
});
const build = { source: "owned-preview" as const, gitSha: sourceCommit, buildId: "abcdef012345",
  indexSha256: "1".repeat(64), metadataSha256: "2".repeat(64), verified: true, error: null };

function evidence(): Parameters<typeof evaluateStudioSoakCompletion>[0] {
  const times = Array.from({ length: 31 }, (_, index) => index * 10 * minute);
  return {
    requestedDurationMs: 300 * minute, sessionDurationMs: 300 * minute, checkpointIntervalMs: 10 * minute,
    checkpoints: times.map((atMs, index) => ({ phase: index === 0 ? "initial" : index === 30 ? "final" : "periodic",
      scheduledAtMs: atMs, sessionAtMs: atMs + 1, heapBytes: heap(atMs).usedBytes })),
    heapSamples: times.map((atMs) => heap(atMs + 1)), telemetryChecks: 602, telemetryErrors: 0,
    pageEpochs: [1_000], sourceCommit, sourceDirty: false, build, cycles: 600,
    attemptedStrokes: 600, failures: 0, workload: "bounded-churn",
    strokes: Array.from({ length: 600 }, () => ({ ...validStroke })), longTasks: [],
  };
}

describe("소크 결과는 수집한 시간·증거만으로 판정한다", () => {
  it("같은 페이지의 전체 체크포인트와 필수 계측을 갖춘 5시간만 완료로 기록한다", () => {
    const result = evaluateStudioSoakCompletion(evidence());
    expect(result).toMatchObject({ status: "pass", ok: true, fiveHourProofComplete: true,
      checkpointCoverage: { expected: 31, valid: 31, missing: [] },
      accumulation: { attemptedStrokes: 600, acceptedStrokes: 600, missingStrokeEvidence: 0 } });
  });

  it.each([
    { name: "모든 힙 표본 없음", patch: { heapSamples: [] }, issue: "heap-samples" },
    { name: "CDP 수집 오류", patch: { telemetryErrors: 1 }, issue: "telemetry-collection" },
    { name: "마지막 성능 수집 생략", patch: { telemetryChecks: 601 }, issue: "telemetry-collection" },
    { name: "페이지 재시작", patch: { pageEpochs: [1_000, 2_000] }, issue: "session-continuity" },
    { name: "세션 계측 없음", patch: { pageEpochs: [] }, issue: "session-continuity" },
    { name: "5시간 전 중단", patch: { sessionDurationMs: 299 * minute }, issue: "session-duration" },
    { name: "측정할 수 없는 세션 시간", patch: { sessionDurationMs: Number.NaN }, issue: "session-duration" },
    { name: "음수 세션 시간", patch: { sessionDurationMs: -1 }, issue: "session-duration" },
    { name: "오래된 빌드", patch: { build: { ...build, gitSha: "b".repeat(40) } }, issue: "build-provenance" },
    { name: "수정된 소스", patch: { sourceDirty: true }, issue: "build-provenance" },
    { name: "실패한 획의 표본 없음", patch: { attemptedStrokes: 601 }, issue: "stroke-evidence" },
  ])("$name을 PASS로 바꾸지 않는다", ({ patch, issue }) => {
    const result = evaluateStudioSoakCompletion({ ...evidence(), ...patch });
    expect(result.status).toBe("incomplete");
    expect(result.ok).toBe(false);
    expect(result.fiveHourProofComplete).toBe(false);
    expect(result.incomplete).toContain(issue);
  });

  it("중간 측정 누락을 끝의 표본 수로 채울 수 없다", () => {
    const input = evidence();
    input.checkpoints = input.checkpoints.filter((point) => point.scheduledAtMs !== 20 * minute);
    input.heapSamples = [...input.heapSamples, heap(301 * minute)];
    expect(evaluateStudioSoakCompletion(input).checkpointCoverage.missing).toEqual(["periodic:1200000"]);
  });

  it("같은 체크포인트 중복과 NaN 메모리를 거절한다", () => {
    const input = evidence();
    input.checkpoints = [...input.checkpoints, input.checkpoints[1]!];
    expect(evaluateStudioSoakCompletion(input).status).toBe("incomplete");
    input.heapSamples = [heap(Number.NaN), ...input.heapSamples.slice(1)];
    expect(evaluateStudioSoakCompletion(input).incomplete).toContain("heap-samples");
  });

  it("축적 모드에서 보존 진단 누락을 성공으로 보고하지 않는다", () => {
    const input = evidence();
    input.workload = "accumulate";
    input.strokes = [{ ...validStroke, historyRetainedBytesAfter: null }];
    input.attemptedStrokes = 1;
    expect(evaluateStudioSoakCompletion(input).incomplete).toContain("accumulation-diagnostics");
  });

  it("UI 준비·계측·GC 구간의 longtask를 그리기 지연으로 세지 않는다", () => {
    const input = evidence();
    input.longTasks = [{ atMs: 10, durationMs: 900, duringStroke: false }];
    expect(evaluateStudioSoakCompletion(input).status).toBe("pass");
    input.longTasks = [...input.longTasks, { atMs: 20, durationMs: 50, duringStroke: true }];
    expect(evaluateStudioSoakCompletion(input)).toMatchObject({ status: "fail",
      drawingPerformance: { limitMs: 50, violations: 1, pointerLatencyMeasured: false } });
  });

  it("짧은 진단을 다섯 시간 증거로 표시하지 않는다", () => {
    const input = evidence();
    input.requestedDurationMs = minute;
    input.sessionDurationMs = minute;
    input.checkpoints = [
      { phase: "initial", scheduledAtMs: 0, sessionAtMs: 1, heapBytes: 10 },
      { phase: "final", scheduledAtMs: minute, sessionAtMs: minute + 1, heapBytes: 10 },
    ];
    input.heapSamples = [heap(1), heap(minute + 1)];
    expect(evaluateStudioSoakCompletion(input)).toMatchObject({ status: "pass", fiveHourProofComplete: false });
  });

  it("제품 실패는 계측 누락이 함께 있어도 실패로 유지한다", () => {
    expect(evaluateStudioSoakCompletion({ ...evidence(), failures: 1, telemetryErrors: 1 }).status).toBe("fail");
  });
});

describe("기본 Undo와 opt-in 누적 사용", () => {
  it("기본 10획 정리를 유지하고 누적 모드에서는 종료 정리도 생략한다", () => {
    expect(parseStudioSoakWorkload(undefined)).toBe("bounded-churn");
    expect(parseStudioSoakWorkload("accumulate")).toBe("accumulate");
    expect(() => parseStudioSoakWorkload("reset")).toThrow();
    expect(shouldChurnStudioSoakHistory("bounded-churn", 9, 10)).toBe(false);
    expect(shouldChurnStudioSoakHistory("bounded-churn", 10, 10)).toBe(true);
    expect(shouldChurnStudioSoakHistory("accumulate", 8_000, 10)).toBe(false);
    expect(shouldChurnStudioSoakHistory("accumulate", 8_000, 1)).toBe(false);
  });

  it("history depth가 예산 퇴출로 평탄해져도 실제 append를 검증한다", () => {
    const input = { ...validStroke, layerCountBefore: 200, layerCountAfter: 200,
      historyUndoDepthBefore: 200, historyUndoDepthAfter: 200 };
    expect(studioSoakDocumentAdvanced(input)).toBe(true);
    expect(studioSoakDocumentAdvanced({ ...input, historyTotalAppendsAfter: 20 })).toBe(false);
    expect(studioSoakDocumentAdvanced({ ...input, rejectedStrokeCountAfter: 1 })).toBe(false);
  });

  it("시도 수를 성공 수로 바꾸지 않고 퇴출·보존 용량을 그대로 기록한다", () => {
    expect(summarizeStudioSoakAccumulation([
      validStroke, { ...validStroke, acceptedByDocument: false, rejectedStrokeCountAfter: 1 },
    ], 3)).toMatchObject({ attemptedStrokes: 3, acceptedStrokes: 1, missingStrokeEvidence: 1,
      historyBudgetEvictedSteps: 2, maximumHistoryRetainedBytes: 1_024, rejectedStrokes: 1 });
  });
});

describe("요청한 동일 페이지 입력 지연의 완료 경계", () => {
  const latency = (cycle: number, down: number): StudioSoakPointerLatency => ({
    sessionId: "session", cycle, pageEpoch: 1_000, documentUrl: "http://preview/studio/canvas",
    inputMode: "pen", expectedMoves: 1, observedMoves: 1, observedPointerTypes: ["pen"],
    pointerDownAtMs: down, pointerUpAtMs: down + 2, pendingMoves: 0, cancelled: false, errors: [],
    events: [{ observedAtMs: down + 1, nextRafAtMs: down + 6, latencyMs: 5 }],
  });
  const observed = (): Parameters<typeof evaluateStudioSoakCompletion>[0] => ({
    ...evidence(), sessionId: "session", sessionStartedAt: 1_000, measurePointerLatency: true,
    requestedDurationMs: 100, sessionDurationMs: 110, cycles: 2, attemptedStrokes: 2, telemetryChecks: 4,
    checkpoints: [{ phase: "initial", scheduledAtMs: 0, sessionAtMs: 0, heapBytes: 1 },
      { phase: "final", scheduledAtMs: 100, sessionAtMs: 110, heapBytes: 1 }],
    heapSamples: [heap(1), heap(110)],
    strokes: [1, 2].map((cycle) => ({ ...validStroke, cycle, inputMode: "pen", pointerPoints: 2,
      pointerLatency: latency(cycle, cycle === 1 ? 1 : 101) })),
  });

  it("요청 시간 이후 정상 획의 실제 표본이 있어야 측정 완료라고 기록한다", () => {
    expect(evaluateStudioSoakCompletion(observed())).toMatchObject({ status: "pass",
      drawingPerformance: { pointerLatencyMeasured: true, limitMs: 50 },
      pointerLatency: { metric: "pointermove-capture-to-next-raf", lastStrokeAgeMs: 101,
        measuredStrokes: 2, physicalDeviceCertified: false, appendCompletionMeasured: false,
        pixelPresentationMeasured: false, windows: [{ sampleCount: 2, p95Ms: 5, p99Ms: 5 }] } });
  });

  it.each(["missing", "cancelled", "early", "wrong-epoch"] as const)("%s 관측을 성공이나 소크 시간으로 덮지 않는다", (fault) => {
    const input = observed();
    const pointerLatency = fault === "missing" ? null : fault === "early" ? latency(2, 99)
      : { ...latency(2, 101), ...(fault === "cancelled" ? { cancelled: true } : { pageEpoch: 2_000 }) };
    input.strokes = input.strokes.map((stroke, index) => index === 1 ? { ...stroke, pointerLatency } : stroke);
    const result = evaluateStudioSoakCompletion(input);
    expect(result.status).toBe("incomplete");
    expect(result.incomplete).toContain("pointer-latency-evidence");
    expect(result.drawingPerformance.pointerLatencyMeasured).toBe(false);
  });

  it("입력 지연 관측 성공 뒤에도 기존 50ms 그리기 longtask는 실패한다", () => {
    const input = observed(); input.longTasks = [{ atMs: 20, durationMs: 50, duringStroke: true }];
    expect(evaluateStudioSoakCompletion(input)).toMatchObject({ status: "fail",
      failed: ["drawing-longtask"], drawingPerformance: { pointerLatencyMeasured: true, violations: 1 } });
  });
});

describe("검사한 빌드의 증거", () => {
  const temporary: string[] = [];
  afterEach(() => { for (const path of temporary.splice(0)) rmSync(path, { recursive: true, force: true }); vi.unstubAllGlobals(); });
  const fixture = () => {
    const directory = mkdtempSync(join(tmpdir(), "studio-soak-build-"));
    temporary.push(directory);
    mkdirSync(join(directory, ".vite"));
    writeFileSync(join(directory, ".vite/build-meta.json"), JSON.stringify({ gitSha: sourceCommit, buildId: "abcdef012345" }));
    writeFileSync(join(directory, "index.html"), "<html>tested build</html>");
    return directory;
  };

  it("소유한 preview의 전체 SHA·빌드 ID·파일 해시를 기록한다", async () => {
    const result = await readStudioSoakBuildEvidence({ directory: fixture(), origin: "http://localhost:4173", spawnedPreview: true, sourceCommit });
    expect(result).toMatchObject({ verified: true, gitSha: sourceCommit, buildId: "abcdef012345", source: "owned-preview" });
    expect(result.indexSha256).toMatch(/^[0-9a-f]{64}$/u);
    expect(result.metadataSha256).toMatch(/^[0-9a-f]{64}$/u);
  });

  it("다른 SHA와 읽을 수 없는 메타데이터를 검증 완료로 만들지 않는다", async () => {
    const directory = fixture();
    expect((await readStudioSoakBuildEvidence({ directory, origin: "http://localhost", spawnedPreview: true, sourceCommit: "b".repeat(40) })).verified).toBe(false);
    writeFileSync(join(directory, ".vite/build-meta.json"), "{broken");
    expect((await readStudioSoakBuildEvidence({ directory, origin: "http://localhost", spawnedPreview: true, sourceCommit })).verified).toBe(false);
  });

  it("외부 origin에서 메타데이터가 없으면 로컬의 정상 파일로 대체하지 않는다", async () => {
    const remote = vi.fn(async () => new Response("not found", { status: 404 }));
    vi.stubGlobal("fetch", remote);
    const result = await readStudioSoakBuildEvidence({ directory: fixture(), origin: "https://studio.example.com", spawnedPreview: false, sourceCommit });
    expect(result).toMatchObject({ source: "external-origin", verified: false, gitSha: null });
    expect(remote).toHaveBeenCalledTimes(2);
  });
});


describe("저장·복구 및 동일 조건 지연의 별도 완료 판정", () => {
  const proof = { requested: true, status: "pass" as const, ok: true, failed: [], incomplete: [] };
  it.each(["persistence", "latencyRegression"] as const)("요청한 %s 증거 누락은 미완료다", (key) => {
    const requested = key === "persistence" ? { verifyPersistence: true } : { checkLatencyRegression: true };
    expect(evaluateStudioSoakCompletion({ ...evidence(), ...requested }))
      .toMatchObject({ status: "incomplete", fiveHourProofComplete: false, longSessionStabilityProofComplete: false });
  });
  it.each(["persistence", "latencyRegression"] as const)("%s 실패를 계측 누락으로 낮추지 않는다", (key) => {
    expect(evaluateStudioSoakCompletion({ ...evidence(), verifyPersistence: true, checkLatencyRegression: true,
      [key]: { ...proof, status: "fail", ok: false, failed: ["mismatch"] } }))
      .toMatchObject({ status: "fail", longSessionStabilityProofComplete: false });
  });
  it.each([
    { ...proof, requested: false }, { ...proof, ok: false },
    { ...proof, status: "not-requested" as const }, { ...proof, incomplete: ["missing"] },
  ])("모순되거나 미요청인 증거는 성공이 아니다", (persistence) => {
    expect(evaluateStudioSoakCompletion({ ...evidence(), verifyPersistence: true, persistence }).status).toBe("incomplete");
  });
  it("잘못 pass로 표시된 실제 실패도 보존한다", () => {
    expect(evaluateStudioSoakCompletion({ ...evidence(), verifyPersistence: true,
      persistence: { ...proof, failed: ["hidden-layer-loss"] } }).status).toBe("fail");
  });
  it("기존 소크만으로는 확장된 장시간 안정성 완료를 주장하지 않는다", () => {
    expect(evaluateStudioSoakCompletion(evidence()).longSessionStabilityProofComplete).toBe(false);
    expect(evaluateStudioSoakCompletion({ ...evidence(), verifyPersistence: true, checkLatencyRegression: true,
      persistence: proof, latencyRegression: proof })).toMatchObject({ status: "pass", longSessionStabilityProofComplete: true });
  });
});

describe("ordinary soak brush rotation", () => {
  const catalog = [{ id: "wet" }, { id: "texture" }, { id: "pen" }];
  it("keeps the next rotation slot and wraps without counting the four proof strokes", () => {
    let ordinaryCycle = 0;
    const kinds = ["ordinary", "ordinary", "proof", "proof", "proof", "proof",
      "ordinary", "ordinary", "ordinary", "ordinary", "ordinary"];
    expect(kinds.map((kind) => kind === "proof" ? "pen"
      : studioSoakOrdinaryBrush(catalog, ++ordinaryCycle, 2, null)?.id))
      .toEqual(["wet", "wet", "pen", "pen", "pen", "pen", "texture", "texture", "pen", "pen", "wet"]);
  });

  it("resolves the fixed wet preset on every ordinary stroke and rejects an unknown ID", () => {
    expect(studioSoakOrdinaryBrush(catalog, 8, 5, "wet")).toBe(catalog[0]);
    expect(studioSoakOrdinaryBrush(catalog, 8, 5, "unknown")).toBeUndefined();
  });
});

it("never attributes a stroke to an unverified brush after a partial selection failure", async () => {
  const wet = { id: "wet", name: "Wet" }, pen = { id: "pen", name: "Pen" };
  const select = vi.fn<(page: object, brush: typeof wet) => Promise<boolean>>()
    .mockResolvedValueOnce(true).mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  const onSwitch = vi.fn();
  const state = createStudioSoakBrushSelection(select, onSwitch);
  const page = {};
  await state.activate(page, wet);
  expect(state.active).toBe(wet);
  await expect(state.activate(page, pen)).rejects.toThrow("pen");
  expect(state.active).toBeNull();
  await state.activate(page, wet);
  expect(state.active).toBe(wet);
  expect(onSwitch).toHaveBeenCalledTimes(2);
});
