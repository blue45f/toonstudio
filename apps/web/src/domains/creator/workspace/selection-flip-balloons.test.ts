import { describe, expect, it } from "vitest";

import { bubbleSilhouetteLocalPolygon } from "../lettering/studio-bubble-merge";
import { planStudioSelectionFlip, type StudioSelectionFlipAxis } from "./autolayout-selection-ux";

import type { BubbleEl, DrawEl, El } from "../studio-element-model";

// 이동 도구의 «좌우 반전»과 «상하 반전». 고른 것 전체를 한 축에서 뒤집으므로 말풍선의 윤곽과 꼬리도 그 축에서 뒤집혀야 한다.

const AXES: readonly StudioSelectionFlipAxis[] = ["horizontal", "vertical"];
const balloon = (extra: Partial<BubbleEl> = {}): BubbleEl => ({
  id: "balloon", type: "bubble", variant: "speech", text: "대사", x: 275.44, y: 378.27, width: 169.11, height: 66.28, fill: "#ffffff", textFill: "#111111", rotation: 0, tail: "none", ...extra,
});
/** 왼쪽 위가 뾰족하고 오른쪽 아래로 꼬리를 뺀, 좌우도 상하도 다른 윤곽. */
const DRAWN = [-31.3, -42.7, 85.1, -16.2, 190.4, -8.9, 183.2, 60.5, 150.7, 121.9, 120.6, 80.3, -11.4, 71.8];
const line: DrawEl = { id: "line", type: "draw", kind: "freehand", mode: "pen", points: [40, 60, 160, 90, 120, 240], stroke: "#111111", strokeWidth: 4 };

/** 페이지에 그려진 테두리의 점. */
function outlineOnPage(bubble: BubbleEl): [number, number][] {
  const points = bubbleSilhouetteLocalPolygon(bubble, "classic");
  return Array.from({ length: points.length / 2 }, (_, index) => [bubble.x + points[index * 2]!, bubble.y + points[index * 2 + 1]!]);
}
const flipped = (elements: readonly El[], axis: StudioSelectionFlipAxis) => planStudioSelectionFlip(elements, elements.map(({ id }) => id), axis)!;

/** 한쪽 윤곽의 점마다 다른 쪽의 선까지 잰 거리 가운데 가장 먼 것. */
function farthest(from: readonly [number, number][], to: readonly [number, number][]): number {
  return Math.max(...from.map(([x, y]) => Math.min(...to.map(([ax, ay], index) => {
    const [bx, by] = to[(index + 1) % to.length]!;
    const [dx, dy] = [bx - ax, by - ay];
    const share = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(x - ax - dx * share, y - ay - dy * share);
  }))));
}

describe("고른 말풍선 뒤집기", () => {
  const cases: readonly (readonly [string, Partial<BubbleEl>])[] = [
    ["직접 그린 윤곽", { customShapePoints: DRAWN }],
    ["꼬리를 붙인 직접 그린 윤곽", { customShapePoints: DRAWN, tailXRatio: 0.3 }],
    ["아래로 꼬리를 낸 기본 말풍선", { tail: "left", tailXRatio: 0.2, width: 240, height: 140 }],
    ["옆으로 꼬리를 낸 기본 말풍선", { tail: "left", tailDirection: "right", tailXRatio: 0.3, width: 240, height: 140 }],
  ];

  it.each(cases)("%s은 다른 그림과 같은 축에서 뒤집힌다", (_name, extra) => {
    for (const axis of AXES) {
      const source = balloon(extra);
      const [turnedLine, turned] = flipped([line, source], axis) as [DrawEl, BubbleEl];
      // 함께 고른 선이 알려 주는 축.
      const center = axis === "horizontal" ? (line.points[0]! + turnedLine.points[0]!) / 2 : (line.points[1]! + turnedLine.points[1]!) / 2;
      const expected = outlineOnPage(source).map(([x, y]): [number, number] => (axis === "horizontal" ? [2 * center - x, y] : [x, 2 * center - y]));
      const drawn = outlineOnPage(turned);
      expect(Math.max(farthest(expected, drawn), farthest(drawn, expected)), axis).toBeLessThan(0.05);
    }
  });

  it.each(cases)("하나만 골라도 제자리에서 뒤집히고, 두 번 뒤집으면 처음과 같다: %s", (_name, extra) => {
    for (const axis of AXES) {
      const source = balloon(extra);
      const [once] = flipped([source], axis) as [BubbleEl];
      expect([once.x, once.y, once.width, once.height]).toEqual([source.x, source.y, source.width, source.height]);
      const mirrored = outlineOnPage(source).map(([x, y]): [number, number] =>
        (axis === "horizontal" ? [2 * source.x + source.width - x, y] : [x, 2 * source.y + source.height - y]));
      expect(farthest(mirrored, outlineOnPage(once)), axis).toBeLessThan(0.05);
      const twice = outlineOnPage(flipped([once], axis)[0] as BubbleEl);
      expect(farthest(outlineOnPage(source), twice), axis).toBeLessThan(0.05);
    }
  });

  it("뒤집을 것이 없으면 받은 요소를 그대로 돌려준다. 소수점 아래 찌꺼기를 움직인 것으로 보지 않는다", () => {
    const text = { id: "text", type: "text", text: "글", x: 12.1, y: 7.3, width: 169.11, fontSize: 24, fill: "#111111", rotation: 0 } as El;
    for (const axis of AXES) for (let step = 0; step < 40; step += 1) {
      const [bare, note] = [balloon({ x: 275.44 + step * 0.37, y: 378.27 + step * 0.29 }), { ...text, x: 12.1 + step * 0.37, y: 7.3 + step * 0.29 } as El];
      expect(flipped([bare], axis)[0]).toBe(bare);
      expect(flipped([note], axis)[0]).toBe(note);
    }
  });
});
