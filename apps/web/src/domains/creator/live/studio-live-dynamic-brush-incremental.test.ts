import { afterEach, describe, expect, it, vi } from "vitest";

import {
  normalizeStudioBrushDynamicsSettings,
  planNormalizedStudioDynamicBrushDabs,
  studioBrushDynamicsSettingsForBrushId,
  type NormalizedStudioBrushDynamicsSettings,
  type StudioDynamicBrushDab,
} from "../brush/studio-brush-dynamics";
import { STUDIO_WEB_DRAWING_KIT_OWNED_BRUSH_IDS } from "../workspace/web-drawing-stroke-bridge";
import {
  CoverageIdleParkController,
  STUDIO_LIVE_COVERAGE_IDLE_PARK_MS,
  canUseIncrementalFixedStampCursor,
  commitFixedStampBatch,
  createKitSuffixScratch,
  planFixedStampBatch,
  prepareKitSuffixViews,
  reindexKitSuffixDabs,
  sliceNumericWindowView,
  type IncrementalFixedStampSource,
} from "./studio-live-dynamic-brush-incremental";
import { attachedRenderer, drawElement, recordingCanvas, SURFACE } from "./studio-live-dynamic-brush-overlay.fixture";

function sameStampIgnoringProgress(a: StudioDynamicBrushDab, b: StudioDynamicBrushDab | undefined): boolean {
  if (!b) return false;
  const keys = Object.keys({ ...a, ...b }) as (keyof StudioDynamicBrushDab)[];
  return keys.every((key) => {
    if (key === "progress" || key === "segmentStartFrame") return true;
    const left = a[key];
    const right = b[key];
    if (typeof left === "number" && typeof right === "number") return Math.abs(left - right) < 1e-6;
    return JSON.stringify(left) === JSON.stringify(right);
  });
}

function makeSource(count: number, withJitteredTail = false): IncrementalFixedStampSource {
  const points: number[] = [];
  const pressures: number[] = [];
  const tangentialPressures: number[] = [];
  const speeds: number[] = [];
  const tiltXs: number[] = [];
  const tiltYs: number[] = [];
  const twists: number[] = [];
  for (let i = 0; i < count; i += 1) {
    const jitter = withJitteredTail && i % 40 === 39 ? 5e-7 : 0;
    const prevX = i > 0 ? points[(i - 1) * 2]! : 20;
    const prevY = i > 0 ? points[(i - 1) * 2 + 1]! : 30;
    points.push(jitter ? prevX + jitter : 20 + i * 2.1, jitter ? prevY - jitter : 30 + Math.sin(i * 0.08) * 28);
    pressures.push(Math.min(1, Math.max(0.1, 0.3 + 0.65 * Math.abs(Math.sin(i * 0.05)))));
    tangentialPressures.push(Math.sin(i * 0.07) * 0.4);
    speeds.push(1 + (i % 12) * 0.8);
    tiltXs.push(Math.sin(i * 0.03) * 35);
    tiltYs.push(Math.cos(i * 0.04) * 25);
    twists.push((i * 11) % 360);
  }
  return { points, pressures, tangentialPressures, speeds, tiltXs, tiltYs, twists };
}

function sliceSource(source: IncrementalFixedStampSource, count: number): IncrementalFixedStampSource {
  return {
    points: source.points.slice(0, count * 2),
    pressures: source.pressures.slice(0, count),
    tangentialPressures: source.tangentialPressures.slice(0, count),
    speeds: source.speeds.slice(0, count),
    tiltXs: source.tiltXs.slice(0, count),
    tiltYs: source.tiltYs.slice(0, count),
    twists: source.twists.slice(0, count),
  };
}

