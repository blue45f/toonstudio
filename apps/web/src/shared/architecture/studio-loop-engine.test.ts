import { describe, expect, it, vi } from "vitest";

import {
  STUDIO_FIXED_TIMESTEP_MS,
  STUDIO_LOOP_LANE_ORDER,
  createFrameTimingRingBuffer,
  createStudioLoopEngine,
} from "./studio-loop-engine";

describe("studio-loop-engine", () => {
  it("runs physics -> ecs -> render -> hud-sync priority lanes deterministically", () => {
    const engine = createStudioLoopEngine({ fixedStepMs: 16.666 });
    const trace: string[] = [];

    engine.registerSystem({ id: "hud", lane: "hud-sync", step: () => trace.push("hud-sync") });
    engine.registerSystem({ id: "render", lane: "render", step: () => trace.push("render") });
    engine.registerSystem({ id: "ecs-late", lane: "ecs", priority: 10, step: () => trace.push("ecs:10") });
    engine.registerSystem({ id: "ecs-early", lane: "ecs", priority: -5, step: () => trace.push("ecs:-5") });
    engine.registerSystem({ id: "physics", lane: "physics", step: () => trace.push("physics") });

    expect(STUDIO_LOOP_LANE_ORDER).toEqual(["physics", "ecs", "render", "hud-sync"]);

    engine.step(0);
    const result = engine.step(17);

    expect(result.executed).toBe(true);
    expect(result.subStepsExecuted).toBe(1);
    expect(trace).toEqual(["physics", "ecs:-5", "ecs:10", "render", "hud-sync"]);
  });

  it("clamps catch-up delta to avoid spiral of death and emits hud-sync once per frame", () => {
    const engine = createStudioLoopEngine({
      fixedStepMs: STUDIO_FIXED_TIMESTEP_MS,
      maxCatchupDeltaMs: 50,
      maxSubSteps: 3,
    });
    let simSteps = 0;
    let hudSyncCalls = 0;

    engine.registerSystem({ id: "sim", lane: "ecs", step: () => { simSteps += 1; } });
    engine.registerSystem({ id: "hud", lane: "hud-sync", step: () => { hudSyncCalls += 1; } });

    engine.step(100);
    // 500ms jump should clamp to 50ms -> 3 substeps (50 / 16.666 = 3), HUD synced once
    const tick = engine.step(600);

    expect(tick.clampedDeltaMs).toBe(50);
    expect(tick.dropped).toBe(true);
    expect(simSteps).toBe(3);
    expect(hudSyncCalls).toBe(1);
  });

  it("computes p50, p95, long-task rate, and drop rate in ring buffer", () => {
    const ring = createFrameTimingRingBuffer(20, 50);
    for (let i = 0; i < 18; i += 1) ring.record(16, false, 1);
    ring.record(40, true, 2);
    ring.record(72, true, 3);

    const snap = ring.snapshot("normal");
    expect(snap.sampleCount).toBe(20);
    expect(snap.totalFrames).toBe(20);
    expect(snap.droppedFrames).toBe(2);
    expect(snap.dropRate).toBeCloseTo(0.1, 5);
    expect(snap.longTaskCount).toBe(1);
    expect(snap.longTaskRate).toBeCloseTo(0.05, 5);
    expect(snap.p50FrameMs).toBe(16);
    expect(snap.p95FrameMs).toBe(40);
    expect(snap.maxFrameMs).toBe(72);
  });

  it("throttles cadence in reduced-motion and background-tab modes", () => {
    const engine = createStudioLoopEngine({
      reducedMotion: true,
      reducedMotionIntervalMs: 40,
      backgroundIntervalMs: 500,
    });
    const renderSpy = vi.fn();
    const ecsSpy = vi.fn();
    engine.registerSystem({ id: "ecs", lane: "ecs", step: ecsSpy });
    engine.registerSystem({ id: "render", lane: "render", step: renderSpy });

    engine.step(0);
    // 16ms < 40ms reducedMotion interval -> throttled
    expect(engine.step(16).executed).toBe(false);
    // 45ms >= 40ms -> executes
    const reducedTick = engine.step(45);
    expect(reducedTick.executed).toBe(true);
    expect(reducedTick.cadence).toBe("reduced-motion");
    expect(renderSpy).toHaveBeenCalledTimes(1);

    // Background tab skips render lane and throttles to backgroundIntervalMs
    engine.setPageHidden(true);
    expect(engine.step(100).executed).toBe(false);
    const bgTick = engine.step(600);
    expect(bgTick.executed).toBe(true);
    expect(bgTick.cadence).toBe("background");
    expect(bgTick.renderExecuted).toBe(false);
    expect(renderSpy).toHaveBeenCalledTimes(1);
    expect(ecsSpy.mock.calls.length).toBeGreaterThan(1);
  });
});
