import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";
import {
  readStudioCuttoonEditorHostSource,
} from "./studio-cuttoon-editor/read-studio-cuttoon-editor-source";

import {
  normalizeStudioBrushDynamicsSettings,
  studioBrushDynamicsSettingsForBrushId,
  studioSoftFalloffLinearAccumulationProgramPin,
  STUDIO_DYNAMIC_BRUSH_DEPOSIT_PIPELINE_CAUSAL_V2,
} from "./brush/studio-brush-dynamics";
import {
  clearStudioBrushSoftFalloffStampCache,
  linearizeStudioBrushSoftFalloffCoverageAlpha,
  studioBrushSoftFalloffStampCacheStats,
  STUDIO_BRUSH_SOFT_FALLOFF_LINEAR_ACCUMULATION_TONE,
  STUDIO_BRUSH_SOFT_FALLOFF_STAMP_GUTTER_PIXELS,
  STUDIO_BRUSH_SOFT_FALLOFF_STAMP_RESOLUTION,
  type StudioBrushSoftFalloffStampTone,
} from "./brush/studio-brush-soft-falloff-stamp";
import { studioBrushTextureStampCacheStats } from "./brush/studio-brush-textured-stamp";
import {
  clearStudioDynamicCoverageCommittedCache,
  disposeStudioDynamicCoverageCommittedCache,
  planStudioDynamicBrushCoverageMarks,
  renderStudioDynamicBrushCoverage,
  renderStudioDynamicBrushCoverageMark,
  renderStudioDynamicBrushLegacyMarks,
  resolveStudioDynamicCoverageCommittedCacheByteBudget,
  studioDynamicCoverageCommittedCacheStats,
  STUDIO_DYNAMIC_COVERAGE_COMMITTED_CACHE_BYTE_BUDGET,
  STUDIO_DYNAMIC_COVERAGE_COMMITTED_CACHE_MOBILE_BYTE_BUDGET,
  type StudioCoverageSurface,
  type StudioDynamicBrushCoverageMark,
} from "./studio-dynamic-brush-coverage-renderer";

import {
  RecordingSurface,
  RecordingDestination,
  AlphaOracleSurface,
  AlphaOracleDestination,
  surfaceFactory,
  mark,
  dab,
} from "./__fixtures__/studio-brush-coverage.test-fixture";

import { registerCoverageTextureTests } from "./__fixtures__/studio-brush-coverage-textures.test-support";
import { registerCoverageStreamingTests } from "./__fixtures__/studio-brush-coverage-streaming.test-support";

