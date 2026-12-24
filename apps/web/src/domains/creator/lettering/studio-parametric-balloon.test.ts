import { describe, expect, it } from "vitest";

import { studioElementToCrdtSceneElement } from "../live/studio-crdt-page-bridge";
import { ringSignedArea, type StudioPathRing } from "../vector/studio-polygon-union";
import { planBalloonOutline } from "./studio-balloon-outline-tools";
import { bubbleHorizontalPadding, bubbleVerticalPadding } from "./studio-bubble-text-fit";
import { planEmotionBalloon } from "./studio-emotion-gallery-balloon";
import { PARAMETRIC_BALLOON_SLIDERS, planParametricBalloon, type ParametricBalloonChoice } from "./studio-parametric-balloon";
import {
  PARAMETRIC_BUBBLE_BASE_SHAPES, PARAMETRIC_BUBBLE_EMOTION_PRESETS, PARAMETRIC_BUBBLE_PRESET_TABLE, PARAMETRIC_BUBBLE_SLIDER_SPECS,
  type ParametricBubbleBaseShape, type ParametricBubbleGeometryParams,
} from "./studio-parametric-emotion-bubble";

import type { El } from "../studio-element-model";
import type { StudioShapedBalloon } from "./studio-shaped-balloon";

const ring = ({ customShapePoints: points }: StudioShapedBalloon): StudioPathRing =>
  Array.from({ length: points.length / 2 }, (_, index) => [points[index * 2]!, points[index * 2 + 1]!]);
const spec = (key: keyof ParametricBubbleGeometryParams) => PARAMETRIC_BUBBLE_SLIDER_SPECS.find((one) => one.key === key)!;

function isInside([x, y]: readonly [number, number], outline: StudioPathRing): boolean {
  return outline.filter(([ax, ay], index) => {
    const [bx, by] = outline[(index + 1) % outline.length]!;
    return ay > y !== by > y && x < ax + ((y - ay) / (by - ay)) * (bx - ax);
  }).length % 2 === 1;
}

async function plan(choice: ParametricBalloonChoice): Promise<StudioShapedBalloon> {
  const balloon = await planParametricBalloon(choice, "대사");
  if (!balloon) throw new Error(`한 줄로 이어지지 않았다: ${JSON.stringify(choice)}`);
  return balloon;
}

/** 대사 자리에 따라 원점이 다른 두 윤곽을 견주려고, 꼬리와 먼 맨 위 점에 맞춘다. */
function fromTop(balloon: StudioShapedBalloon): StudioPathRing {
  const outline = ring(balloon);
  const [left, top] = outline.reduce((highest, point) => (point[1] < highest[1] ? point : highest));
  return outline.map(([x, y]) => [x - left, y - top]);
}

/** 캔버스에 넣었을 때 저장할 수 있고, 대사 자리가 테두리 안에 있는 말풍선인지. */
function expectInsertable(balloon: StudioShapedBalloon) {
  const outline = ring(balloon);
  expect(outline.length).toBeLessThanOrEqual(240);
  expect(Math.abs(ringSignedArea(outline))).toBeGreaterThan(5000);
  const [side, { top, bottom }] = [bubbleHorizontalPadding(balloon.fontSize ?? 24), bubbleVerticalPadding(balloon.fontSize ?? 24)];
  for (const corner of [[side, top], [balloon.width - side, top], [side, balloon.height - bottom], [balloon.width - side, balloon.height - bottom]] as const) {
    expect(isInside(corner, outline)).toBe(true);
  }
  const element = { ...balloon, id: "balloon", type: "bubble", x: 0, y: 0, rotation: 0 } as El;
  expect(() => studioElementToCrdtSceneElement("page", element)).not.toThrow();
  // 점이 겹치면 «점 편집»이 그 윤곽을 고치지 못한다.
  expect(new Set(outline.map((point) => point.join(","))).size).toBe(outline.length);
}

