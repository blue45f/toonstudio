
import { expect, it } from "vitest";

import {
  normalizeStudioBrushDynamicsSettings,
  studioBrushDynamicsSettingsForBrushId,
  STUDIO_DYNAMIC_BRUSH_DEPOSIT_PIPELINE_CAUSAL_V2,
} from "../brush/studio-brush-dynamics";
import { resolveStudioDynamicBrushMaterialIdentity } from "../brush/studio-dry-media-dynamic-bridge";
import {
  clearStudioDynamicCoverageCommittedCache,
  planStudioDynamicBrushCoverageAndLegacyMarks,
  planStudioDynamicBrushCoverageMarks,
  renderStudioDynamicBrushCoverage,
  renderStudioDynamicBrushLegacyMarks,
  studioDynamicCoverageCommittedCacheStats,
  STUDIO_DYNAMIC_COVERAGE_ACTIVE_BYTE_BUDGET,
  type StudioCoverageSurface,
  type StudioDynamicBrushCoverageMark,
} from "../studio-dynamic-brush-coverage-renderer";

import {
  CountingCoverageSurface,
  RecordingDestination,
  surfaceFactory,
  mark,
  dab,
} from "./studio-brush-coverage.test-fixture";

export function registerCoverageStreamingTests() {
  it("streams committed coverage beyond 262,144 tile references with one final opacity", () => {
    const repeatedMark = mark({
      x: 64,
      y: 64,
      radiusX: 1,
      radiusY: 1,
      angleRadians: 0,
      alpha: 0.03,
    });
    const marks = Array<StudioDynamicBrushCoverageMark>(262_145).fill(repeatedMark);
    const activeDestination = new RecordingDestination();
    const activeSurfaces: CountingCoverageSurface[] = [];
    const active = renderStudioDynamicBrushCoverage(activeDestination, marks, {
      activeDraft: true,
      opacity: 0.5,
      surfaceFactory: (width, height) => {
        const surface = new CountingCoverageSurface(width, height);
        activeSurfaces.push(surface);
        return surface as unknown as StudioCoverageSurface;
      },
    });

    expect(active).toMatchObject({
      status: "rejected",
      reason: "tile-mark-budget",
    });
    expect(activeDestination.draws).toHaveLength(0);
    expect(activeSurfaces).toHaveLength(0);

    const committedDestination = new RecordingDestination();
    const committedSurfaces: CountingCoverageSurface[] = [];
    const committed = renderStudioDynamicBrushCoverage(
      committedDestination,
      marks,
      {
        activeDraft: false,
        opacity: 0.5,
        surfaceFactory: (width, height) => {
          const surface = new CountingCoverageSurface(width, height);
          committedSurfaces.push(surface);
          return surface as unknown as StudioCoverageSurface;
        },
      },
    );

    expect(committed).toMatchObject({
      status: "rendered",
      scale: 2,
      tileCount: 1,
      allocatedBytes: 260 * 260 * 4,
      tileMarkReferences: 262_145,
    });
    expect(committedSurfaces).toHaveLength(1);
    expect(committedSurfaces[0]!.context.fillCount).toBe(262_145);
    expect(committedSurfaces[0]).toMatchObject({ width: 1, height: 1 });
    expect(committedDestination.draws).toEqual([
      expect.objectContaining({ alpha: 0.8 * 0.5 }),
    ]);
  }, 30_000);

  it("streams aggregate committed coverage above 64 MiB through one reusable tile", () => {
    clearStudioDynamicCoverageCommittedCache();
    // At 2x, each 128-logical-pixel station occupies its own 260×260 surface tile. 249 tiles
    // exceed the historical 64 MiB aggregate allocation ceiling (248 tiles fit).
    const marks = Array.from({ length: 249 }, (_, tileIndex) => mark({
      x: tileIndex * 128 + 64,
      y: 64,
      radiusX: 1,
      radiusY: 1,
      angleRadians: 0,
      alpha: 0.4,
    }));
    const destination = new RecordingDestination();
    const surfaces: CountingCoverageSurface[] = [];
    const result = renderStudioDynamicBrushCoverage(destination, marks, {
      activeDraft: false,
      opacity: 0.25,
      committedCacheKey: "streaming-above-64mib",
      surfaceFactory: (width, height) => {
        const surface = new CountingCoverageSurface(width, height);
        surfaces.push(surface);
        return surface as unknown as StudioCoverageSurface;
      },
    });

    expect(result).toMatchObject({
      status: "rendered",
      scale: 2,
      tileCount: 249,
      allocatedBytes: 260 * 260 * 4,
      tileMarkReferences: 249,
    });
    expect(surfaces).toHaveLength(1);
    expect(surfaces[0]!.context.fillCount).toBe(249);
    expect(surfaces[0]).toMatchObject({ width: 1, height: 1 });
    expect(destination.draws).toHaveLength(249);
    expect(destination.draws.every(({ alpha }) => alpha === 0.8 * 0.25)).toBe(true);
    // Streaming plans are intentionally not retained in the multi-surface committed cache.
    expect(studioDynamicCoverageCommittedCacheStats()).toMatchObject({
      bytes: 0,
      entries: 0,
      tiles: 0,
    });
  });

  it("retains exact 4x physical quality for both live and committed coverage", () => {
    const makeDestination = () => {
      const destination = new RecordingDestination();
      destination._context.getTransform = () => ({
        a: 4,
        b: 0,
        c: 0,
        d: 4,
        e: 0,
        f: 0,
      }) as DOMMatrix;
      return destination;
    };
    const active = renderStudioDynamicBrushCoverage(makeDestination(), [mark()], {
      activeDraft: true,
      opacity: 0.6,
      surfaceFactory: surfaceFactory([]),
    });
    const committed = renderStudioDynamicBrushCoverage(makeDestination(), [mark()], {
      activeDraft: false,
      opacity: 0.6,
      surfaceFactory: surfaceFactory([]),
    });

    expect(active).toMatchObject({ status: "rendered", scale: 4 });
    expect(committed).toMatchObject({ status: "rendered", scale: 4 });
  });

  it("caps transforms above 4x without changing bounded-flow alpha semantics", () => {
    const destination = new RecordingDestination();
    destination._context.getTransform = () => ({
      a: 12,
      b: 0,
      c: 0,
      d: 12,
      e: 0,
      f: 0,
    }) as DOMMatrix;
    const result = renderStudioDynamicBrushCoverage(destination, [mark()], {
      activeDraft: false,
      opacity: 0.6,
      surfaceFactory: surfaceFactory([]),
    });

    expect(result).toMatchObject({ status: "rendered", scale: 4 });
    expect(destination.draws).toHaveLength(1);
    expect(destination.draws[0]!.alpha).toBeCloseTo(0.8 * 0.6, 12);
  });

  it("preserves committed raster quality by streaming when preferred scale exceeds tile budget", () => {
    const destination = new RecordingDestination();
    destination._context.getTransform = () => ({
      a: 8,
      b: 0,
      c: 0,
      d: 8,
      e: 0,
      f: 0,
    }) as DOMMatrix;
    const result = renderStudioDynamicBrushCoverage(
      destination,
      [mark({
        x: 0,
        y: 0,
        radiusX: 1_300,
        radiusY: 1_300,
        angleRadians: 0,
        alpha: 0.5,
      })],
      {
        activeDraft: false,
        opacity: 0.5,
        surfaceFactory: surfaceFactory([]),
      },
    );

    expect(result).toMatchObject({ status: "rendered", scale: 4 });
    if (result.status !== "rendered") throw new Error("expected coverage");
    expect(result.allocatedBytes).toBeLessThanOrEqual(
      STUDIO_DYNAMIC_COVERAGE_ACTIVE_BYTE_BUDGET,
    );
    expect(destination.draws.length).toBeGreaterThan(0);
    expect(destination.draws.every(({ alpha }) => alpha === 0.8 * 0.5)).toBe(true);
  });

  it("rasterizes a sub-1x view at full resolution without changing destination-space geometry", () => {
    const destination = new RecordingDestination();
    destination._context.getTransform = () => ({
      a: 0.5,
      b: 0,
      c: 0,
      d: 0.5,
      e: 0,
      f: 0,
    }) as DOMMatrix;
    const result = renderStudioDynamicBrushCoverage(destination, [mark()], {
      activeDraft: false,
      opacity: 1,
      surfaceFactory: surfaceFactory([]),
    });

    // 텍스처 스탬프 피크는 타일 래스터를 한 번만 리샘플해야 살아남는다(ADR 0010).
    // 0.5× 줌이라도 타일은 1×로 조판하고 목적지 변환으로 축소한다 — 실측 0.8× 타일은
    // 겹침 코어 sumAlpha가 216→81로 무너졌다(패리티 리포트 §8, 2026-08-24).
    expect(result).toMatchObject({ status: "rendered", scale: 1 });
    expect(destination.draws[0]?.args.slice(-2)).toEqual([256, 256]);
  });

  it("allocates only dab-intersecting sparse tiles instead of the marks' bounding rectangle", () => {
    const destination = new RecordingDestination();
    destination._context.getTransform = () => ({
      a: 1,
      b: 0,
      c: 0,
      d: 1,
      e: 0,
      f: 0,
    }) as DOMMatrix;
    const result = renderStudioDynamicBrushCoverage(
      destination,
      [mark({ x: 4, y: 4 }), mark({ x: 2_052, y: 2_052 })],
      {
        activeDraft: false,
        opacity: 1,
        surfaceFactory: surfaceFactory([]),
      },
    );

    // Each edge-adjacent dab touches four tiles because antialias bleed crosses the world origin;
    // the empty 8×8 diagonal rectangle between them is still never allocated.
    expect(result).toMatchObject({ status: "rendered", scale: 1, tileCount: 8 });
    if (result.status !== "rendered") throw new Error("expected coverage");
    expect(result.allocatedBytes).toBeLessThanOrEqual(
      STUDIO_DYNAMIC_COVERAGE_ACTIVE_BYTE_BUDGET,
    );
    expect(destination.draws).toHaveLength(8);
  });

  it("fails before destination mutation when a mark exceeds the surface/reference budget", () => {
    const destination = new RecordingDestination();
    const marks = [mark({ radiusX: 1_000_000, radiusY: 1_000_000 })];
    const sourceSnapshot = structuredClone(marks);
    const result = renderStudioDynamicBrushCoverage(
      destination,
      marks,
      {
        activeDraft: true,
        opacity: 0.5,
        surfaceFactory: surfaceFactory([]),
      },
    );

    expect(result).toMatchObject({ status: "rejected" });
    expect(destination.draws).toHaveLength(0);
    expect(destination.legacyFills).toHaveLength(0);
    // Rejection never mutates the authoritative source or implicitly selects the legacy
    // compositor for the same operation.
    expect(marks).toEqual(sourceSnapshot);
  });

  it("keeps a complete visible legacy plan when coverage mark preflight exhausts its budget", () => {
    const dynamics = normalizeStudioBrushDynamicsSettings({
      tip: { shape: "round", softness: 0 },
      grain: { amount: 0 },
      taper: { enabled: false },
    });
    const input = {
      dabVariations: [[dab(), dab({ index: 1, x: 30, sourceX: 30 })]],
      dynamics,
      dynamicSeed: 42,
      stroke: "#123456",
      stampGrid: 7 as const,
      markBudget: 1,
    };
    const plan = planStudioDynamicBrushCoverageAndLegacyMarks(input);

    expect(plan.coveragePlan).toEqual({ ok: false, reason: "mark-budget" });
    expect(plan.legacyMarks).toHaveLength(2);
    const destination = new RecordingDestination();
    renderStudioDynamicBrushLegacyMarks(destination, plan.legacyMarks, 0.5);
    expect(destination.legacyFills).toHaveLength(2);
  });

  it("keeps a complete causal dab-wave prefix instead of rejecting the whole stroke", () => {
    const dynamics = normalizeStudioBrushDynamicsSettings({
      depositPipeline: STUDIO_DYNAMIC_BRUSH_DEPOSIT_PIPELINE_CAUSAL_V2,
      tip: { shape: "round", softness: 0 },
      grain: { amount: 0 },
      taper: { enabled: false },
    });
    const plan = planStudioDynamicBrushCoverageAndLegacyMarks({
      dabVariations: [{
        kind: "studio-dynamic-brush-segmented-dab-variation",
        segments: [
          [dab()],
          [dab({ index: 1, x: 30, sourceX: 30 })],
        ],
      }],
      dynamics,
      dynamicSeed: 42,
      stroke: "#123456",
      stampGrid: 3,
      markBudget: 1,
    });

    expect(plan.coveragePlan).toMatchObject({
      ok: true,
      marks: [expect.objectContaining({ x: 10, y: 20 })],
      acceptedPrefixReceipt: {
        policy: "accepted-prefix-v1",
        requestedDabsPerVariation: 2,
        acceptedDabsPerVariation: 1,
        rejectedDabsPerVariation: 1,
        acceptedMarkBudget: 1,
      },
    });
    expect(plan.legacyMarks).toEqual(
      plan.coveragePlan.ok ? plan.coveragePlan.marks : [],
    );
  });

  it("never splits symmetry or three-tip material layers at a causal ceiling", () => {
    const tip = { shape: "round" as const, softness: 0 };
    const dynamics = normalizeStudioBrushDynamicsSettings({
      depositPipeline: STUDIO_DYNAMIC_BRUSH_DEPOSIT_PIPELINE_CAUSAL_V2,
      tip,
      tipLayers: [
        { tip, opacity: 1 },
        { tip, opacity: 0.5 },
      ],
      grain: { amount: 0 },
      taper: { enabled: false },
    });
    const first = dab();
    const second = dab({ index: 1, x: 30, sourceX: 30 });
    const mirroredFirst = dab({ x: -10, sourceX: -10 });
    const mirroredSecond = dab({ index: 1, x: -30, sourceX: -30 });
    const plan = planStudioDynamicBrushCoverageMarks({
      dabVariations: [
        [first, second],
        [mirroredFirst, mirroredSecond],
      ],
      dynamics,
      dynamicSeed: 42,
      stroke: "#123456",
      stampGrid: 3,
      // One complete base-dab wave = 2 symmetry copies × 3 enabled tips.
      markBudget: 6,
    });

    expect(plan.ok).toBe(true);
    if (!plan.ok) throw new Error("expected accepted causal prefix");
    expect(plan.marks).toHaveLength(6);
    expect(plan.marks.map(({ x }) => x)).toEqual([10, 10, 10, -10, -10, -10]);
    expect(plan.acceptedPrefixReceipt).toMatchObject({
      requestedDabsPerVariation: 2,
      acceptedDabsPerVariation: 1,
      rejectedDabsPerVariation: 1,
      acceptedMarkBudget: 6,
    });
  });

  it.each(["pastel", "oil-pastel"] as const)(
    "charges every %s fibre lane before admitting a causal prefix",
    (brushId) => {
      const dynamics = normalizeStudioBrushDynamicsSettings({
        depositPipeline: STUDIO_DYNAMIC_BRUSH_DEPOSIT_PIPELINE_CAUSAL_V2,
        tip: { shape: "hard", softness: 0 },
        grain: { amount: 0 },
        taper: { enabled: false },
      });
      const materialIdentity = resolveStudioDynamicBrushMaterialIdentity(brushId);
      expect(materialIdentity?.dryMediaPresetId).toBe("pastel");

      const plan = planStudioDynamicBrushCoverageMarks({
        dabVariations: [[
          dab(),
          dab({ index: 1, x: 30, sourceX: 30 }),
          dab({ index: 2, x: 50, sourceX: 50 }),
        ]],
        dynamics,
        materialIdentity: materialIdentity ?? undefined,
        dynamicSeed: 42,
        stroke: "#765432",
        stampGrid: 3,
        // Two complete source dabs × five physical pastel fibres fit. The third authored dab must
        // become a causal prefix receipt, never a late all-or-nothing bridge failure.
        markBudget: 10,
      });

      expect(plan.ok).toBe(true);
      if (!plan.ok) throw new Error(`expected bounded ${brushId} prefix`);
      expect(plan.marks).toHaveLength(10);
      expect(plan.acceptedPrefixReceipt).toMatchObject({
        policy: "accepted-prefix-v1",
        requestedDabsPerVariation: 3,
        acceptedDabsPerVariation: 2,
        rejectedDabsPerVariation: 1,
        marksPerDab: 5,
        acceptedMarkBudget: 10,
      });
      expect(plan.marks.every(({ radiusX, radiusY }) => (
        radiusX / radiusY >= 3 - 1e-10
      ))).toBe(true);
    },
  );

  it("긴 분필 획의 넓은 자국은 텍셀 맵 예산 뒤에도 종이를 읽는다", () => {
    const authored = studioBrushDynamicsSettingsForBrushId("chalk")!;
    const materialIdentity = resolveStudioDynamicBrushMaterialIdentity("chalk")!;
    const source = dab({
      index: 400, x: 184, y: 35, sourceX: 184, sourceY: 35, size: 320,
      opacity: 0.75, flow: 0.7, distanceFromStrokeStart: 900,
    });
    const plan = (granulation: number, historical: boolean) => {
      const result = planStudioDynamicBrushCoverageMarks({
        dabVariations: [[source]],
        dynamics: historical ? normalizeStudioBrushDynamicsSettings({
          ...authored,
          dryMediaKernelProgram: {
            version: "dry-media-kernel-dab-path-v1",
            programDigest: "30c48947ab54ce7efde21a4935d7d5e278e08510e061fc5fbefb7056de818860",
          },
        }) : authored,
        materialIdentity, dynamicSeed: 123, stroke: "#654321", stampGrid: 3, markBudget: 1000,
        paper: {
          model: "contact-tooth-v2", medium: "chalk",
          response: { granulation, staining: 0, scale: 0.25 },
        },
      });
      if (!result.ok) throw new Error(result.reason);
      expect(result.marks.length).toBeGreaterThan(0);
      expect(result.marks.every(mark => Math.min(mark.radiusX, mark.radiusY) >= 1)).toBe(true);
      return result.marks.map(mark => mark.alpha);
    };
    expect(plan(1, false)).not.toEqual(plan(0, false));
    expect(plan(1, true)).toEqual(plan(0, true));
  });

  it("keeps explicit full-stroke origins stable for suffix-only stroke-fixed grain plans", () => {
    const dynamics = normalizeStudioBrushDynamicsSettings({
      tip: { shape: "hard", softness: 0 },
      grain: {
        space: "stroke-fixed",
        amount: 0.8,
        scale: 7,
        contrast: 0.7,
        seed: 33,
      },
      taper: { enabled: false },
    });
    const fullDabs = [
      dab({ x: 10, sourceX: 10 }),
      dab({ index: 1, x: 30, sourceX: 30 }),
    ];
    const full = planStudioDynamicBrushCoverageMarks({
      dabVariations: [fullDabs],
      dynamics,
      dynamicSeed: 91,
      stroke: "#123456",
      stampGrid: 7,
      markBudget: 100,
    });
    const suffix = planStudioDynamicBrushCoverageMarks({
      dabVariations: [[fullDabs[1]!]],
      strokeOrigins: [{ x: 10, y: 20 }],
      dynamics,
      dynamicSeed: 91,
      stroke: "#123456",
      stampGrid: 7,
      markBudget: 100,
    });

    expect(full.ok).toBe(true);
    expect(suffix.ok).toBe(true);
    if (!full.ok || !suffix.ok) throw new Error("expected marks");
    expect(suffix.marks.map(({ alpha }) => alpha)).toEqual(
      full.marks.slice(-suffix.marks.length).map(({ alpha }) => alpha),
    );
  });

  it("preserves tip layers, grain, dual texture, colour dynamics and symmetry in v2 marks", () => {
    const richInput = {
      tip: { shape: "round" as const, softness: 0.2 },
      dualBrush: {
        enabled: true,
        tip: { shape: "star" as const, softness: 0.1 },
        blendMode: "screen" as const,
        sizeRatio: 0.7,
      },
      tipLayers: [
        {
          tip: { shape: "hard" as const, softness: 0.1 },
          scale: 0.55,
          opacity: 0.7,
          offsetY: -0.4,
        },
      ],
      grain: {
        space: "canvas-fixed" as const,
        amount: 0.75,
        scale: 5,
        contrast: 0.8,
        seed: 77,
      },
      colorDynamics: {
        backgroundColor: "#ff8844",
        foregroundBackgroundMix: 0.65,
        hueJitter: 35,
        saturationJitter: 0.2,
      },
      taper: { enabled: false },
    };
    const richDynamics = normalizeStudioBrushDynamicsSettings(richInput);
    const noLayersDynamics = normalizeStudioBrushDynamicsSettings({
      ...richInput,
      tipLayers: [],
    });
    const noDualDynamics = normalizeStudioBrushDynamicsSettings({
      ...richInput,
      dualBrush: { enabled: false },
    });
    const variations = [
      [dab({ index: 4, x: 12, y: 18, sourceX: 10, sourceY: 20 })],
      [dab({ index: 4, x: 88, y: 18, sourceX: 90, sourceY: 20, angle: 180 })],
    ];
    const plan = (dynamics: typeof richDynamics) => planStudioDynamicBrushCoverageMarks({
      dabVariations: variations,
      dynamics,
      dynamicSeed: 1234,
      stroke: "#2468ac",
      stampGrid: 3,
      markBudget: 1_000,
    });
    const rich = plan(richDynamics);
    const noLayers = plan(noLayersDynamics);
    const noDual = plan(noDualDynamics);

    expect(rich.ok).toBe(true);
    expect(noLayers.ok).toBe(true);
    expect(noDual.ok).toBe(true);
    if (!rich.ok || !noLayers.ok || !noDual.ok) throw new Error("expected rich marks");
    expect(rich.marks.length).toBeGreaterThan(noLayers.marks.length);
    expect(rich.marks.map(({ alpha }) => alpha)).not.toEqual(
      noDual.marks.map(({ alpha }) => alpha),
    );
    expect(new Set(rich.marks.map(({ alpha }) => alpha.toFixed(6))).size).toBeGreaterThanOrEqual(4);
    expect(new Set(rich.marks.map(({ color }) => color))).not.toEqual(new Set(["#2468ac"]));
    expect(rich.marks.some(({ x }) => x < 50)).toBe(true);
    expect(rich.marks.some(({ x }) => x > 50)).toBe(true);
  });
}
