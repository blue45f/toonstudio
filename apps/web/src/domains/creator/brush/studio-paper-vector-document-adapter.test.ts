import Module from "node:module";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { refineStudioDrawElementWithPaper } from "./studio-paper-vector-document-adapter";
import { studioPaperVectorDocumentIneligibilityReason } from "./studio-paper-vector-eligibility";
import {
  createStudioPaperVectorRefinementProvider,
  type StudioPaperVectorRefinementProvider,
} from "./studio-paper-vector-refinement-provider";

import type { DrawEl } from "../studio-element-model";

interface NodeModuleLoader {
  _load(request: string, parent: unknown, isMain: boolean): unknown;
}

const nodeModuleLoader = Module as unknown as NodeModuleLoader;
const originalNodeModuleLoad = nodeModuleLoader._load;

beforeAll(() => {
  nodeModuleLoader._load = function loadWithoutOptionalJsdom(
    request: string,
    parent: unknown,
    isMain: boolean,
  ): unknown {
    if (request === "jsdom") {
      throw new Error("Paper document adapter test omits optional jsdom");
    }
    return originalNodeModuleLoad.call(this, request, parent, isMain);
  };
});

afterAll(() => {
  nodeModuleLoader._load = originalNodeModuleLoad;
});

function provider(engineEpoch = 3): StudioPaperVectorRefinementProvider {
  const result = createStudioPaperVectorRefinementProvider({ engineEpoch });
  expect(result.status).toBe("ready");
  if (result.status !== "ready") throw new Error(result.reason);
  return result.provider;
}

function draw(overrides: Partial<DrawEl> = {}): DrawEl {
  return {
    id: "stroke-1",
    type: "draw",
    kind: "freehand",
    mode: "pen",
    points: [0, 0, 10, 10, 20, 0, 30, 10, 40, 0, 50, 10, 60, 0],
    stroke: "#102030",
    strokeWidth: 7,
    brush: "gpen",
    ...overrides,
  };
}

