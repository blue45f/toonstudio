
import { expect, it } from "vitest";

import {
  normalizeStudioBrushDynamicsSettings,
  STUDIO_DYNAMIC_BRUSH_DEPOSIT_PIPELINE_CAUSAL_V2,
} from "../brush/studio-brush-dynamics";
import {
  resolveNormalizedStudioBrushFootprintGrainAlphaMultiplierAt,
} from "../brush/studio-brush-material-dynamics";
import { STUDIO_BRUSH_PACK_CATALOG_IDS } from "../brush/studio-brush-pack-id";
import { materializeStudioBrushPackDynamics } from "../brush/studio-brush-pack-runtime";
import {
  hydrateStudioBrushR8GrainAsset,
  resetStudioBrushR8GrainRegistry,
  studioBrushR8GrainRegistryStats,
} from "../brush/studio-brush-r8-grain-runtime";
import { studioBrushSoftFalloffStampCacheStats } from "../brush/studio-brush-soft-falloff-stamp";
import { clearStudioBrushTextureStampCache } from "../brush/studio-brush-textured-stamp";
import { encodeStudioBrushTipAlphaMapBase64 } from "../brush/studio-brush-tip-stamp";
import {
  planStudioDynamicBrushCoverageMarks,
  renderStudioDynamicBrushCoverage,
  renderStudioDynamicBrushCoverageMark,
  renderStudioDynamicBrushLegacyMarks,
  STUDIO_DYNAMIC_COVERAGE_R8_ALPHA_MAP_BYTE_BUDGET,
} from "../studio-dynamic-brush-coverage-renderer";

import type { StudioDynamicBrushDab } from "../brush/studio-brush-dynamics";

import {
  RecordingSurface,
  RecordingDestination,
  surfaceFactory,
  dab,
  r8GrainSource,
} from "./studio-brush-coverage.test-fixture";

