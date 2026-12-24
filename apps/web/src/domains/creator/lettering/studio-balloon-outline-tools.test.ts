import { describe, expect, it } from "vitest";

import { studioElementToCrdtSceneElement } from "../live/studio-crdt-page-bridge";
import { ringSignedArea, unionStudioPolygons } from "../vector/studio-polygon-union";
import { balloonOutlineDropsStyle, planBalloonOutline, thoughtBalloonPatch, type BalloonOutlineTool } from "./studio-balloon-outline-tools";
import { computeCustomShapePointsForBubble } from "./studio-bubble-custom-shape";
import { withScaledBubbleOutline } from "./studio-bubble-outline-scale";
import { applyBubbleQuickTransform } from "./studio-bubble-quick-transform";

import type { BubbleEl } from "../studio-element-model";

const TOOLS: readonly BalloonOutlineTool[] = ["spline", "jointed", "lightning"];
const TAIL_TOOLS = ["jointed", "lightning"] as const;

function balloon(extra: Partial<BubbleEl> = {}): BubbleEl {
  return {
    id: "balloon", type: "bubble", variant: "speech", text: "대사", x: 0, y: 0, width: 180, height: 120,
    fill: "#ffffff", textFill: "#111111", rotation: 0, tail: "left", ...extra,
  };
}

async function apply(bubble: BubbleEl, tool: BalloonOutlineTool): Promise<BubbleEl> {
  const result = await planBalloonOutline(bubble, "classic", tool);
  if (!result.ok) throw new Error(result.reason);
  const next = { ...bubble, ...result.patch };
  expect(() => studioElementToCrdtSceneElement("page", next)).not.toThrow();
  return next;
}

const pairs = (points: readonly number[] = []): [number, number][] =>
  Array.from({ length: points.length / 2 }, (_, index) => [points[index * 2]!, points[index * 2 + 1]!]);

/** 두 윤곽이 서로 겹치지 않는 넓이(제곱 px). */
async function differenceBetween(left: BubbleEl, right: BubbleEl): Promise<number> {
  const [a, b] = [pairs(left.customShapePoints), pairs(right.customShapePoints)];
  const joined = await unionStudioPolygons([[a], [b]]);
  const areaOf = (ring: readonly (readonly [number, number])[]) => Math.abs(ringSignedArea(ring as [number, number][]));
  const union = joined.reduce((sum, [outer, ...holes]) => sum + areaOf(outer!) - holes.reduce((all, hole) => all + areaOf(hole), 0), 0);
  return 2 * union - areaOf(a) - areaOf(b);
}

/** 꼬리가 나간 쪽으로 가장 멀리 나간 점까지의 거리. */
function reachOf(bubble: BubbleEl): number {
  const ring = pairs(bubble.customShapePoints);
  switch (bubble.tailDirection) {
    case "top": return -Math.min(...ring.map(([, y]) => y));
    case "left": return -Math.min(...ring.map(([x]) => x));
    case "right": return Math.max(...ring.map(([x]) => x));
    default: return Math.max(...ring.map(([, y]) => y));
  }
}

