import { describe, expect, it, vi } from "vitest";

import {
  createWebGpuZeroAllocHotpathScratch,
  fingerprintWebGpuBrushPlanZeroAlloc,
  validatePackAndFingerprintWebGpuFrameZeroAlloc,
} from "../render/studio-webgpu-brush-zero-alloc-pack";
import {
  FX_OIL_DAB_CAP,
  FxGlitterParticlePlanner,
  FxOilDabPlanner,
  createStudioIncrementalFxLuminousRibbonBuilder,
  createStudioIncrementalFxPressurePathBuilder,
  fxBrushSeedFromKey,
  planGlitterBrushParticles,
  planGlitterBrushParticlesIncremental,
  planGlowBrushPasses,
  planOilBrushDabs,
  planStudioFxBrushPressurePath,
  planStudioFxLuminousRibbonPass,
  releaseGlitterBrushDraftPlanners,
  studioOilPaintBodyForBrush,
  studioOilTipProfileForBrush,
  type FxGlitterMode,
} from "../workspace/fx-brush";

import {
  IncrementalDeltaStrokeBuffer,
  computeRgbaRegionDiff,
} from "./baked-tile-cache/incremental-delta-stroke-buffer";
import { LayerStrokeBitmapBaker } from "./baked-tile-cache/layer-stroke-bitmap-baker";
import { RealMediaTipAtlasCache } from "./baked-tile-cache/real-media-tip-atlas";
import { STUDIO_MATERIAL_PRESSURE_MODEL_CANONICAL_V1 } from "./material-pressure-model";
import { STUDIO_BRUSH_RETAINED_DRAFT_SYMMETRY_VARIATIONS } from "./studio-brush-symmetry";
import {
  paintStudioOilCommitConsistent,
  resolveStudioOilMemoizedDabPaintMetrics,
  resolveStudioOilRetainedPrograms,
} from "./studio-oil-commit-cache";
import {
  StudioOilRibbonCarrierPlanner,
  paintStudioOilRibbonCarrier,
  paintStudioOilRibbonCarrierOverlay,
  planStudioOilRibbonCarrier,
  studioOilRibbonProgramsForBrush,
} from "./studio-oil-ribbon-carrier";
import {
  StudioFixedAnchorBristleLanePlanner,
  planFixedAnchorBristleLanesFast,
  type FixedAnchorBristleRunInput,
} from "./studio-oil-ribbon-fixed-anchor";
import {
  acquireStudioPaperGranulationTile,
  resolveStudioDocumentPaperSurface,
  resolveStudioPaperContactToothAlphaMultiplierAt,
} from "./studio-paper-granulation-runtime";
import { composeStudioPaperTipAlphaMap, type StudioPaperTipCompositionInput } from "./studio-paper-tip-composition";
import {
  clearStudioWetRibbonCanvasCache,
  paintStudioWetRibbonPlanFast,
  trimStudioWetRibbonCanvasCache,
} from "./studio-wet-ribbon-canvas-cache";

import type { StudioEngineWebGpuBrushFrame } from "../render/studio-engine-webgpu-brush-runtime";
import type { StudioBrushTipAlphaMap } from "./studio-brush-tip-stamp";
import type { StudioOilRibbonPaintContext } from "./studio-oil-ribbon-paint";

function buildSpiralStroke(count: number): { points: number[]; pressures: number[] } {
  const points: number[] = [];
  const pressures: number[] = [];
  let x = 60;
  let y = 220;
  let heading = 0;
  for (let i = 0; i < count; i += 1) {
    heading += 0.014 + Math.sin(i * 0.025) * 0.005;
    x += Math.cos(heading) * 3.1;
    y += Math.sin(heading) * 3.1;
    points.push(x, y);
    pressures.push(0.2 + 0.75 * Math.abs(Math.sin(i * 0.011)));
  }
  return { points, pressures };
}

function buildSparseRadialTip(size: number): StudioBrushTipAlphaMap {
  const alphas = new Float32Array(size * size);
  const half = size * 0.5;
  const activeRadius = size * 0.28;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const dx = x + 0.5 - half;
      const dy = y + 0.5 - half;
      const d = Math.hypot(dx, dy);
      if (d < activeRadius) {
        alphas[y * size + x] = Math.max(0, 1 - d / activeRadius);
      }
    }
  }
  return {
    size,
    alphas,
    shape: "round",
    softness: 0.45,
    custom: true,
    revision: "sparse-radial-tip-test",
  };
}

