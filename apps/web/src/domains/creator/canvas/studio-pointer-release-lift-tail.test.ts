/** 뗀 획에 꼬리를 이어 붙일 때 모든 센서 채널이 점 수와 맞고, 붙이지 않을 때 획이 그대로인지 본다. */
import { describe, expect, it } from "vitest";

import { createDefaultPerspectiveGuide } from "../drawing/studio-perspective-guide-authoring";
import { createPerspectivePenSnapSession, type PerspectivePenSnapConfig } from "../drawing/studio-perspective-pen-snap";
import { MAX_COORDINATE, STUDIO_CRDT_STROKE_MAX_SAMPLES } from "../live/studio-crdt-document-constants";
import type { DrawEl } from "../studio-element-model";
import { createStudioAdvancedRulerOfType, type StudioAdvancedRuler } from "../workspace/advanced-ruler-document";
import { snapStudioAdvancedRulerStrokePoint } from "../workspace/advanced-ruler-snap";
import {
  planStudioPointerReleaseLiftTail,
  type StudioPointerReleaseLiftTailInput,
} from "./studio-pointer-release-lift-tail";

const COUNT = 8;
const channel = (value: (index: number) => number) => Array.from({ length: COUNT }, (_, index) => value(index));

/** 가로로 8 ms 마다 10 px 씩 가는 여덟 점. 뗀 시각 64 ms, 세기 0.5 면 50 px·여섯 점짜리 꼬리다. */
function flick(overrides: Partial<DrawEl> = {}): DrawEl {
  return {
    id: "flick", type: "draw", kind: "freehand", mode: "pen", brush: "pen", stroke: "#112233", strokeWidth: 4,
    points: channel((index) => index).flatMap((index) => [100 + 10 * index, 50]),
    pressures: channel(() => 0.5),
    speeds: [0, 1.2, 1.2, 1.2, 1.2, 1.1, 1.2, 1.3],
    sampleTimeOffsets: channel((index) => 8 * index),
    tiltXs: channel((index) => index), tiltYs: channel((index) => -index), twists: channel((index) => 10 * index),
    tangentialPressures: channel((index) => index / 100),
    altitudeAngles: channel((index) => 1 + index / 100), azimuthAngles: channel((index) => index / 10),
    contactWidths: channel((index) => 1 + index), contactHeights: channel((index) => 2 + index),
    ...overrides,
  };
}
function release(stroke: DrawEl, overrides: Partial<StudioPointerReleaseLiftTailInput> = {}) {
  const before = JSON.stringify(stroke);
  const result = planStudioPointerReleaseLiftTail({
    stroke, amount: 0.5, coordinateScale: 1, releaseTimeOffset: 64, quickShapeActive: false,
    advancedRulerSnap: null, perspectiveSnap: null, ...overrides,
  });
  expect(JSON.stringify(stroke)).toBe(before);
  return result;
}

const HELD = [
  "speeds", "sampleTimeOffsets", "tiltXs", "tiltYs", "twists", "tangentialPressures",
  "altitudeAngles", "azimuthAngles", "contactWidths", "contactHeights",
] as const;

