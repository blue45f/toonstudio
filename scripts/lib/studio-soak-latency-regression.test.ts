import { describe, expect, it } from "vitest";

import {
  evaluateStudioSoakLatencyRegression,
  type StudioSoakLatencyRegressionInput,
  type StudioSoakLatencyRegressionStroke,
} from "./studio-soak-latency-regression";

function stroke(cycle: number, age: number, latencies: readonly number[] = Array<number>(28).fill(10)): StudioSoakLatencyRegressionStroke {
  return {
    brushId: "pen", routeKey: "fixed-route", documentStateKey: "same-document-and-history", acceptedByDocument: true,
    pointerLatency: {
      sessionId: "aged-session", cycle, pageEpoch: 1_000, documentUrl: "https://studio.example/studio/canvas",
      inputMode: "pen", expectedMoves: latencies.length, observedMoves: latencies.length,
      observedPointerTypes: ["pen"], pointerDownAtMs: age, pointerUpAtMs: age + latencies.length * 100 + 1,
      cancelled: false, pendingMoves: 0, errors: [],
      events: latencies.map((latencyMs, index) => ({
        observedAtMs: age + (index + 1) * 100,
        nextRafAtMs: age + (index + 1) * 100 + latencyMs, latencyMs,
      })),
    },
  };
}

function fixture(): StudioSoakLatencyRegressionInput {
  return {
    requested: true, sessionId: "aged-session", pageEpoch: 1_000, sessionStartedAt: 1_000,
    requestedDurationMs: 300 * 60_000, warmupMs: 10 * 60_000, workload: "bounded-churn",
    baseline: Array.from({ length: 4 }, (_, index) => stroke(index + 1, 600_000 + index * 10_000)),
    terminal: Array.from({ length: 4 }, (_, index) => stroke(index + 5, 18_000_000 + index * 10_000)),
  };
}

function withTerminalLatencies(values: readonly number[]): StudioSoakLatencyRegressionInput {
  return { ...fixture(), terminal: Array.from({ length: 4 }, (_, index) => stroke(index + 5, 18_000_000 + index * 10_000, values)) };
}

