/** `.clip` 컷 틀 폴더의 틀을 Studio 컷과 테두리로 바꾸는 규칙. */
import { describe, expect, it } from "vitest";
import { STUDIO_FRAME_MAX_POLYGON_VERTICES } from "@toonstudio/contracts/studio-authoring-geometry";
import { studioFrameClip, traceStudioFrameClip } from "@toonstudio/studio-project-model/frame-clip";
import { CLIP_VECTOR_BALLOON_FLAG } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-document-types";
import type { ClipBalloonContext } from "./clip-balloon-convert";
import { clipBalloon, clipBox, clipBrushStyle, clipFillStyle, type ClipPointSpec } from "./clip-convert-test-kit";
import { clipHexColor } from "./clip-element-meta";
import { clipFrameArt, clipFramePanel, type ClipFrameOutline } from "./clip-frame-convert";
import { createClipVectorBudget } from "./clip-stroke-convert";

const FRAME = CLIP_VECTOR_BALLOON_FLAG.outline;
const context = (overrides: Partial<ClipBalloonContext> = {}): ClipBalloonContext => ({
  scale: 1,
  offsetX: 0,
  offsetY: 0,
  brushStyles: new Map([[1, clipBrushStyle()]]),
  brushPictures: null,
  fillStyles: new Map([[1, clipFillStyle()]]),
  budget: createClipVectorBudget(),
  colorOf: clipHexColor,
  ...overrides,
});
const frame = (points: readonly ClipPointSpec[], flags: number = FRAME) => clipBalloon(points, flags);
const outlineOf = (objects: readonly ReturnType<typeof frame>[], overrides?: Partial<ClipBalloonContext>): ClipFrameOutline | null => clipFrameArt(objects, context(overrides), new Set()).outline;

/** Studio가 컷 경로로 자르는 규칙(돈 횟수가 0이 아니면 안쪽)으로 점이 보이는지 본다. */
function isVisible(outline: ClipFrameOutline, x: number, y: number): boolean {
  const path: [number, number][] = [];
  const add = (px: number, py: number): void => void path.push([px, py]);
  traceStudioFrameClip(
    { moveTo: add, lineTo: add, closePath: () => undefined, rect: (left, top, width, height) => { add(left, top); add(left + width, top); add(left + width, top + height); add(left, top + height); } },
    studioFrameClip(outline),
  );
  let winding = 0;
  path.forEach(([ax, ay], index) => {
    const [bx, by] = path[(index + 1) % path.length]!;
    if (ay <= y === by <= y) return;
    if (ax + ((y - ay) * (bx - ax)) / (by - ay) > x) winding += by > ay ? 1 : -1;
  });
  return winding !== 0;
}

const isInsidePolygon = (points: readonly ClipPointSpec[], x: number, y: number): boolean => {
  let inside = false;
  points.forEach((a, index) => {
    const b = points[(index + 1) % points.length]!;
    if (a.y <= y !== b.y <= y && a.x + ((y - a.y) * (b.x - a.x)) / (b.y - a.y) > x) inside = !inside;
  });
  return inside;
};

