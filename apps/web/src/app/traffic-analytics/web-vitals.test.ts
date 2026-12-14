import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  buildWebVitalsPayload,
  createClsAccumulator,
  createInpAccumulator,
  isPublicVitalsPath,
  rateWebVital,
  startWebVitalsCollection,
} from "./web-vitals";

describe("web vitals public-surface contract", () => {
  it("collects only on the public home and /discover (BLUEPRINT §6.4 scope)", () => {
    expect(isPublicVitalsPath("/")).toBe(true);
    expect(isPublicVitalsPath("/discover")).toBe(true);
    expect(isPublicVitalsPath("/studio/canvas")).toBe(false);
    expect(isPublicVitalsPath("/discover/extra")).toBe(false);
    expect(isPublicVitalsPath("/ranking")).toBe(false);
  });

  it("rates against the §6.4 budgets (LCP 2.5s, CLS 0.1, INP 200ms)", () => {
    expect(rateWebVital("LCP", 2_500)).toBe("good");
    expect(rateWebVital("LCP", 2_501)).toBe("needs-improvement");
    expect(rateWebVital("LCP", 4_001)).toBe("poor");
    expect(rateWebVital("CLS", 0.1)).toBe("good");
    expect(rateWebVital("CLS", 0.11)).toBe("needs-improvement");
    expect(rateWebVital("CLS", 0.26)).toBe("poor");
    expect(rateWebVital("INP", 200)).toBe("good");
    expect(rateWebVital("INP", 201)).toBe("needs-improvement");
    expect(rateWebVital("INP", 501)).toBe("poor");
  });
});

describe("CLS session windows", () => {
  it("sums shifts chained within 1s and ignores post-input shifts", () => {
    const cls = createClsAccumulator();
    cls.pushShift({ value: 0.05, startTime: 100, hadRecentInput: false });
    cls.pushShift({ value: 0.04, startTime: 600, hadRecentInput: false });
    cls.pushShift({ value: 0.5, startTime: 700, hadRecentInput: true });
    expect(cls.value()).toBeCloseTo(0.09);
  });

  it("starts a new window after a >1s gap and reports the largest window", () => {
    const cls = createClsAccumulator();
    cls.pushShift({ value: 0.2, startTime: 0, hadRecentInput: false });
    cls.pushShift({ value: 0.05, startTime: 2_000, hadRecentInput: false });
    cls.pushShift({ value: 0.05, startTime: 2_500, hadRecentInput: false });
    expect(cls.value()).toBeCloseTo(0.2);
  });

  it("caps a session window at 5s", () => {
    const cls = createClsAccumulator();
    for (let index = 0; index <= 5; index += 1) {
      cls.pushShift({ value: 0.05, startTime: index * 900, hadRecentInput: false });
    }
    // Shifts at 0..4500ms chain into one 0.30 window; the 5400ms shift would extend
    // the window past 5s, so it opens a new one and the maximum stays 0.30.
    cls.pushShift({ value: 0.05, startTime: 5_400, hadRecentInput: false });
    expect(cls.value()).toBeCloseTo(0.3);
  });

  it("레이아웃 이동이 없으면 누적값 0을 보존한다", () => {
    expect(createClsAccumulator().value()).toBe(0);
  });
});

type ObserverEntries = { getEntries(): PerformanceEntry[] };

function installObserver(options: {
  supportedEntryTypes?: readonly string[] | null;
  failConstruction?: boolean;
  failLayoutShiftRegistration?: boolean;
} = {}) {
  const registered = new Map<string, TestObserver>();
  class TestObserver {
    static supportedEntryTypes = options.supportedEntryTypes === null
      ? undefined
      : options.supportedEntryTypes ?? ["largest-contentful-paint", "layout-shift", "event"];

    private readonly onEntries: (entries: ObserverEntries) => void;
    readonly disconnect = vi.fn();

    constructor(onEntries: (entries: ObserverEntries) => void) {
      if (options.failConstruction) throw new Error("관측기 생성 실패");
      this.onEntries = onEntries;
    }

    observe(init: PerformanceObserverInit): void {
      if (!init.type) throw new Error("관측 항목이 없어요.");
      if (init.type === "layout-shift" && options.failLayoutShiftRegistration) {
        throw new Error("레이아웃 이동 관측 등록 실패");
      }
      registered.set(init.type, this);
    }

    deliver(entries: PerformanceEntry[]): void {
      this.onEntries({ getEntries: () => entries });
    }
  }
  vi.stubGlobal("PerformanceObserver", TestObserver);
  return registered;
}

function layoutShift(value: number, startTime: number, hadRecentInput = false) {
  return {
    name: "", entryType: "layout-shift", duration: 0, startTime,
    value, hadRecentInput, toJSON: () => ({}),
  };
}