function nonCausalSettings(overrides?: Record<string, unknown>): NormalizedStudioBrushDynamicsSettings {
  return normalizeStudioBrushDynamicsSettings({
    depositPipeline: "legacy-whole-path",
    taper: { enabled: false },
    spacingRatio: 0.35,
    width: { base: 14, min: 1, max: 120, pressure: 0.7, jitter: 0.25 },
    opacity: { base: 0.85, min: 0.1, max: 1, pressure: 0.3, jitter: 0.1 },
    angle: { base: 12, jitter: 0.4, followDirection: true },
    roundness: { base: 0.72, jitter: 0.15 },
    scatter: { base: 1.8, min: 0, max: 32 },
    seed: 1337,
    ...(overrides ?? {}),
  });
}

function makeKitDab(index: number, distanceFromStrokeStart: number): StudioDynamicBrushDab {
  return {
    index, progress: 0.5, sourceX: index * 2, sourceY: index * 3, x: index * 2, y: index * 3,
    size: 8, opacity: 0.7, flow: 1, spacing: 2, scatter: 0, angle: 0, roundness: 1,
    distanceFromStrokeStart,
  };
}

describe("studio-live-dynamic-brush-incremental", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("uses zero-copy subarray views for Float64Array and reuses scratch buffers for plain arrays", () => {
    const rawPts = new Float64Array([1, 2, 3, 4, 5, 6, 7, 8]);
    const rawPress = new Float64Array([0.2, 0.4, 0.6, 0.8]);
    const scratch = createKitSuffixScratch();
    const initialBuffer = scratch.points.buffer;

    const typedViews = prepareKitSuffixViews(rawPts, rawPress, 2, 4, scratch);
    const ptView = typedViews.points as unknown as Float64Array;
    const pressView = typedViews.pressures as unknown as Float64Array;
    expect(ptView).toBeInstanceOf(Float64Array);
    expect(ptView.buffer).toBe(rawPts.buffer);
    expect(ptView.byteOffset).toBe(4 * Float64Array.BYTES_PER_ELEMENT);
    expect(Array.from(ptView)).toEqual([5, 6, 7, 8]);
    expect(pressView.buffer).toBe(rawPress.buffer);
    expect(Array.from(pressView)).toEqual([0.6, 0.8]);

    const firstPlain = sliceNumericWindowView([10, 20, 30, 40, 50, 60], 2, 6, scratch.points);
    const secondPlain = sliceNumericWindowView([70, 80, 90, 100, 110, 120], 2, 6, firstPlain.buffer);
    expect((firstPlain.view as unknown as Float64Array).buffer).toBe(initialBuffer);
    expect((secondPlain.view as unknown as Float64Array).buffer).toBe(initialBuffer);
    expect(Array.from(secondPlain.view as unknown as Float64Array)).toEqual([90, 100, 110, 120]);

    const bigPlain = Array.from({ length: 200 }, (_, i) => i);
    const grown = sliceNumericWindowView(bigPlain, 10, 190, scratch.points);
    expect(grown.buffer.length).toBeGreaterThanOrEqual(180);
    expect(grown.view.length).toBe(180);
    expect(grown.view[0]).toBe(10);
    expect(grown.view[179]).toBe(189);
  });

  it("reindexes mutable kit dabs in place and copies frozen dabs safely", () => {
    const scratch = createKitSuffixScratch();
    const rawNoOffset = [makeKitDab(0, 0), makeKitDab(1, 5)];
    const sameRef = reindexKitSuffixDabs(rawNoOffset, 0, 10, 100, scratch);
    expect(sameRef).toBe(rawNoOffset);
    expect(sameRef.map((d) => [d.index, d.distanceFromStrokeStart])).toEqual([[10, 100], [11, 105]]);

    const rawWithOffset = [makeKitDab(0, 0), makeKitDab(1, 4), makeKitDab(2, 9)];
    const reindexed = reindexKitSuffixDabs(rawWithOffset, 1, 20, 200, scratch);
    expect(reindexed).toBe(scratch.reindexed);
    expect(reindexed.map((d) => [d.index, d.distanceFromStrokeStart])).toEqual([[20, 204], [21, 209]]);
    expect(rawWithOffset[0]!.index).toBe(0);

    const frozen = Object.freeze(makeKitDab(0, 3));
    const safeResult = reindexKitSuffixDabs([frozen, makeKitDab(1, 7)], 0, 50, 300, scratch);
    expect(frozen.index).toBe(0);
    expect(frozen.distanceFromStrokeStart).toBe(3);
    expect(safeResult[0]).not.toBe(frozen);
    expect(safeResult.map((d) => [d.index, d.distanceFromStrokeStart])).toEqual([[50, 303], [51, 307]]);
  });

  it("matches full whole-path planning identically across a 600-sample incremental stroke", () => {
    const settings = nonCausalSettings();
    const full = makeSource(600, true);
    expect(canUseIncrementalFixedStampCursor(settings, full)).toBe(true);

    const painted: StudioDynamicBrushDab[] = [];
    let cursor = undefined;
    for (let count = 2; count <= 600; count += 1) {
      const prefix = sliceSource(full, count);
      const plan = planFixedStampBatch(cursor, settings, 14, 0.85, 1337, 32_768, prefix, painted.length, 3);
      if (plan.kind === "fallback") {
        const planned = planNormalizedStudioDynamicBrushDabs(
          { ...prefix, baseWidth: 14, baseOpacity: 0.85, seed: 1337, maxDabs: 32_768 },
          settings,
        );
        const fresh = planned.filter((dab) => dab.progress < 1).slice(painted.length, painted.length + 3);
        painted.push(...fresh);
        continue;
      }
      cursor = plan.cursor;
      // Verify uncommitted batches do not advance the cursor when appendDabs rejects/noops.
      if (count === 120 && plan.dabs.length > 0) {
        const snapshotLen = plan.cursor.emittedDabs;
        const retry = planFixedStampBatch(cursor, settings, 14, 0.85, 1337, 32_768, prefix, painted.length, 3);
        expect(plan.cursor.emittedDabs).toBe(snapshotLen);
        expect(retry.kind === "incremental" && retry.dabs.length).toBe(plan.dabs.length);
      }
      if (plan.dabs.length > 0) {
        painted.push(...plan.dabs);
        commitFixedStampBatch(plan.cursor, plan.pending);
      }
    }

    const expected = planNormalizedStudioDynamicBrushDabs(
      { ...full, baseWidth: 14, baseOpacity: 0.85, seed: 1337, maxDabs: 32_768 },
      settings,
    );
    expect(painted.length).toBeGreaterThan(250);
    expect(painted.length).toBeLessThanOrEqual(expected.length);
    for (let i = 0; i < painted.length; i += 1) {
      expect(sameStampIgnoringProgress(painted[i]!, expected[i]), `stamp ${i} mismatch`).toBe(true);
    }
  });

  it("previews the last segment as an uncommitted tail matching whole-path planning without duplicating on advance or release", () => {
    const fixedSpacingSettings = normalizeStudioBrushDynamicsSettings({
      depositPipeline: "legacy-whole-path",
      taper: { enabled: false },
      spacing: { base: 4, min: 4, max: 4 },
      spacingRatio: null,
      width: { base: 8, min: 8, max: 8, pressure: 0, jitter: 0 },
      opacity: { base: 1, min: 1, max: 1, pressure: 0, jitter: 0 },
      angle: { base: 0, jitter: 0, followDirection: false },
      roundness: { base: 1, jitter: 0 },
      scatter: { base: 0, min: 0, max: 0 },
      seed: 42,
    });
    const makeLine = (xs: readonly number[]): IncrementalFixedStampSource => ({
      points: xs.flatMap((x) => [x, 0]),
      pressures: xs.map(() => 1),
      tangentialPressures: xs.map(() => 0),
      speeds: xs.map(() => 0),
      tiltXs: xs.map(() => 0),
      tiltYs: xs.map(() => 0),
      twists: xs.map(() => 0),
    });

    const expectXsClose = (actual: readonly number[], expected: readonly number[]): void => {
      expect(actual.length).toBe(expected.length);
      for (let i = 0; i < expected.length; i += 1) {
        expect(actual[i]).toBeCloseTo(expected[i]!, 6);
      }
    };

    const firstSource = makeLine([0, 100, 200]);
    const firstPlan = planFixedStampBatch(undefined, fixedSpacingSettings, 8, 1, 42, 8_192, firstSource, 0, 100);
    expect(firstPlan.kind).toBe("incremental");
    if (firstPlan.kind !== "incremental") return;
    const expectedFirst = planNormalizedStudioDynamicBrushDabs(
      { ...firstSource, baseWidth: 8, baseOpacity: 1, seed: 42, maxDabs: 8_192 },
      fixedSpacingSettings,
    ).filter((dab) => dab.progress < 1);
    expectXsClose(firstPlan.dabs.map((d) => d.x), Array.from({ length: 25 }, (_, i) => i * 4));
    expectXsClose(firstPlan.tailDabs.map((d) => d.x), Array.from({ length: 25 }, (_, i) => 100 + i * 4));
    const combinedFirst = [...firstPlan.dabs, ...firstPlan.tailDabs];
    expect(combinedFirst.length).toBe(expectedFirst.length);
    for (let i = 0; i < combinedFirst.length; i += 1) {
      expect(sameStampIgnoringProgress(combinedFirst[i]!, expectedFirst[i])).toBe(true);
    }

    // Committing only pending keeps the cursor locked at x=96 so advancing reveals [100..196] once.
    commitFixedStampBatch(firstPlan.cursor, firstPlan.pending);
    const secondSource = makeLine([0, 100, 200, 300]);
    const secondPlan = planFixedStampBatch(firstPlan.cursor, fixedSpacingSettings, 8, 1, 42, 8_192, secondSource, firstPlan.dabs.length, 100);
    expect(secondPlan.kind).toBe("incremental");
    if (secondPlan.kind !== "incremental") return;
    expectXsClose(secondPlan.dabs.map((d) => d.x), Array.from({ length: 25 }, (_, i) => 100 + i * 4));
    expectXsClose(secondPlan.tailDabs.map((d) => d.x), Array.from({ length: 25 }, (_, i) => 200 + i * 4));

    // Tight room leaves no room for a tail beyond the cap.
    const cappedPlan = planFixedStampBatch(undefined, fixedSpacingSettings, 8, 1, 42, 8_192, firstSource, 0, 5);
    expect(cappedPlan.kind).toBe("incremental");
    if (cappedPlan.kind !== "incremental") return;
    expect(cappedPlan.dabs.length).toBe(5);
    expect(cappedPlan.tailDabs).toEqual([]);

    // End-to-end overlay preview inside SURFACE (0..240) shows last segment without duplicating or clipping.
    const lineElement = (xs: readonly number[]) => drawElement("tail-preview-line", xs.flatMap((x) => [x, 40]), {
      brush: "airbrush",
      brushDynamics: fixedSpacingSettings,
      strokeWidth: 8,
      opacity: 1,
      pressures: xs.map(() => 1),
      tangentialPressures: xs.map(() => 0),
      speeds: xs.map(() => 0),
      tiltXs: xs.map(() => 0),
      tiltYs: xs.map(() => 0),
      twists: xs.map(() => 0),
    });
    const { activeCanvas, presentationCanvas, renderer, settledCanvas } = attachedRenderer();
    expect(renderer.begin(lineElement([0])).status).toBe("started");
    expect(renderer.appendFrom(lineElement([0, 80, 160])).status).toBe("appended");
    expectXsClose(activeCanvas.recordedMarks.map((m) => m.x), Array.from({ length: 20 }, (_, i) => i * 4));
    expectXsClose(
      presentationCanvas.recordedComposites.at(-1)?.marks.map((m) => m.x) ?? [],
      Array.from({ length: 20 }, (_, i) => i * 4),
    );
    expectXsClose(presentationCanvas.recordedMarks.map((m) => m.x), Array.from({ length: 20 }, (_, i) => 80 + i * 4));

    // Jittered final sample extends totalLength to 160 + 5e-7: prefix stays locked at [0..76],
    // while the tail previews [80..160] (matching progress < 1) without duplicating any stamp.
    const jittered = lineElement([0, 80, 160, 160 + 5e-7]);
    expect(renderer.appendFrom(jittered).status).toBe("noop");
    expectXsClose(activeCanvas.recordedMarks.map((m) => m.x), Array.from({ length: 20 }, (_, i) => i * 4));
    expectXsClose(presentationCanvas.recordedMarks.map((m) => m.x), Array.from({ length: 21 }, (_, i) => 80 + i * 4));

    // Advancing locks [80..160] (160 < 160 + 5e-7) into activeCanvas and moves the tail to [164..216].
    expect(renderer.appendFrom(lineElement([0, 80, 160, 160 + 5e-7, 220])).status).toBe("appended");
    expectXsClose(activeCanvas.recordedMarks.map((m) => m.x), Array.from({ length: 41 }, (_, i) => i * 4));
    expectXsClose(presentationCanvas.recordedMarks.map((m) => m.x), Array.from({ length: 14 }, (_, i) => 164 + i * 4));

    // Pointer-up seals every stamp [0..220] exactly once on settledCanvas.
    expect(renderer.end(lineElement([0, 80, 160, 160 + 5e-7, 220])).status).toBe("settled");
    expect(settledCanvas.recordedComposites).toHaveLength(1);
    expectXsClose(settledCanvas.recordedComposites[0]!.marks.map((m) => m.x), Array.from({ length: 56 }, (_, i) => i * 4));
  });

  it("composites translucent preview tails through a cropped scratch canvas and releases it on stroke end", () => {
    const scratch = recordingCanvas();
    vi.stubGlobal("document", {
      visibilityState: "visible",
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      createElement: () => scratch,
    });
    const fixedSpacingSettings = normalizeStudioBrushDynamicsSettings({
      depositPipeline: "legacy-whole-path",
      taper: { enabled: false },
      spacing: { base: 8, min: 8, max: 8 },
      spacingRatio: null,
      width: { base: 10, min: 10, max: 10, pressure: 0, jitter: 0 },
      opacity: { base: 1, min: 1, max: 1, pressure: 0, jitter: 0 },
      angle: { base: 0, jitter: 0, followDirection: false },
      roundness: { base: 1, jitter: 0 },
      scatter: { base: 0, min: 0, max: 0 },
      seed: 9,
    });
    const el = (xs: readonly number[]) => drawElement("translucent-tail", xs.flatMap((x) => [x, 40]), {
      brush: "airbrush",
      brushDynamics: fixedSpacingSettings,
      strokeWidth: 10,
      opacity: 0.5,
      pressures: xs.map(() => 1),
      tangentialPressures: xs.map(() => 0),
      speeds: xs.map(() => 0),
      tiltXs: xs.map(() => 0),
      tiltYs: xs.map(() => 0),
      twists: xs.map(() => 0),
    });
    const { presentationCanvas, renderer, settledCanvas } = attachedRenderer();
    expect(renderer.begin(el([0])).status).toBe("started");
    expect(renderer.appendFrom(el([0, 40, 80])).status).toBe("appended");
    expect(scratch.recordedMarks.map((m) => m.x)).toEqual([40, 48, 56, 64, 72]);
    expect(scratch.width).toBeLessThan(SURFACE.width);
    expect(presentationCanvas.recordedComposites.at(-1)?.opacity).toBe(0.5);
    expect(renderer.end(el([0, 40, 80])).status).toBe("settled");
    expect([scratch.width, scratch.height]).toEqual([1, 1]);
    expect(settledCanvas.recordedComposites[0]!.marks.map((m) => m.x))
      .toEqual(Array.from({ length: 11 }, (_, i) => i * 8));
  });

  it("handles multi-stamp scatter pagination identically across small rooms", () => {
    const settings = nonCausalSettings({ stampsPerPosition: 3, stampsPerPositionJitter: 0.4 });
    const full = makeSource(180);
    const painted: StudioDynamicBrushDab[] = [];
    let cursor = undefined;
    for (let count = 3; count <= 180; count += 5) {
      const prefix = sliceSource(full, count);
      for (;;) {
        const plan = planFixedStampBatch(cursor, settings, 14, 0.85, 1337, 32_768, prefix, painted.length, 2);
        expect(plan.kind).toBe("incremental");
        if (plan.kind !== "incremental") break;
        cursor = plan.cursor;
        if (plan.dabs.length === 0) break;
        painted.push(...plan.dabs);
        commitFixedStampBatch(plan.cursor, plan.pending);
      }
    }
    const expected = planNormalizedStudioDynamicBrushDabs(
      { ...full, baseWidth: 14, baseOpacity: 0.85, seed: 1337, maxDabs: 32_768 },
      settings,
    );
    expect(painted.length).toBeGreaterThan(100);
    for (let i = 0; i < painted.length; i += 1) {
      expect(sameStampIgnoringProgress(painted[i]!, expected[i]), `scatter stamp ${i} mismatch`).toBe(true);
    }
  });

  it("disables the incremental cursor for non-local settings or mismatched channels", () => {
    const source = makeSource(10);
    expect(canUseIncrementalFixedStampCursor(nonCausalSettings({ motionFilter: 0.4 }), source)).toBe(false);
    expect(canUseIncrementalFixedStampCursor(nonCausalSettings({ pressureSmoothing: 0.5 }), source)).toBe(false);
    expect(canUseIncrementalFixedStampCursor(nonCausalSettings({ taper: { enabled: true } }), source)).toBe(false);
    expect(canUseIncrementalFixedStampCursor(nonCausalSettings(), { ...source, pressures: source.pressures.slice(1) })).toBe(false);
  });

  it("seals a 500-sample non-causal stroke and a kit-owned stroke cleanly in the live renderer", () => {
    const { renderer } = attachedRenderer();
    const full = makeSource(520);
    const dynamics = nonCausalSettings();
    const makeEl = (count: number) => drawElement("long-non-causal", full.points.slice(0, count * 2), {
      brush: "airbrush",
      brushDynamics: dynamics,
      strokeWidth: 14,
      opacity: 0.85,
      pressures: full.pressures.slice(0, count),
      tangentialPressures: full.tangentialPressures.slice(0, count),
      speeds: full.speeds.slice(0, count),
      tiltXs: full.tiltXs.slice(0, count),
      tiltYs: full.tiltYs.slice(0, count),
      twists: full.twists.slice(0, count),
    });

    expect(renderer.begin(makeEl(1)).status).toBe("started");
    for (let count = 2; count <= 520; count += 10) {
      expect(renderer.appendFrom(makeEl(count)).status).toMatch(/^(appended|noop)$/);
    }
    expect(renderer.end(makeEl(520)).status).toBe("settled");
    expect((globalThis as { __studioDynamicSealDebug?: { status?: string } }).__studioDynamicSealDebug?.status)
      .toBe("seal-direct:flattened");

    const kitId = STUDIO_WEB_DRAWING_KIT_OWNED_BRUSH_IDS[0]!;
    const kitDynamics = studioBrushDynamicsSettingsForBrushId(kitId)!;
    const kitEl = (count: number) => drawElement("kit-incremental", full.points.slice(0, count * 2), {
      brush: kitId,
      brushDynamics: kitDynamics,
      strokeWidth: 10,
      opacity: 1,
      pressures: full.pressures.slice(0, count),
    });
    expect(renderer.begin(kitEl(1)).status).toBe("started");
    expect(renderer.appendFrom(kitEl(12)).status).toBe("appended");
    expect(renderer.appendFrom(kitEl(24)).status).toBe("appended");
    expect(renderer.end(kitEl(24)).status).toBe("settled");
  });

  it("retains activeCanvas during active session and parks on idle timeout, hidden visibility, trim, or dispose", () => {
    vi.useFakeTimers();
    const listeners = new Map<string, Set<() => void>>();
    const doc = {
      visibilityState: "visible" as "visible" | "hidden",
      addEventListener: (name: string, fn: () => void) => {
        const set = listeners.get(name) ?? new Set<() => void>();
        set.add(fn);
        listeners.set(name, set);
      },
      removeEventListener: (name: string, fn: () => void) => { listeners.get(name)?.delete(fn); },
    };
    vi.stubGlobal("document", doc);

    const { activeCanvas, presentationCanvas, renderer, settledCanvas } = attachedRenderer();
    expect([activeCanvas.width, activeCanvas.height]).toEqual([1, 1]);

    const strokeA = drawElement("idle-a", [10, 10, 40, 20, 80, 30]);
    expect(renderer.begin(strokeA).status).toBe("started");
    expect(renderer.end(strokeA).status).toBe("settled");
    expect([activeCanvas.width, activeCanvas.height]).toEqual([SURFACE.width, SURFACE.height]);
    expect(renderer.releaseSettledPrefix(1)).toBe(1);
    expect([activeCanvas.width, activeCanvas.height]).toEqual([SURFACE.width, SURFACE.height]);

    // Starting a new stroke cancels the idle timer so backing stays allocated across the window.
    vi.advanceTimersByTime(STUDIO_LIVE_COVERAGE_IDLE_PARK_MS - 1_000);
    const strokeB = drawElement("idle-b", [12, 12, 50, 24]);
    expect(renderer.begin(strokeB).status).toBe("started");
    vi.advanceTimersByTime(STUDIO_LIVE_COVERAGE_IDLE_PARK_MS + 5_000);
    expect([activeCanvas.width, activeCanvas.height]).toEqual([SURFACE.width, SURFACE.height]);

    // Idle timeout parks only hidden coverage after stroke end.
    expect(renderer.end(strokeB).status).toBe("settled");
    expect([activeCanvas.width, activeCanvas.height]).toEqual([SURFACE.width, SURFACE.height]);
    vi.advanceTimersByTime(STUDIO_LIVE_COVERAGE_IDLE_PARK_MS);
    expect([activeCanvas.width, activeCanvas.height]).toEqual([1, 1]);
    expect([presentationCanvas.width, presentationCanvas.height]).toEqual([SURFACE.width, SURFACE.height]);
    expect([settledCanvas.width, settledCanvas.height]).toEqual([SURFACE.width, SURFACE.height]);
    expect(listeners.get("visibilitychange")?.size ?? 0).toBe(0);

    // visibilitychange === hidden parks immediately and cleans up listener.
    const strokeC = drawElement("idle-c", [14, 14, 52, 26]);
    expect(renderer.begin(strokeC).status).toBe("started");
    expect(renderer.end(strokeC).status).toBe("settled");
    expect([activeCanvas.width, activeCanvas.height]).toEqual([SURFACE.width, SURFACE.height]);
    doc.visibilityState = "hidden";
    for (const fn of [...(listeners.get("visibilitychange") ?? [])]) fn();
    expect([activeCanvas.width, activeCanvas.height]).toEqual([1, 1]);
    expect(listeners.get("visibilitychange")?.size ?? 0).toBe(0);

    // dispose cancels pending timer and releases all three canvases.
    doc.visibilityState = "visible";
    const strokeD = drawElement("idle-d", [16, 16, 60, 28]);
    expect(renderer.begin(strokeD).status).toBe("started");
    expect(renderer.end(strokeD).status).toBe("settled");
    renderer.dispose();
    expect([activeCanvas.width, activeCanvas.height, presentationCanvas.width, presentationCanvas.height, settledCanvas.width, settledCanvas.height])
      .toEqual([1, 1, 1, 1, 1, 1]);
    expect(listeners.get("visibilitychange")?.size ?? 0).toBe(0);
  });

  it("handles SSR environments without document safely in CoverageIdleParkController", () => {
    vi.useFakeTimers();
    vi.stubGlobal("document", undefined);
    const onPark = vi.fn();
    const controller = new CoverageIdleParkController(onPark, 15_000);
    controller.schedule();
    expect(controller.hasPendingTimer).toBe(true);
    controller.cancel();
    vi.advanceTimersByTime(20_000);
    expect(onPark).not.toHaveBeenCalled();
  });
});
