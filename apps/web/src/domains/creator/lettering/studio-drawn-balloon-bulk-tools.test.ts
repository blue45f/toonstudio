import { describe, expect, it } from "vitest";

import { mergeSeededDialoguePagesIntoLiveCanvasPages } from "../studio-cuttoon-editor/studio-seeded-canvas-pages-merge";
import { mergeConsecutiveSpeakerBubblesInPages, splitDoubleLobeBubblesInPages } from "./studio-bubble-double-lobe-flow";
import { bubbleSilhouetteLocalPolygon } from "./studio-bubble-merge";
import { reflowAndSnapPagesForLocale } from "./studio-bubble-multitail-reflow-sync";
import { planStrokeBalloon } from "./studio-stroke-balloon";

import type { DialoguePageLike } from "./studio-dialogue-batch";
import type { PageState } from "../project/page-state";
import type { El } from "../studio-element-model";

type Balloon = Extract<El, { type: "bubble" }>;

// 말풍선을 한꺼번에 고치는 도구는 대사 상자만 안다. 직접 그린 테두리는 상자를 따라오지 않으므로 상자와 어긋나면 안 된다.

const LONG = "오늘은 정말 긴 하루였어. 너는 어땠어? 나는 아침부터 계속 뛰어다녔단 말이야.";

/** 가로 200, 세로 160인 하트로 바꾼 말풍선. 대사 상자는 그 안쪽의 납작한 자리다. */
async function heart(extra: Partial<Balloon> = {}): Promise<Balloon> {
  const points = Array.from({ length: 90 }, (_, index) => {
    const t = (index / 88) * Math.PI * 2;
    return [360 + 6.25 * 16 * Math.sin(t) ** 3, 420 - 5.6 * (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t))];
  }).flat();
  const balloon = (await planStrokeBalloon({ id: "line", type: "draw", kind: "freehand", mode: "pen", points, stroke: "#111111", strokeWidth: 3 }, "heart"))!;
  return { ...balloon, text: LONG, ...extra };
}
const plain = (extra: Partial<Balloon> = {}): Balloon => ({
  id: "plain", type: "bubble", variant: "speech", text: LONG, x: 80, y: 760, width: 169, height: 66, fill: "#ffffff", textFill: "#111111", rotation: 0, tail: "left", ...extra,
});
const page = (...elements: El[]): PageState => ({ id: "page", canvasH: 1600, bg: "#ffffff", bgGrad: null, groups: [], elements });
const asDialogue = (pages: readonly PageState[]) => pages as unknown as readonly DialoguePageLike[];
/** 도구가 돌려준 쪽을 열린 원고에 넣은 결과. */
const applied = (before: PageState, pages: readonly DialoguePageLike[]): Balloon[] =>
  mergeSeededDialoguePagesIntoLiveCanvasPages([before], before.id, pages)[0]!.elements as Balloon[];
const shapeOf = ({ x, y, width, height, customShapePoints, tail, tailDirection, tailXRatio, tailHeight, extraTails }: Balloon) =>
  ({ x, y, width, height, customShapePoints, tail, tailDirection, tailXRatio, tailHeight, extraTails });

describe("«다국어 박스·꼬리 재스냅»", () => {
  it.each(["ko", "en", "ja", "es"] as const)("직접 그린 말풍선의 자리와 테두리는 그대로 두고, 기본 말풍선만 글에 맞춘다: %s", async (locale) => {
    const before = page(await heart(), plain());
    const result = reflowAndSnapPagesForLocale(asDialogue([before]), { locale });
    const [drawn, ordinary] = applied(before, result.pages);
    expect(shapeOf(drawn!)).toEqual(shapeOf(before.elements[0] as Balloon));
    expect(ordinary!.height).toBeGreaterThan(66);
    // 손대지 않은 말풍선을 맞췄다고 세지 않는다.
    expect([result.updatedBubbleCount, result.keptOutlineCount]).toEqual([1, 1]);
  });

  it("번역한 대사는 직접 그린 말풍선에도 들어간다", async () => {
    const before = page(await heart());
    const result = reflowAndSnapPagesForLocale(asDialogue([before]), { locale: "en", localizedTextByElementId: { heart: "It was a long day." } });
    const [drawn] = applied(before, result.pages);
    expect(drawn!.text).toBe("It was a long day.");
    expect(shapeOf(drawn!)).toEqual(shapeOf(before.elements[0] as Balloon));
  });
});

describe("도구의 결과를 원고에 넣기", () => {
  it("직접 그린 말풍선은 상자가 옮겨진 만큼 옮기고, 커진 만큼은 따르지 않는다", async () => {
    const drawn = await heart();
    const before = page(drawn);
    const incoming = (change: object) => asDialogue([{ ...before, elements: [{ ...drawn, ...change }] as El[] }]);
    const [moved] = applied(before, incoming({ x: drawn.x + 40, y: drawn.y - 25 }));
    expect(shapeOf(moved!)).toEqual({ ...shapeOf(drawn), x: drawn.x + 40, y: drawn.y - 25 });
    const [fitted] = applied(before, incoming({ x: drawn.x - 18, width: drawn.width + 36, height: drawn.height * 2, tail: "left", tailXRatio: 0.35, tailHeight: 30, text: "새 대사" }));
    expect(shapeOf(fitted!)).toEqual(shapeOf(drawn));
    expect(fitted!.text).toBe("새 대사");
  });

  it("점을 다듬은 기본 말풍선은 테두리를 상자와 같은 비율로 키우고, 그려 둔 꼬리의 기록은 건드리지 않는다", () => {
    const ordinary = plain();
    const edited: Balloon = { ...ordinary, customShapePoints: bubbleSilhouetteLocalPolygon(ordinary, "classic") };
    const before = page(edited);
    const [grown] = applied(before, asDialogue([{ ...before, elements: [{ ...edited, width: 338, height: 99, tail: "right", tailDirection: "top", tailXRatio: 0.8 }] as El[] }]));
    expect([grown!.width, grown!.height, grown!.tail, grown!.tailDirection, grown!.tailXRatio]).toEqual([338, 99, "left", undefined, undefined]);
    grown!.customShapePoints!.forEach((value, index) => expect(value).toBeCloseTo(edited.customShapePoints![index]! * (index % 2 === 0 ? 2 : 1.5), 1));
  });

  it("같은 화자의 말풍선을 잇거나 // 로 나눠도 직접 그린 테두리와 상자가 어긋나지 않는다", async () => {
    const drawn = await heart({ name: "서연", text: "잠깐만 // 그게 아니라" });
    const next = plain({ name: "서연", text: "내 말 좀 들어 봐", x: 300, y: 560 });
    for (const tool of [mergeConsecutiveSpeakerBubblesInPages, splitDoubleLobeBubblesInPages]) {
      const before = page(drawn, next);
      const kept = applied(before, tool(asDialogue([before]), {}).pages).find(({ id }) => id === "heart");
      if (kept) expect(shapeOf(kept)).toEqual(shapeOf(drawn));
    }
  });
});
