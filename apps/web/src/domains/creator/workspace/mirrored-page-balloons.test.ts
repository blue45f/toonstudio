import { describe, expect, it } from "vitest";

import { bubbleSilhouetteLocalPolygon } from "../lettering/studio-bubble-merge";
import { normalizeExtraTails, thoughtTailDots } from "../lettering/studio-bubble-path";
import { applyBubbleQuickTransform } from "../lettering/studio-bubble-quick-transform";
import { studioElementToCrdtSceneElement } from "../live/studio-crdt-page-bridge";
import { applyBubbleAnchors } from "../project/page-shell-runtime";
import { duplicateMirroredPage } from "./pages";

import type { BubbleEl, El } from "../studio-element-model";

const PAGE_WIDTH = 720;
type Balloon = Extract<El, { type: "bubble" }>;

const balloon = (over: Partial<BubbleEl> = {}): Balloon => ({
  id: "balloon", type: "bubble", variant: "speech", text: "안녕", x: 80, y: 200, width: 240, height: 140, rotation: 0,
  fill: "#ffffff", textFill: "#111111", ...over,
});

function mirroredPage(...elements: El[]): El[] {
  let next = 0;
  return duplicateMirroredPage({ id: "page", elements, bg: "#ffffff", bgGrad: null, canvasH: 1000 }, () => `copy-${(next += 1)}`, PAGE_WIDTH).elements as El[];
}

/** 화면에 그려지는 말풍선의 점(페이지 좌표). 생각 말풍선은 꼬리 방울도 넣는다. */
function drawn(bubble: Balloon): [number, number][] {
  const outline = bubbleSilhouetteLocalPolygon(bubble, "classic");
  const angle = bubble.rotation * Math.PI / 180;
  const project = (x: number, y: number): [number, number] => [bubble.x + x * Math.cos(angle) - y * Math.sin(angle), bubble.y + x * Math.sin(angle) + y * Math.cos(angle)];
  const points = Array.from({ length: outline.length / 2 }, (_, index) => project(outline[index * 2]!, outline[index * 2 + 1]!));
  if (bubble.variant !== "thought" || bubble.tail === "none") return points;
  const dots = thoughtTailDots({
    width: bubble.width, height: bubble.height, direction: bubble.tailDirection ?? "bottom", mirror: bubble.tail === "right" ? "right" : "left",
    ratio: bubble.tailXRatio, length: bubble.tailHeight,
  });
  return [...points, ...dots.map(({ x, y }) => project(x, y))];
}

/** `points`의 점마다 `others`의 가장 가까운 점까지 잰 거리 가운데 가장 먼 것. */
const farthest = (points: readonly [number, number][], others: readonly [number, number][]) =>
  Math.max(...points.map(([x, y]) => Math.min(...others.map(([ox, oy]) => Math.hypot(x - ox, y - oy)))));

function expectMirrored(source: Balloon, copy: Balloon, flip: (point: [number, number]) => [number, number]) {
  const [wanted, got] = [drawn(source).map(flip), drawn(copy)];
  expect(farthest(wanted, got)).toBeLessThan(0.6);
  expect(farthest(got, wanted)).toBeLessThan(0.6);
}

const TAILS: [string, Partial<BubbleEl>][] = [
  ["막 넣은 말풍선", {}],
  ["오른쪽 화자", { tail: "right" }],
  ["자리를 옮긴 아래 꼬리", { tail: "left", tailXRatio: 0.2, tailHeight: 40 }],
  ["자리를 옮긴 오른쪽 화자의 위 꼬리", { tail: "right", tailDirection: "top", tailXRatio: 0.3 }],
  ["휜 꼬리", { tailXRatio: 0.7, tailBend: 0.8 }],
  ["옆으로 난 꼬리", { tailDirection: "right", tailXRatio: 0.2, tailBend: -0.6 }],
];