describe("CLS 수집 지원과 정상값 0의 구분", () => {
  beforeEach(() => {
    vi.stubGlobal("addEventListener", vi.fn());
    vi.stubGlobal("removeEventListener", vi.fn());
  });
  afterEach(() => vi.unstubAllGlobals());

  it("지원되는 관측 등록 후 이동이 없으면 0을 비콘에 남기고 관측기를 정리한다", () => {
    const registered = installObserver();
    const collector = startWebVitalsCollection();
    expect(registered.has("layout-shift")).toBe(true);
    expect(buildWebVitalsPayload({ path: "/", snapshot: collector.snapshot() })).toEqual({
      path: "/", lcpMs: null, cls: 0, inpMs: null,
    });
    collector.stop();
    for (const observer of registered.values()) expect(observer.disconnect).toHaveBeenCalledOnce();
  });

  it("0 크기 이동과 최근 입력에 따른 이동만 있어도 정상값 0을 유지한다", () => {
    const registered = installObserver();
    const collector = startWebVitalsCollection();
    const observer = registered.get("layout-shift");
    if (!observer) throw new Error("CLS 관측기가 등록되지 않았어요.");
    observer.deliver([layoutShift(0, 100), layoutShift(0.5, 200, true)]);
    expect(collector.snapshot().cls).toBe(0);
    collector.stop();
  });

  it("양수 이동은 기존 세션 창의 최대 합계로 보고한다", () => {
    const registered = installObserver();
    const collector = startWebVitalsCollection();
    const observer = registered.get("layout-shift");
    if (!observer) throw new Error("CLS 관측기가 등록되지 않았어요.");
    observer.deliver([layoutShift(0.05, 100), layoutShift(0.04, 600), layoutShift(0.02, 2_000)]);
    expect(collector.snapshot().cls).toBeCloseTo(0.09);
    collector.stop();
  });

  it.each([
    { reason: "미지원", supportedEntryTypes: ["largest-contentful-paint", "event"] },
    { reason: "지원 정보 없음", supportedEntryTypes: null },
  ])("$reason 상태를 0으로 채우지 않는다", ({ supportedEntryTypes }) => {
    const registered = installObserver({ supportedEntryTypes });
    const collector = startWebVitalsCollection();
    expect(registered.has("layout-shift")).toBe(false);
    expect(registered.has("largest-contentful-paint")).toBe(true);
    expect(registered.has("event")).toBe(true);
    expect(collector.snapshot().cls).toBeNull();
    collector.stop();
  });

  it("PerformanceObserver가 없으면 관측되지 않은 값을 null로 유지한다", () => {
    vi.stubGlobal("PerformanceObserver", undefined);
    const collector = startWebVitalsCollection();
    expect(buildWebVitalsPayload({ path: "/", snapshot: collector.snapshot() })).toBeNull();
    collector.stop();
  });

  it.each([
    { reason: "생성", failConstruction: true },
    { reason: "등록", failLayoutShiftRegistration: true },
  ])("관측기 $reason 예외를 정상값 0으로 바꾸지 않는다", (options) => {
    installObserver(options);
    const collector = startWebVitalsCollection();
    expect(collector.snapshot().cls).toBeNull();
    collector.stop();
  });
});

describe("INP interaction selection", () => {
  it("keeps the worst event per interaction and reports the maximum when few", () => {
    const inp = createInpAccumulator();
    inp.pushEvent({ duration: 80, interactionId: 1 });
    inp.pushEvent({ duration: 120, interactionId: 1 });
    inp.pushEvent({ duration: 40, interactionId: 2 });
    inp.pushEvent({ duration: 999, interactionId: 0 });
    expect(inp.value()).toBe(120);
  });

  it("moves toward p98 once there are many interactions", () => {
    const inp = createInpAccumulator();
    for (let index = 1; index <= 100; index += 1) {
      inp.pushEvent({ duration: index * 10, interactionId: index });
    }
    // 100 interactions -> index floor(100/50) = 2 of the descending list (1000, 990, 980).
    expect(inp.value()).toBe(980);
  });

  it("stays null without interactions", () => {
    expect(createInpAccumulator().value()).toBeNull();
  });
});

describe("web vitals beacon payload", () => {
  it("rounds and bounds metric values and carries only the path", () => {
    expect(
      buildWebVitalsPayload({
        path: "/discover",
        snapshot: { lcpMs: 2_345.6, cls: 0.123_456, inpMs: 187.2 },
      }),
    ).toEqual({ path: "/discover", lcpMs: 2_346, cls: 0.1235, inpMs: 187 });
  });

  it("keeps unobserved metrics null instead of inventing zeros", () => {
    expect(
      buildWebVitalsPayload({
        path: "/",
        snapshot: { lcpMs: 900, cls: null, inpMs: null },
      }),
    ).toEqual({ path: "/", lcpMs: 900, cls: null, inpMs: null });
  });

  it("sends nothing when no metric was observed", () => {
    expect(
      buildWebVitalsPayload({
        path: "/",
        snapshot: { lcpMs: null, cls: null, inpMs: null },
      }),
    ).toBeNull();
  });

  it.each(["/discover?secret=1", "https://example.com/", "discover", 42])(
    "rejects a privacy-unsafe or malformed path: %s",
    (path) => {
      expect(
        buildWebVitalsPayload({
          path,
          snapshot: { lcpMs: 900, cls: 0.05, inpMs: 100 },
        }),
      ).toBeNull();
    },
  );
});