function composeDenseReferenceAlphas(input: StudioPaperTipCompositionInput): Float32Array {
  const size = input.tip.size;
  const source = input.tip.alphas;
  const out = new Float32Array(source.length);
  const cosine = Math.cos(input.angleRadians);
  const sine = Math.sin(input.angleRadians);
  const gainFloor = input.gainFloor ?? 0;
  const gain = input.tile.gain;
  const tileSize = input.tile.size;
  const scale = input.scale;
  const texelToLocalX = (2 / size) * input.radiusX;
  const texelToLocalY = (2 / size) * input.radiusY;
  const originLocalX = (0.5 / size) * 2 * input.radiusX - input.radiusX;
  const originLocalY = (0.5 / size) * 2 * input.radiusY - input.radiusY;
  const originDocumentX = input.centerX + originLocalX * cosine - originLocalY * sine;
  const originDocumentY = input.centerY + originLocalX * sine + originLocalY * cosine;

  if (input.medium) {
    const documentStepXx = texelToLocalX * cosine;
    const documentStepXy = texelToLocalX * sine;
    const documentStepYx = -texelToLocalY * sine;
    const documentStepYy = texelToLocalY * cosine;
    const pressure = input.pressure ?? 0.5;
    let rowX = originDocumentX;
    let rowY = originDocumentY;
    for (let y = 0; y < size; y += 1) {
      let px = rowX;
      let py = rowY;
      const row = y * size;
      for (let x = 0; x < size; x += 1) {
        const tipAlpha = source[row + x]!;
        if (tipAlpha > 0) {
          const multiplier = resolveStudioPaperContactToothAlphaMultiplierAt(
            input.tile,
            px,
            py,
            scale,
            input.medium,
            pressure,
          );
          const value = tipAlpha * Math.max(multiplier, gainFloor);
          out[row + x] = value >= 1 ? 1 : value;
        }
        px += documentStepXx;
        py += documentStepXy;
      }
      rowX += documentStepYx;
      rowY += documentStepYy;
    }
    return out;
  }

  const stepUx = (texelToLocalX * cosine) / scale;
  const stepUy = (-texelToLocalY * sine) / scale;
  const stepVx = (texelToLocalX * sine) / scale;
  const stepVy = (texelToLocalY * cosine) / scale;
  let rowU = originDocumentX / scale;
  let rowV = originDocumentY / scale;
  for (let y = 0; y < size; y += 1) {
    let u = rowU;
    let v = rowV;
    const row = y * size;
    for (let x = 0; x < size; x += 1) {
      const tipAlpha = source[row + x]!;
      if (tipAlpha > 0) {
        const fx = Math.floor(u);
        const fy = Math.floor(v);
        const tx = u - fx;
        const ty = v - fy;
        let xa = fx % tileSize;
        if (xa < 0) xa += tileSize;
        let ya = fy % tileSize;
        if (ya < 0) ya += tileSize;
        const xb = xa + 1 === tileSize ? 0 : xa + 1;
        const yb = ya + 1 === tileSize ? 0 : ya + 1;
        const rowA = ya * tileSize;
        const rowB = yb * tileSize;
        const n00 = gain[rowA + xa]!;
        const n10 = gain[rowA + xb]!;
        const n01 = gain[rowB + xa]!;
        const n11 = gain[rowB + xb]!;
        const top = n00 + (n10 - n00) * tx;
        const multiplier = 1 + top + (n01 + (n11 - n01) * tx - top) * ty;
        const value = tipAlpha * Math.max(multiplier, gainFloor);
        out[row + x] = value >= 1 ? 1 : value;
      }
      u += stepUx;
      v += stepVx;
    }
    rowU += stepUy;
    rowV += stepVy;
  }
  return out;
}