describe("페이지 반전 복사의 말풍선", () => {
  describe.each(["speech", "whisper", "thought", "double"] as const)("%s", (variant) => {
    it.each(TAILS)("%s의 꼬리도 뒤집은 그림과 같은 자리에 온다", (_name, tail) => {
      const source = balloon({ variant, ...tail });
      const [copy] = mirroredPage(source) as [Balloon];
      expectMirrored(source, copy, ([x, y]) => [PAGE_WIDTH - x, y]);
    });
  });

  it("두 화자가 함께 쓰는 추가 꼬리도 뒤집는다", () => {
    const source = balloon({
      tailXRatio: 0.25,
      extraTails: [
        { direction: "bottom", ratio: 0.7, length: 40, base: 20, side: "right", bend: 0.5 },
        { direction: "left", ratio: 0.3, length: 30, base: 16, side: "left", bend: -0.4 },
      ],
    });
    const [copy] = mirroredPage(source) as [Balloon];
    expect(normalizeExtraTails(copy.extraTails)).toHaveLength(2);
    expectMirrored(source, copy, ([x, y]) => [PAGE_WIDTH - x, y]);
    expect(studioElementToCrdtSceneElement("page", copy)).not.toBeNull();
  });

  it("직접 만든 윤곽에 붙인 꼬리의 자리도 옮겨 적어, 다음에 꼬리를 바꿀 때 그 꼬리를 찾는다", () => {
    const outline = { customShapePoints: [0, 0, 240, 0, 240, 140, 70, 140, 50, 190, 40, 140, 0, 140] };
    const [off, on] = mirroredPage(
      balloon({ id: "off", tail: "none", tailXRatio: 0.2, ...outline }), balloon({ id: "on", tail: "left", tailXRatio: 0.2, ...outline }),
    ) as [Balloon, Balloon];
    expect([off.tail, off.tailXRatio]).toEqual(["none", 0.8]);
    expect([on.tail, on.tailXRatio]).toEqual(["right", 0.2]);
  });

  it("돌려 둔 직접 만든 윤곽은 페이지 좌표에서 정확히 반전된다", () => {
    const source = balloon({ rotation: 38, customShapePoints: [0, 0, 240, 0, 230, 100, 80, 140, 55, 195, 35, 140, 0, 120], tail: "none" });
    const [copy] = mirroredPage(source) as [Balloon];
    expect(copy.rotation).toBe(-38);
    expectMirrored(source, copy, ([x, y]) => [PAGE_WIDTH - x, y]);
  });

  it("정해 둔 자리를 향한 꼬리는 뒤집은 자리를 향한다", () => {
    const at = { x: 60, y: 480 };
    const [source] = applyBubbleAnchors([balloon({ tailAnchorPoint: at, extraTailAnchorPoints: [{ x: 300, y: 500 }] })], PAGE_WIDTH) as [Balloon];
    const [copy] = mirroredPage(source) as [Balloon];
    expect(copy.tailAnchorPoint).toEqual({ x: 660, y: 480 });
    expect(copy.extraTailAnchorPoints).toEqual([{ x: 420, y: 500 }]);
    // 복사한 페이지를 고치면 꼬리를 다시 재는데, 그래도 같은 자리에 있어야 한다.
    const [settled] = applyBubbleAnchors([copy], PAGE_WIDTH) as [Balloon];
    expectMirrored(source, settled, ([x, y]) => [PAGE_WIDTH - x, y]);
  });
});

describe("말풍선 하나를 뒤집을 때의 생각 말풍선", () => {
  it.each([
    ["좌우", "flip-horizontal", { tailXRatio: 0.2 }], ["좌우", "flip-horizontal", {}], ["좌우", "flip-horizontal", { tail: "right", tailXRatio: 0.7, tailDirection: "top" }],
    ["상하", "flip-vertical", { tailDirection: "left", tailXRatio: 0.2 }], ["상하", "flip-vertical", { tailDirection: "right" }], ["좌우", "flip-horizontal", { tailDirection: "left", tailXRatio: 0.3 }],
  ] as [string, "flip-horizontal" | "flip-vertical", Partial<BubbleEl>][])("%s로 뒤집으면 방울도 뒤집힌다 (%s, %o)", (_name, action, tail) => {
    const source = balloon({ variant: "thought", ...tail });
    const { patch } = applyBubbleQuickTransform({ ...source, rotation: 0 }, action);
    expectMirrored(source, { ...source, ...patch }, ([x, y]) => (action === "flip-horizontal" ? [2 * 80 + 240 - x, y] : [x, 2 * 200 + 140 - y]));
  });
});