describe("뗀 획에 꼬리 붙이기", () => {
  it("좌표와 필압은 꼬리 값으로, 나머지 채널은 뗀 순간의 값으로 여섯 점을 늘린다", () => {
    const stroke = flick();
    const { stroke: tailed, appendedSampleCount, skipped } = release(stroke);
    expect({ appendedSampleCount, skipped }).toEqual({ appendedSampleCount: 6, skipped: null });
    expect(tailed.points.slice(0, 16)).toEqual(stroke.points);
    expect(tailed.points).toHaveLength(28);
    expect(tailed.points.at(-2)).toBeCloseTo(220, 9);
    expect(tailed.pressures?.slice(0, COUNT)).toEqual(stroke.pressures);
    expect(tailed.pressures).toHaveLength(14);
    expect(tailed.pressures?.at(-1)).toBe(0);
    for (const key of HELD) {
      const last = stroke[key]!.at(-1)!;
      expect(tailed[key], key).toEqual([...stroke[key]!, last, last, last, last, last, last]);
    }
    expect({ ...tailed, points: [], pressures: [], ...Object.fromEntries(HELD.map((key) => [key, []])) })
      .toEqual({ ...stroke, points: [], pressures: [], ...Object.fromEntries(HELD.map((key) => [key, []])) });
  });

  it("원래 없던 채널은 만들지 않는다", () => {
    const stroke = flick();
    delete stroke.tiltXs;
    delete stroke.contactWidths;
    const { stroke: tailed, appendedSampleCount } = release(stroke);
    expect(appendedSampleCount).toBe(6);
    expect("tiltXs" in tailed).toBe(false);
    expect("contactWidths" in tailed).toBe(false);
  });

  it.each<[string, string, Partial<DrawEl>, Partial<StudioPointerReleaseLiftTailInput>]>([
    ["설정이 없으면", "off", {}, { amount: undefined }],
    ["설정이 0 이면", "off", {}, { amount: 0 }],
    ["스마트 도형이 켜져 있으면", "quick-shape", {}, { quickShapeActive: true }],
    ["필압이 없으면", "misaligned-channels", { pressures: undefined }, {}],
    ["속도가 없으면", "misaligned-channels", { speeds: undefined }, {}],
    ["시각이 없으면", "misaligned-channels", { sampleTimeOffsets: undefined }, {}],
    ["있는 채널의 길이가 점 수와 다르면", "misaligned-channels", { twists: [1, 2, 3] }, {}],
    ["확대율이 숫자가 아니면", "invalid-input", {}, { coordinateScale: "1" }],
    ["뗀 시각이 숫자가 아니면", "invalid-input", {}, { releaseTimeOffset: undefined }],
    ["멈췄다가 떼면", "rested", {}, { releaseTimeOffset: 400 }],
    ["천천히 떼면", "slow", { speeds: channel(() => 0.1) }, {}],
    [
      "꼬리가 좌표 한계를 넘으면", "out-of-range",
      { points: channel((index) => index).flatMap((index) => [MAX_COORDINATE - 80 + 10 * index, 50]) }, {},
    ],
  ])("%s 획 객체를 그대로 돌려준다", (_label, reason, strokeOverrides, inputOverrides) => {
    const stroke = flick(strokeOverrides);
    const result = release(stroke, inputOverrides);
    expect(result.stroke).toBe(stroke);
    expect(result).toMatchObject({ appendedSampleCount: 0, skipped: reason });
  });

  it("공동 작업 문서의 점 수 한계를 넘기지 않는다", () => {
    const long = STUDIO_CRDT_STROKE_MAX_SAMPLES - 5;
    const repeat = (values: readonly number[]) => [...Array.from({ length: long - COUNT }, () => values[0]!), ...values];
    const source = flick();
    const stroke: DrawEl = {
      ...source,
      points: [...Array.from({ length: long - COUNT }, () => [100, 50]).flat(), ...source.points],
      pressures: repeat(source.pressures!),
      ...Object.fromEntries(HELD.map((key) => [key, repeat(source[key]!)])),
    };
    const result = planStudioPointerReleaseLiftTail({
      stroke, amount: 0.5, coordinateScale: 1, releaseTimeOffset: 64, quickShapeActive: false,
      advancedRulerSnap: null, perspectiveSnap: null,
    });
    expect(result.stroke).toBe(stroke);
    expect(result.skipped).toBe("sample-budget");
  });

  // 자와 가이드는 실제 자 문서와 스냅 함수로 만든 상태를 쓴다.
  const CANVAS = { width: 800, height: 600 };
  const rulerSnap = (type: StudioAdvancedRuler["type"]) => {
    const ruler = createStudioAdvancedRulerOfType(type, {
      id: type, name: type, canvasWidth: CANVAS.width, canvasHeight: CANVAS.height,
    });
    const snapped = snapStudioAdvancedRulerStrokePoint(null, ruler, { x: 300, y: 260 }, { x: 340, y: 280 });
    if (!snapped) throw new Error(`${type} 자가 붙지 않았다`);
    return snapped.state;
  };
  const guideSnap = (config: Partial<PerspectivePenSnapConfig>) => {
    const session = createPerspectivePenSnapSession({
      enabled: true, guide: createDefaultPerspectiveGuide("two-point", CANVAS), canvas: CANVAS, ...config,
    }, { x: 300, y: 260 });
    if (!session) throw new Error("원근 가이드 세션이 열리지 않았다");
    return session;
  };

  it("곧은 자와 투시선을 따라간 획은 그 선 위로 꼬리가 이어진다", () => {
    for (const type of ["parallel", "radial"] as const) {
      expect(release(flick(), { advancedRulerSnap: rulerSnap(type) }).appendedSampleCount, type).toBe(6);
    }
    expect(release(flick(), { perspectiveSnap: guideSnap({}) }).appendedSampleCount).toBe(6);
    expect(release(flick(), { perspectiveSnap: guideSnap({ auxiliaryKind: "radial" }) }).appendedSampleCount).toBe(6);
  });

  it("휜 자와 곡선 투시를 따라간 획은 꼬리가 곡선을 벗어나므로 그대로 둔다", () => {
    for (const type of ["curve", "fisheye", "concentric"] as const) {
      expect(release(flick(), { advancedRulerSnap: rulerSnap(type) }).skipped, type).toBe("curved-guide");
    }
    for (const config of [{ fisheyeStrength: 0.6 }, { auxiliaryKind: "concentric" }, { auxiliaryKind: "curvilinear" }] as const) {
      expect(release(flick(), { perspectiveSnap: guideSnap(config) }).skipped, JSON.stringify(config)).toBe("curved-guide");
    }
  });
});
