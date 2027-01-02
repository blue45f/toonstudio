import { createContext, runInContext } from "node:vm";

import { describe, expect, it, vi } from "vitest";

import { drainGpuAndPerf, gcHeap, installGpuAndPerfCollector, markStudioSoakStroke, measureStudioSoakPhase } from "./studio-soak-telemetry";

function browserFixture(observerAvailable = true) {
  let clock = 0;
  let entries: Array<{ startTime: number; duration: number }> = [];
  const context = createContext({
    performance: { timeOrigin: 1_000, now: () => clock },
    navigator: {},
    PerformanceObserver: class {
      observe() { if (!observerAvailable) throw new Error("observer unavailable"); }
      takeRecords() { const result = entries; entries = []; return result; }
    },
  });
  context.window = context;
  const page = {
    async addInitScript(source: string): Promise<void> { runInContext(source, context); },
    async evaluate(source: string): Promise<unknown> { return runInContext(source, context); },
  };
  return { page, context, setClock: (value: number) => { clock = value; },
    longTask: (startTime: number, duration: number) => entries.push({ startTime, duration }) };
}

describe("소크 브라우저 계측기의 실제 설치·수집 계약", () => {
  it("콜백 전달이 늦어도 실제 입력 구간과 겹친 longtask만 분리한다", async () => {
    const browser = browserFixture();
    await installGpuAndPerfCollector(browser.page, "one-session");
    browser.longTask(10, 100); // 입력 전 UI 준비
    browser.setClock(200);
    await markStudioSoakStroke(browser.page, true);
    browser.setClock(300);
    await markStudioSoakStroke(browser.page, false);
    browser.longTask(210, 60);
    browser.longTask(310, 500); // 입력 뒤 강제 GC
    const result = await drainGpuAndPerf(browser.page, 1_000, "one-session", false);
    expect(result).toMatchObject({ sessionId: "one-session", pageEpoch: 1_000,
      longTasks: [
        { atMs: 10, durationMs: 100, duringStroke: false },
        { atMs: 210, durationMs: 60, duringStroke: true },
        { atMs: 310, durationMs: 500, duringStroke: false },
      ] });
    expect((await drainGpuAndPerf(browser.page, 1_000, "one-session", false)).longTasks).toEqual([]);
  });

  it("마지막 입력 뒤 시작한 관측은 이전 입력 구간으로 분류하지 않는다", async () => {
    const browser = browserFixture();
    await installGpuAndPerfCollector(browser.page, "s");
    browser.setClock(100);
    await markStudioSoakStroke(browser.page, true);
    browser.setClock(150);
    await markStudioSoakStroke(browser.page, false);
    await drainGpuAndPerf(browser.page, 1_000, "s", false);
    browser.longTask(200, 50);
    expect((await drainGpuAndPerf(browser.page, 1_000, "s", false)).longTasks[0]?.duringStroke).toBe(false);
  });

  it("단조 시계의 단계 경계와 실제 longtask 겹침만 기록하고 기존 입력 판정을 유지한다", async () => {
    const browser = browserFixture();
    await installGpuAndPerfCollector(browser.page, "s");
    const identity = { cycle: 65, brushId: "inkwash-water-brush" };
    browser.setClock(100);
    await markStudioSoakStroke(browser.page, true);
    await measureStudioSoakPhase(browser.page, identity, "pointer-dispatch", async () => {
      browser.setClock(200);
    });
    await measureStudioSoakPhase(browser.page, identity, "post-dispatch-settle", async () => {
      browser.setClock(300);
    });
    await markStudioSoakStroke(browser.page, false);
    browser.setClock(320);
    await measureStudioSoakPhase(browser.page, identity, "document-advance", async () => {
      browser.setClock(400);
    });
    browser.longTask(150, 50); // 경계에 닿기만 하므로 settle에는 해당하지 않는다.
    browser.longTask(180, 50); // 두 단계에 걸친 실제 작업.
    browser.longTask(300, 50); // 기존 입력 판정은 false이고 문서 반영 단계에만 겹친다.
    browser.longTask(400, 50); // 이전 단계에 닿기만 한다.
    const result = await drainGpuAndPerf(browser.page, 950, "s", false);
    const phase = (name: string, startAtMs: number, endAtMs: number) =>
      ({ ...identity, phase: name, startAtMs, endAtMs });
    expect(result.longTasks).toEqual([
      { atMs: 200, durationMs: 50, duringStroke: true,
        phaseOverlaps: [phase("pointer-dispatch", 150, 250)] },
      { atMs: 230, durationMs: 50, duringStroke: true,
        phaseOverlaps: [phase("pointer-dispatch", 150, 250), phase("post-dispatch-settle", 250, 350)] },
      { atMs: 350, durationMs: 50, duringStroke: false,
        phaseOverlaps: [phase("document-advance", 370, 450)] },
      { atMs: 450, durationMs: 50, duringStroke: false },
    ]);
    // 다음 표본에는 이전 drain의 단계가 재사용되지 않는다.
    browser.longTask(150, 50);
    expect((await drainGpuAndPerf(browser.page, 950, "s", false)).longTasks)
      .toEqual([{ atMs: 200, durationMs: 50, duringStroke: false }]);
  });

  it("실패한 작업의 실제 시간을 보존하되 원래 오류와 성공 결과를 바꾸지 않는다", async () => {
    const browser = browserFixture();
    await installGpuAndPerfCollector(browser.page, "s");
    const identity = { cycle: 7, brushId: null };
    browser.setClock(20);
    const original = new Error("원래 작업 실패");
    await expect(measureStudioSoakPhase(browser.page, identity, "document-advance", async () => {
      browser.setClock(100);
      throw original;
    })).rejects.toBe(original);
    browser.longTask(30, 50);
    expect((await drainGpuAndPerf(browser.page, 1000, "s", false)).longTasks[0]?.phaseOverlaps)
      .toEqual([{ ...identity, phase: "document-advance", startAtMs: 20, endAtMs: 100 }]);
    const unavailable = { evaluate: async () => { throw new Error("진단만 실패"); } };
    await expect(measureStudioSoakPhase(unavailable, identity, "pointer-dispatch", async () => 42)).resolves.toBe(42);
    await expect(measureStudioSoakPhase(unavailable, identity, "pointer-dispatch", async () => { throw original; }))
      .rejects.toBe(original);
  });

  it("페이지 시계 원점이 바뀐 불완전 구간은 다음 페이지에 귀속하지 않는다", async () => {
    const browser = browserFixture();
    await installGpuAndPerfCollector(browser.page, "s");
    browser.setClock(20);
    await measureStudioSoakPhase(browser.page, { cycle: 1, brushId: "pen" }, "pointer-dispatch", async () => {
      browser.context.performance.timeOrigin = 2_000;
      await installGpuAndPerfCollector(browser.page, "s");
      browser.setClock(80);
    });
    browser.longTask(20, 50);
    expect((await drainGpuAndPerf(browser.page, 1000, "s", false)).longTasks)
      .toEqual([{ atMs: 1020, durationMs: 50, duringStroke: false }]);
  });

  it("설치 누락·observer 오류·다른 세션을 빈 성공 표본으로 대체하지 않는다", async () => {
    const missing = browserFixture();
    await expect(drainGpuAndPerf(missing.page, 1_000, "s", false)).rejects.toThrow();
    const broken = browserFixture(false);
    await installGpuAndPerfCollector(broken.page, "s");
    await expect(drainGpuAndPerf(broken.page, 1_000, "s", false)).rejects.toThrow("필수");
    const different = browserFixture();
    await installGpuAndPerfCollector(different.page, "other");
    await expect(drainGpuAndPerf(different.page, 1_000, "s", false)).rejects.toThrow("필수");
  });

  it("WebGPU 요청 시 observer 부재를 확인되지 않은 상태로 반환한다", async () => {
    const browser = browserFixture();
    await installGpuAndPerfCollector(browser.page, "s");
    await expect(drainGpuAndPerf(browser.page, 1_000, "s", true)).rejects.toThrow("필수");
    expect((await drainGpuAndPerf(browser.page, 1_000, "s", false)).gpuObserverAvailable).toBe(false);
  });

  it("동일 세션의 중첩된 stroke 계측을 거절한다", async () => {
    const browser = browserFixture();
    await installGpuAndPerfCollector(browser.page, "s");
    await markStudioSoakStroke(browser.page, true);
    await expect(markStudioSoakStroke(browser.page, true)).rejects.toThrow("중첩");
  });
});