describe("한 윤곽으로 잇는 계산", () => {
  const variants = ["speech", "whisper", "shout", "angry", "heart", "scared", "phone", "box", "system", "cloud-soft"] as const;
  const directions = ["bottom", "top", "left", "right"] as const;

  it.each(variants)("%s 말풍선은 네 방향 모두 엇갈리지 않는 닫힌 선 하나가 된다", async (variant) => {
    for (const tailDirection of directions) {
      for (const [width, height] of [[180, 120], [90, 260], [640, 300]] as const) {
        for (const tool of TOOLS) {
          const next = await apply(balloon({ variant, tailDirection, width, height }), tool);
          const ring = pairs(next.customShapePoints);
          const pieces = await unionStudioPolygons([[ring]]);
          expect(pieces, `${tool} ${tailDirection}`).toHaveLength(1);
          expect(pieces[0]).toHaveLength(1);
          expect(ring.length).toBeLessThanOrEqual(260);
        }
      }
    }
  });

  it.each([...variants, "thought"] as const)("%s 말풍선에서 꺾인 꼬리 둘을 번갈아 눌러도 끝은 제자리고 옛 꼬리의 뿌리가 남지 않는다", async (variant) => {
    for (const tailDirection of directions) {
      for (const [width, height] of [[180, 120], [320, 240]] as const) {
        const bubble = balloon({ variant, tailDirection, width, height });
        const [jointed, lightning] = [await apply(bubble, "jointed"), await apply(bubble, "lightning")];
        let current = jointed;
        for (const [tool, fresh] of [["lightning", lightning], ["jointed", jointed], ["lightning", lightning]] as const) {
          current = await apply(current, tool);
          const name = `${tool} ${tailDirection} ${width}`;
          expect(reachOf(current), name).toBeCloseTo(reachOf(jointed), 1);
          expect(await differenceBetween(current, fresh), name).toBeLessThan(5);
        }
      }
    }
  });

  it("꼬리를 꺼 둔 말풍선에 붙인 꼬리도 갈아 끼우고, «꼬리 없음»은 그대로 둔다", async () => {
    for (const variant of [...variants, "thought"] as const) {
      const bubble = balloon({ variant, tail: "none" });
      const [jointed, lightning] = [await apply(bubble, "jointed"), await apply(bubble, "lightning")];
      const swapped = await apply(jointed, "lightning");
      expect(await differenceBetween(swapped, lightning), variant).toBeLessThan(5);
      expect(swapped.tail, variant).toBe("none");
    }
  });

  it("손으로 그린 윤곽에서도 꺾인 꼬리를 바꾸면 처음부터 그 꼬리를 붙인 것과 같다", async () => {
    const oval = Array.from({ length: 40 }, (_, index) => {
      const angle = (index / 40) * Math.PI * 2;
      return [83 + 105 * Math.cos(angle) * (1 + 0.04 * Math.sin(index)), 56 + 80 * Math.sin(angle) * (1 + 0.03 * Math.cos(index * 1.7))];
    }).flat();
    const drawn = balloon({ width: 166, height: 112, tail: "none", customShapePoints: oval });
    const [jointed, lightning] = [await apply(drawn, "jointed"), await apply(drawn, "lightning")];
    expect(await differenceBetween(await apply(jointed, "lightning"), lightning)).toBeLessThan(10);
    expect(await differenceBetween(await apply(lightning, "jointed"), jointed)).toBeLessThan(10);
  });

  it("꼬리 끝을 끌어 놓은 뒤 다른 꼬리로 바꾸면 끌어 놓은 끝만 이어받는다", async () => {
    for (const variant of ["heart", "thought", "speech"] as const) {
      const jointed = await apply(balloon({ variant }), "jointed");
      const before = pairs(jointed.customShapePoints);
      const tip = before.reduce((far, point) => (point[1] > far[1] ? point : far));
      const moved = { ...jointed, customShapePoints: before.flatMap((point) => (point === tip ? [tip[0] - 18, tip[1] + 22] : point)) };
      const after = pairs((await apply(moved, "lightning")).customShapePoints);
      expect(after.some(([x, y]) => Math.hypot(x - tip[0] + 18, y - tip[1] - 22) < 0.02), variant).toBe(true);
      // 번개 꼬리에는 옆점이 넷뿐이다. 휜 꼬리의 점이 하나라도 남으면 이보다 많아진다.
      expect(after.filter(([, y]) => y > 122), variant).toHaveLength(5);
    }
  });

  it("꼬리 밑동 폭을 정한 말풍선을 키운 뒤 꼬리를 바꿔도 끝이 밀려나지 않는다", async () => {
    for (const tailDirection of ["bottom", "left"] as const) {
      const jointed = await apply(balloon({ tailBase: 24, tailDirection }), "jointed");
      const grown = { ...jointed, width: 288, height: 192, ...withScaledBubbleOutline(jointed, { width: 288, height: 192 } as Partial<BubbleEl>) } as BubbleEl;
      expect(reachOf(await apply(grown, "lightning")), tailDirection).toBeCloseTo(reachOf(grown), 1);
      expect(() => studioElementToCrdtSceneElement("page", grown)).not.toThrow();
    }
  });

  it("꼬리가 둘인 말풍선에서 주 꼬리만 바뀌고 다른 꼬리는 남는다", async () => {
    const chorus = balloon({ width: 260, extraTails: [{ direction: "bottom", ratio: 0.75, length: 30, base: 20, side: "center", bend: 0 }] });
    for (const tool of TOOLS) {
      const next = await apply(chorus, tool);
      expect(pairs(next.customShapePoints).some(([x, y]) => Math.abs(x - 195) < 0.1 && Math.abs(y - 150) < 0.1), tool).toBe(true);
    }
  });

  it("꼬리 길이 칸에 적은 길이까지 뻗는다", async () => {
    const next = await apply(balloon({ tailHeight: 110 }), "jointed");
    expect(Math.max(...pairs(next.customShapePoints).map(([, y]) => y))).toBeCloseTo(230, 0);
  });

  it("휘는 방향은 꼬리 휘기 칸의 부호를 따른다", async () => {
    const bow = async (tailBend: number) => {
      const next = await apply(balloon({ tailBend }), "jointed");
      const upperHalf = pairs(next.customShapePoints).filter(([, y]) => y > 125 && y < 145);
      return Math.min(...upperHalf.map(([x]) => x)) + Math.max(...upperHalf.map(([x]) => x));
    };
    expect(await bow(-1)).toBeLessThan(await bow(1));
  });

  it("다듬은 윤곽의 점은 꼬리를 바꿔도 제자리에 있다", async () => {
    const converted = computeCustomShapePointsForBubble({ width: 180, height: 120, theme: "classic", tail: "left" });
    // 본체의 오른쪽 위 모서리를 끌어낸 윤곽이다.
    const corner = pairs(converted).findIndex(([x, y]) => x === 180 && y === 18);
    const edited = [...converted];
    edited[corner * 2] = 230;
    edited[corner * 2 + 1] = -20;
    const bodyPoints = pairs(edited).filter(([, y]) => y <= 120);
    for (const tool of TOOLS) {
      const outline = pairs((await apply(balloon({ customShapePoints: edited }), tool)).customShapePoints);
      for (const [x, y] of bodyPoints) {
        expect(outline.some(([px, py]) => Math.hypot(px - x, py - y) < 0.02), `${tool} ${x},${y}`).toBe(true);
      }
    }
  });

  it("대사 상자보다 넓은 윤곽의 가시와 아랫배를 꼬리로 잘못 알고 떼지 않는다", async () => {
    // 손으로 그린 외침 풍선처럼 대사 상자 밖으로 가시 열둘이 나와 있고 아직 꼬리가 없다.
    const spikes = Array.from({ length: 12 }, (_, index): [number, number] => {
      const angle = (index / 12) * Math.PI * 2;
      return [65 + 120 * Math.cos(angle), 40 + 85 * Math.sin(angle)];
    });
    const outline = spikes.flatMap(([x, y], index) => {
      const angle = ((index + 0.5) / 12) * Math.PI * 2;
      return [x, y, 65 + 75 * Math.cos(angle), 40 + 52 * Math.sin(angle)];
    });
    const kept = (bubble: BubbleEl) => spikes.filter(([x, y]) =>
      pairs(bubble.customShapePoints).some(([px, py]) => Math.hypot(px - x, py - y) < 0.02));
    const first = await apply(balloon({ width: 130, height: 80, tail: "none", customShapePoints: outline }), "jointed");
    expect(kept(first)).toHaveLength(12);
    // 꼬리가 생겼으므로 다음 단추는 이 꼬리만 갈아 끼운다. 작가가 꺼 둔 «꼬리 없음»은 바꾸지 않는다.
    expect(first.tail).toBe("none");
    const second = await apply(first, "lightning");
    expect(kept(second)).toHaveLength(12);
    const lowest = (bubble: BubbleEl) => Math.max(...pairs(bubble.customShapePoints).map(([, y]) => y));
    expect(lowest(second)).toBeLessThan(lowest(first) + 12);
  });

  it("직접 그린 윤곽의 점 하나가 우연히 기본 모양 위에 있어도, 본체는 그대로 두고 꼬리만 바꾼다", async () => {
    // 상자보다 크게 그린 타원이다. 가운데 위의 점만 기본 모양의 윗변(y=0)에 닿는다.
    const oval = Array.from({ length: 24 }, (_, index): [number, number] => {
      const angle = (index / 24) * Math.PI * 2 - Math.PI / 2;
      return index === 0 ? [90, 0] : [90 + 108 * Math.cos(angle), 60 + 74 * Math.sin(angle)];
    });
    const left = oval.findIndex(([x, y]) => y > 100 && x < 60);
    const drawn = balloon({ tailXRatio: 0.3, customShapePoints: [...oval.slice(0, left), [44, 182], ...oval.slice(left)].flat() });
    for (const tool of TAIL_TOOLS) {
      const next = pairs((await apply(drawn, tool)).customShapePoints);
      const kept = oval.filter(([x, y]) => next.some(([nx, ny]) => Math.hypot(nx - x, ny - y) < 0.02));
      expect(kept.length).toBeGreaterThanOrEqual(21);
    }
  });

  it("자동 부착한 대상을 적어 둔 채로도 직접 만든 윤곽은 좌우로 뒤집을 수 있다", async () => {
    const anchored = balloon({ tailAnchorPoint: { x: 40, y: 400 } });
    expect(applyBubbleQuickTransform(anchored, "flip-horizontal").outcome).toBe("anchored-tail");
    const next = await apply(anchored, "jointed");
    expect(next.tailAnchorPoint).toEqual({ x: 40, y: 400 });
    expect(applyBubbleQuickTransform(next, "flip-horizontal").outcome).toBe("applied");
  });

  it("본체가 두 덩어리로 엇갈렸거나 꼬리와의 사이에 빈 곳이 갇히면 거절한다", async () => {
    const crossed = balloon({ customShapePoints: [0, 0, 180, 120, 180, 0, 0, 120] });
    // 아래가 안쪽까지 파인 ㄷ자 윤곽. 꼬리가 입구를 막으면 안에 빈 곳이 갇힌다.
    const hollow = balloon({
      tailXRatio: 0.5, tailBase: 70,
      customShapePoints: [0, 0, 180, 0, 180, 120, 110, 120, 110, 100, 150, 100, 150, 20, 30, 20, 30, 100, 70, 100, 70, 120, 0, 120],
    });
    for (const tool of TAIL_TOOLS) {
      expect(await planBalloonOutline(crossed, "classic", tool)).toEqual({ ok: false, reason: "split" });
      expect(await planBalloonOutline(hollow, "classic", tool)).toEqual({ ok: false, reason: "split" });
    }
  });

  it("이미 매끄러운 윤곽은 점을 늘리지 않고 알린다", async () => {
    const converted = computeCustomShapePointsForBubble({ width: 180, height: 120, theme: "classic", tail: "left" });
    expect(await planBalloonOutline(balloon({ customShapePoints: converted }), "classic", "spline")).toEqual({ ok: false, reason: "already-smooth" });
  });
});

describe("윤곽 대신 말풍선 종류로 만드는 것", () => {
  it("꼬리를 없앤 말풍선만 꼬리를 다시 켜고, 다른 값은 건드리지 않는다", () => {
    expect(thoughtBalloonPatch(balloon({ tail: "none" }))).toEqual({ variant: "thought", tail: "left" });
    expect(thoughtBalloonPatch(balloon({ tail: "right" }))).toEqual({ variant: "thought" });
  });

  it("직접 만든 윤곽에 나타나지 않는 꾸밈이 있을 때만 알린다", () => {
    expect(balloonOutlineDropsStyle(balloon())).toBe(false);
    expect(balloonOutlineDropsStyle(balloon({ variant: "whisper" }))).toBe(true);
    expect(balloonOutlineDropsStyle(balloon({ variant: "whisper", customShapePoints: [0, 0, 10, 0, 10, 10] }))).toBe(false);
  });
});
