import { describe, expect, it } from "vitest";

import { DEFAULT_SHAPE_PARAMS } from "../brush/studio-stroke-shapes";
import { DEFAULT_PATTERN_SPEC } from "../workspace/pattern-fill";

import { createStudioSkiaDocumentHitIndex } from "./studio-skia-document-hit-index";

import type { DrawEl, El } from "../studio-element-model";

function image(
  id: string,
  x: number,
  y: number,
  width = 40,
  height = 30,
  rotation = 0,
): El {
  return {
    id,
    type: "image",
    src: `data:image/png;base64,${id}`,
    x,
    y,
    width,
    height,
    rotation,
  } as El;
}

function stroke(id: string, points: number[], width = 2): El {
  return {
    id,
    type: "draw",
    kind: "freehand",
    points,
    stroke: "#000000",
    strokeWidth: width,
  } as El;
}

describe("retained Skia document hit index", () => {
  it("resolves the topmost exact element and ignores hidden content", () => {
    const runtime = createStudioSkiaDocumentHitIndex();
    const back = image("back", 10, 10);
    const front = image("front", 10, 10);
    runtime.sync([back, { ...front, hidden: true }]);
    expect(runtime.resolve({ x: 20, y: 20 }, 1)?.id).toBe("back");
    runtime.sync([back, front]);
    expect(runtime.resolve({ x: 20, y: 20 }, 1)?.id).toBe("front");
    runtime.dispose();
  });

  it("does not accept empty space inside a diagonal stroke bounding box", () => {
    const runtime = createStudioSkiaDocumentHitIndex();
    runtime.sync([stroke("diagonal", [0, 0, 100, 100])]);
    expect(runtime.resolve({ x: 50, y: 50 }, 1)?.id).toBe("diagonal");
    expect(runtime.resolve({ x: 50, y: 0 }, 1)).toBeNull();
    runtime.dispose();
  });

  it.each<readonly [string, Partial<DrawEl>, readonly [number, number], readonly [number, number]]>([
    ["사각형", { kind: "rect" }, [90, 20], [200, 50]],
    ["모서리가 둥근 사각형", { kind: "rect", shapeParams: { ...DEFAULT_SHAPE_PARAMS, cornerRadius: 40 } }, [60, 15], [5, 5]],
    ["타원", { kind: "ellipse" }, [70, 15], [97, 3]],
    ["삼각형", { kind: "triangle" }, [50, 40], [20, 20]],
    ["마름모", { kind: "polygon", shapeParams: { ...DEFAULT_SHAPE_PARAMS, polygonSides: 4 } }, [70, 30], [20, 20]],
    ["별", { kind: "star" }, [50, 30], [20, 20]],
  ])("%s은 칠했으면 안쪽을, 칠하지 않았으면 보이는 선만 잡는다", (_name, shape, inside, outside) => {
    const runtime = createStudioSkiaDocumentHitIndex();
    const base = { ...(stroke("shape", [0, 0, 100, 100]) as DrawEl), strokeWidth: 1, ...shape } as DrawEl;
    // 배율이 8이면 1px 안까지만 선으로 친다.
    const hits = (extra: Partial<DrawEl>, [x, y]: readonly [number, number]) => { runtime.sync([{ ...base, ...extra } as El]); return runtime.resolve({ x, y }, 8)?.id === "shape"; };
    const paints: readonly Partial<DrawEl>[] = [
      { fill: "#ff0000" },
      { gradient: { type: "linear", angleDeg: 0, stops: [] } },
      { pattern: DEFAULT_PATTERN_SPEC },
    ];
    for (const paint of paints) {
      expect(hits(paint, inside)).toBe(true);
      expect(hits(paint, outside)).toBe(false);
    }
    expect(hits({}, inside)).toBe(false);
    // 칠하지 않은 도형의 대각선은 빈 곳이다.
    expect(hits({}, [50, 50])).toBe(false);
    expect(hits({}, [50, 0])).toBe(true);
    runtime.dispose();
  });

  it("손으로 그린 획은 채우는 색이 적혀 있어도 선만 잡는다", () => {
    const runtime = createStudioSkiaDocumentHitIndex();
    runtime.sync([{ ...(stroke("corner", [0, 0, 100, 0, 100, 100]) as DrawEl), fill: "#ff0000" } as El]);
    expect(runtime.resolve({ x: 80, y: 0 }, 8)?.id).toBe("corner");
    expect(runtime.resolve({ x: 80, y: 20 }, 8)).toBeNull();
    runtime.dispose();
  });

  it("uses the element rotation when resolving box geometry", () => {
    const runtime = createStudioSkiaDocumentHitIndex();
    runtime.sync([image("rotated", 100, 100, 100, 20, 90)]);
    expect(runtime.resolve({ x: 90, y: 150 }, 1)?.id).toBe("rotated");
    expect(runtime.resolve({ x: 150, y: 110 }, 1)).toBeNull();
    runtime.dispose();
  });

  it("keeps one index for ten thousand elements and updates changed references", () => {
    const runtime = createStudioSkiaDocumentHitIndex();
    const elements = Array.from({ length: 10_000 }, (_, index) =>
      image(`image-${index}`, index * 2, 0, 1, 1)
    );
    const firstRegions = runtime.sync(elements);
    expect(firstRegions).toHaveLength(10_000);
    expect(runtime.stats()).toEqual({ size: 10_000, mutationSequence: 1 });
    expect(runtime.resolve({ x: 19_999, y: 0.5 }, 1)?.id).toBe("image-9999");

    expect(runtime.sync(elements)).toBe(firstRegions);
    expect(runtime.stats().mutationSequence).toBe(1);

    const replacement = image("image-9999", 40_000, 0, 1, 1);
    runtime.sync([...elements.slice(0, -1), replacement]);
    expect(runtime.stats()).toEqual({ size: 10_000, mutationSequence: 2 });
    expect(runtime.resolve({ x: 40_000.5, y: 0.5 }, 1)).toBe(replacement);

    runtime.sync([...elements.slice(0, -2), replacement]);
    // One removal plus one z-order update keeps deterministic topmost ordering.
    expect(runtime.stats()).toEqual({ size: 9_999, mutationSequence: 4 });
    runtime.dispose();
  });

  it("fails closed after disposal", () => {
    const runtime = createStudioSkiaDocumentHitIndex();
    runtime.sync([image("image", 0, 0)]);
    runtime.dispose();
    expect(runtime.sync([image("other", 0, 0)])).toEqual([]);
    expect(runtime.resolve({ x: 1, y: 1 }, 1)).toBeNull();
  });
});