export function registerCoverageTextureTests() {
  it("keeps airbrush-grand-soft as one analytic elliptical mark across committed and legacy rendering", () => {
    const dynamics = materializeStudioBrushPackDynamics("airbrush-grand-soft");
    if (!dynamics) throw new Error("missing airbrush-grand-soft dynamics");
    const plan = planStudioDynamicBrushCoverageMarks({
      dabVariations: [[dab({ size: 48, roundness: 0.55, angle: 32 })]],
      dynamics,
      dynamicSeed: 42,
      stroke: "#336699",
      stampGrid: 7,
      markBudget: 1,
    });

    expect(plan.ok).toBe(true);
    if (!plan.ok) throw new Error("expected analytic soft-tip mark");
    expect(plan.marks).toHaveLength(1);
    expect(plan.marks[0]).toMatchObject({
      radiusX: 24,
      angleRadians: 32 * Math.PI / 180,
      falloff: {
        kind: "analytic-radial",
        exponent: 1.4 + dynamics.tip.softness * 2.2,
      },
    });
    expect(plan.marks[0]!.radiusY).toBeCloseTo(13.2, 12);

    const surfaces: RecordingSurface[] = [];
    const factory = surfaceFactory(surfaces);
    const committedDestination = new RecordingDestination();
    const committed = renderStudioDynamicBrushCoverage(
      committedDestination,
      plan.marks,
      {
        activeDraft: false,
        opacity: 0.6,
        surfaceFactory: factory,
      },
    );
    expect(committed).toMatchObject({ status: "rendered" });
    // Two world tiles, one immutable radial mask and one reusable exact-colour tint scratch.
    expect(surfaces).toHaveLength(4);
    const tileSurfaces = surfaces.filter(({ context }) =>
      context.imageDraws.length > 0 && context.rectFills === 0
    );
    const maskSurfaces = surfaces.filter(({ context }) =>
      context.imagePixels.length > 0
    );
    const tintedSurfaces = surfaces.filter(({ context }) =>
      context.rectFills > 0
    );
    expect(tileSurfaces).toHaveLength(2);
    expect(tileSurfaces.every(({ context }) =>
      context.gradients.length === 0 && context.imageDraws.length === 1
    )).toBe(true);
    expect(maskSurfaces).toHaveLength(1);
    expect(tintedSurfaces).toHaveLength(1);
    expect(committedDestination.draws).toHaveLength(2);

    const legacy = new RecordingDestination();
    renderStudioDynamicBrushLegacyMarks(legacy, plan.marks, 0.6, factory);
    expect(legacy.legacyFills).toHaveLength(0);
    expect(legacy.gradients).toHaveLength(0);
    expect(legacy.draws).toHaveLength(1);
    expect(legacy.draws[0]!.alpha).toBeCloseTo(
      0.8 * 0.6 * plan.marks[0]!.alpha,
      12,
    );
    expect(studioBrushSoftFalloffStampCacheStats()).toMatchObject({
      entries: 1,
      tintedEntries: 1,
      scratchSurfaces: 0,
      surfaceAllocations: 2,
      hits: 0,
      tintedHits: 2,
    });
  });

  it.each([
    {
      name: "custom alpha",
      settings: {
        tip: {
          shape: "soft" as const,
          softness: 0.82,
          alphaMapSize: 8,
          alphaMapBase64: encodeStudioBrushTipAlphaMapBase64(
            new Uint8Array(8 * 8).fill(255),
          ),
        },
        grain: { amount: 0 },
      },
    },
    {
      name: "dual tip",
      settings: {
        tip: { shape: "soft" as const, softness: 0.82 },
        grain: { amount: 0 },
        dualBrush: {
          enabled: true,
          tip: { shape: "hard" as const, softness: 0.1 },
          blendMode: "multiply" as const,
          sizeRatio: 0.8,
        },
      },
    },
  ])("preserves the sampled stamp path for $name", ({ settings }) => {
    const dynamics = normalizeStudioBrushDynamicsSettings({
      ...settings,
      taper: { enabled: false },
    });
    const plan = planStudioDynamicBrushCoverageMarks({
      dabVariations: [[dab({ size: 48 })]],
      dynamics,
      dynamicSeed: 42,
      stroke: "#336699",
      stampGrid: 7,
      markBudget: 1_000,
    });

    expect(plan.ok).toBe(true);
    if (!plan.ok) throw new Error("expected sampled marks");
    expect(plan.marks.length).toBeGreaterThan(1);
    expect(plan.marks.every((candidate) => candidate.falloff === undefined)).toBe(true);
  });

  it("preserves a sparse centre-transparent custom tip as one full causal texture command", () => {
    const alphaBytes = new Uint8Array(8 * 8);
    alphaBytes[0] = 255;
    alphaBytes[7] = 191;
    alphaBytes[56] = 128;
    alphaBytes[63] = 64;
    const dynamics = normalizeStudioBrushDynamicsSettings({
      depositPipeline: STUDIO_DYNAMIC_BRUSH_DEPOSIT_PIPELINE_CAUSAL_V2,
      tip: {
        shape: "hard",
        softness: 0,
        alphaMapSize: 8,
        alphaMapBase64: encodeStudioBrushTipAlphaMapBase64(alphaBytes),
      },
      grain: { amount: 0 },
      taper: { enabled: false },
    });
    const plan = planStudioDynamicBrushCoverageMarks({
      dabVariations: [[dab({ size: 48, roundness: 0.6, angle: 35 })]],
      dynamics,
      dynamicSeed: 42,
      stroke: "#336699",
      stampGrid: 3,
      markBudget: 1,
    });

    expect(plan.ok).toBe(true);
    if (!plan.ok) throw new Error("expected full texture mark");
    expect(plan.marks).toHaveLength(1);
    const plannedMark = plan.marks[0]!;
    expect(plannedMark).toMatchObject({
      radiusX: 24,
      angleRadians: 35 * Math.PI / 180,
      texture: { kind: "alpha-map" },
    });
    expect(plannedMark.radiusY).toBeCloseTo(14.4, 12);
    expect(plannedMark.falloff).toBeUndefined();
    const alphaMap = plannedMark.texture!.alphaMap;
    expect(alphaMap.alphas[0]).toBe(1);
    expect(alphaMap.alphas[3 * 8 + 3]).toBe(0);
    expect(alphaMap.alphas[4 * 8 + 4]).toBe(0);

    clearStudioBrushTextureStampCache();
    const surfaces: RecordingSurface[] = [];
    const destination = new RecordingDestination();
    renderStudioDynamicBrushCoverageMark(
      destination,
      plannedMark,
      1,
      surfaceFactory(surfaces),
    );
    expect(destination.draws).toHaveLength(1);
    expect(destination.draws[0]!.args.slice(0, 5)).toEqual([0, 0, 8, 8, -24]);
    expect(destination.draws[0]!.args[5]).toBeCloseTo(-14.4, 12);
    expect(destination.draws[0]!.args[6]).toBe(48);
    expect(destination.draws[0]!.args[7]).toBeCloseTo(28.8, 12);
    // One immutable alpha mask plus one reusable exact-colour tint scratch.
    expect(surfaces).toHaveLength(2);
    expect(surfaces[0]!.context.imagePixels[3]).toBe(255);
    expect(surfaces[0]!.context.imagePixels[(3 * 8 + 3) * 4 + 3]).toBe(0);
  });

  it("keeps causal live-prefix and retained replay texture primitives identical", () => {
    const dynamics = materializeStudioBrushPackDynamics("pencil-4b-rough");
    if (!dynamics) throw new Error("missing pencil-4b-rough dynamics");
    const dabs = [
      dab({ index: 0, x: 10, y: 20, sourceX: 10, sourceY: 20, size: 18 }),
      dab({ index: 1, x: 22, y: 25, sourceX: 22, sourceY: 25, size: 20 }),
    ];
    const plan = (plannedDabs: readonly StudioDynamicBrushDab[]) =>
      planStudioDynamicBrushCoverageMarks({
        dabVariations: [plannedDabs],
        strokeOrigins: [{ x: 10, y: 20 }],
        dynamics,
        dynamicSeed: 77,
        stroke: "#335577",
        stampGrid: 3,
        markBudget: 8,
      });
    const livePrefix = plan(dabs.slice(0, 1));
    const retained = plan(dabs);

    expect(livePrefix.ok).toBe(true);
    expect(retained.ok).toBe(true);
    if (!livePrefix.ok || !retained.ok) throw new Error("expected causal texture plans");
    expect(livePrefix.marks).toHaveLength(1);
    expect(retained.marks).toHaveLength(2);
    expect(retained.marks[0]).toEqual(livePrefix.marks[0]);
    expect(retained.marks.every(({ texture }) => texture?.kind === "alpha-map")).toBe(true);
  });

  it("plans all 160 causal pack tips with bounded commands and real alpha-map shape diversity", () => {
    const primitiveKinds = new Set<string>();
    const alphaMapRevisions = new Set<string>();
    const rasterShapeFingerprints = new Set<string>();

    for (const catalogId of STUDIO_BRUSH_PACK_CATALOG_IDS) {
      const dynamics = materializeStudioBrushPackDynamics(catalogId);
      if (!dynamics) throw new Error(`missing ${catalogId} dynamics`);
      const plan = planStudioDynamicBrushCoverageMarks({
        dabVariations: [[dab({ size: 32, angle: 23, roundness: 0.72 })]],
        dynamics,
        dynamicSeed: 91,
        stroke: "#335577",
        stampGrid: 3,
        markBudget: 3,
      });
      expect(plan.ok, catalogId).toBe(true);
      if (!plan.ok) continue;
      const expectedCommands = 1
        + dynamics.tipLayers.filter((layer) => layer.opacity > 0).length;
      expect(plan.marks, catalogId).toHaveLength(expectedCommands);
      for (const plannedMark of plan.marks) {
        if (plannedMark.texture) {
          primitiveKinds.add("texture");
          const map = plannedMark.texture.alphaMap;
          alphaMapRevisions.add(String(map.revision));
          let occupied = 0;
          let edgeEnergy = 0;
          let alphaSum = 0;
          for (let y = 0; y < map.size; y += 1) {
            for (let x = 0; x < map.size; x += 1) {
              const alpha = map.alphas[y * map.size + x] ?? 0;
              if (alpha > 0.02) occupied += 1;
              alphaSum += alpha;
              if (x === 0 || y === 0 || x === map.size - 1 || y === map.size - 1) {
                edgeEnergy += alpha;
              }
            }
          }
          rasterShapeFingerprints.add([
            map.size,
            occupied,
            alphaSum.toFixed(3),
            edgeEnergy.toFixed(3),
            (map.alphas[Math.floor(map.alphas.length / 2)] ?? 0).toFixed(3),
          ].join(":"));
        } else if (plannedMark.falloff) {
          primitiveKinds.add("analytic-radial");
        } else {
          primitiveKinds.add("solid-ellipse");
        }
      }
    }

    expect(primitiveKinds).toEqual(new Set([
      "texture",
      "analytic-radial",
      "solid-ellipse",
    ]));
    expect(alphaMapRevisions.size).toBeGreaterThan(30);
    expect(rasterShapeFingerprints.size).toBeGreaterThan(20);
  });

  it("keeps a grained soft medium continuous with footprint-integrated world grain", () => {
    const dynamics = normalizeStudioBrushDynamicsSettings({
      tip: { shape: "soft", softness: 0.82 },
      grain: {
        amount: 0.55,
        scale: 5.5,
        contrast: 0.4,
        seed: 303,
        space: "canvas-fixed",
      },
      taper: { enabled: false },
    });
    const plan = planStudioDynamicBrushCoverageMarks({
      dabVariations: [[
        dab({ index: 0, x: 10, y: 20, sourceX: 10, sourceY: 20, size: 48 }),
        dab({ index: 1, x: 27, y: 33, sourceX: 27, sourceY: 33, size: 48 }),
      ]],
      dynamics,
      dynamicSeed: 42,
      stroke: "#336699",
      stampGrid: 7,
      markBudget: 2,
    });

    expect(plan.ok).toBe(true);
    if (!plan.ok) throw new Error("expected analytic grained soft-tip marks");
    expect(plan.marks).toHaveLength(2);
    expect(plan.marks.every((candidate) =>
      candidate.falloff?.kind === "analytic-radial"
    )).toBe(true);
    expect(plan.marks[0]!.alpha).not.toBe(plan.marks[1]!.alpha);
    expect(plan.marks[0]!.alpha).toBeCloseTo(
      0.5 * 0.4 * resolveNormalizedStudioBrushFootprintGrainAlphaMultiplierAt(
        10,
        20,
        24,
        24,
        0,
        10,
        20,
        42,
        dynamics.grain,
      ),
      12,
    );
  });

  it("rejects a valid R8 reference explicitly until its decoded bytes are verified", () => {
    resetStudioBrushR8GrainRegistry();
    const bytes = new Uint8Array([
      0, 64, 128, 255,
      255, 128, 64, 0,
      32, 96, 160, 224,
      224, 160, 96, 32,
    ]);
    const dynamics = normalizeStudioBrushDynamicsSettings({
      depositPipeline: STUDIO_DYNAMIC_BRUSH_DEPOSIT_PIPELINE_CAUSAL_V2,
      tip: { shape: "hard", softness: 0, alphaMapSize: 8 },
      grain: {
        amount: 0.8,
        scale: 24,
        contrast: 0.55,
        seed: 17,
        space: "canvas-fixed",
        source: r8GrainSource(bytes, 4, 4),
      },
      taper: { enabled: false },
    });
    const plan = planStudioDynamicBrushCoverageMarks({
      dabVariations: [[dab({ size: 24 })]],
      dynamics,
      dynamicSeed: 71,
      stroke: "#335577",
      stampGrid: 7,
      markBudget: 8,
    });

    expect(plan).toEqual({ ok: false, reason: "r8-grain-unavailable" });
    expect(studioBrushR8GrainRegistryStats()).toMatchObject({
      entries: 0,
      misses: 1,
    });
  });

  it("gives Canvas and SVG consumers one deterministic verified R8 tip×paper mark plan", () => {
    resetStudioBrushR8GrainRegistry();
    const bytes = new Uint8Array([
      0, 64, 128, 255,
      255, 128, 64, 0,
      32, 96, 160, 224,
      224, 160, 96, 32,
    ]);
    const source = r8GrainSource(bytes, 4, 4);
    expect(hydrateStudioBrushR8GrainAsset(source, bytes)).toMatchObject({
      status: "ready",
      receipt: {
        assetId: "paper.coverage-checker.v1",
        decodedByteLength: 16,
      },
    });
    const dynamics = normalizeStudioBrushDynamicsSettings({
      depositPipeline: STUDIO_DYNAMIC_BRUSH_DEPOSIT_PIPELINE_CAUSAL_V2,
      tip: { shape: "hard", softness: 0, alphaMapSize: 8 },
      grain: {
        amount: 0.8,
        scale: 24,
        contrast: 0.55,
        seed: 17,
        space: "canvas-fixed",
        source,
      },
      taper: { enabled: false },
    });
    const input = {
      dabVariations: [[dab({
        x: 18,
        y: 27,
        sourceX: 18,
        sourceY: 27,
        size: 24,
        roundness: 0.7,
        angle: 23,
      })]],
      strokeOrigins: [{ x: 18, y: 27 }],
      dynamics,
      dynamicSeed: 71,
      stroke: "#335577",
      stampGrid: 7 as const,
      markBudget: 8,
    };
    const canvasPlan = planStudioDynamicBrushCoverageMarks(input);
    const svgPlan = planStudioDynamicBrushCoverageMarks({
      ...input,
      dabVariations: input.dabVariations.map((variation) => (
        variation.map((candidate) => ({ ...candidate }))
      )),
    });

    expect(canvasPlan.ok).toBe(true);
    expect(svgPlan.ok).toBe(true);
    if (!canvasPlan.ok || !svgPlan.ok) throw new Error("expected verified R8 plans");
    expect(canvasPlan.marks).toHaveLength(1);
    expect(svgPlan.marks).toHaveLength(1);
    const canvasMap = canvasPlan.marks[0]!.texture?.alphaMap;
    const svgMap = svgPlan.marks[0]!.texture?.alphaMap;
    expect(canvasMap?.revision).toMatch(/^r8-tip-paper-v1:sha256:[0-9a-f]{64}$/u);
    expect(svgMap?.revision).toBe(canvasMap?.revision);
    expect([...svgMap!.alphas]).toEqual([...canvasMap!.alphas]);
    expect(new Set([...canvasMap!.alphas].map((alpha) => alpha.toFixed(5))).size)
      .toBeGreaterThan(4);
    expect(canvasPlan.r8TextureAlphaMapReceipt).toEqual({
      policy: "r8-texture-alpha-map-bytes-v1",
      uniqueAlphaMapCount: 1,
      alphaMapBytes: canvasMap!.alphas.byteLength,
      alphaMapByteBudget: STUDIO_DYNAMIC_COVERAGE_R8_ALPHA_MAP_BYTE_BUDGET,
    });
    expect(svgPlan.r8TextureAlphaMapReceipt).toEqual(
      canvasPlan.r8TextureAlphaMapReceipt,
    );
    expect(canvasPlan.marks[0]!.alpha).toBeCloseTo(0.5 * 0.4, 12);
    expect(svgPlan.marks[0]).toEqual(canvasPlan.marks[0]);
  });

  it("rejects R8 retained-map memory before allocating a catastrophic v3-sized plan", () => {
    resetStudioBrushR8GrainRegistry();
    const bytes = new Uint8Array([
      0, 64, 128, 255,
      255, 128, 64, 0,
      32, 96, 160, 224,
      224, 160, 96, 32,
    ]);
    const source = r8GrainSource(bytes, 4, 4);
    expect(hydrateStudioBrushR8GrainAsset(source, bytes).status).toBe("ready");
    const dynamics = normalizeStudioBrushDynamicsSettings({
      depositPipeline: STUDIO_DYNAMIC_BRUSH_DEPOSIT_PIPELINE_CAUSAL_V2,
      tip: { shape: "hard", softness: 0, alphaMapSize: 256 },
      grain: {
        amount: 0.8,
        scale: 24,
        contrast: 0.55,
        seed: 17,
        space: "canvas-fixed",
        source,
      },
      taper: { enabled: false },
    });
    const bytesPerDab = 256 * 256 * Float32Array.BYTES_PER_ELEMENT;
    const firstRejectedDabCount = Math.floor(
      STUDIO_DYNAMIC_COVERAGE_R8_ALPHA_MAP_BYTE_BUDGET / bytesPerDab,
    ) + 1;
    const plan = planStudioDynamicBrushCoverageMarks({
      dabVariations: [Array.from(
        { length: firstRejectedDabCount },
        (_, index) => dab({
          index,
          x: 10 + index,
          sourceX: 10 + index,
          progress: index / Math.max(1, firstRejectedDabCount - 1),
        }),
      )],
      dynamics,
      dynamicSeed: 71,
      stroke: "#335577",
      stampGrid: 3,
      markBudget: firstRejectedDabCount,
    });

    expect(firstRejectedDabCount).toBe(65);
    expect(plan).toEqual({ ok: false, reason: "r8-grain-memory-budget" });
  });

  it("keeps a causal screen-dual wet wash as one full composed alpha-map command", () => {
    const dynamics = materializeStudioBrushPackDynamics("watercolor-wet-wash");
    if (!dynamics) throw new Error("missing watercolor-wet-wash dynamics");
    const plan = planStudioDynamicBrushCoverageMarks({
      dabVariations: [[dab({ size: 56, roundness: 0.78, angle: 18 })]],
      dynamics,
      dynamicSeed: 73,
      stroke: "#336699",
      stampGrid: 7,
      markBudget: 1_000,
    });

    expect(plan.ok).toBe(true);
    if (!plan.ok) throw new Error("expected textured wet-wash mark");
    expect(plan.marks).toHaveLength(1);
    expect(plan.marks[0]).toMatchObject({
      radiusX: 28,
      radiusY: 28 * 0.78,
      texture: {
        kind: "alpha-map",
      },
    });
    expect(plan.marks[0]!.falloff).toBeUndefined();
    expect(plan.marks[0]!.texture?.alphaMap.alphas.length).toBe(
      plan.marks[0]!.texture!.alphaMap.size ** 2,
    );
  });
}