describe("같은 원고·입력의 장시간 포인터 지연 회귀", () => {
  it("112개 원시 move를 비교하고 측정하지 않은 표시·append·실기기를 인증하지 않는다", () => {
    expect(evaluateStudioSoakLatencyRegression(fixture())).toMatchObject({
      status: "pass", ok: true, metric: "pointermove-capture-to-next-raf",
      physicalDeviceCertified: false, pixelPresentationMeasured: false, appendCompletionMeasured: false,
      baseline: { strokeCount: 4, sampleCount: 112, p95Ms: 10, p99Ms: 10, firstStrokeAgeMs: 600_000 },
      terminal: { strokeCount: 4, sampleCount: 112, p95Ms: 10, p99Ms: 10, firstStrokeAgeMs: 18_000_000 },
      failed: [], incomplete: [],
    });
  });

  it("정확히 20% 악화는 허용하고 이를 넘는 p95·p99는 모두 실패한다", () => {
    expect(evaluateStudioSoakLatencyRegression(withTerminalLatencies(Array<number>(28).fill(12))).status).toBe("pass");
    expect(evaluateStudioSoakLatencyRegression(withTerminalLatencies(Array<number>(28).fill(12.01)))).toMatchObject({
      status: "fail", failed: ["p95-regression", "p99-regression"],
    });
  });

  it("평균은 거의 같아도 꼬리 지연인 p99만 나빠지면 실패한다", () => {
    const result = evaluateStudioSoakLatencyRegression(withTerminalLatencies([...Array<number>(27).fill(10), 13]));
    expect(result).toMatchObject({ status: "fail", terminal: { p95Ms: 10, p99Ms: 13 }, failed: ["p99-regression"] });
  });

  it("p99가 변하지 않아도 p95 악화를 따로 실패시킨다", () => {
    const input = fixture();
    const baseline = [...Array<number>(27).fill(10), 20];
    const terminal = [...Array<number>(25).fill(10), 13, 13, 20];
    expect(evaluateStudioSoakLatencyRegression({ ...input,
      baseline: input.baseline.map((row) => stroke(row.pointerLatency.cycle, row.pointerLatency.pointerDownAtMs!, baseline)),
      terminal: input.terminal.map((row) => stroke(row.pointerLatency.cycle, row.pointerLatency.pointerDownAtMs!, terminal)),
    })).toMatchObject({ status: "fail", failed: ["p95-regression"] });
  });

  it.each(["baseline", "terminal"] as const)("%s의 획 수와 move 수를 각각 요구한다", (phase) => {
    const input = fixture();
    expect(evaluateStudioSoakLatencyRegression({ ...input, [phase]: input[phase].slice(0, 3) })).toMatchObject({
      status: "incomplete", incomplete: expect.arrayContaining([phase + ":sample-coverage"]),
    });
    const reduced = { ...input,
      baseline: input.baseline.map((row) => stroke(row.pointerLatency.cycle, row.pointerLatency.pointerDownAtMs!, Array<number>(27).fill(10))),
      terminal: input.terminal.map((row) => stroke(row.pointerLatency.cycle, row.pointerLatency.pointerDownAtMs!, Array<number>(27).fill(10))),
    };
    expect(evaluateStudioSoakLatencyRegression(reduced).incomplete).toContain(phase + ":sample-coverage");
  });

  it.each([
    ["브러시", { brushId: "watercolor" }], ["경로", { routeKey: "different-route" }],
    ["문서/history", { documentStateKey: "larger-document" }], ["미수락 획", { acceptedByDocument: false }],
    ["빈 식별값", { documentStateKey: " " }],
  ])("%s 조건이 다르면 같은 작업의 지연으로 비교하지 않는다", (_, patch) => {
    const input = fixture();
    const result = evaluateStudioSoakLatencyRegression({ ...input, terminal: input.terminal.map((row) => ({ ...row, ...patch })) });
    expect(result.status).toBe("incomplete"); expect(result.ok).toBe(false);
  });

  it.each([
    ["세션", { sessionId: "other-session" }], ["페이지 재시작", { pageEpoch: 2_000 }],
    ["다른 원고 URL", { documentUrl: "https://studio.example/studio/other" }],
    ["입력", { inputMode: "mouse", observedPointerTypes: ["mouse"] }],
    ["RAF 누락", { pendingMoves: 1 }], ["취소", { cancelled: true }],
    ["관측 오류", { errors: ["untrusted-event"] }], ["잘못된 cycle", { cycle: -1 }],
  ])("%s 증거를 바꿔도 통과하지 않는다", (_, patch) => {
    const input = fixture();
    const terminal = input.terminal.map((row) => ({ ...row, pointerLatency: { ...row.pointerLatency, ...patch } }));
    expect(evaluateStudioSoakLatencyRegression({ ...input, terminal } as StudioSoakLatencyRegressionInput).status).toBe("incomplete");
  });

  it("같은 원시 획을 다른 cycle로 복제하거나 두 구간에 재사용하면 거절한다", () => {
    const input = fixture();
    const copied = input.terminal.map((row) => ({ ...input.terminal[0]!, pointerLatency: {
      ...input.terminal[0]!.pointerLatency, cycle: row.pointerLatency.cycle,
    } }));
    expect(evaluateStudioSoakLatencyRegression({ ...input, terminal: copied }).incomplete).toContain("terminal:1:overlapping-strokes");
    const reused = input.terminal.map((row, index) => ({ ...row, pointerLatency: { ...row.pointerLatency, cycle: index + 1 } }));
    expect(evaluateStudioSoakLatencyRegression({ ...input, terminal: reused }).incomplete).toContain("terminal:0:duplicate-cycle");
  });

  it("전체 실행 시간이 길어도 워밍업 전·마감 전 probe는 근거가 아니다", () => {
    const input = fixture();
    expect(evaluateStudioSoakLatencyRegression({ ...input, baseline: [stroke(1, 599_999), ...input.baseline.slice(1)] }).incomplete)
      .toContain("baseline:0:probe-age");
    expect(evaluateStudioSoakLatencyRegression({ ...input, terminal: [stroke(5, 17_999_999), ...input.terminal.slice(1)] }).incomplete)
      .toContain("terminal:0:probe-age");
  });

  it("NaN·음수·별도 latency 숫자 조작은 원시 시각 대조에서 걸러진다", () => {
    for (const latencyMs of [Number.NaN, -1, 1]) {
      const input = fixture();
      const first = input.terminal[0]!;
      const forged = { ...first, pointerLatency: { ...first.pointerLatency,
        events: [{ ...first.pointerLatency.events[0]!, latencyMs }, ...first.pointerLatency.events.slice(1)],
      } };
      expect(evaluateStudioSoakLatencyRegression({ ...input, terminal: [forged, ...input.terminal.slice(1)] })).toMatchObject({
        status: "incomplete", incomplete: expect.arrayContaining(["terminal:0:invalid-stroke"]),
      });
    }
  });

  it("0ms 기준·잘못된 시간·누락 배열을 성공으로 바꾸지 않는다", () => {
    const input = fixture();
    const zeros = input.baseline.map((row) => stroke(row.pointerLatency.cycle, row.pointerLatency.pointerDownAtMs!, Array<number>(28).fill(0)));
    expect(evaluateStudioSoakLatencyRegression({ ...input, baseline: zeros }).incomplete).toContain("baseline:zero-latency");
    expect(evaluateStudioSoakLatencyRegression({ ...input, requestedDurationMs: Number.NaN }).incomplete).toContain("session-timing");
    expect(evaluateStudioSoakLatencyRegression({ ...input, terminal: null } as unknown as StudioSoakLatencyRegressionInput).status).toBe("incomplete");
  });

  it("추가 잘못된 증거가 있어도 이미 확인한 지연 실패를 미완료로 덮지 않는다", () => {
    const input = withTerminalLatencies(Array<number>(28).fill(15));
    const invalid = { ...input.terminal[0]!, acceptedByDocument: false };
    expect(evaluateStudioSoakLatencyRegression({ ...input, terminal: [...input.terminal, invalid] })).toMatchObject({
      status: "fail", failed: ["p95-regression", "p99-regression"], incomplete: ["terminal:4:invalid-stroke"],
    });
  });

  it("accumulate의 달라진 원고 규모와 미요청 검사를 통과로 표현하지 않는다", () => {
    expect(evaluateStudioSoakLatencyRegression({ ...fixture(), workload: "accumulate" })).toMatchObject({
      status: "incomplete", ok: false, incomplete: ["comparable-workload"], failed: [],
    });
    expect(evaluateStudioSoakLatencyRegression({ ...fixture(), requested: false })).toMatchObject({
      status: "not-requested", ok: false, baseline: null, terminal: null, incomplete: [], failed: [],
    });
  });
});
