import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { STUDIO_MATERIAL_PRESSURE_MODEL_CANONICAL_V1 } from "./material-pressure-model";
import {
  createFxLuminousPolygonSlab,
  getFxLuminousPlanSlab,
  pushFxLuminousBodyQuad,
  pushFxLuminousCirclePolygon,
  truncateFxLuminousPolygonSlab,
} from "./studio-fx-luminous-polygon-slab";
import {
  createStudioFxLuminousRetainedPass,
  fillStudioFxLuminousRibbonPass,
  type StudioFxLuminousRibbonFillContext,
} from "./studio-fx-luminous-retained-path";
import {
  createStudioIncrementalFxLuminousRibbonBuilder,
  createStudioIncrementalFxPressurePathBuilder,
  planStudioFxBrushPressurePath,
  planStudioFxLuminousRibbonPass,
  studioFxLuminousRibbonPolygonCount,
  traceStudioFxLuminousRibbonPass,
  type StudioFxLuminousRibbonPassPlan,
} from "../workspace/fx-brush";

class TrackingPath2D {
  static instances = 0;
  static addPathCalls = 0;
  readonly commands: string[] = [];

  constructor() {
    TrackingPath2D.instances += 1;
  }

  addPath(other: TrackingPath2D): void {
    TrackingPath2D.addPathCalls += 1;
    this.commands.push(...other.commands);
  }

  moveTo(x: number, y: number): void {
    this.commands.push(`M${x},${y}`);
  }

  lineTo(x: number, y: number): void {
    this.commands.push(`L${x},${y}`);
  }

  closePath(): void {
    this.commands.push("Z");
  }
}

class TrackingFillContext {
  fillCalls = 0;
  lastCommands: string[] = [];
  private direct: string[] = [];

  beginPath(): void {
    this.direct = [];
  }

  moveTo(x: number, y: number): void {
    this.direct.push(`M${x},${y}`);
  }

  lineTo(x: number, y: number): void {
    this.direct.push(`L${x},${y}`);
  }

  closePath(): void {
    this.direct.push("Z");
  }

  fill(pathOrRule?: unknown): void {
    this.fillCalls += 1;
    this.lastCommands = pathOrRule instanceof TrackingPath2D
      ? [...pathOrRule.commands]
      : [...this.direct];
  }
}

function traceFromMaterialized(plan: StudioFxLuminousRibbonPassPlan): string[] {
  const cmds: string[] = [];
  for (const poly of plan.polygons) {
    const pts = poly.points;
    if (pts.length < 6) continue;
    cmds.push(`M${pts[0]!},${pts[1]!}`);
    for (let i = 2; i + 1 < pts.length; i += 2) {
      cmds.push(`L${pts[i]!},${pts[i + 1]!}`);
    }
    cmds.push("Z");
  }
  return cmds;
}