describe("studio dynamic brush bounded coverage renderer", () => {
  registerCoverageTextureTests();

  it("deposits flow locally and applies inherited × stroke opacity once at tile composite", () => {
    const destination = new RecordingDestination();
    const surfaces: RecordingSurface[] = [];
    const marks = [
      mark(),
      mark({ x: 12, alpha: 0.25 }),
    ];
    const result = renderStudioDynamicBrushCoverage(destination, marks, {
      activeDraft: false,
      opacity: 0.4,
      surfaceFactory: surfaceFactory(surfaces),
    });

    expect(result).toMatchObject({ status: "rendered", scale: 2, tileCount: 1 });
    expect(surfaces).toHaveLength(1);
    expect(surfaces[0]!.context.fills.map(({ alpha }) => alpha)).toEqual([0.5, 0.25]);
    expect(destination.draws).toHaveLength(1);
    expect(destination.draws[0]!.alpha).toBeCloseTo(0.8 * 0.4, 12);
    expect(destination.globalAlpha).toBe(0.8);
  });

  it("keeps bounded overlap alpha at 0.375 instead of legacy per-dab 0.4375", () => {
    const marks = [
      mark({ x: 96, y: 96, radiusX: 8, radiusY: 8, angleRadians: 0, alpha: 0.5 }),
      mark({ x: 96, y: 96, radiusX: 8, radiusY: 8, angleRadians: 0, alpha: 0.5 }),
    ];
    const factory = (width: number, height: number) => (
      new AlphaOracleSurface(width, height) as unknown as StudioCoverageSurface
    );
    clearStudioDynamicCoverageCommittedCache();
    for (const physicalScale of [1, 12]) {
      const first = new AlphaOracleDestination();
      first._context.getTransform = () => ({
        a: physicalScale,
        b: 0,
        c: 0,
        d: physicalScale,
        e: 0,
        f: 0,
      }) as DOMMatrix;
      const firstResult = renderStudioDynamicBrushCoverage(first, marks, {
        activeDraft: false,
        opacity: 0.5,
        surfaceFactory: factory,
        committedCacheKey: `alpha-oracle:${physicalScale}`,
      });
      expect(firstResult).toMatchObject({
        status: "rendered",
        scale: physicalScale > 4 ? 4 : physicalScale,
        tileCount: 1,
      });
      // Local coverage: .5 source-over .5 = .75; stroke opacity is then applied once.
      expect(first.alpha).toBeCloseTo(0.375, 12);

      const replay = new AlphaOracleDestination();
      replay._context.getTransform = first._context.getTransform;
      const replayResult = renderStudioDynamicBrushCoverage(replay, marks, {
        activeDraft: false,
        opacity: 0.5,
        surfaceFactory: factory,
        committedCacheKey: `alpha-oracle:${physicalScale}`,
      });
      expect(replayResult).toEqual(firstResult);
      expect(replay.alpha).toBeCloseTo(0.375, 12);
    }

    const legacy = new AlphaOracleDestination();
    renderStudioDynamicBrushLegacyMarks(legacy, marks, 0.5);
    // Frozen legacy semantics multiply opacity into both dabs: .25 over .25 = .4375.
    expect(legacy.alpha).toBeCloseTo(0.4375, 12);
    expect(0.375).not.toBeCloseTo(legacy.alpha, 12);
    clearStudioDynamicCoverageCommittedCache();
  });

  it("uses a lower committed-cache ceiling for coarse-pointer and low-memory devices", () => {
    expect(resolveStudioDynamicCoverageCommittedCacheByteBudget({
      coarsePointer: false,
      deviceMemoryGb: 8,
    })).toBe(STUDIO_DYNAMIC_COVERAGE_COMMITTED_CACHE_BYTE_BUDGET);
    expect(resolveStudioDynamicCoverageCommittedCacheByteBudget({
      coarsePointer: true,
      deviceMemoryGb: 8,
    })).toBe(STUDIO_DYNAMIC_COVERAGE_COMMITTED_CACHE_MOBILE_BYTE_BUDGET);
    expect(resolveStudioDynamicCoverageCommittedCacheByteBudget({
      coarsePointer: false,
      deviceMemoryGb: 4,
    })).toBe(STUDIO_DYNAMIC_COVERAGE_COMMITTED_CACHE_MOBILE_BYTE_BUDGET);
    expect(resolveStudioDynamicCoverageCommittedCacheByteBudget({
      coarsePointer: false,
      deviceMemoryGb: null,
    })).toBe(STUDIO_DYNAMIC_COVERAGE_COMMITTED_CACHE_BYTE_BUDGET);
  });

  it("reuses immutable committed coverage tiles across retained layer redraws", () => {
    clearStudioDynamicCoverageCommittedCache();
    const cacheKey = "draw-stroke-1";
    const marks = [
      mark(),
      mark({ x: 12, alpha: 0.25 }),
    ];
    const surfaces: RecordingSurface[] = [];
    const factory = surfaceFactory(surfaces);
    const firstDestination = new RecordingDestination();
    const secondDestination = new RecordingDestination();

    const first = renderStudioDynamicBrushCoverage(firstDestination, marks, {
      activeDraft: false,
      opacity: 0.4,
      surfaceFactory: factory,
      committedCacheKey: cacheKey,
    });
    const second = renderStudioDynamicBrushCoverage(
      secondDestination,
      marks.map((candidate) => ({
        ...candidate,
        ...(candidate.falloff ? { falloff: { ...candidate.falloff } } : {}),
      })),
      {
        activeDraft: false,
        opacity: 0.4,
        surfaceFactory: factory,
        committedCacheKey: cacheKey,
      },
    );

    expect(first).toMatchObject({ status: "rendered", scale: 2, tileCount: 1 });
    expect(second).toEqual(first);
    expect(surfaces).toHaveLength(1);
    expect(surfaces[0]!.context.fills).toHaveLength(2);
    expect(firstDestination.draws).toHaveLength(1);
    expect(secondDestination.draws).toHaveLength(1);
    expect(studioDynamicCoverageCommittedCacheStats()).toEqual({
      bytes: 260 * 260 * 4,
      entries: 1,
      tiles: 1,
    });

    clearStudioDynamicCoverageCommittedCache();
    expect(studioDynamicCoverageCommittedCacheStats()).toEqual({
      bytes: 0,
      entries: 0,
      tiles: 0,
    });
    expect(surfaces[0]).toMatchObject({ width: 1, height: 1 });
  });

  it("uses rectangular texture bounds so rotated opaque corner pixels reach adjacent tiles", () => {
    clearStudioDynamicCoverageCommittedCache();
    const dynamics = normalizeStudioBrushDynamicsSettings({
      depositPipeline: STUDIO_DYNAMIC_BRUSH_DEPOSIT_PIPELINE_CAUSAL_V2,
      tip: { shape: "grain", softness: 0.1, alphaMapSize: 24 },
      grain: { amount: 0 },
      taper: { enabled: false },
    });
    const plan = planStudioDynamicBrushCoverageMarks({
      dabVariations: [[dab({
        x: 230,
        y: 128,
        sourceX: 230,
        sourceY: 128,
        size: 40,
        angle: 45,
      })]],
      dynamics,
      dynamicSeed: 5,
      stroke: "#336699",
      stampGrid: 3,
      markBudget: 1,
    });
    expect(plan.ok).toBe(true);
    if (!plan.ok) throw new Error("expected texture mark");

    const destination = new RecordingDestination();
    destination._context.getTransform = () => ({
      a: 1,
      b: 0,
      c: 0,
      d: 1,
      e: 0,
      f: 0,
    }) as DOMMatrix;
    const surfaces: RecordingSurface[] = [];
    const result = renderStudioDynamicBrushCoverage(destination, plan.marks, {
      activeDraft: true,
      opacity: 1,
      surfaceFactory: surfaceFactory(surfaces),
    });

    expect(result).toMatchObject({
      status: "rendered",
      scale: 1,
      tileCount: 2,
      tileMarkReferences: 2,
    });
    expect(studioBrushTextureStampCacheStats()).toMatchObject({
      entries: 2,
      maskEntries: 1,
      tintEntries: 1,
      scratchSurfaces: 1,
      surfaceAllocations: 3,
    });
  });

  it("reuses committed textured tiles for equal immutable alpha-map revisions", () => {
    clearStudioDynamicCoverageCommittedCache();
    const dynamics = normalizeStudioBrushDynamicsSettings({
      depositPipeline: STUDIO_DYNAMIC_BRUSH_DEPOSIT_PIPELINE_CAUSAL_V2,
      tip: { shape: "bristle", softness: 0.25, alphaMapSize: 24 },
      grain: { amount: 0 },
      taper: { enabled: false },
    });
    const plan = planStudioDynamicBrushCoverageMarks({
      dabVariations: [[dab({ x: 100, y: 100, size: 32, angle: 17 })]],
      dynamics,
      dynamicSeed: 5,
      stroke: "#336699",
      stampGrid: 3,
      markBudget: 1,
    });
    expect(plan.ok).toBe(true);
    if (!plan.ok) throw new Error("expected texture mark");
    const firstMark = plan.marks[0]!;
    const firstMap = firstMark.texture!.alphaMap;
    const replayMarks: readonly StudioDynamicBrushCoverageMark[] = [{
      ...firstMark,
      texture: {
        kind: "alpha-map",
        alphaMap: {
          ...firstMap,
          alphas: new Float32Array(firstMap.alphas),
        },
      },
    }];
    const surfaces: RecordingSurface[] = [];
    const factory = surfaceFactory(surfaces);
    const first = renderStudioDynamicBrushCoverage(
      new RecordingDestination(),
      plan.marks,
      {
        activeDraft: false,
        opacity: 1,
        surfaceFactory: factory,
        committedCacheKey: "textured-replay",
      },
    );
    const replay = renderStudioDynamicBrushCoverage(
      new RecordingDestination(),
      replayMarks,
      {
        activeDraft: false,
        opacity: 1,
        surfaceFactory: factory,
        committedCacheKey: "textured-replay",
      },
    );

    expect(first).toMatchObject({ status: "rendered", tileCount: 1 });
    expect(replay).toEqual(first);
    // One tile plus an immutable alpha mask and one reusable tint scratch; replay allocates none.
    expect(surfaces).toHaveLength(3);
    expect(studioBrushTextureStampCacheStats()).toMatchObject({
      entries: 1,
      maskEntries: 1,
      tintEntries: 0,
      scratchSurfaces: 1,
      surfaceAllocations: 2,
    });
  });

  it("disposes every document-owned backing surface at the Studio lifecycle boundary", () => {
    clearStudioDynamicCoverageCommittedCache();
    clearStudioBrushSoftFalloffStampCache();
    const surfaces: RecordingSurface[] = [];
    const factory = surfaceFactory(surfaces);
    for (const committedCacheKey of ["document-a:stroke-1", "document-a:stroke-2"]) {
      expect(renderStudioDynamicBrushCoverage(
        new RecordingDestination(),
        [mark({ x: committedCacheKey.endsWith("1") ? 10 : 300 })],
        {
          activeDraft: false,
          opacity: 1,
          surfaceFactory: factory,
          committedCacheKey,
        },
      ).status).toBe("rendered");
    }

    expect(studioDynamicCoverageCommittedCacheStats()).toMatchObject({
      entries: 2,
      tiles: 2,
    });
    expect(surfaces.every((surface) => surface.width > 1 && surface.height > 1)).toBe(true);

    const falloffMark = mark({
      falloff: { kind: "analytic-radial", exponent: 3.2 },
    });
    expect(renderStudioDynamicBrushCoverage(
      new RecordingDestination(),
      [falloffMark],
      {
        activeDraft: false,
        opacity: 1,
        surfaceFactory: factory,
        committedCacheKey: "document-a:soft-stroke",
      },
    ).status).toBe("rendered");
    expect(studioBrushSoftFalloffStampCacheStats()).toMatchObject({
      entries: 1,
      tintedEntries: 1,
      scratchSurfaces: 0,
      surfaceAllocations: 2,
    });

    disposeStudioDynamicCoverageCommittedCache();

    expect(studioDynamicCoverageCommittedCacheStats()).toEqual({
      bytes: 0,
      entries: 0,
      tiles: 0,
    });
    expect(surfaces).toHaveLength(5);
    expect(surfaces.every((surface) => surface.width === 1 && surface.height === 1)).toBe(true);
    expect(studioBrushSoftFalloffStampCacheStats()).toEqual({
      entries: 0,
      tintedEntries: 0,
      scratchSurfaces: 0,
      bytes: 0,
      surfaceAllocations: 0,
      hits: 0,
      misses: 0,
      tintedHits: 0,
      tintPasses: 0,
    });
  });

  it("binds cache disposal to the keyed editor work/auth lifecycle", () => {
    const studioPageSource = readStudioCuttoonEditorHostSource();
    // The keyed lifecycle teardown moved out of the host into the raster publication runtime hook;
    // the host still owns the component the hook is keyed by.
    const rasterPublicationSource = readFileSync(
      new URL(
        "./studio-cuttoon-editor/runtime/useStudioRasterPublicationRuntime.ts",
        import.meta.url,
      ),
      "utf8",
    );

    expect(studioPageSource).toContain("function StudioCuttoonEditor(");
    expect(rasterPublicationSource).toContain(
      "disposeStudioDynamicCoverageCommittedCache();",
    );
    expect(rasterPublicationSource.indexOf("disposeStudioDynamicCoverageCommittedCache();"))
      .toBeGreaterThan(rasterPublicationSource.indexOf("useLayoutEffect(() => () => {"));
  });

  it("uses identical 2x live and committed surface scale at the handoff", () => {
    const marks = [mark()];
    const activeDestination = new RecordingDestination();
    const committedDestination = new RecordingDestination();
    const active = renderStudioDynamicBrushCoverage(activeDestination, marks, {
      activeDraft: true,
      opacity: 0.6,
      surfaceFactory: surfaceFactory([]),
    });
    const committed = renderStudioDynamicBrushCoverage(committedDestination, marks, {
      activeDraft: false,
      opacity: 0.6,
      surfaceFactory: surfaceFactory([]),
    });

    expect(active).toMatchObject({ status: "rendered", scale: 2, tileCount: 1 });
    expect(committed).toMatchObject({ status: "rendered", scale: 2, tileCount: 1 });
    expect(activeDestination.draws[0]?.args).toEqual(committedDestination.draws[0]?.args);
  });

  registerCoverageStreamingTests();
});

