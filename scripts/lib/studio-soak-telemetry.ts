interface ScriptPage {
  evaluate(source: string): Promise<unknown>;
}

interface HeapCdp {
  send(method: "HeapProfiler.collectGarbage" | "Runtime.getHeapUsage" | "Memory.getDOMCounters"): Promise<unknown>;
}

export interface HeapSample {
  readonly atMs: number;
  readonly usedBytes: number;
  readonly totalBytes: number;
  readonly embedderBytes: number;
  readonly backingStorageBytes: number;
  readonly documents: number;
  readonly nodes: number;
  readonly jsEventListeners: number;
}

export interface GpuEvent {
  readonly atMs: number;
  readonly kind: "lost" | "uncaptured";
  readonly reason: string;
  readonly message: string;
}

export type StudioSoakPhase = "pointer-dispatch" | "post-dispatch-settle" | "document-advance";

export interface StudioSoakPhaseOverlap {
  readonly cycle: number;
  readonly brushId: string | null;
  readonly phase: StudioSoakPhase;
  readonly startAtMs: number;
  readonly endAtMs: number;
}

export interface LongTaskSample {
  readonly atMs: number;
  readonly durationMs: number;
  readonly duringStroke: boolean;
  /** 진단 전용: 겹친 하네스 구간이지 함수 실행 시간이나 원인 단정이 아니다. */
  readonly phaseOverlaps?: readonly StudioSoakPhaseOverlap[];
}

export interface StudioSoakTelemetry {
  readonly sessionId: string;
  readonly pageEpoch: number;
  readonly gpuObserverAvailable: boolean;
  readonly gpu: GpuEvent[];
  readonly longTasks: LongTaskSample[];
}

/** 소스 문자열로 설치하여 브라우저에서 tsx의 __name 헬퍼에 의존하지 않는다. */
export async function installGpuAndPerfCollector(
  page: { addInitScript(source: string): Promise<unknown> },
  sessionId: string,
): Promise<void> {
  await page.addInitScript(`(() => {
    const telemetry = {
      sessionId: ${JSON.stringify(sessionId)}, pageEpoch: performance.timeOrigin,
      gpu: [], longTasks: [], strokeWindows: [], activeStroke: null, phaseWindows: [],
      longTaskObserverAvailable: false, gpuObserverAvailable: false, errors: []
    };
    window.__studioFiveHourTelemetry = telemetry;
    try {
      const observer = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          if (entry.duration >= 50) telemetry.longTasks.push([entry.startTime, entry.duration]);
        }
      });
      observer.observe({ type: "longtask", buffered: false });
      telemetry.longTaskObserver = observer;
      telemetry.longTaskObserverAvailable = true;
    } catch (error) {
      telemetry.errors.push("longtask observer: " + String(error));
    }
    try {
      const gpu = navigator.gpu;
      if (!gpu?.requestAdapter) return;
      const requestAdapter = gpu.requestAdapter.bind(gpu);
      gpu.requestAdapter = async (...args) => {
        const adapter = await requestAdapter(...args);
        if (!adapter?.requestDevice) return adapter;
        const requestDevice = adapter.requestDevice.bind(adapter);
        adapter.requestDevice = async (...deviceArgs) => {
          const device = await requestDevice(...deviceArgs);
          device?.lost?.then((info) => {
            telemetry.gpu.push([performance.now(), "lost", String(info?.reason ?? "unknown"), String(info?.message ?? "")]);
          });
          device?.addEventListener?.("uncapturederror", (event) => {
            telemetry.gpu.push([performance.now(), "uncaptured", "", String(event?.error?.message ?? "unknown GPU error")]);
          });
          return device;
        };
        return adapter;
      };
      telemetry.gpuObserverAvailable = true;
    } catch (error) {
      telemetry.errors.push("GPU observer: " + String(error));
    }
  })()`);
}

