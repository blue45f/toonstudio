import { describe, expect, it } from "vitest";

import { ringSignedArea, unionStudioPolygons, type StudioPathRing } from "../vector/studio-polygon-union";
import { duplicateMirroredPage } from "../workspace/pages";
import { planBalloonOutline, type BalloonOutlineTool } from "./studio-balloon-outline-tools";
import { bubbleSilhouetteLocalPolygon } from "./studio-bubble-merge";
import { withScaledBubbleOutline } from "./studio-bubble-outline-scale";
import { applyBubbleQuickTransform, type BubbleQuickTransformAction } from "./studio-bubble-quick-transform";
import { planStrokeBalloon } from "./studio-stroke-balloon";

import type { BubbleEl } from "../studio-element-model";

// 꺾인 꼬리를 붙인 말풍선을 키우거나 뒤집은 다음 다른 꼬리로 바꾸는 순서. 본체는 그 변경만 겪고 그대로여야 한다.

const PAGE_WIDTH = 720;
const resized = (width: number, height: number) => (bubble: BubbleEl): BubbleEl =>
  ({ ...bubble, ...withScaledBubbleOutline(bubble, { width: bubble.width * width, height: bubble.height * height }) }) as BubbleEl;
const quickly = (action: BubbleQuickTransformAction) => (bubble: BubbleEl): BubbleEl => ({ ...bubble, ...applyBubbleQuickTransform(bubble, action).patch }) as BubbleEl;
const CHANGES: readonly (readonly [string, (bubble: BubbleEl) => BubbleEl])[] = [
  ["옆 손잡이로 넓힘", resized(1.2, 1)], ["아래 손잡이로 높임", resized(1, 1.25)], ["모서리를 끎", resized(1.3, 1.15)],
  ["«가로 넓히기»", quickly("widen")], ["«세로 높이기»", quickly("heighten")], ["«좌우 반전»", quickly("flip-horizontal")], ["«상하 반전»", quickly("flip-vertical")],
  ["페이지 반전 복사", (bubble) => duplicateMirroredPage({ id: "page", bg: "#ffffff", bgGrad: null, canvasH: 1080, elements: [bubble] }, () => bubble.id, PAGE_WIDTH).elements[0] as BubbleEl],
];
const SWAPS = [["jointed", "lightning"], ["lightning", "jointed"]] as const;

const ring = ({ customShapePoints: points = [] }: BubbleEl): StudioPathRing =>
  Array.from({ length: points.length / 2 }, (_, index) => [points[index * 2]!, points[index * 2 + 1]!]);
const areaOf = (outline: StudioPathRing): number => Math.abs(ringSignedArea(outline));

async function withTail(bubble: BubbleEl, tool: BalloonOutlineTool): Promise<BubbleEl> {
  const result = await planBalloonOutline(bubble, "classic", tool);
  if (!result.ok) throw new Error(result.reason);
  return { ...bubble, ...result.patch };
}

/** `body`에 있었는데 `now`에는 없는 넓이(제곱 px). */
async function lostArea(body: StudioPathRing, now: StudioPathRing): Promise<number> {
  const joined = await unionStudioPolygons([[body], [now]]);
  return joined.reduce((sum, [outer, ...holes]) => sum + areaOf(outer!) - holes.reduce((all, hole) => all + areaOf(hole), 0), 0) - areaOf(now);
}