describe("luminous flat polygon slab", () => {
  let installed = false;
  let originalPath2D: unknown;

  beforeAll(() => {
    originalPath2D = (globalThis as Record<string, unknown>).Path2D;
    (globalThis as Record<string, unknown>).Path2D = TrackingPath2D;
    installed = true;
  });

  afterAll(() => {
    if (!installed) return;
    if (originalPath2D === undefined) {
      delete (globalThis as Record<string, unknown>).Path2D;
    } else {
      (globalThis as Record<string, unknown>).Path2D = originalPath2D;
    }
  });

  it("traces bit-for-bit identically without lazily materializing plan.polygons", () => {
    const pressurePath = planStudioFxBrushPressurePath({
      brushId: "soft-glow",
      points: [10, 20, 48, 36, 92, 18, 140, 42, 190, 24],
      pressures: [0.2, 0.7, 0.5, 0.9, 0.4],
      pressureModel: STUDIO_MATERIAL_PRESSURE_MODEL_CANONICAL_V1,
      tension: 0.3,
    });
    const plan = planStudioFxLuminousRibbonPass({
      brushId: "soft-glow",
      pressurePath,
      baseWidth: 16,
      passWidthScale: 3.4,
      passOpacity: 0.25,
      luminousCore: false,
    });
    const slab = getFxLuminousPlanSlab(plan);
    expect(slab).toBeDefined();
    expect(studioFxLuminousRibbonPolygonCount(plan)).toBeGreaterThan(4);

    const slabCommands: string[] = [];
    traceStudioFxLuminousRibbonPass(
      {
        moveTo: (x, y) => slabCommands.push(`M${x},${y}`),
        lineTo: (x, y) => slabCommands.push(`L${x},${y}`),
        closePath: () => slabCommands.push("Z"),
      },
      plan,
    );
    expect(slab!.frozenMaterialized).toBeNull();
    expect(slab!.materialized).toBeNull();

    expect(slabCommands).toEqual(traceFromMaterialized(plan));
    expect(slab!.frozenMaterialized).not.toBeNull();
    expect(Object.isFrozen(plan.polygons)).toBe(true);
    expect(Object.isFrozen(plan.polygons[0])).toBe(true);
    expect(Object.isFrozen(plan.polygons[0]!.points)).toBe(true);
  });

  it("handles tiny sub-0.01 radii consistently between slab tracing and materialized polygons", () => {
    const pressurePath = planStudioFxBrushPressurePath({
      brushId: "glow",
      points: [0, 0, 20, 0, 40, 12],
      pressures: [0.1, 0.1, 0.1],
      pressureModel: STUDIO_MATERIAL_PRESSURE_MODEL_CANONICAL_V1,
      tension: 0.2,
    });
    const plan = planStudioFxLuminousRibbonPass({
      brushId: "glow",
      pressurePath,
      baseWidth: 0.01,
      passWidthScale: 0.05,
      passOpacity: 0.5,
    });
    const slabCommands: string[] = [];
    traceStudioFxLuminousRibbonPass(
      {
        moveTo: (x, y) => slabCommands.push(`M${x},${y}`),
        lineTo: (x, y) => slabCommands.push(`L${x},${y}`),
        closePath: () => slabCommands.push("Z"),
      },
      plan,
    );
    expect(slabCommands).toEqual(traceFromMaterialized(plan));
  });

  it("skips Path2D addPath when stable prefix is empty and skips cloning when tail is empty", () => {
    TrackingPath2D.instances = 0;
    TrackingPath2D.addPathCalls = 0;
    const producer = createStudioIncrementalFxPressurePathBuilder();
    const builder = createStudioIncrementalFxLuminousRibbonBuilder();
    const retained = createStudioFxLuminousRetainedPass(builder);
    const fxInput = {
      brushId: "glow" as const,
      points: [0, 0, 30, 10, 60, 0, 90, 15],
      pressures: [0.4, 0.6, 0.8, 0.5],
      pressureModel: STUDIO_MATERIAL_PRESSURE_MODEL_CANONICAL_V1,
      tension: 0.3,
    };
    const plan = builder.append({
      brushId: "glow",
      pressurePath: producer.append(fxInput),
      producer,
      baseWidth: 12,
      passWidthScale: 2,
      passOpacity: 0.3,
    });
    const ctx = new TrackingFillContext();
    fillStudioFxLuminousRibbonPass(
      ctx as unknown as StudioFxLuminousRibbonFillContext,
      plan,
      retained,
    );
    expect(ctx.fillCalls).toBe(1);
    expect(TrackingPath2D.addPathCalls).toBe(0);
    expect(getFxLuminousPlanSlab(plan)?.materialized).toBeNull();

    // When a plan has no volatile tail beyond stablePolygonCount, fill reuses stablePath directly.
    const stableOnlyBuilder = {
      append: builder.append,
      generation: () => builder.generation(),
      stablePolygonCount: () => studioFxLuminousRibbonPolygonCount(plan),
    };
    const stableOnlyRetained = createStudioFxLuminousRetainedPass(stableOnlyBuilder);
    TrackingPath2D.instances = 0;
    TrackingPath2D.addPathCalls = 0;
    fillStudioFxLuminousRibbonPass(
      ctx as unknown as StudioFxLuminousRibbonFillContext,
      plan,
      stableOnlyRetained,
    );
    expect(TrackingPath2D.instances).toBe(1);
    expect(TrackingPath2D.addPathCalls).toBe(0);
    expect(ctx.fillCalls).toBe(2);
    expect(ctx.lastCommands).toEqual(traceFromMaterialized(plan));
  });

  it("truncates tails backward with exact counts and clamps negative targetPolygonCount to 0", () => {
    const slab = createFxLuminousPolygonSlab(4);
    pushFxLuminousBodyQuad(slab, 0, 0, 10, 0, 10, 4, 0, 4);
    pushFxLuminousCirclePolygon(slab, 10, 2, 2, "join");
    pushFxLuminousBodyQuad(slab, 10, 0, 20, 0, 20, 4, 10, 4);
    pushFxLuminousCirclePolygon(slab, 0, 2, 2, "start-cap");
    pushFxLuminousCirclePolygon(slab, 20, 2, 2, "end-cap");

    expect([slab.polygonCount, slab.bodyCount, slab.circleCount]).toEqual([5, 2, 3]);

    // Ignoring target >= currentCount preserves counts.
    truncateFxLuminousPolygonSlab(slab, 9);
    expect([slab.polygonCount, slab.bodyCount, slab.circleCount]).toEqual([5, 2, 3]);

    // Tail truncation drops start-cap, end-cap, and second body/join accurately.
    truncateFxLuminousPolygonSlab(slab, 2);
    expect([slab.polygonCount, slab.bodyCount, slab.circleCount]).toEqual([2, 1, 1]);

    // Negative target clamps safely to 0 without going negative.
    truncateFxLuminousPolygonSlab(slab, -5);
    expect([slab.polygonCount, slab.bodyCount, slab.circleCount]).toEqual([0, 0, 0]);
  });

  it("clamps retained.stablePolygonCount to plan polygonCount", () => {
    const producer = createStudioIncrementalFxPressurePathBuilder();
    const builder = createStudioIncrementalFxLuminousRibbonBuilder();
    const fxInput = {
      brushId: "glow" as const,
      points: [0, 0, 24, 0, 48, 12],
      pressures: [0.5, 0.5, 0.5],
      pressureModel: STUDIO_MATERIAL_PRESSURE_MODEL_CANONICAL_V1,
      tension: 0.3,
    };
    const plan = builder.append({
      brushId: "glow",
      pressurePath: producer.append(fxInput),
      producer,
      baseWidth: 12,
      passWidthScale: 1.5,
      passOpacity: 0.4,
    });
    const total = studioFxLuminousRibbonPolygonCount(plan);
    const overReportingRetained = createStudioFxLuminousRetainedPass({
      append: builder.append,
      generation: () => 1,
      stablePolygonCount: () => total + 99,
    });
    const ctx = new TrackingFillContext();
    fillStudioFxLuminousRibbonPass(
      ctx as unknown as StudioFxLuminousRibbonFillContext,
      plan,
      overReportingRetained,
    );
    expect(overReportingRetained.stablePolygonCount).toBe(total);
    expect(ctx.fillCalls).toBe(1);
  });
});