/** 지연 콜백도 실제 입력 구간과 대조할 수 있도록 시작·종료 시각을 보존한다. */
export async function markStudioSoakStroke(
  page: ScriptPage,
  active: boolean,
): Promise<void> {
  await page.evaluate(`(() => {
    const telemetry = window.__studioFiveHourTelemetry;
    if (!telemetry) throw new Error("소크 계측기가 설치되지 않았습니다.");
    if (${active}) {
      if (telemetry.activeStroke !== null) throw new Error("소크 입력 구간이 중첩되었습니다.");
      telemetry.activeStroke = performance.now();
    } else if (telemetry.activeStroke !== null) {
      telemetry.strokeWindows.push([telemetry.activeStroke, performance.now()]);
      telemetry.activeStroke = null;
    }
  })()`);
}

/**
 * 브라우저 단조 시계의 완결된 하네스 구간만 보존한다.
 * 진단 실패로 실제 작업의 결과나 기존 소크 합격 기준을 바꾸지 않는다.
 */
export async function measureStudioSoakPhase<T>(
  page: ScriptPage,
  identity: { cycle: number; brushId: string | null },
  phase: StudioSoakPhase,
  operation: () => Promise<T>,
): Promise<T> {
  const start = await page.evaluate(`(() => {
    const telemetry = window.__studioFiveHourTelemetry;
    return telemetry ? [telemetry.sessionId, performance.timeOrigin, performance.now()] : null;
  })()`).catch(() => null);
  try {
    return await operation();
  } finally {
    if (Array.isArray(start) && typeof start[0] === "string" && nonnegative(start[1]) && nonnegative(start[2])) {
      await page.evaluate(`(() => {
        const telemetry = window.__studioFiveHourTelemetry;
        const [sessionId, epoch, left] = ${JSON.stringify(start)};
        if (!telemetry || telemetry.sessionId !== sessionId || performance.timeOrigin !== epoch) return;
        const right = performance.now();
        if (right > left) telemetry.phaseWindows.push([left, right, ${JSON.stringify(identity.cycle)},
          ${JSON.stringify(identity.brushId)}, ${JSON.stringify(phase)}]);
      })()`).catch(() => undefined);
    }
  }
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function nonnegative(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

export async function drainGpuAndPerf(
  page: ScriptPage,
  startedAt: number,
  expectedSessionId: string,
  requireGpu: boolean,
): Promise<StudioSoakTelemetry> {
  const raw: unknown = await page.evaluate(`(() => {
    const telemetry = window.__studioFiveHourTelemetry;
    if (!telemetry) throw new Error("소크 계측기가 사라졌습니다.");
    for (const entry of telemetry.longTaskObserver?.takeRecords() ?? []) {
      if (entry.duration >= 50) telemetry.longTasks.push([entry.startTime, entry.duration]);
    }
    const windows = telemetry.strokeWindows.slice();
    if (telemetry.activeStroke !== null) windows.push([telemetry.activeStroke, performance.now()]);
    const out = {
      sessionId: telemetry.sessionId, pageEpoch: telemetry.pageEpoch,
      longTaskObserverAvailable: telemetry.longTaskObserverAvailable,
      gpuObserverAvailable: telemetry.gpuObserverAvailable,
      errors: telemetry.errors.slice(), gpu: telemetry.gpu.slice(),
      longTasks: telemetry.longTasks.map(([start, duration]) => [
        start, duration, windows.some(([left, right]) => start < right && start + duration > left),
        telemetry.phaseWindows.filter(([left, right]) => start < right && start + duration > left)
      ])
    };
    telemetry.gpu.length = 0;
    telemetry.longTasks.length = 0;
    telemetry.strokeWindows.length = 0;
    telemetry.phaseWindows.length = 0;
    return out;
  })()`);
  if (!record(raw) || raw.sessionId !== expectedSessionId || !nonnegative(raw.pageEpoch)
    || raw.longTaskObserverAvailable !== true || !Array.isArray(raw.errors)
    || raw.errors.length > 0 || (requireGpu && raw.gpuObserverAvailable !== true)
    || !Array.isArray(raw.gpu) || !Array.isArray(raw.longTasks)) {
    throw new Error("필수 소크 성능·GPU 계측이 없거나 수집기가 실패했습니다.");
  }
  const epoch = raw.pageEpoch;
  const gpu: GpuEvent[] = raw.gpu.map((entry: unknown) => {
    if (!Array.isArray(entry) || !nonnegative(entry[0])
      || (entry[1] !== "lost" && entry[1] !== "uncaptured")
      || typeof entry[2] !== "string" || typeof entry[3] !== "string") {
      throw new Error("소크 GPU 표본이 올바르지 않습니다.");
    }
    return { atMs: epoch + entry[0] - startedAt, kind: entry[1], reason: entry[2], message: entry[3] };
  });
  const longTasks: LongTaskSample[] = raw.longTasks.map((entry: unknown) => {
    if (!Array.isArray(entry) || !nonnegative(entry[0]) || !nonnegative(entry[1])
      || typeof entry[2] !== "boolean") throw new Error("소크 longtask 표본이 올바르지 않습니다.");
    const phaseOverlaps: StudioSoakPhaseOverlap[] = [];
    if (Array.isArray(entry[3])) for (const phase of entry[3]) {
      if (!Array.isArray(phase) || !nonnegative(phase[0]) || !nonnegative(phase[1]) || phase[1] <= phase[0]
        || !Number.isSafeInteger(phase[2]) || phase[2] <= 0
        || !(phase[3] === null || (typeof phase[3] === "string" && /^[a-z0-9_-]{1,128}$/u.test(phase[3])))
        || (phase[4] !== "pointer-dispatch" && phase[4] !== "post-dispatch-settle" && phase[4] !== "document-advance")) continue;
      phaseOverlaps.push({ cycle: phase[2], brushId: phase[3], phase: phase[4],
        startAtMs: epoch + phase[0] - startedAt, endAtMs: epoch + phase[1] - startedAt });
    }
    return { atMs: epoch + entry[0] - startedAt, durationMs: entry[1], duringStroke: entry[2],
      ...(phaseOverlaps.length ? { phaseOverlaps } : {}) };
  });
  return { sessionId: expectedSessionId, pageEpoch: epoch,
    gpuObserverAvailable: raw.gpuObserverAvailable === true, gpu, longTasks };
}

/** 필수 측정 실패를 빈 표본으로 바꾸면 정상 실행으로 오인하므로 호출자에게 전달한다. */
export async function gcHeap(
  cdp: HeapCdp | null,
  startedAt: number,
): Promise<HeapSample> {
  if (!cdp) throw new Error("소크 메모리 계측에는 Chromium CDP가 필요합니다.");
  await cdp.send("HeapProfiler.collectGarbage");
  const usage: unknown = await cdp.send("Runtime.getHeapUsage");
  const dom: unknown = await cdp.send("Memory.getDOMCounters");
  if (!record(usage) || !record(dom)
    || !nonnegative(usage.usedSize) || !nonnegative(usage.totalSize)
    || !nonnegative(usage.embedderHeapUsedSize) || !nonnegative(usage.backingStorageSize)
    || !nonnegative(dom.documents) || !nonnegative(dom.nodes) || !nonnegative(dom.jsEventListeners)
    || usage.usedSize > usage.totalSize
    || ![dom.documents, dom.nodes, dom.jsEventListeners].every(Number.isSafeInteger)) {
    throw new Error("필수 소크 메모리·DOM 계측이 누락되거나 올바르지 않습니다.");
  }
  return {
    atMs: Date.now() - startedAt,
    usedBytes: usage.usedSize, totalBytes: usage.totalSize,
    embedderBytes: usage.embedderHeapUsedSize, backingStorageBytes: usage.backingStorageSize,
    documents: dom.documents, nodes: dom.nodes, jsEventListeners: dom.jsEventListeners,
  };
}