describe("clipFrameArt", () => {
  it("곧은 사각 틀 하나는 꼭짓점 없는 사각형 컷이 된다", () => {
    expect(outlineOf([frame(clipBox(20, 40, 220, 340))], { scale: 0.5, offsetX: 10, offsetY: -10 })).toEqual({ x: 15, y: 15, width: 100, height: 150 });
  });

  it("비스듬한 틀은 컷 자리에서 잰 꼭짓점으로 적는다", () => {
    const outline = outlineOf([frame([{ x: 10, y: 20 }, { x: 110, y: 40 }, { x: 100, y: 140 }, { x: 20, y: 120 }])]);
    expect(outline).toEqual({ x: 10, y: 20, width: 100, height: 120, points: [0, 0, 100, 20, 90, 120, 10, 100] });
  });

  it("네 모서리를 엇갈려 이은 틀은 사각형으로 보지 않는다", () => {
    expect(outlineOf([frame([{ x: 0, y: 0 }, { x: 100, y: 100 }, { x: 100, y: 0 }, { x: 0, y: 90 }])])?.points).toHaveLength(8);
  });

  it("틀이 여럿이면 모든 틀의 안쪽이 보이고 그 밖은 가린다", () => {
    let seed = 7;
    const random = (limit: number): number => {
      seed = (seed * 48_271) % 2_147_483_647;
      return seed % limit;
    };
    for (let round = 0; round < 60; round += 1) {
      // 도는 방향이 제각각이고 서로 겹치기도 하는 볼록한 틀들.
      const shapes = Array.from({ length: 1 + random(5) }, () => {
        const [cx, cy, size, sides, turn] = [100 + random(400), 100 + random(400), 30 + random(120), 3 + random(5), random(2) === 0 ? 1 : -1];
        const start = random(360);
        return Array.from({ length: sides }, (_, index): ClipPointSpec => {
          const angle = ((start + (turn * 360 * index) / sides) * Math.PI) / 180;
          return { x: Math.round(cx + size * Math.cos(angle)), y: Math.round(cy + size * Math.sin(angle)) };
        });
      });
      const outline = outlineOf(shapes.map((points) => frame(points)))!;
      for (let probe = 0; probe < 80; probe += 1) {
        const [x, y] = [random(600) + 0.37, random(600) + 0.41];
        expect(isVisible(outline, x, y)).toBe(shapes.some((points) => isInsidePolygon(points, x, y)));
      }
    }
  });

  it("꼭짓점이 많은 틀은 컷 한도 안으로 줄이되 자리를 거의 지킨다", () => {
    const circle = Array.from({ length: 2_000 }, (_, index): ClipPointSpec => ({ x: 500 + 400 * Math.cos((index * Math.PI) / 1_000), y: 500 + 400 * Math.sin((index * Math.PI) / 1_000) }));
    // 톱니가 있어 0.05px 안에서는 줄지 않는 둘레.
    const jagged = circle.map(({ x, y }, index) => ({ x: x + (index % 2 === 0 ? 0.6 : 0), y }));
    const outline = outlineOf([frame(jagged), frame(clipBox(0, 0, 50, 50))])!;

    expect(outline.points!.length).toBeLessThanOrEqual(STUDIO_FRAME_MAX_POLYGON_VERTICES * 2);
    expect(isVisible(outline, 500 + 396, 500)).toBe(true);
    expect(isVisible(outline, 500 + 404, 500)).toBe(false);
    expect(isVisible(outline, 25, 25)).toBe(true);
  });

  it("줄여도 한도를 넘는 둘레는 옮기지 않는다", () => {
    const comb = Array.from({ length: 600 }, (_, index): ClipPointSpec => ({ x: index * 5, y: index % 2 === 0 ? 0 : 100 }));
    expect(outlineOf([frame([...comb, { x: 3_000, y: 200 }, { x: 0, y: 200 }])])).toBeNull();
  });

  it("칠하지 않거나 넓이가 없는 틀은 내용을 보이게 하지 않는다", () => {
    expect(outlineOf([])).toBeNull();
    expect(outlineOf([frame(clipBox(0, 0, 100, 100), FRAME | CLIP_VECTOR_BALLOON_FLAG.noFill)])).toBeNull();
    expect(outlineOf([frame([{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 100, y: 0 }])])).toBeNull();
    expect(outlineOf([frame(clipBox(0, 0, 100, 100)), frame(clipBox(200, 0, 300, 100), FRAME | CLIP_VECTOR_BALLOON_FLAG.noFill)])).toEqual({ x: 0, y: 0, width: 100, height: 100 });
  });

  it("테두리는 틀마다 보이는 부분을 주 색으로 돌려준다", () => {
    const { borders } = clipFrameArt([frame(clipBox(0, 0, 100, 100)), frame(clipBox(50, -20, 150, 120), FRAME | CLIP_VECTOR_BALLOON_FLAG.frame)], context(), new Set());
    // 뒤 틀의 0x400은 앞 틀의 겹친 테두리를 가린다. 뒤 틀의 테두리는 그대로 있다.
    const reach = borders.map(({ ink }) => [Math.min(...ink.x), Math.max(...ink.x)]);
    expect(reach.at(-1)).toEqual([50, 150]);
    for (const [left, right] of reach.slice(0, -1)) {
      expect(left).toBe(0);
      expect(right).toBeCloseTo(50, 1);
    }
    expect(reach.length).toBeGreaterThan(1);
    expect(borders.every(({ color, density }) => color === "#000000" && density === 1)).toBe(true);
  });

  it("옮기지 못한 틀이 있으면 이유를 남긴다", () => {
    const notes = new Set<string>();
    expect(clipFrameArt([frame([{ x: 0, y: 0 }, { x: Number.NaN, y: 0 }, { x: 9, y: 9 }])], context(), notes).outline).toBeNull();
    expect([...notes]).toContain("좌표가 잘못된 도형은 가져오지 못했어요.");
  });
});

describe("clipFramePanel", () => {
  it("보이지 않고 다른 컷에 잘리지 않는 컷이다", () => {
    expect(clipFramePanel({ x: 1, y: 2, width: 3, height: 4 }, "컷", { name: "1컷", groupId: "g" })).toEqual({
      id: "컷", type: "frame", x: 1, y: 2, width: 3, height: 4, bgColor: "transparent", stroke: "transparent", strokeWidth: 0, noClip: true, name: "1컷", groupId: "g",
    });
  });
});
