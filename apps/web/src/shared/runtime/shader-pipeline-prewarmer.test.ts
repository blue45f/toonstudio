import { describe, expect, it, vi } from "vitest";

import {
  BUILTIN_SHADER_PIPELINE_MANIFEST,
  ShaderPipelinePrewarmer,
  computeShaderPipelineCacheKey,
  type IdleDeadlineLike,
  type ShaderBackendCompilerAdapter,
  type ShaderIdleScheduler,
  type ShaderPipelineSpec,
} from "./shader-pipeline-prewarmer";

function createDeterministicScheduler() {
  let handleSeq = 1;
  const callbacks = new Map<number, (deadline: IdleDeadlineLike) => void>();
  const scheduler: ShaderIdleScheduler = {
    requestIdle(cb) {
      const id = handleSeq++;
      callbacks.set(id, cb);
      return id;
    },
    cancelIdle(handle) {
      callbacks.delete(handle);
    },
  };
  return {
    scheduler,
    pendingHandles: () => callbacks.size,
    flushNext(timeRemainingMs = 8) {
      const first = callbacks.entries().next();
      if (first.done) return false;
      const [id, cb] = first.value;
      callbacks.delete(id);
      cb({
        didTimeout: false,
        timeRemaining: () => timeRemainingMs,
      });
      return true;
    },
  };
}

describe("ShaderPipelinePrewarmer", () => {
  it("covers toon-3d, outline-pass, matcap, fsr-upscale, and pigment-2d in the built-in manifest", () => {
    const categories = new Set(BUILTIN_SHADER_PIPELINE_MANIFEST.map((item) => item.category));
    expect(categories).toEqual(
      new Set(["toon-3d", "outline-pass", "matcap", "fsr-upscale", "pigment-2d"]),
    );
  });

  it("compiles pipelines in priority order during idle slices and prevents duplicate compilation", async () => {
    let fakeNow = 0;
    const compiledIds: string[] = [];
    const { scheduler, flushNext } = createDeterministicScheduler();
    const compiler: ShaderBackendCompilerAdapter = {
      backend: "webgpu",
      compile(spec) {
        compiledIds.push(spec.id);
        fakeNow += 3;
        return { backend: "webgpu", durationMs: 3 };
      },
    };

    const prewarmer = new ShaderPipelinePrewarmer({
      compiler,
      scheduler,
      sliceBudgetMs: 7,
      nowMs: () => fakeNow,
    });

    const firstEnqueue = prewarmer.enqueue(BUILTIN_SHADER_PIPELINE_MANIFEST);
    expect(firstEnqueue.queued).toBe(5);

    // Duplicate enqueue while queued must be deduplicated
    const dupEnqueue = prewarmer.enqueue(BUILTIN_SHADER_PIPELINE_MANIFEST);
    expect(dupEnqueue.queued).toBe(0);
    expect(dupEnqueue.deduplicated).toBe(5);

    // Run idle slices until queue drains
    let guard = 0;
    while (guard < 30 && prewarmer.getSnapshot().readyCount < 5) {
      flushNext(7);
      await new Promise((resolve) => setTimeout(resolve, 0));
      guard += 1;
    }

    const snap = prewarmer.getSnapshot();
    expect(snap.readyCount).toBe(5);
    expect(snap.hitchesOver50ms).toBe(0);
    // Critical priorities compile before normal priority
    expect(compiledIds.slice(0, 2)).toEqual([
      "toon-cel-ramp",
      "outline-inverted-hull-sobel",
    ]);
    expect(compiledIds.at(-1)).toBe("pigment-km-2d-filter");

    // Subsequent enqueue reports cache hits and compiles zero times
    const afterEnqueue = prewarmer.enqueue(BUILTIN_SHADER_PIPELINE_MANIFEST);
    expect(afterEnqueue.cacheHits).toBe(5);
    expect(compiledIds).toHaveLength(5);
  });

  it("shares in-flight compilation promises when ensureReady is called concurrently", async () => {
    const compileSpy = vi.fn(async (_spec: ShaderPipelineSpec) => {
      await Promise.resolve();
      return { backend: "webgl2" as const, durationMs: 4 };
    });

    const prewarmer = new ShaderPipelinePrewarmer({
      compiler: { backend: "webgl2", compile: compileSpy },
    });

    const spec = BUILTIN_SHADER_PIPELINE_MANIFEST[0]!;
    const [r1, r2, r3] = await Promise.all([
      prewarmer.ensureReady(spec),
      prewarmer.ensureReady(spec),
      prewarmer.ensureReady(spec),
    ]);

    expect(compileSpy).toHaveBeenCalledTimes(1);
    expect(r1.status).toBe("ready");
    expect(r2.cacheKey).toBe(r1.cacheKey);
    expect(r3.cacheKey).toBe(computeShaderPipelineCacheKey(spec, "webgl2"));
    expect(prewarmer.getSnapshot().deduplicatedCount).toBe(2);
  });

  it("flags hitches exceeding 50ms and notifies onHitchDetected", async () => {
    const hitchHook = vi.fn();
    const prewarmer = new ShaderPipelinePrewarmer({
      compiler: {
        backend: "webgl2",
        compile: () => ({ backend: "webgl2", durationMs: 64 }),
      },
      onHitchDetected: hitchHook,
    });

    const record = await prewarmer.ensureReady(BUILTIN_SHADER_PIPELINE_MANIFEST[3]!);
    expect(record.hitchDetected).toBe(true);
    expect(hitchHook).toHaveBeenCalledTimes(1);
    expect(prewarmer.getSnapshot().hitchesOver50ms).toBe(1);
    expect(prewarmer.getSnapshot().maxCompileMs).toBe(64);
  });

  it("supports pause, resume, and cancelAll cleanly", async () => {
    const { scheduler, pendingHandles } = createDeterministicScheduler();
    const prewarmer = new ShaderPipelinePrewarmer({
      compiler: { backend: "webgpu", compile: () => ({ backend: "webgpu", durationMs: 2 }) },
      scheduler,
    });

    prewarmer.scheduleIdlePrewarm();
    expect(pendingHandles()).toBe(1);
    prewarmer.pause();
    expect(pendingHandles()).toBe(0);
    prewarmer.resume();
    expect(pendingHandles()).toBe(1);

    prewarmer.cancelAll();
    const snap = prewarmer.getSnapshot();
    expect(snap.queuedCount).toBe(0);
    expect(snap.skippedCount).toBe(5);
    prewarmer.dispose();
  });
});

describe("드로잉 프레임의 유휴 시간 예산", () => {
  it("예산 0인 첫 콜백에서는 컴파일을 양보하고 즉시 요청과 drain을 합친다", async () => {
    const { scheduler, flushNext } = createDeterministicScheduler();
    const compile = vi.fn();
    const warmer = new ShaderPipelinePrewarmer({ scheduler, compiler: { backend: "webgpu", compile } });
    const spec = BUILTIN_SHADER_PIPELINE_MANIFEST.at(-1);
    if (!spec) throw new Error("missing-spec");
    warmer.scheduleIdlePrewarm([spec]);
    flushNext(0);
    expect(compile).not.toHaveBeenCalled();
    const request = warmer.ensureReady(spec);
    const drain = warmer.drain();
    await request;
    expect((await drain).readyCount).toBe(1);
    expect(compile).toHaveBeenCalledOnce();
    warmer.dispose();
  });
});