describe("필수 GC 후 메모리 계측", () => {
  const usage = { usedSize: 100, totalSize: 200, embedderHeapUsedSize: 30, backingStorageSize: 40 };
  const dom = { documents: 1, nodes: 20, jsEventListeners: 4 };
  const cdp = (heapUsage: unknown = usage, domCounters: unknown = dom) => ({
    send: vi.fn(async (method: string): Promise<unknown> => {
      if (method === "Runtime.getHeapUsage") return heapUsage;
      if (method === "Memory.getDOMCounters") return domCounters;
      return {};
    }),
  });

  it("GC 이후 heap·backing storage·DOM을 실제 값으로 반환한다", async () => {
    const session = cdp();
    const result = await gcHeap(session, Date.now());
    expect(session.send.mock.calls.map(([method]) => method)).toEqual([
      "HeapProfiler.collectGarbage", "Runtime.getHeapUsage", "Memory.getDOMCounters",
    ]);
    expect(result).toMatchObject({ usedBytes: 100, totalBytes: 200, embedderBytes: 30,
      backingStorageBytes: 40, documents: 1, nodes: 20, jsEventListeners: 4 });
  });

  it("CDP 연결과 명령 실패를 null로 숨기지 않는다", async () => {
    await expect(gcHeap(null, 0)).rejects.toThrow("CDP");
    const broken = { send: vi.fn(async (): Promise<unknown> => { throw new Error("target detached"); }) };
    await expect(gcHeap(broken, 0)).rejects.toThrow("target detached");
  });

  it.each([
    { usage: { ...usage, usedSize: Number.NaN }, dom },
    { usage: { ...usage, usedSize: 201 }, dom },
    { usage: { usedSize: 100, totalSize: 200 }, dom },
    { usage, dom: { ...dom, jsEventListeners: -1 } },
    { usage, dom: null },
  ])("누락되거나 잘못된 메모리·DOM 표본을 거절한다", async (sample) => {
    await expect(gcHeap(cdp(sample.usage, sample.dom), 0)).rejects.toThrow("필수");
  });
});