describe("studio dynamic brush soft-falloff linear-accumulation tone", () => {
  const legacyMaskOracleByte = (x: number, y: number, exponent: number): number => {
    const surfaceSize = STUDIO_BRUSH_SOFT_FALLOFF_STAMP_RESOLUTION
      + STUDIO_BRUSH_SOFT_FALLOFF_STAMP_GUTTER_PIXELS * 2;
    const centre = surfaceSize / 2;
    const unitRadius = STUDIO_BRUSH_SOFT_FALLOFF_STAMP_RESOLUTION / 2;
    const radius = Math.hypot(
      (x + 0.5 - centre) / unitRadius,
      (y + 0.5 - centre) / unitRadius,
    );
    const coverage = radius < 1 ? Math.pow(1 - radius, exponent) : 0;
    return Math.min(255, Math.max(0, Math.round(coverage * 255)));
  };
  const linearMaskOracleByte = (x: number, y: number, exponent: number): number => {
    const surfaceSize = STUDIO_BRUSH_SOFT_FALLOFF_STAMP_RESOLUTION
      + STUDIO_BRUSH_SOFT_FALLOFF_STAMP_GUTTER_PIXELS * 2;
    const centre = surfaceSize / 2;
    const unitRadius = STUDIO_BRUSH_SOFT_FALLOFF_STAMP_RESOLUTION / 2;
    const radius = Math.hypot(
      (x + 0.5 - centre) / unitRadius,
      (y + 0.5 - centre) / unitRadius,
    );
    const coverage = radius < 1 ? Math.pow(1 - radius, exponent) : 0;
    return Math.min(255, Math.max(0, Math.round(
      linearizeStudioBrushSoftFalloffCoverageAlpha(coverage) * 255,
    )));
  };

  it("mints the versioned tone only from the exact fresh-authoring pin", () => {
    const pinned = studioBrushDynamicsSettingsForBrushId("airbrush");
    if (!pinned) throw new Error("missing airbrush dynamics");
    expect(pinned.softFalloffLinearProgram).toEqual(
      studioSoftFalloffLinearAccumulationProgramPin(),
    );
    const plan = (dynamics: typeof pinned) => planStudioDynamicBrushCoverageMarks({
      dabVariations: [[
        dab({ size: 48 }),
        dab({ index: 1, x: 26, y: 24, sourceX: 26, sourceY: 24, size: 44 }),
      ]],
      dynamics,
      dynamicSeed: 42,
      stroke: "#336699",
      stampGrid: 7,
      markBudget: 8,
    });

    const pinnedPlan = plan(pinned);
    expect(pinnedPlan.ok).toBe(true);
    if (!pinnedPlan.ok) throw new Error("expected pinned analytic marks");
    expect(pinnedPlan.marks.length).toBeGreaterThan(0);
    for (const plannedMark of pinnedPlan.marks) {
      expect(plannedMark.falloff).toMatchObject({
        kind: "analytic-radial",
        tone: STUDIO_BRUSH_SOFT_FALLOFF_LINEAR_ACCUMULATION_TONE,
      });
    }

    // A persisted pre-wave snapshot is the same settings without the pin: it must plan the exact
    // historical marks — the pin changes ONLY the versioned tone tag, never geometry or alpha.
    const legacyPlan = plan(normalizeStudioBrushDynamicsSettings({
      ...pinned,
      softFalloffLinearProgram: undefined,
    }));
    expect(legacyPlan.ok).toBe(true);
    if (!legacyPlan.ok) throw new Error("expected legacy analytic marks");
    expect(legacyPlan.marks.every(
      (candidate) => candidate.falloff?.tone === undefined,
    )).toBe(true);
    expect(pinnedPlan.marks.map((candidate) => ({
      ...candidate,
      falloff: {
        kind: candidate.falloff!.kind,
        exponent: candidate.falloff!.exponent,
      },
    }))).toEqual(legacyPlan.marks);
  });

  it("mints the tone on both halves of the decomposed legacy screen dual", () => {
    const dynamics = normalizeStudioBrushDynamicsSettings({
      softFalloffLinearProgram: studioSoftFalloffLinearAccumulationProgramPin(),
      tip: { shape: "soft", softness: 0.82 },
      grain: { amount: 0 },
      taper: { enabled: false },
      dualBrush: {
        enabled: true,
        tip: { shape: "soft", softness: 0.6 },
        blendMode: "screen",
        sizeRatio: 0.8,
      },
    });
    const plan = planStudioDynamicBrushCoverageMarks({
      dabVariations: [[dab({ size: 48 })]],
      dynamics,
      dynamicSeed: 42,
      stroke: "#336699",
      stampGrid: 7,
      markBudget: 8,
    });

    expect(plan.ok).toBe(true);
    if (!plan.ok) throw new Error("expected decomposed dual marks");
    expect(plan.marks).toHaveLength(2);
    expect(plan.marks.every((candidate) => (
      candidate.falloff?.kind === "analytic-radial"
      && candidate.falloff.tone === STUDIO_BRUSH_SOFT_FALLOFF_LINEAR_ACCUMULATION_TONE
    ))).toBe(true);
  });

  it("keeps tone-less marks on the byte-identical legacy mask and gives the tone its own", () => {
    clearStudioBrushSoftFalloffStampCache();
    const exponent = 3.2;
    const surfaces: RecordingSurface[] = [];
    const factory = surfaceFactory(surfaces);
    const destination = new RecordingDestination();

    renderStudioDynamicBrushCoverageMark(
      destination,
      mark({ falloff: { kind: "analytic-radial", exponent } }),
      1,
      factory,
    );
    const legacyMask = surfaces.find(
      ({ context }) => context.imagePixels.length > 0,
    );
    if (!legacyMask) throw new Error("expected a legacy mask surface");
    const centreRow = Math.floor(legacyMask.width / 2);
    const alphaAt = (surface: RecordingSurface, x: number): number =>
      surface.context.imagePixels[(centreRow * surface.width + x) * 4 + 3]!;
    for (let x = 0; x < legacyMask.width; x += 1) {
      expect(alphaAt(legacyMask, x)).toBe(
        legacyMaskOracleByte(x, centreRow, exponent),
      );
    }
    expect(studioBrushSoftFalloffStampCacheStats()).toMatchObject({ entries: 1 });

    renderStudioDynamicBrushCoverageMark(
      destination,
      mark({
        falloff: {
          kind: "analytic-radial",
          exponent,
          tone: STUDIO_BRUSH_SOFT_FALLOFF_LINEAR_ACCUMULATION_TONE,
        },
      }),
      1,
      factory,
    );
    const linearMask = surfaces.find(
      (surface) => surface !== legacyMask && surface.context.imagePixels.length > 0,
    );
    if (!linearMask) throw new Error("expected a separate linear mask surface");
    expect(studioBrushSoftFalloffStampCacheStats()).toMatchObject({ entries: 2 });
    let midTexels = 0;
    for (let x = 0; x < linearMask.width; x += 1) {
      const linearByte = linearMaskOracleByte(x, centreRow, exponent);
      expect(alphaAt(linearMask, x)).toBe(linearByte);
      const legacyByte = legacyMaskOracleByte(x, centreRow, exponent);
      if (legacyByte > 13 && legacyByte < 242) {
        midTexels += 1;
        expect(linearByte).toBeLessThan(legacyByte);
      }
    }
    expect(midTexels).toBeGreaterThan(16);
  });

  it("fails closed instead of substituting a mask for an unknown tone", () => {
    const destination = new RecordingDestination();
    expect(() => renderStudioDynamicBrushCoverageMark(
      destination,
      mark({
        falloff: {
          kind: "analytic-radial",
          exponent: 3.2,
          tone: "linear-accumulation-v2" as unknown as StudioBrushSoftFalloffStampTone,
        },
      }),
      1,
      surfaceFactory([]),
    )).toThrow("studio-brush-soft-falloff-stamp-unavailable");
    expect(destination.draws).toHaveLength(0);
  });

  it("invalidates a committed coverage entry whose marks change only in tone", () => {
    clearStudioDynamicCoverageCommittedCache();
    clearStudioBrushSoftFalloffStampCache();
    const surfaces: RecordingSurface[] = [];
    const factory = surfaceFactory(surfaces);
    const committedCacheKey = "document-a:soft-linear-upgrade";
    const legacyMarks = [mark({
      x: 64,
      y: 64,
      radiusX: 8,
      radiusY: 8,
      angleRadians: 0,
      falloff: { kind: "analytic-radial", exponent: 3.2 },
    })];

    expect(renderStudioDynamicBrushCoverage(
      new RecordingDestination(),
      legacyMarks,
      { activeDraft: false, opacity: 1, surfaceFactory: factory, committedCacheKey },
    ).status).toBe("rendered");
    const firstRenderSurfaces = surfaces.length;
    const legacyTiles = surfaces.filter(
      ({ context }) => context.imageDraws.length > 0 && context.rectFills === 0,
    );
    expect(legacyTiles.length).toBeGreaterThan(0);

    // Identical marks replay from the retained entry without allocating.
    expect(renderStudioDynamicBrushCoverage(
      new RecordingDestination(),
      legacyMarks.map((candidate) => ({
        ...candidate,
        falloff: { ...candidate.falloff! },
      })),
      { activeDraft: false, opacity: 1, surfaceFactory: factory, committedCacheKey },
    ).status).toBe("rendered");
    expect(surfaces).toHaveLength(firstRenderSurfaces);

    // The same stroke re-planned under the pin differs only in tone: the retained sRGB tiles
    // must be discarded and re-rendered from the linear mask, never served stale.
    expect(renderStudioDynamicBrushCoverage(
      new RecordingDestination(),
      legacyMarks.map((candidate) => ({
        ...candidate,
        falloff: {
          ...candidate.falloff!,
          tone: STUDIO_BRUSH_SOFT_FALLOFF_LINEAR_ACCUMULATION_TONE,
        },
      })),
      { activeDraft: false, opacity: 1, surfaceFactory: factory, committedCacheKey },
    ).status).toBe("rendered");
    expect(surfaces.length).toBeGreaterThan(firstRenderSurfaces);
    expect(studioDynamicCoverageCommittedCacheStats()).toMatchObject({ entries: 1 });
    expect(legacyTiles.every(
      (surface) => surface.width === 1 && surface.height === 1,
    )).toBe(true);
    expect(studioBrushSoftFalloffStampCacheStats()).toMatchObject({ entries: 2 });

    clearStudioDynamicCoverageCommittedCache();
    clearStudioBrushSoftFalloffStampCache();
  });

  it("restores tile transform and smoothing flags when a mark draw throws mid-tile", () => {
    clearStudioDynamicCoverageCommittedCache();
    let matrix = [1, 0, 0, 1, 0, 0];
    let drawThrew = false;
    const tileCtx = {
      imageSmoothingEnabled: false,
      imageSmoothingQuality: "low" as ImageSmoothingQuality,
      globalAlpha: 1,
      globalCompositeOperation: "source-over" as GlobalCompositeOperation,
      fillStyle: "#000000",
      getTransform: () => ({ a: matrix[0]!, b: matrix[1]!, c: matrix[2]!, d: matrix[3]!, e: matrix[4]!, f: matrix[5]! }),
      setTransform: (a: number, b: number, c: number, d: number, e: number, f: number) => {
        matrix = [a, b, c, d, e, f];
      },
      clearRect: () => undefined,
      save: () => undefined,
      restore: () => undefined,
      translate: () => undefined,
      rotate: () => undefined,
      scale: () => undefined,
      beginPath: () => undefined,
      arc: () => undefined,
      fill: () => undefined,
      fillRect: () => undefined,
      createImageData: (w: number, h: number) => ({ width: w, height: h, colorSpace: "srgb", data: new Uint8ClampedArray(w * h * 4) }) as ImageData,
      putImageData: () => undefined,
      drawImage: () => {
        if (tileCtx.globalCompositeOperation !== "copy") {
          drawThrew = true;
          throw new Error("tile-mark-draw-boom");
        }
      },
    };
    const throwingFactory = (w: number, h: number) => ({
      width: w,
      height: h,
      getContext: () => tileCtx,
    }) as unknown as StudioCoverageSurface;
    const res = renderStudioDynamicBrushCoverage(
      new RecordingDestination(),
      [mark({ x: 10, y: 10, falloff: { kind: "analytic-radial", exponent: 2 } })],
      { activeDraft: false, opacity: 1, surfaceFactory: throwingFactory },
    );
    expect(drawThrew).toBe(true);
    expect(res.status).toBe("unavailable");
    expect(matrix).toEqual([2, 0, 0, 2, 2, 2]);
    expect(tileCtx.imageSmoothingEnabled).toBe(false);
    expect(tileCtx.imageSmoothingQuality).toBe("low");
    clearStudioDynamicCoverageCommittedCache();
    clearStudioBrushSoftFalloffStampCache();
  });

  it("rejects in-place mutated invalid marks even when the same array ref is already cached", () => {
    clearStudioDynamicCoverageCommittedCache();
    const cacheKey = "mutated-ref-stroke";
    const mutableMark = mark({ x: 10, y: 10 });
    const marks = [mutableMark];
    const factory = surfaceFactory([]);

    const first = renderStudioDynamicBrushCoverage(new RecordingDestination(), marks, {
      activeDraft: false,
      opacity: 0.8,
      surfaceFactory: factory,
      committedCacheKey: cacheKey,
    });
    expect(first.status).toBe("rendered");

    (mutableMark as { x: number }).x = Number.NaN;
    const second = renderStudioDynamicBrushCoverage(new RecordingDestination(), marks, {
      activeDraft: false,
      opacity: 0.8,
      surfaceFactory: factory,
      committedCacheKey: cacheKey,
    });
    expect(second).toEqual({ status: "rejected", reason: "invalid-mark" });
    clearStudioDynamicCoverageCommittedCache();
  });

  it("deduplicates candidate raster scales cleanly across boundary physical transforms", () => {
    clearStudioDynamicCoverageCommittedCache();
    for (const [physicalScale, expectedScale] of [
      [0.5, 1],
      [1, 1],
      [1 + 1e-10, 1 + 1e-10],
      [2, 2],
      [2.5, 2.5],
      [4, 4],
      [8, 4],
    ] as const) {
      const destination = new RecordingDestination();
      destination._context.getTransform = () => ({
        a: physicalScale,
        b: 0,
        c: 0,
        d: physicalScale,
        e: 0,
        f: 0,
      }) as DOMMatrix;
      const result = renderStudioDynamicBrushCoverage(destination, [mark({ x: 64, y: 64 })], {
        activeDraft: true,
        opacity: 1,
        surfaceFactory: surfaceFactory([]),
      });
      expect(result).toMatchObject({ status: "rendered", scale: expectedScale });
    }
    disposeStudioDynamicCoverageCommittedCache();
    disposeStudioDynamicCoverageCommittedCache();
    expect(studioDynamicCoverageCommittedCacheStats()).toEqual({ bytes: 0, entries: 0, tiles: 0 });
  });
});