describe("감정 말풍선 패널이 넣는 말풍선", () => {
  const moods = PARAMETRIC_BUBBLE_EMOTION_PRESETS;

  it.each(PARAMETRIC_BUBBLE_BASE_SHAPES)("%s 모양은 어떤 감정에서도 한 줄로 이어진 윤곽으로 들어간다", async (shape) => {
    for (const mood of moods) for (const hasTail of [true, false]) {
      const params = PARAMETRIC_BUBBLE_PRESET_TABLE[mood].geometryParams;
      const balloon = await plan({ shape, mood, params, hasTail });
      expectInsertable(balloon);
      expect(balloon.strokeWidth).toBe(params.thickness);
      expect(balloon.tail === "none").toBe(!hasTail);
    }
  });

  it.each(PARAMETRIC_BUBBLE_BASE_SHAPES)("%s에 나온 조절기는 다른 값이 어떻든 저마다 윤곽이나 선을 바꾼다", async (shape) => {
    const keys = PARAMETRIC_BALLOON_SLIDERS[shape].map(({ key }) => key);
    const allAt = (end: "min" | "max") => Object.fromEntries(PARAMETRIC_BUBBLE_SLIDER_SPECS.map((one) => [one.key, one[end]])) as unknown as ParametricBubbleGeometryParams;
    for (const others of [PARAMETRIC_BUBBLE_PRESET_TABLE.custom.geometryParams, allAt("min"), allAt("max")]) for (const key of keys) {
      const [low, high] = await Promise.all([spec(key).min, spec(key).max].map((value) => plan({ shape, mood: "custom", params: { ...others, [key]: value }, hasTail: true })));
      expectInsertable(low!);
      expectInsertable(high!);
      const looks = ({ customShapePoints, strokeWidth }: StudioShapedBalloon) => JSON.stringify(key === "thickness" ? strokeWidth : customShapePoints);
      expect(looks(low!), key).not.toBe(looks(high!));
    }
  });

  it("값을 아무렇게나 섞어도 끊기지 않는다", async () => {
    let state = 7;
    const random = () => { state = (state * 48271) % 2147483647; return state / 2147483647; };
    for (let turn = 0; turn < 120; turn += 1) {
      const shape: ParametricBubbleBaseShape = PARAMETRIC_BUBBLE_BASE_SHAPES[turn % PARAMETRIC_BUBBLE_BASE_SHAPES.length]!;
      const params = Object.fromEntries(PARAMETRIC_BUBBLE_SLIDER_SPECS.map((one) => [one.key, one.min + random() * (one.max - one.min)])) as unknown as ParametricBubbleGeometryParams;
      expectInsertable(await plan({ shape, mood: "custom", params, hasTail: turn % 3 !== 0 }));
    }
  });

  it.each(["shout", "self-talk"] as const)("%s에 꼬리를 달면 꼬리 자리의 가시와 방사선만 통째로 빠지고 나머지는 밑동까지 그대로다", async (shape) => {
    for (const mood of moods) {
      const params = PARAMETRIC_BUBBLE_PRESET_TABLE[mood].geometryParams;
      const [bare, tailed] = await Promise.all([false, true].map(async (hasTail) => fromTop(await plan({ shape, mood, params, hasTail })))) as [StudioPathRing, StudioPathRing];
      const at = (outline: StudioPathRing, index: number) => outline[(index + outline.length) % outline.length]!;
      const middle = Math.max(...bare.map(([, y]) => y)) / 2;
      const isSame = ([ax, ay]: readonly [number, number], [bx, by]: readonly [number, number]) => Math.hypot(ax - bx, ay - by) < 0.05;
      const tips = bare.flatMap((tip, index) => (tip[1] > middle && [-1, 1].every((step) => at(bare, index + step)[1] < tip[1] - 2) ? [index] : []));
      const kept = tips.filter((index) => tailed.some((point) => isSame(point, bare[index]!)));
      // 꼬리는 아래쪽 둘레의 일부만 차지한다.
      expect(tips.length - kept.length, `${mood}: ${tips.length}개 가운데 ${kept.length}개가 남음`).toBeLessThanOrEqual(Math.max(1, tips.length * 0.4));
      for (const index of kept) {
        const now = tailed.findIndex((point) => isSame(point, bare[index]!));
        const [tipX, tipY] = bare[index]!;
        // 꼬리가 골을 덮으면 옆선이 꼬리에서 끝난다. 그래도 끝에서 밑동으로 가는 선 위에 있어야 한다.
        for (const [rootX, rootY] of [-1, 1].map((step) => at(bare, index + step))) {
          const length = Math.hypot(rootX - tipX, rootY - tipY);
          const isOnSide = ([x, y]: readonly [number, number]) =>
            Math.abs((x - tipX) * (rootY - tipY) - (y - tipY) * (rootX - tipX)) / length < 0.1 && Math.hypot(x - tipX, y - tipY) < length + 0.1;
          expect([-1, 1].some((step) => isOnSide(at(tailed, now + step))), `${mood} ${index}`).toBe(true);
        }
      }
    }
  });

  it.each(PARAMETRIC_BUBBLE_BASE_SHAPES)("넣은 %s 말풍선의 꼬리도 꼬리 서랍이 찾아 바꾸고, 본체는 그대로 둔다", async (shape) => {
    for (const mood of moods) {
      const before = await plan({ shape, mood, params: PARAMETRIC_BUBBLE_PRESET_TABLE[mood].geometryParams, hasTail: true });
      const bare = await plan({ shape, mood, params: PARAMETRIC_BUBBLE_PRESET_TABLE[mood].geometryParams, hasTail: false });
      const result = await planBalloonOutline({ ...before, id: "balloon", type: "bubble", x: 0, y: 0, rotation: 0 }, "classic", "lightning");
      if (!result.ok) throw new Error(result.reason);
      const after = fromTop({ ...before, ...result.patch } as StudioShapedBalloon);
      const body = fromTop(bare);
      const kept = body.filter(([x, y]) => after.some(([ax, ay]) => Math.hypot(ax - x, ay - y) < 0.05));
      expect(kept.length / body.length, mood).toBeGreaterThan(0.75);
    }
  });
});

describe("감정 갤러리가 넣는 말풍선", () => {
  const emotions = ["rage-shout", "shock-gasp", "whisper-secret", "thought-monologue", "romance-blush", "neutral-calm"] as const;

  it.each(emotions)("%s는 강도가 얼마든 고른 색과 대사로 들어간다", async (emotion) => {
    for (const strength of [0, 0.3, 0.8, 1]) {
      const balloon = await planEmotionBalloon({ emotion, stroke: "#e5484d", text: "그만해!!!", strength });
      if (!balloon) throw new Error("한 줄로 이어지지 않았다");
      expectInsertable(balloon);
      expect(balloon).toMatchObject({ text: "그만해!!!", stroke: "#e5484d", tail: "left" });
    }
  });

  it("강도가 0이면 모든 감정이 같은 타원이고, 강할수록 글자 크기가 감정을 따라간다", async () => {
    const at = async (emotion: (typeof emotions)[number], strength: number) => (await planEmotionBalloon({ emotion, stroke: "#111111", text: "대사", strength }))!;
    const calm = await Promise.all(emotions.map((emotion) => at(emotion, 0)));
    for (const { customShapePoints } of calm) expect(customShapePoints).toEqual(calm[0]!.customShapePoints);
    expect((await at("rage-shout", 1)).fontSize).toBeGreaterThan((await at("rage-shout", 0.4)).fontSize!);
    expect((await at("whisper-secret", 1)).fontSize).toBeLessThan(24);
  });
});