describe("꼬리를 붙이고 말풍선을 바꾼 뒤 다른 꼬리로 바꾸기", () => {
  /** 손으로 그린 것처럼 떨리는 닫힌 선. */
  function loop(seed: number): number[] {
    let state = seed * 7919;
    const random = () => { state = (state * 48271) % 2147483647; return state / 2147483647; };
    const [rx, ry, sway] = [90 + random() * 80, 60 + random() * 60, random() * 6];
    return Array.from({ length: 90 }, (_, index) => {
      const angle = (index / 88) * Math.PI * 2 - Math.PI / 2;
      const reach = 1 + 0.05 * Math.sin(angle * 3 + sway) + (random() - 0.5) * 0.02;
      return [400 + rx * reach * Math.cos(angle), 300 + ry * reach * Math.sin(angle)];
    }).flat();
  }

  const draw = async (seed: number) =>
    (await planStrokeBalloon({ id: "line", type: "draw", kind: "freehand", mode: "pen", points: loop(seed), stroke: "#111111", strokeWidth: 3 }, "balloon"))!;

  it.each(CHANGES)("직접 그린 말풍선의 본체는 그대로 남는다: %s", async (_name, change) => {
    for (let seed = 1; seed <= 40; seed += 1) {
      const drawn = await draw(seed);
      const [first, second] = SWAPS[seed % 2]!;
      const after = ring(await withTail(change(await withTail(drawn, first)), second));
      const body = ring(change(drawn));
      const kept = body.filter(([x, y]) => after.some(([ax, ay]) => Math.hypot(ax - x, ay - y) < 0.1));
      // 꼬리가 나는 자리의 점 몇 개만 꼬리에 가린다.
      expect(kept.length / body.length, `${seed}번째 고리`).toBeGreaterThan(0.85);
    }
  });

  it.each(CHANGES.filter(([name]) => name.includes("반전")))("직접 그린 말풍선을 뒤집었으면 뒤집힌 자리에 처음부터 그 꼬리를 붙인 것과 같다: %s", async (_name, change) => {
    for (let seed = 1; seed <= 12; seed += 1) {
      const drawn = await draw(seed);
      const [first, second] = SWAPS[seed % 2]!;
      const turned = change(await withTail(drawn, first));
      const { tail, tailDirection, tailXRatio } = turned;
      const [after, fresh] = [ring(await withTail(turned, second)), ring(await withTail({ ...change(drawn), tail, tailDirection, tailXRatio }, second))];
      expect(await lostArea(after, fresh) + await lostArea(fresh, after), `${seed}번째 고리`).toBeLessThan(5);
    }
  });

  const standard = (variant: BubbleEl["variant"], extra: Partial<BubbleEl> = {}): BubbleEl => ({
    id: "balloon", type: "bubble", variant, text: "대사", x: 100, y: 100, width: 240, height: 140, fill: "#ffffff", textFill: "#111111", rotation: 0, tail: "left", ...extra,
  });

  it.each(CHANGES)("분노 말풍선은 꼬리 옆의 가시를 잃지 않는다: %s", async (_name, change) => {
    for (const [first, second] of SWAPS) {
      const plain = standard("angry");
      const bare = { ...plain, tail: "none" as const };
      const after = ring(await withTail(change(await withTail(plain, first)), second));
      expect(await lostArea(ring(change({ ...bare, customShapePoints: bubbleSilhouetteLocalPolygon(bare, "classic") })), after), `${first} → ${second}`).toBeLessThan(10);
    }
  });

  it.each(CHANGES)("겁먹은 말풍선의 꼬리는 하나다: %s", async (_name, change) => {
    // 이 종류의 기본 모양은 꼬리를 늘 아래에 그리고, 저장된 방향은 무엇이든 될 수 있다.
    for (const tailDirection of [undefined, "bottom", "top", "left", "right"] as const) for (const tail of ["left", "right"] as const) for (const [first, second] of SWAPS) {
      const plain = standard("scared", { tail, ...(tailDirection ? { tailDirection } : {}) });
      const once = change(await withTail(plain, first));
      const heights = (bubble: BubbleEl) => { const ys = ring(bubble).map(([, y]) => y); return [Math.min(...ys), Math.max(...ys) - bubble.height]; };
      const [top, bottom] = heights(await withTail(once, second));
      const [wasTop, wasBottom] = heights(once);
      const name = `${tail} ${tailDirection ?? "정하지 않음"} ${first} → ${second}`;
      expect([top! < -20, bottom! > 20], name).toEqual([wasTop! < -20, wasBottom! > 20]);
      expect([top! < -20, bottom! > 20].filter(Boolean), name).toHaveLength(1);
    }
  });
});
