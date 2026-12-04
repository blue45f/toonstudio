import { afterEach, expect, it, vi } from "vitest";

import {
  beginStudioWetPaperHostTiming,
  requestStudioWetPaperBake,
  resetStudioWetPaperBakeHostForTests,
  waitForStudioWetPaperBakesIdle,
} from "./studio-wet-paper-host";
import { beginStudioWetPaperBakeTiming, getStudioWetPaperBakeTiming } from "./studio-wet-paper-host-timing";

import type { StudioWetPaperBakeRequest } from "./studio-wet-paper-host";
import type { WetPaperBakeTimingReport } from "./studio-wet-paper-host-timing";

afterEach(() => {
  resetStudioWetPaperBakeHostForTests();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("명시적 세션만 시계를 읽고, 단계별 상한과 만료를 지킨다", () => {
  const clock = vi.fn(() => 100);
  expect(getStudioWetPaperBakeTiming()).toBeUndefined();
  expect(clock).not.toHaveBeenCalled();
  expect(() => beginStudioWetPaperBakeTiming(clock, 2_049)).toThrow(RangeError);
  const session = beginStudioWetPaperBakeTiming(clock, 1);
  try {
    const timing = getStudioWetPaperBakeTiming();
    if (!timing) throw new Error("베이크 진단 세션을 시작하지 못했습니다.");
    expect(() => beginStudioWetPaperBakeTiming(clock)).toThrow("다른 베이크 진단");
    const seed = timing.start("seed");
    clock.mockReturnValue(105);
    timing.finish("seed", seed);
    expect(timing.start("seed")).toBeUndefined();
    expect(timing.start("step")).toBe(105);
    clock.mockReturnValue(30_101);
    expect(timing.start("step")).toBeUndefined();
    expect(getStudioWetPaperBakeTiming()).toBeUndefined();
    expect(session.stop().seed).toEqual({ count: 1, totalMs: 5, maxMs: 5, capped: true });
  } finally {
    session.stop();
  }
  expect(getStudioWetPaperBakeTiming()).toBeUndefined();
});

const dabs = Array.from({ length: 26 }, (_, index) =>
  ({ x: 30 + index * 3, y: 50 + (index % 5), radius: 8, opacity: 0.6, role: "core" as const }));

it.each(["curtis-watercolor-backrun", "curtis-granulating-wash"] as const)(
  "%s: 권위 CPU 호스트에서 단계가 구분되며 진단을 켜도 래스터 바이트가 같다",
  async (programId) => {
    const published: Uint8ClampedArray[] = [];
    vi.stubGlobal("document", {
      createElement: () => ({
        width: 0,
        height: 0,
        getContext: () => ({
          createImageData: (width: number, height: number) => ({ data: new Uint8ClampedArray(width * height * 4) }),
          putImageData: ({ data }: { data: Uint8ClampedArray }) => { published.push(data); },
        }),
      }),
    });
    const request: StudioWetPaperBakeRequest = { seed: 7, programId };
    const paint = async () => {
      requestStudioWetPaperBake(dabs, request, "#1f6feb", () => undefined);
      await waitForStudioWetPaperBakesIdle();
      expect(requestStudioWetPaperBake(dabs, request, "#1f6feb", () => undefined)).not.toBeNull();
    };
    await paint();
    resetStudioWetPaperBakeHostForTests();
    const session = await beginStudioWetPaperHostTiming();
    let report: WetPaperBakeTimingReport;
    try {
      await paint();
    } finally {
      report = session.stop();
    }
    expect(published).toHaveLength(2);
    expect(published[0]?.some((byte) => byte !== 0)).toBe(true);
    expect(published[1]).toEqual(published[0]);
    expect(report.step.count).toBeGreaterThan(30);
    expect(report.pigment.count).toBe(report.step.count);
    expect(report.seed.count).toBe(1);
    expect(report.finish.count).toBe(1);
    expect(report.composite.count).toBeGreaterThan(1);
    expect(report.publication.count).toBe(1);
    for (const phase of Object.values(report)) {
      expect(phase.maxMs).toBeLessThanOrEqual(phase.totalMs);
      expect(phase.capped).toBe(false);
    }
    if (process.env.STUDIO_WET_PAPER_CPU_TIMING === "1") {
      console.info("합성 CPU 베이크 단계별 집계 (Canvas 모형)", JSON.stringify({ programId, report }));
    }
  },
  30_000,
);