describe("studio Paper vector document adapter", () => {
  it("deterministically refines one open polyline and remaps pointer metadata by arc length", async () => {
    const refinementProvider = provider();
    const brushTip = { tiltEnabled: true, angleDeg: 23, roundness: 0.62 };
    const strokeStyle = {
      dash: "solid" as const,
      lineCap: "round" as const,
      arrowStart: "none" as const,
      arrowEnd: "none" as const,
    };
    // 단순화는 점이 줄어드는 결과만 돌려주므로, 지그재그의 변마다 점을 촘촘히 둔다.
    const along = <T,>(at: (share: number) => T): T[] => Array.from({ length: 121 }, (_, index) => at(index / 120));
    const zigzag = along((share) => [share * 60, 10 - Math.abs(((share * 60) % 20) - 10)]).flat();
    const source = draw({
      points: zigzag,
      name: "ink layer",
      groupId: "group-a",
      locked: true,
      opacity: 0.82,
      blendMode: "multiply",
      brushCatalogId: "core:gpen",
      brushCatalogName: "G pen",
      brushTip,
      strokeStyle,
      pressures: along((share) => 0.1 + 0.8 * share),
      tiltXs: along((share) => -30 + 60 * share),
      tiltYs: along((share) => 20 - 30 * share),
      twists: along((share) => (350 + 30 * share) % 360),
      tangentialPressures: along((share) => Math.sin(share * 6) / 2),
      speeds: along((share) => 1 + 6 * share),
    });
    const untouched = structuredClone(source);

    const first = await refineStudioDrawElementWithPaper({
      element: source,
      provider: refinementProvider,
      requestSequence: 1,
      engineEpoch: 3,
      refinement: { kind: "simplify", tolerance: 1 },
    });
    const second = await refineStudioDrawElementWithPaper({
      element: source,
      provider: refinementProvider,
      requestSequence: 2,
      engineEpoch: 3,
      refinement: { kind: "simplify", tolerance: 1 },
    });

    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);
    if (!first.ok || !second.ok) throw new Error("Expected successful refinements");
    expect(first.replacement).toEqual(second.replacement);
    expect(first.replacement).not.toBe(source);
    expect(first.replacement.points).not.toBe(source.points);
    expect(first.replacement.points.length).toBeGreaterThanOrEqual(4);
    expect(first.replacement.points.length).toBeLessThan(source.points.length);
    expect(first.replacement.points.length % 2).toBe(0);
    expect(first.replacement.points.slice(0, 2)).toEqual([0, 0]);
    expect(first.replacement.points.slice(-2)).toEqual([60, 0]);

    const outputPointCount = first.replacement.points.length / 2;
    expect(first.replacement.pressures).toHaveLength(outputPointCount);
    expect(first.replacement.tiltXs).toHaveLength(outputPointCount);
    expect(first.replacement.tiltYs).toHaveLength(outputPointCount);
    expect(first.replacement.twists).toHaveLength(outputPointCount);
    expect(first.replacement.tangentialPressures).toHaveLength(outputPointCount);
    expect(first.replacement.pressures?.[0]).toBe(0.1);
    expect(first.replacement.pressures?.at(-1)).toBe(0.9);
    expect(first.replacement.twists?.every((value) => value >= 0 && value < 360)).toBe(true);
    expect(first.replacement.speeds).toBeUndefined();

    expect(first.replacement).toMatchObject({
      id: "stroke-1",
      name: "ink layer",
      groupId: "group-a",
      locked: true,
      opacity: 0.82,
      blendMode: "multiply",
      brushCatalogId: "core:gpen",
      brushCatalogName: "G pen",
      stroke: "#102030",
      strokeWidth: 7,
      brush: "gpen",
    });
    expect(first.replacement.brushTip).toBe(brushTip);
    expect(first.replacement.strokeStyle).toBe(strokeStyle);
    expect(source).toEqual(untouched);
  });

  it("단순화해도 점이 줄지 않으면 있던 점 가운데서 고르고, 뺄 점이 없으면 받은 획을 그대로 돌려준다", async () => {
    const simplify = (element: DrawEl) => refineStudioDrawElementWithPaper({ element, provider: provider(), requestSequence: 1, engineEpoch: 3, refinement: { kind: "simplify", tolerance: 1 } });
    const corners = draw();
    expect(await simplify(corners)).toEqual({ ok: true, replacement: corners });
    const extra = draw({ points: [0, 0, 5, 5, 10, 10, 20, 0, 30, 10, 40, 0, 50, 10, 60, 0] });
    expect(await simplify(extra)).toMatchObject({ ok: true, replacement: { points: corners.points } });
  });

  it("accepts bounded smoothing but rejects geometry-changing brush semantics before Paper loads", async () => {
    const refinementProvider = provider();
    const smoothed = await refineStudioDrawElementWithPaper({
      element: draw({ brush: "marker" }),
      provider: refinementProvider,
      requestSequence: 1,
      engineEpoch: 3,
      refinement: {
        kind: "smooth",
        smoothing: { type: "catmull-rom", factor: 0.5 },
      },
    });
    expect(smoothed.ok).toBe(true);
    if (!smoothed.ok) throw new Error(smoothed.detail);
    expect(smoothed.replacement.points.length).toBeGreaterThan(4);

    const coldProvider = provider();
    const rejectedElements = [
      draw({ kind: "rect" }),
      draw({ mode: "eraser" }),
      draw({ fill: "#fff" }),
      draw({
        symmetry: {
          type: "vertical",
          centerX: 50,
          centerY: 50,
        },
      }),
      draw({ brush: "watercolor" }),
      draw({
        brush: "gpen",
        brushDynamics: {
          version: 1,
        } as DrawEl["brushDynamics"],
      }),
    ];
    for (const [index, element] of rejectedElements.entries()) {
      expect(studioPaperVectorDocumentIneligibilityReason(element)).not.toBeNull();
      await expect(refineStudioDrawElementWithPaper({
        element,
        provider: coldProvider,
        requestSequence: index + 1,
        engineEpoch: 3,
        refinement: { kind: "simplify", tolerance: 1 },
      })).resolves.toMatchObject({
        ok: false,
        reason: "ineligible-element",
      });
    }
    expect(coldProvider.snapshot()).toMatchObject({
      phase: "cold",
      paperLoaded: false,
      completed: 0,
      rejected: 0,
    });
  });

  it("손으로 그은 획의 떨림과 꺾임을 실제로 다듬고, 양 끝과 필압은 그대로 둔다", async () => {
    // 3px마다 점이 있고 위아래로 1.5px까지 떨린 획. 점을 모두 지나는 곡선으로는 떨림이 그대로 남는다.
    const points = Array.from({ length: 101 }, (_, index) => [
      100 + index * 3, 200 + 40 * Math.sin(index / 16) + 1.5 * Math.sin(index * 2.4),
    ]).flat();
    const pressures = Array.from({ length: 101 }, (_, index) => 0.2 + index * 0.006);
    const result = await refineStudioDrawElementWithPaper({
      element: draw({ points, pressures }),
      provider: provider(),
      requestSequence: 1,
      engineEpoch: 3,
      refinement: { kind: "smooth", strength: 0.4, smoothing: { type: "catmull-rom", factor: 0.5 } },
    });
    if (!result.ok) throw new Error(result.detail);
    const smoothed = result.replacement.points;
    /** 선이 방향을 바꾼 각도를 모두 더한 값. 떨린 선일수록 크다. */
    const turning = (path: readonly number[]) => {
      let total = 0;
      for (let at = 4; at < path.length; at += 2) {
        const before = Math.atan2(path[at - 1]! - path[at - 3]!, path[at - 2]! - path[at - 4]!);
        const after = Math.atan2(path[at + 1]! - path[at - 1]!, path[at]! - path[at - 2]!);
        total += Math.abs(Math.atan2(Math.sin(after - before), Math.cos(after - before)));
      }
      return total;
    };
    expect(turning(smoothed)).toBeLessThan(turning(points) / 5);
    expect(smoothed.slice(0, 2)).toEqual(points.slice(0, 2).map((value) => expect.closeTo(value, 3)));
    expect(smoothed.slice(-2)).toEqual(points.slice(-2).map((value) => expect.closeTo(value, 3)));
    expect(result.replacement.pressures?.at(0)).toBeCloseTo(0.2, 5);
    expect(result.replacement.pressures?.at(-1)).toBeCloseTo(0.8, 5);
  });

  it("fails closed for degenerate input and input/output geometry budgets", async () => {
    const refinementProvider = provider();

    await expect(refineStudioDrawElementWithPaper({
      element: draw({ points: [5, 5, 5, 5, 5, 5] }),
      provider: refinementProvider,
      requestSequence: 1,
      engineEpoch: 3,
      refinement: { kind: "simplify", tolerance: 1 },
    })).resolves.toMatchObject({
      ok: false,
      reason: "invalid-input",
    });

    await expect(refineStudioDrawElementWithPaper({
      element: draw({ points: [0, 0, 10] }),
      provider: refinementProvider,
      requestSequence: 2,
      engineEpoch: 3,
      refinement: { kind: "simplify", tolerance: 1 },
    })).resolves.toMatchObject({
      ok: false,
      reason: "invalid-input",
    });

    await expect(refineStudioDrawElementWithPaper({
      element: draw({ points: [0, 0, 10, 10, 20, 0] }),
      provider: refinementProvider,
      requestSequence: 3,
      engineEpoch: 3,
      refinement: { kind: "simplify", tolerance: 1 },
      limits: { maxInputPoints: 2 },
    })).resolves.toMatchObject({
      ok: false,
      reason: "budget-exceeded",
    });

    await expect(refineStudioDrawElementWithPaper({
      element: draw(),
      provider: refinementProvider,
      requestSequence: 4,
      engineEpoch: 3,
      refinement: {
        kind: "smooth",
        smoothing: { type: "catmull-rom", factor: 0.5 },
      },
      limits: { maxOutputPoints: 2 },
    })).resolves.toMatchObject({
      ok: false,
      reason: "budget-exceeded",
    });
  });

  it("propagates provider budget rejection without returning a partial replacement", async () => {
    const creation = createStudioPaperVectorRefinementProvider({
      engineEpoch: 3,
      limits: { maxOutputFlattenedPoints: 2 },
    });
    expect(creation.status).toBe("ready");
    if (creation.status !== "ready") throw new Error(creation.reason);

    await expect(refineStudioDrawElementWithPaper({
      element: draw(),
      provider: creation.provider,
      requestSequence: 1,
      engineEpoch: 3,
      refinement: {
        kind: "smooth",
        smoothing: { type: "catmull-rom", factor: 0.5 },
      },
    })).resolves.toMatchObject({
      ok: false,
      reason: "budget-exceeded",
      providerReason: "budget-exceeded",
    });
  });
});
