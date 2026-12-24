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

  it.each(PARAMETRIC_BUBBLE_BASE_SHAPES)("넣은 %s 말풍선의 꼬리도 꼬리 서랍이 찾아 바꾸고, 본체는 그대로 둔다", async (shape) => {
    for (const mood of moods) {
      const before = await plan({ shape, mood, params: PARAMETRIC_BUBBLE_PRESET_TABLE[mood].geometryParams, hasTail: true });
      const bare = await plan({ shape, mood, params: PARAMETRIC_BUBBLE_PRESET_TABLE[mood].geometryParams, hasTail: false });
      const result = await planBalloonOutline({ ...before, id: "balloon", type: "bubble", x: 0, y: 0, rotation: 0 }, "classic", "lightning");
      if (!result.ok) throw new Error(result.reason);
      const after = ring({ ...before, ...result.patch } as StudioShapedBalloon);
      const body = ring(bare);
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
