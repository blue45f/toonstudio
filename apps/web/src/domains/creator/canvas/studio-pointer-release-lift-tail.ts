/**
 * 뗀 획 하나에 펜 떼기 꼬리(`../brush/studio-brush-lift-tail`)를 이어 붙인다.
 *
 * 꼬리는 획의 점으로 저장하므로 모든 센서 채널을 같은 점 수로 늘린다. 좌표와 필압만 꼬리 값이고, 속도·기울기·접촉 크기는 뗀
 * 순간의 값을 이어서 그 값에 물린 굵기·방향이 꼬리에서 튀지 않게 한다. 시각도 늘리지 않는다. 실제로 받지 않은 입력의 시각을
 * 지어내지 않기 위해서다. 붙일 수 없는 획은 같은 객체를 그대로 돌려준다.
 */

import {
  planStudioLiftTailSamples,
  studioBrushLiftTailField,
  type StudioLiftTailSkipReason,
} from "../brush/studio-brush-lift-tail";
import { MAX_COORDINATE, STUDIO_CRDT_STROKE_MAX_SAMPLES } from "../live/studio-crdt-document-constants";

import type { PerspectivePenSnapSession } from "../drawing/studio-perspective-pen-snap";
import type { DrawEl } from "../studio-element-model";
import type { StudioAdvancedRulerSnapState } from "../workspace/advanced-ruler-snap";

/** 뗀 순간의 값을 이어 가는 채널. 획에 없는 채널은 꼬리에도 없다. */
const HELD_CHANNELS = [
  "speeds",
  "sampleTimeOffsets",
  "tiltXs",
  "tiltYs",
  "twists",
  "tangentialPressures",
  "altitudeAngles",
  "azimuthAngles",
  "contactWidths",
  "contactHeights",
] as const;

export type StudioPointerReleaseLiftTailSkip =
  | StudioLiftTailSkipReason
  | "quick-shape"
  | "curved-guide"
  | "misaligned-channels"
  | "sample-budget"
  | "out-of-range";

export interface StudioPointerReleaseLiftTailInput {
  readonly stroke: DrawEl;
  /** 펜을 댈 때 기록한 브러시의 꼬리 세기. 꼬리를 가질 수 없는 획이면 없다. */
  readonly amount: unknown;
  readonly coordinateScale: unknown;
  /** `sampleTimeOffsets` 와 같은 시계로 잰, 펜을 뗀 시각. */
  readonly releaseTimeOffset: unknown;
  readonly quickShapeActive: boolean;
  /** 이 획이 붙어 간 자와 원근 가이드의 상태. 없으면 null. */
  readonly advancedRulerSnap: StudioAdvancedRulerSnapState | null;
  readonly perspectiveSnap: PerspectivePenSnapSession | null;
}

export interface StudioPointerReleaseLiftTailResult {
  readonly stroke: DrawEl;
  readonly appendedSampleCount: number;
  readonly skipped: StudioPointerReleaseLiftTailSkip | null;
}

/** 꼬리는 곧게 나가므로 곧은 자·투시선·등각 축에서는 안내선 위에 남지만, 휜 안내선에서는 벗어난다. */
function followsCurvedGuide(input: StudioPointerReleaseLiftTailInput): boolean {
  const ruler = input.advancedRulerSnap;
  if (ruler) return ruler.type !== "parallel" && ruler.type !== "radial";
  const guide = input.perspectiveSnap;
  return Boolean(guide && (
    guide.fisheyeStrength || guide.curvePoints || guide.singleCurvePoint || guide.auxiliaryKind === "concentric"
  ));
}

const numberOrNaN = (value: unknown): number => typeof value === "number" ? value : Number.NaN;

export function planStudioPointerReleaseLiftTail(
  input: StudioPointerReleaseLiftTailInput,
): StudioPointerReleaseLiftTailResult {
  const { stroke } = input;
  const keep = (skipped: StudioPointerReleaseLiftTailSkip): StudioPointerReleaseLiftTailResult => ({
    stroke, appendedSampleCount: 0, skipped,
  });
  const amount = studioBrushLiftTailField(input.amount).liftTail;
  if (amount === undefined) return keep("off");
  if (input.quickShapeActive) return keep("quick-shape");
  if (followsCurvedGuide(input)) return keep("curved-guide");

  const { points, pressures, speeds, sampleTimeOffsets } = stroke;
  const count = points.length / 2;
  if (!pressures || !speeds || !sampleTimeOffsets || pressures.length !== count) return keep("misaligned-channels");
  if (HELD_CHANNELS.some((key) => stroke[key] !== undefined && stroke[key].length !== count)) {
    return keep("misaligned-channels");
  }
  const tail = planStudioLiftTailSamples({ points, pressures, speeds, sampleTimeOffsets }, {
    amount,
    coordinateScale: numberOrNaN(input.coordinateScale),
    releaseTimeOffset: numberOrNaN(input.releaseTimeOffset),
  });
  if (tail.kind === "skip") return keep(tail.reason);
  const appended = tail.pressures.length;
  if (count + appended > STUDIO_CRDT_STROKE_MAX_SAMPLES) return keep("sample-budget");
  if (tail.points.some((value) => Math.abs(value) > MAX_COORDINATE)) return keep("out-of-range");

  const tailed: DrawEl = {
    ...stroke,
    points: [...points, ...tail.points],
    pressures: [...pressures, ...tail.pressures],
  };
  for (const key of HELD_CHANNELS) {
    const values = stroke[key];
    if (values) tailed[key] = [...values, ...Array.from({ length: appended }, () => values[count - 1]!)];
  }
  return { stroke: tailed, appendedSampleCount: appended, skipped: null };
}
