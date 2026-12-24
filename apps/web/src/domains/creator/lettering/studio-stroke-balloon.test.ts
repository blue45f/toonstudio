import { describe, expect, it } from "vitest";

import { normalizeShapeParams } from "../brush/studio-stroke-shapes";
import { studioElementToCrdtSceneElement } from "../live/studio-crdt-page-bridge";
import { signedDistanceToPolygon } from "./studio-balloon-pen-and-tails";
import { bubbleSilhouetteLocalPolygon } from "./studio-bubble-merge";
import { readStrokeForBalloon } from "./studio-closed-stroke";
import { planStrokeBalloon } from "./studio-stroke-balloon";
import { replaceStrokeWithBalloon } from "./studio-stroke-balloon-swap";
import { bubbleHorizontalPadding, bubbleVerticalPadding } from "./studio-bubble-text-fit";

import type { BubbleEl, DrawEl, El } from "../studio-element-model";

type Point = readonly [number, number];

function randomFrom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = Math.imul(state ^ (state >>> 15), state | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

/** 손으로 그린 것처럼 떨리고 빠르기가 들쭉날쭉하며 끝이 시작점과 딱 맞지 않는 고리. */
function handDrawnLoop(seed: number, turns = 1.03): Point[] {
  const random = randomFrom(seed);
  const [rx, ry] = [90 + random() * 80, 60 + random() * 60];
  const sway = random() * Math.PI * 2;
  const path: Point[] = [];
  for (let share = 0; share <= turns; share += 0.008 + random() * 0.012) {
    const angle = share * Math.PI * 2 - Math.PI / 2;
    const wobble = 1 + 0.05 * Math.sin(angle * 3 + sway) + (random() - 0.5) * 0.02;
    const drift = (share / turns) * 6;
    path.push([400 + rx * wobble * Math.cos(angle) + drift, 300 + ry * wobble * Math.sin(angle) + drift]);
  }
  return path;
}

/** 뾰족한 끝 `count`개가 터져 나온 모양의 꼭짓점. 짝수 번째가 바깥 끝이다. */
function burst(count: number, inner: number): Point[] {
  return Array.from({ length: count * 2 }, (_, index): Point => {
    const [angle, reach] = [(index / count) * Math.PI, index % 2 === 0 ? 1 : inner];
    return [400 + 150 * reach * Math.cos(angle), 300 + 110 * reach * Math.sin(angle)];
  });
}

/** 꼭짓점을 차례로 이어 손으로 따라 그린 선. 떨리고, 끝이 시작점을 조금 지나친다. */
function traced(corners: readonly Point[], seed = 1): Point[] {
  const random = randomFrom(seed);
  const shaky = (value: number) => value + (random() - 0.5) * 1.6;
  const loop = corners.flatMap(([x, y], index): Point[] => {
    const [nx, ny] = corners[(index + 1) % corners.length]!;
    const steps = Math.max(2, Math.round(Math.hypot(nx - x, ny - y) / 5));
    return Array.from({ length: steps }, (_, step): Point => [shaky(x + ((nx - x) * step) / steps), shaky(y + ((ny - y) * step) / steps)]);
  });
  return [...loop, ...loop.slice(0, 3).map(([x, y]): Point => [shaky(x), shaky(y)])];
}

/** 앱이 그리는 외침·분노 말풍선의 꼭짓점. */
function ownBurst(variant: "shout" | "angry"): Point[] {
  const bubble = { id: "own", type: "bubble", variant, text: "", x: 0, y: 0, width: 300, height: 220, fill: "#ffffff", textFill: "#111111", rotation: 0, tail: "none" } as BubbleEl;
  return pairs(bubbleSilhouetteLocalPolygon(bubble, "classic")).map(([x, y]): Point => [x + 200, y + 150]);
}

function stroke(path: readonly Point[], extra: Partial<DrawEl> = {}): DrawEl {
  return { id: "line", type: "draw", kind: "freehand", mode: "pen", points: path.flat(), stroke: "#223344", strokeWidth: 4, ...extra };
}

const pairs = (points: readonly number[] = []): Point[] =>
  Array.from({ length: points.length / 2 }, (_, index) => [points[index * 2]!, points[index * 2 + 1]!]);
const asXY = (points: readonly Point[]) => points.map(([x, y]) => ({ x, y }));
const closedStrokeOutline = (source: DrawEl) => readStrokeForBalloon(source).outline;
const obstacleOf = (source: DrawEl) => readStrokeForBalloon(source).obstacle;

/** 말풍선 안에서 글자가 놓이는 상자의 둘레 점. 말풍선 좌표다. */
function textBoxRim(balloon: BubbleEl): Point[] {
  const side = bubbleHorizontalPadding(24);
  const { top, bottom } = bubbleVerticalPadding(24);
  const [left, right, up, down] = [side, balloon.width - side, top, balloon.height - bottom];
  return Array.from({ length: 11 }, (_, index) => index / 10).flatMap((share): Point[] => [
    [left + (right - left) * share, up], [left + (right - left) * share, down],
    [left, up + (down - up) * share], [right, up + (down - up) * share],
  ]);
}

describe("닫힌 획 알아보기", () => {
  it("손으로 그려 끝이 조금 벌어지거나 겹친 고리는 닫힌 것으로 본다", () => {
    for (const turns of [0.96, 1, 1.06, 1.12]) {
      const outline = closedStrokeOutline(stroke(handDrawnLoop(7, turns)));
      expect(outline, String(turns)).not.toBeNull();
      const [first, last] = [outline![0]!, outline!.at(-1)!];
      expect(Math.hypot(first.x - last.x, first.y - last.y), String(turns)).toBeLessThan(32);
    }
  });

  it("시작점을 지나쳐 삐져나온 끝은 윤곽에 넣지 않는다", () => {
    const loop = handDrawnLoop(3, 1);
    const [startX, startY] = loop[0]!;
    // 고리를 닫은 뒤 바깥으로 40px 삐져나간 획이다.
    const spur = Array.from({ length: 9 }, (_, index): Point => [startX + index * 2, startY - index * 5]);
    const outline = closedStrokeOutline(stroke([...loop, ...spur]))!;
    expect(Math.min(...outline.map(({ y }) => y))).toBeGreaterThan(startY - 12);
  });

  it("닫히지 않았거나 대사가 들어갈 안쪽이 없으면 까닭을 가려 말한다", () => {
    expect(obstacleOf(stroke(handDrawnLoop(7, 0.75)))).toBe("open");
    expect(obstacleOf(stroke([[0, 0], [200, 40]]))).toBe("open");
    // 두 줄을 왔다 갔다 겹쳐 그은 빗금은 끝이 시작점 옆에 있어도 안쪽이 없다.
    const back = (y: number, from: number, to: number) => Array.from({ length: 20 }, (_, index): Point => [from + ((to - from) * index) / 19, y + index * 0.2]);
    expect(obstacleOf(stroke([...back(200, 100, 300), ...back(205, 300, 100), ...back(240, 100, 300), ...back(206, 300, 100)]))).toBe("tangled");
    const eight = Array.from({ length: 90 }, (_, index): Point => {
      const angle = (index / 89) * Math.PI * 2;
      return [300 + 120 * Math.sin(angle), 300 + 70 * Math.sin(angle * 2)];
    });
    expect(obstacleOf(stroke(eight))).toBe("tangled");
    const dot = Array.from({ length: 40 }, (_, index): Point => [100 + 8 * Math.cos(index / 6.2), 100 + 8 * Math.sin(index / 6.2)]);
    expect(obstacleOf(stroke(dot))).toBe("small");
  });

  it("뾰족하게 터지는 선은 엇갈리지 않았으면 끝이 많거나 깊어도 된다", async () => {
    const shapes: readonly (readonly [string, Point[]])[] = [
      ["외침", ownBurst("shout")], ["분노", ownBurst("angry")],
      ...([[12, 0.55], [14, 0.6], [16, 0.6], [20, 0.7]] as const).map(([count, inner]) => [`${count}개 ${inner}`, burst(count, inner)] as const),
    ];
    for (const [name, corners] of shapes) {
      for (const seed of [1, 2, 3]) {
        const source = stroke(traced(corners, seed));
        expect(obstacleOf(source), `${name} ${seed}`).toBeNull();
        const balloon = (await planStrokeBalloon(source, "balloon"))!;
        expect(balloon, `${name} ${seed}`).not.toBeNull();
        for (const [x, y] of textBoxRim(balloon)) {
          expect(signedDistanceToPolygon({ x, y }, asXY(pairs(balloon.customShapePoints))), `${name} ${seed} 글자 ${x},${y}`).toBeGreaterThan(0);
        }
        for (const [x, y] of corners) {
          const nearest = Math.min(...pairs(balloon.customShapePoints).map(([px, py]) => Math.hypot(balloon.x + px - x, balloon.y + py - y)));
          expect(nearest, `${name} ${seed} 모서리 ${x},${y}`).toBeLessThan(6);
        }
      }
    }
    for (const points of [10, 12]) {
      expect(obstacleOf(stroke([[100, 100], [340, 260]], { kind: "star", shapeParams: normalizeShapeParams({ starPoints: points, starInnerRatio: 0.5 }) })), `별 ${points}`).toBeNull();
    }
  });

  it("가시 끝마다 손떨림으로 작은 고리가 생겨도 엇갈렸다고 하지 않는다", () => {
    const looped = burst(16, 0.6).flatMap((corner, index): Point[] => (index % 2 === 1 ? [corner] : [
      corner, ...Array.from({ length: 6 }, (_, step): Point => [corner[0] + 3 * Math.sin(step + 1), corner[1] + 3 * (1 - Math.cos(step + 1))]), corner,
    ]));
    expect(obstacleOf(stroke(traced(looped)))).toBeNull();
  });

  it("가운데가 좁아 대사가 들어가지 않는 별은 엇갈렸다고 하지 않고 작다고 한다", () => {
    expect(obstacleOf(stroke(traced(burst(12, 0.1))))).toBe("small");
  });

  it("대칭으로 그린 획은 반쪽만 바뀌므로 거절하고, 지우개와 직선은 말풍선 이야기를 꺼내지 않는다", () => {
    const loop = handDrawnLoop(7);
    expect(obstacleOf(stroke(loop, { symmetry: { type: "vertical", centerX: 400, centerY: 300 } }))).toBe("symmetry");
    expect(obstacleOf(stroke(loop, { symmetry: { type: "none", centerX: 400, centerY: 300 } }))).toBeNull();
    expect(obstacleOf(stroke(loop, { mode: "eraser" }))).toBe("never");
    expect(obstacleOf(stroke([[100, 100], [340, 260]], { kind: "line" }))).toBe("never");
  });

  it("원·사각형 같은 닫힌 도형도 된다", () => {
    for (const kind of ["ellipse", "rect", "triangle", "polygon", "star"] as const) {
      expect(closedStrokeOutline(stroke([[100, 100], [340, 260]], { kind })), kind).not.toBeNull();
    }
  });
});

describe("닫힌 획을 말풍선으로", () => {
  it("흔들리는 획 서른 개가 모두 그린 선을 따라가는 말풍선이 되고 글자 자리는 윤곽 안에 있다", async () => {
    for (let seed = 1; seed <= 30; seed += 1) {
      const source = stroke(handDrawnLoop(seed, 0.97 + (seed % 5) * 0.03));
      const balloon = (await planStrokeBalloon(source, "balloon"))!;
      expect(balloon, String(seed)).not.toBeNull();
      expect(() => studioElementToCrdtSceneElement("page", balloon)).not.toThrow();
      const local = pairs(balloon.customShapePoints);
      expect(local.length, String(seed)).toBeLessThanOrEqual(240);
      for (const [x, y] of textBoxRim(balloon)) {
        expect(signedDistanceToPolygon({ x, y }, asXY(local)), `${seed} 글자 ${x},${y}`).toBeGreaterThan(0);
      }
      const drawn = asXY(closedStrokeOutline(source)!.map(({ x, y }): Point => [x, y]));
      for (const [x, y] of local) {
        expect(Math.abs(signedDistanceToPolygon({ x: balloon.x + x, y: balloon.y + y }, drawn)), `${seed} 윤곽 ${x},${y}`).toBeLessThan(4);
      }
    }
  });

  it("터지는 모양의 뾰족한 끝을 뭉개지 않는다", async () => {
    const tips = Array.from({ length: 12 }, (_, index) => (index / 12) * Math.PI * 2);
    const corners = tips.flatMap((angle): Point[] => [
      [400 + 150 * Math.cos(angle), 300 + 110 * Math.sin(angle)],
      [400 + 90 * Math.cos(angle + Math.PI / 12), 300 + 66 * Math.sin(angle + Math.PI / 12)],
    ]);
    const path = corners.flatMap(([x, y], index): Point[] => {
      const [nx, ny] = corners[(index + 1) % corners.length]!;
      return Array.from({ length: 10 }, (_, step): Point => [x + ((nx - x) * step) / 10, y + ((ny - y) * step) / 10]);
    });
    const balloon = (await planStrokeBalloon(stroke(path), "balloon"))!;
    for (const [x, y] of corners.filter((_, index) => index % 2 === 0)) {
      const nearest = Math.min(...pairs(balloon.customShapePoints).map(([px, py]) => Math.hypot(balloon.x + px - x, balloon.y + py - y)));
      expect(nearest, `${x},${y}`).toBeLessThan(3);
    }
  });

  it("같은 자리를 두 바퀴 그린 획은 바깥 선 하나로 잇는다", async () => {
    const balloon = (await planStrokeBalloon(stroke([...handDrawnLoop(5, 1), ...handDrawnLoop(5, 1)]), "balloon"))!;
    const xs = pairs(balloon.customShapePoints).map(([x]) => balloon.x + x);
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(180);
  });

  it("어두운 색으로 채운 도형이면 대사를 흰 글자로 쓰고, 밝은 색이면 검은 글자로 쓴다", async () => {
    const textOn = async (fill: string | undefined) => (await planStrokeBalloon(stroke(handDrawnLoop(9), { fill }), "balloon"))!.textFill;
    for (const dark of ["#111111", "#000000", "#1a1a2e", "#1010c0", "#7a1f1f", "#111"]) expect(await textOn(dark), dark).toBe("#ffffff");
    for (const light of [undefined, "#ffffff", "#fff6d6", "#fee500", "#f4a6b8", "#8fd3a8"]) expect(await textOn(light), light ?? "채우지 않음").toBe("#111111");
    // 비쳐 보이는 채우기는 종이 위에 얹힌 밝기로 고른다. 읽을 수 없는 색이면 지금처럼 검은 글자다.
    expect(await textOn("#11111122")).toBe("#111111");
    expect(await textOn("#111111ee")).toBe("#ffffff");
    expect(await textOn("transparent")).toBe("#111111");
  });

  it("선 색과 눈에 보이던 굵기를 이어받고 획의 역할·불투명도는 물려받지 않는다", async () => {
    const path = handDrawnLoop(9);
    const source = {
      ...stroke(path, { strokeWidth: 10, brush: "gpen", pressures: path.map(() => 0.4), pressureModel: "linear-full-v1" }),
      groupId: "sketch", frameClipId: "cut", noClip: false, layerRole: "rough", layerColor: "blue", opacity: 0.4, blendMode: "multiply", name: "외침 풍선",
    } as DrawEl;
    const balloon = (await planStrokeBalloon(source, "balloon"))!;
    expect(balloon).toMatchObject({
      id: "balloon", type: "bubble", variant: "speech", stroke: "#223344", fill: "#ffffff", tail: "none", text: "",
      groupId: "sketch", frameClipId: "cut", noClip: false, layerColor: "blue", name: "외침 풍선",
    });
    expect(balloon.strokeWidth).toBeCloseTo(4, 1);
    for (const key of ["layerRole", "opacity", "blendMode", "points", "brush"]) expect(balloon).not.toHaveProperty(key);
  });
});

describe("원고에서 바꿔 끼우기", () => {
  const source = stroke(handDrawnLoop(4));
  const below = stroke([[0, 0], [10, 10]], { id: "below" });
  const caption = { id: "caption", type: "text", text: "안쪽 글", x: 0, y: 0, width: 200, fontSize: 24, fill: "#111111", rotation: 0, flowShapeId: "line" } as El;

  it("획이 있던 차례에 말풍선 하나만 넣고 나머지 요소는 그대로 둔다", async () => {
    const balloon = (await planStrokeBalloon(source, "balloon"))!;
    const elements: El[] = [below, source, { ...caption, flowShapeId: undefined } as El];
    const next = replaceStrokeWithBalloon(elements, [], source, balloon)!;
    expect(next.map(({ id }) => id)).toEqual(["below", "balloon", "caption"]);
    expect(next[0]).toBe(elements[0]);
    expect(next[2]).toBe(elements[2]);
  });

  it("계산하는 사이에 획이 바뀌거나 사라지거나 잠겼으면 넣지 않는다", async () => {
    const balloon = (await planStrokeBalloon(source, "balloon"))!;
    expect(replaceStrokeWithBalloon([below], [], source, balloon)).toBeNull();
    expect(replaceStrokeWithBalloon([{ ...source, strokeWidth: 9 }], [], source, balloon)).toBeNull();
    const locked = { ...source, locked: true } as El;
    expect(replaceStrokeWithBalloon([locked], [], locked as DrawEl, balloon)).toBeNull();
  });

  it("그 획 안에 흘리던 글은 보이던 줄 그대로 남는다", async () => {
    // 글을 흘리려면 끝이 시작점에 꼭 맞아야 한다.
    const loop = handDrawnLoop(4, 1);
    const closed = stroke([...loop, loop[0]!]);
    const balloon = (await planStrokeBalloon(closed, "balloon"))!;
    const next = replaceStrokeWithBalloon([closed, caption], [], closed, balloon)!;
    const text = next.find(({ id }) => id === "caption") as Extract<El, { type: "text" }>;
    expect(text.flowShapeId).toBeUndefined();
    expect(text.text.replace(/\s/gu, "")).toBe("안쪽글");
    expect(text.x).toBeGreaterThan(200);
  });
});