describe("brush hotpath & long-session advancement contracts", () => {
  it.each<FxGlitterMode>(["glitter", "star-dust", "sparkle-star"])(
    "keeps FxGlitterParticlePlanner bit-identical to batch across pre-cap, refit-v1 cap, duplicate points, undo, NaN, and symmetry overflow (%s)",
    (mode) => {
      const seed = fxBrushSeedFromKey(`glitter-parity-${mode}`);
      const planner = new FxGlitterParticlePlanner();
      const full = buildSpiralStroke(1600);

      // Empty and single-point edge cases
      for (const emptyPts of [[], [42], [42, 84]]) {
        const edgeInput = { points: emptyPts, pressures: [], baseWidth: 26, seed, mode, maxParticles: 512 };
        expect(planner.plan(edgeInput)).toEqual(planGlitterBrushParticles(edgeInput));
      }

      for (const n of [1, 2, 5, 18, 64, 120, 124, 260, 520, 524, 1200, 1204, 1600]) {
        const input = {
          points: full.points.slice(0, n * 2),
          pressures: full.pressures.slice(0, n),
          baseWidth: 26,
          seed,
          mode,
          maxParticles: 512,
        };
        const inc = planner.plan(input);
        const batch = planGlitterBrushParticles(input);
        expect(inc).toEqual(batch);
      }

      // Duplicate coordinate within POINT_EPS mutating tail pressure
      const dupPts = [...full.points.slice(0, 80), full.points[78]!, full.points[79]!];
      const dupPrs = [...full.pressures.slice(0, 40), 0.99];
      expect(
        planner.plan({ points: dupPts, pressures: dupPrs, baseWidth: 26, seed, mode, maxParticles: 512 }),
      ).toEqual(
        planGlitterBrushParticles({ points: dupPts, pressures: dupPrs, baseWidth: 26, seed, mode, maxParticles: 512 }),
      );

      // NaN / Infinity coordinate truncation parity + clean recovery on next valid stroke
      const nanInput = {
        points: [...full.points.slice(0, 40), Number.NaN, 100, 120, 140],
        pressures: [...full.pressures.slice(0, 20), 0.5, 0.7],
        baseWidth: 26,
        seed,
        mode,
        maxParticles: 512,
      };
      expect(planner.plan(nanInput)).toEqual(planGlitterBrushParticles(nanInput));

      // Prefix shrink (undo) + non-aligned pressures fallback
      const shrunk = {
        points: full.points.slice(0, 44),
        pressures: full.pressures.slice(0, 22),
        baseWidth: 26,
        seed,
        mode,
        maxParticles: 512,
      };
      expect(planner.plan(shrunk)).toEqual(planGlitterBrushParticles(shrunk));

      const nonAligned = {
        points: full.points.slice(0, 120),
        pressures: [0.3, 0.85],
        baseWidth: 26,
        seed,
        mode,
        maxParticles: 512,
      };
      expect(planner.plan(nonAligned)).toEqual(planGlitterBrushParticles(nonAligned));

      // Draft retention wrapper parity, symmetry variation overflow fallback, and release
      const draftOut = planGlitterBrushParticlesIncremental("draft-glitter-1", 0, shrunk);
      expect(draftOut).toEqual(planGlitterBrushParticles(shrunk));
      const overflowVarOut = planGlitterBrushParticlesIncremental(
        "draft-glitter-1",
        STUDIO_BRUSH_RETAINED_DRAFT_SYMMETRY_VARIATIONS + 2,
        shrunk,
      );
      expect(overflowVarOut).toEqual(planGlitterBrushParticles(shrunk));
      releaseGlitterBrushDraftPlanners("draft-glitter-1");
    },
  );

  it("reuses untouched fixed-anchor oil bristle lane instances, freezes all lanes, and invalidates on dryLiftoff/hysteresis mutation", () => {
    const brushId = "oil--flat-ribbon";
    const seed = fxBrushSeedFromKey("oil-fixed-anchor-lane-reuse");
    const options = resolveStudioOilRetainedPrograms(studioOilRibbonProgramsForBrush(brushId, seed));
    const dabPlanner = new FxOilDabPlanner();
    const carrierPlanner = new StudioOilRibbonCarrierPlanner();
    const stroke = buildSpiralStroke(1200);

    const planAt = (n: number) => {
      const dabs = dabPlanner.plan({
        points: stroke.points.slice(0, n * 2),
        pressures: stroke.pressures.slice(0, n),
        baseWidth: 26,
        seed,
        maxDabs: FX_OIL_DAB_CAP,
        paintBody: studioOilPaintBodyForBrush(brushId),
        tipProfile: studioOilTipProfileForBrush(brushId),
      });
      return { dabs, plan: carrierPlanner.plan(dabs, options) };
    };

    const step1 = planAt(900);
    expect(step1.plan.sourceStationCount).toBeGreaterThan(100);
    const step2 = planAt(904);
    const step3 = planAt(905);
    const batch2 = planStudioOilRibbonCarrier(step2.dabs, options);
    const batch3 = planStudioOilRibbonCarrier(step3.dabs, options);
    expect(step2.plan).toEqual(batch2);
    expect(step3.plan).toEqual(batch3);
    expect(Object.isFrozen(step3.plan.bristleLanes)).toBe(true);
    for (const lane of step3.plan.bristleLanes) {
      expect(Object.isFrozen(lane)).toBe(true);
      expect(Object.isFrozen(lane.runs)).toBe(true);
    }

    // Once step2 settles the prefix, step3 must reuse untouched clean settled bucket lane references
    let reusedLaneRefs = 0;
    for (const lane3 of step3.plan.bristleLanes) {
      if (step2.plan.bristleLanes.includes(lane3)) reusedLaneRefs += 1;
    }
    expect(reusedLaneRefs).toBeGreaterThan(0);

    // Direct StudioFixedAnchorBristleLanePlanner config mutation invalidation check
    const lanePlanner = new StudioFixedAnchorBristleLanePlanner<FixedAnchorBristleRunInput>();
    const sampleRuns: readonly (readonly FixedAnchorBristleRunInput[])[] = [
      [
        { points: [0, 0, 10, 0], load: 0.14, width: 5, bristleIndex: 0, runIndex: 0 },
        { points: [10, 0, 20, 0], load: 0.24, width: 5, bristleIndex: 0, runIndex: 1 },
        { points: [20, 0, 30, 0], load: 0.36, width: 9, bristleIndex: 0, runIndex: 2 },
      ],
    ];
    const quantize = (v: number) => Math.round(v * 1000) / 1000;
    const cfgA = {
      loadBands: 4,
      dryLiftoff: 0.1,
      hysteresis: 0.12,
      quantize,
      quantizedPathOf: (r: FixedAnchorBristleRunInput) => Object.freeze({ points: Object.freeze([...r.points]) }),
      bandDepositOpacity: (b: number) => (b + 1) * 0.25,
    };
    const cfgB = { ...cfgA, dryLiftoff: 0.32, hysteresis: 0.28 };
    expect(lanePlanner.plan(sampleRuns, [2], cfgA)).toEqual(planFixedAnchorBristleLanesFast(sampleRuns, cfgA));
    expect(lanePlanner.plan(sampleRuns, [2], cfgB)).toEqual(planFixedAnchorBristleLanesFast(sampleRuns, cfgB));
  });

  it("memoizes committed oil dab paint metrics and hits BODY_PATHS & LANE_PATHS 100% across fresh Konva _context wrappers", () => {
    const brushId = "oil--impasto-ribbon";
    const seed = fxBrushSeedFromKey("oil-commit-memo");
    const stroke = buildSpiralStroke(160);
    const dabs = planOilBrushDabs({
      points: stroke.points,
      pressures: stroke.pressures,
      baseWidth: 24,
      seed,
      maxDabs: FX_OIL_DAB_CAP,
      paintBody: studioOilPaintBodyForBrush(brushId),
      tipProfile: studioOilTipProfileForBrush(brushId),
    });
    const options = resolveStudioOilRetainedPrograms(studioOilRibbonProgramsForBrush(brushId, seed));
    const carrier = planStudioOilRibbonCarrier(dabs, options);

    const m1 = resolveStudioOilMemoizedDabPaintMetrics(carrier, dabs);
    const m2 = resolveStudioOilMemoizedDabPaintMetrics(carrier, dabs);
    expect(m1).toBe(m2);
    expect(m1.points).toBe(m2.points);
    expect(Object.isFrozen(m1.points)).toBe(true);

    // Install counting Path2D + CanvasRenderingContext2D shims and verify two distinct Konva `{ _context: sharedNative }` wrappers hit 100% on frame 2
    const globals = globalThis as Record<string, unknown>;
    const prevPath2D = globals.Path2D;
    const prevCanvas2D = globals.CanvasRenderingContext2D;
    let constructedPath2DCount = 0;
    class CountingPath2D {
      constructor() {
        constructedPath2DCount += 1;
      }
      moveTo(): void {}
      lineTo(): void {}
      closePath(): void {}
    }
    class MockCanvasRenderingContext2D {
      fillStyle = "#000";
      strokeStyle = "#000";
      globalAlpha = 1;
      globalCompositeOperation: GlobalCompositeOperation = "source-over";
      lineCap: CanvasLineCap = "round";
      lineJoin: CanvasLineJoin = "round";
      lineWidth = 1;
      fill = vi.fn((pathOrRule?: unknown) => {
        if (pathOrRule !== undefined && !(pathOrRule instanceof CountingPath2D)) {
          throw new TypeError("expected CountingPath2D");
        }
      });
      stroke = vi.fn((path?: unknown) => {
        if (path !== undefined && !(path instanceof CountingPath2D)) {
          throw new TypeError("expected CountingPath2D");
        }
      });
    }
    globals.Path2D = CountingPath2D;
    globals.CanvasRenderingContext2D = MockCanvasRenderingContext2D;
    try {
      const sharedNativeCtx = new MockCanvasRenderingContext2D();
      const makeKonvaWrapper = (): StudioOilRibbonPaintContext => ({
        _context: sharedNativeCtx as unknown as StudioOilRibbonPaintContext["_context"],
        save: vi.fn(),
        restore: vi.fn(),
        beginPath: vi.fn(),
        fill: (arg?: unknown) => sharedNativeCtx.fill(arg),
        stroke: (arg?: unknown) => sharedNativeCtx.stroke(arg),
        moveTo: vi.fn(),
        lineTo: vi.fn(),
        closePath: vi.fn(),
        fillStyle: "#000",
        strokeStyle: "#000",
        globalAlpha: 1,
        globalCompositeOperation: "source-over",
        lineCap: "round",
        lineJoin: "round",
        lineWidth: 1,
      });

      const wrapperFrame1 = makeKonvaWrapper();
      const wrapperFrame2 = makeKonvaWrapper();
      expect(wrapperFrame1).not.toBe(wrapperFrame2);

      paintStudioOilRibbonCarrier(wrapperFrame1, {
        carrier,
        stroke: "#2b59c3",
        opacity: 0.9,
        points: m1.points,
        radiusPx: m1.radiusPx,
        skipDestinationReadback: true,
      });
      const firstFrameConstructed = constructedPath2DCount;
      expect(firstFrameConstructed).toBe(
        1 + carrier.bristleLanes.length + (carrier.impastoReliefLanes?.length ?? 0),
      );

      paintStudioOilRibbonCarrier(wrapperFrame2, {
        carrier,
        stroke: "#2b59c3",
        opacity: 0.9,
        points: m1.points,
        radiusPx: m1.radiusPx,
        skipDestinationReadback: true,
      });
      expect(constructedPath2DCount).toBe(firstFrameConstructed);
    } finally {
      if (prevPath2D === undefined) {
        delete globals.Path2D;
      } else {
        globals.Path2D = prevPath2D;
      }
      if (prevCanvas2D === undefined) {
        delete globals.CanvasRenderingContext2D;
      } else {
        globals.CanvasRenderingContext2D = prevCanvas2D;
      }
    }

    // Mock context without Path2D support still falls back cleanly
    const strokeCalls: number[] = [];
    const mockCtx: StudioOilRibbonPaintContext = {
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      fill: vi.fn(),
      stroke: () => {
        strokeCalls.push(1);
      },
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      closePath: vi.fn(),
      fillStyle: "#000",
      strokeStyle: "#000",
      globalAlpha: 1,
      globalCompositeOperation: "source-over",
      lineCap: "round",
      lineJoin: "round",
      lineWidth: 1,
    };
    const receipt = paintStudioOilCommitConsistent(
      mockCtx,
      {
        carrier,
        stroke: "#2b59c3",
        opacity: 0.9,
        points: m1.points,
        radiusPx: m1.radiusPx,
        paddingRadiusPx: m1.paddingRadiusPx,
        skipDestinationReadback: true,
      },
      m1.paddingRadiusPx,
    );
    expect(receipt.wetIntoWetApplied).toBe(true);
    expect(strokeCalls.length).toBe(
      carrier.bristleLanes.length + (carrier.impastoReliefLanes?.length ?? 0),
    );

    const overlayReceipt = paintStudioOilRibbonCarrierOverlay(
      mockCtx,
      {
        carrier,
        stroke: "#2b59c3",
        opacity: 0.9,
        points: m1.points,
        radiusPx: m1.radiusPx,
        paddingRadiusPx: m1.paddingRadiusPx,
      },
      false,
      false,
    );
    expect(overlayReceipt.hitPass).toBe(false);
  });

  it("reuses WebGPU zero-alloc readySlot and typed-array views without per-frame wrapper allocations", () => {
    const scratch = createWebGpuZeroAllocHotpathScratch();
    const frame: StudioEngineWebGpuBrushFrame = {
      requestSequence: 1,
      resizeEpoch: 1,
      rasterRect: { x: 0, y: 0, width: 1024, height: 1024 },
      update: {
        kind: "studio-engine-webgpu-canonical-plan",
        mode: "append",
        loweringVersion: 1,
        strokeId: "zero-alloc-check",
        dabs: [
          {
            index: 0,
            stationX: 32,
            stationY: 48,
            x: 32,
            y: 48,
            pressure: 0.75,
            diameter: 12,
            opacity: 0.9,
            flow: 0.6,
            color: {
              space: "linear-srgb",
              alphaMode: "straight",
              components: [0.2, 0.5, 0.8, 0.7],
            },
            composite: { porterDuff: "source-over", blendMode: "normal" },
            tip: {
              shape: "ellipse",
              hardness: 0.7,
              edgeSoftness: 0.2,
              roundness: 0.8,
              angleRadians: 0.25,
              localToDocument: [6, 0, 0, 4.8],
            },
          },
        ],
        batches: [
          {
            composite: { porterDuff: "source-over", blendMode: "normal" },
            colorSpace: "linear-srgb",
            firstInstance: 0,
            instanceCount: 1,
          },
        ],
      },
    };

    const r1 = validatePackAndFingerprintWebGpuFrameZeroAlloc(frame, 1024, 1024, 1024, scratch);
    expect(r1.status).toBe("ready");
    if (r1.status !== "ready") return;
    expect(r1.planFingerprint).toBe(fingerprintWebGpuBrushPlanZeroAlloc(frame));
    const packedRef1 = r1.packedInstances;
    const triplesRef1 = r1.batchTriples;

    const frame2: StudioEngineWebGpuBrushFrame = { ...frame, requestSequence: 2 };
    const r2 = validatePackAndFingerprintWebGpuFrameZeroAlloc(frame2, 1024, 1024, 1024, scratch);
    expect(r2.status).toBe("ready");
    if (r2.status !== "ready") return;
    expect(r2).toBe(r1);
    expect(r2.packedInstances).toBe(packedRef1);
    expect(r2.batchTriples).toBe(triplesRef1);
    expect(r2.planFingerprint).toBe(fingerprintWebGpuBrushPlanZeroAlloc(frame2));
  });

  it("preserves paper-tip sparse, transparent, 1x1, and dense active-row bounds bit-parity and soft-trims wet ribbon caches", () => {
    const surface = resolveStudioDocumentPaperSurface();
    const tile = acquireStudioPaperGranulationTile(surface, {
      granulation: 0.65,
      staining: 0.1,
      scale: 1,
    });
    expect(tile).not.toBeNull();
    if (!tile) return;

    const tip = buildSparseRadialTip(128);
    const legacyInput: StudioPaperTipCompositionInput = {
      tip,
      tile,
      scale: 1.25,
      centerX: 144.3,
      centerY: 238.7,
      radiusX: 18,
      radiusY: 14,
      angleRadians: 0.63,
      gainFloor: 0.08,
    };
    const legacyFast1 = composeStudioPaperTipAlphaMap(legacyInput);
    const legacyFast2 = composeStudioPaperTipAlphaMap(legacyInput);
    const legacyDense = composeDenseReferenceAlphas(legacyInput);
    expect(legacyFast1).not.toBeNull();
    expect(legacyFast2).not.toBeNull();
    expect(legacyFast1!.alphas).toEqual(legacyDense);
    expect(legacyFast2!.alphas).toEqual(legacyDense);

    const v2Input: StudioPaperTipCompositionInput = {
      ...legacyInput,
      medium: "dry-media",
      pressure: 0.72,
    };
    const v2Fast = composeStudioPaperTipAlphaMap(v2Input);
    const v2Dense = composeDenseReferenceAlphas(v2Input);
    expect(v2Fast).not.toBeNull();
    expect(v2Fast!.alphas).toEqual(v2Dense);

    // Completely transparent (all-zero) tip, 1x1 minimal tip, and 100% dense (all-one) tip
    const transparentTip: StudioBrushTipAlphaMap = {
      size: 32,
      alphas: new Float32Array(32 * 32),
      shape: "round",
      softness: 0.5,
      custom: true,
      revision: "transparent-tip-test",
    };
    const transparentOut = composeStudioPaperTipAlphaMap({ ...v2Input, tip: transparentTip });
    expect(transparentOut).not.toBeNull();
    expect(transparentOut!.alphas).toEqual(new Float32Array(32 * 32));

    const minimal1x1Tip: StudioBrushTipAlphaMap = {
      size: 1,
      alphas: Float32Array.of(0.82),
      shape: "round",
      softness: 0,
      custom: true,
      revision: "minimal-1x1-tip-test",
    };
    const min1x1Input: StudioPaperTipCompositionInput = { ...v2Input, tip: minimal1x1Tip };
    expect(composeStudioPaperTipAlphaMap(min1x1Input)!.alphas).toEqual(composeDenseReferenceAlphas(min1x1Input));

    const denseAlphas = new Float32Array(16 * 16).fill(1);
    const denseTip: StudioBrushTipAlphaMap = {
      size: 16,
      alphas: denseAlphas,
      shape: "round",
      softness: 0,
      custom: true,
      revision: "dense-16x16-tip-test",
    };
    const denseInput: StudioPaperTipCompositionInput = { ...legacyInput, tip: denseTip };
    expect(composeStudioPaperTipAlphaMap(denseInput)!.alphas).toEqual(composeDenseReferenceAlphas(denseInput));

    // Exercise wet-ribbon cache trim/clear lifecycle safely
    const noopCtx = {
      fillStyle: "#000",
      globalAlpha: 1,
      beginPath: () => {},
      moveTo: () => {},
      lineTo: () => {},
      closePath: () => {},
      fill: () => {},
      drawImage: () => {},
    };
    const batches = Object.freeze([
      Object.freeze({
        layer: "core" as const,
        coverageCeiling: 0.5,
        opacity: 0.5,
        polygons: Object.freeze([
          Object.freeze({ points: Object.freeze([10, 10, 30, 10, 30, 25, 10, 25]) }),
        ]),
      }),
    ]);
    paintStudioWetRibbonPlanFast(noopCtx as never, batches, "#112233", 0.8, false);
    trimStudioWetRibbonCanvasCache(0, 0);
    clearStudioWetRibbonCanvasCache();
  });

  it("keeps 48-shell glow incremental ribbon unboxed on live drafts while matching frozen batch plans structurally", () => {
    const stroke = buildSpiralStroke(96);
    const shells = planGlowBrushPasses(24, false);
    expect(shells).toHaveLength(48);
    const producer = createStudioIncrementalFxPressurePathBuilder();
    const builders = shells.map(() => createStudioIncrementalFxLuminousRibbonBuilder());

    for (const n of [12, 36, 72, 96]) {
      const fxInput = {
        brushId: "glow" as const,
        points: stroke.points.slice(0, n * 2),
        pressures: stroke.pressures.slice(0, n),
        pressureModel: STUDIO_MATERIAL_PRESSURE_MODEL_CANONICAL_V1,
        tension: 0.3,
      };
      const livePressure = producer.append(fxInput);
      const batchPressure = n === 96 ? planStudioFxBrushPressurePath(fxInput) : null;
      for (let s = 0; s < shells.length; s += 1) {
        const shell = shells[s]!;
        const livePlan = builders[s]!.append({
          brushId: "glow",
          pressurePath: livePressure,
          producer,
          baseWidth: 24,
          passWidthScale: shell.widthScale,
          passOpacity: shell.opacity,
          luminousCore: s === shells.length - 1,
        });
        if (batchPressure && (s === 0 || s === 23 || s === 47)) {
          const batchPlan = planStudioFxLuminousRibbonPass({
            brushId: "glow",
            pressurePath: batchPressure,
            baseWidth: 24,
            passWidthScale: shell.widthScale,
            passOpacity: shell.opacity,
            luminousCore: s === shells.length - 1,
          });
          expect(livePlan).toEqual(batchPlan);
          expect(Object.isFrozen(batchPlan.polygons[0]!.points)).toBe(true);
          expect(Object.isFrozen(livePlan.polygons[0]!.points)).toBe(false);
        }
      }
    }
  });

  it("maintains 0.0000 live===committed parity across multi-tile Kubelka-Munk wet-glaze overlaps with geometric scratch reuse", () => {
    const atlas = new RealMediaTipAtlasCache();
    atlas.prewarmAll();
    const baker = new LayerStrokeBitmapBaker();
    const live = new IncrementalDeltaStrokeBuffer({ atlasCache: atlas });

    // Cross tile boundary (256, 256) with wide Cadmium Yellow base + Ultramarine Blue wet glaze
    live.beginStroke({
      strokeId: "km-multi-tile-yellow",
      tipId: "wax-crayon-block",
      color: { r: 248, g: 214, b: 18 },
      radiusPx: 26,
      opacity: 0.94,
      compositeMode: "kubelka-munk",
      wetMixStrength: 0.88,
    });
    live.appendPoints([
      { x: 180, y: 180, pressure: 0.85 },
      { x: 256, y: 256, pressure: 0.95 },
      { x: 340, y: 332, pressure: 0.82 },
    ]);
    const preview1 = live.composePreviewRegion(baker, "wet-km", 140, 140, 240, 232);
    live.commitToBaker(baker, "wet-km");
    expect(computeRgbaRegionDiff(preview1, baker.readRegion("wet-km", 140, 140, 240, 232)).maxAbsDiff).toBe(0);

    live.beginStroke({
      strokeId: "km-multi-tile-blue",
      tipId: "hog-bristle-oil",
      color: { r: 16, g: 69, b: 216 },
      radiusPx: 28,
      opacity: 0.76,
      compositeMode: "kubelka-munk",
      wetMixStrength: 0.92,
    });
    live.appendPoints([
      { x: 336, y: 182, pressure: 0.8 },
      { x: 256, y: 256, pressure: 0.94 },
      { x: 184, y: 330, pressure: 0.86 },
    ]);
    // Compose twice to exercise geometric scratch buffer reuse across frames
    const preview2A = live.composePreviewRegion(baker, "wet-km", 140, 140, 240, 232);
    const preview2B = live.composePreviewRegion(baker, "wet-km", 140, 140, 240, 232);
    expect(computeRgbaRegionDiff(preview2A, preview2B).maxAbsDiff).toBe(0);

    const commit2 = live.commitToBaker(baker, "wet-km");
    expect(commit2.committedTileCount).toBe(4);
    expect(commit2.reRasterizedDabs).toBe(0);
    const committed2 = baker.readRegion("wet-km", 140, 140, 240, 232);
    const diff2 = computeRgbaRegionDiff(preview2B, committed2);
    expect(diff2.maxAbsDiff).toBe(0);
    expect(diff2.rmse).toBe(0);

    live.dispose();
    baker.dispose();
    expect(live.getBufferStats().activeBytes + live.getBufferStats().poolBytes).toBe(0);
    expect(baker.getMemoryStats().totalTrackedBytes).toBe(0);
  });
});
