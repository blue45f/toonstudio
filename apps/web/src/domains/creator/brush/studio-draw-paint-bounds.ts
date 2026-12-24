/**
 * 획이 칠할 수 있는 가장 넓은 자리.
 *
 * 브러시로 지우는 획은 그림을 따로 한 장 그린 뒤 그만큼 아래를 지운다. 그 한 장의 크기는 그리기 전에 알아야 하는데,
 * 브러시는 대부분 캔버스에 직접 그려 자기 크기를 알려 주지 않는다. 모자라면 지우다 만 자리가 남고 넉넉하면 조금
 * 느려질 뿐이라, 달라지는 값은 모두 가장 클 때로 잡아 더한다.
 */
import { resolveStudioDynamicBrushRenderSettings } from "../studio-dynamic-brush-render-plan";
import { resolveStudioCapturedBrushDynamicsPresetId } from "./studio-brush-dynamics";
import { studioBrushSymmetryTransforms } from "./studio-brush-symmetry";

import type { DrawEl } from "../studio-element-model";
import type { NormalizedStudioBrushDynamicsProperty } from "./studio-brush-dynamics";

/** 떼 지어 따라오는 펜처럼 굵기와 상관없이 정해진 거리만큼 퍼지는 브러시의 몫. 내장 브러시는 33px까지 퍼진다. */
const FIXED_REACH_PX = 64;
/** 발광·번짐처럼 굵기를 따라 퍼지는 브러시의 몫. 내장 브러시는 경로에서 굵기의 3.6배까지 퍼진다. */
const REACH_PER_STROKE_WIDTH = 4;

export interface StudioDrawPaintBounds {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** 필압·속도·무작위에 따라 달라지는 값이 가장 커질 때의 크기. */
function largestValue(property: NormalizedStudioBrushDynamicsProperty, base: number): number {
  let largest = base;
  for (const { mode, from, to, amount, curveControlPoints } of property.mappings) {
    // 직접 그린 곡선은 조절점 높이만큼 0~1 밖으로 나갈 수 있다.
    const targets = [0, 1, curveControlPoints?.[1] ?? 0, curveControlPoints?.[3] ?? 1]
      .map((response) => from + (to - from) * response);
    largest = mode === "multiply"
      ? largest * Math.max(1, ...targets.map((target) => Math.abs(1 + (target - 1) * amount)))
      : largest + Math.max(...targets.map((target) => Math.abs(target * amount)));
  }
  if (property.jitter?.mode === "multiply") largest *= 1 + property.jitter.amount;
  else if (property.jitter) largest += property.jitter.amount;
  return Math.max(property.min, Math.min(property.max, largest));
}

/** 도장을 찍는 브러시가 경로에서 더 벗어나는 거리. 도장이 아닌 브러시는 0이다. */
function dabReach(el: DrawEl): number {
  const presetId = resolveStudioCapturedBrushDynamicsPresetId(el);
  if (!presetId) return 0;
  const { width, scatter, scatterRatio, tipLayers, cspBrushExtensions } = resolveStudioDynamicBrushRenderSettings(el, presetId);
  const size = largestValue(width, Math.max(1, el.strokeWidth));
  const scattered = largestValue(scatter, scatterRatio === null ? scatter.base : size * scatterRatio);
  const largestDab = Math.max(size, cspBrushExtensions?.patternBrush.widthPx ?? 0);
  const farthestTip = Math.max(1, ...tipLayers.map((layer) => Math.hypot(layer.offsetX, layer.offsetY) + layer.scale));
  // 네모난 팁은 돌아가면 모서리가 반지름의 √2배까지 나간다.
  return scattered + (largestDab / 2) * Math.SQRT2 * farthestTip + (cspBrushExtensions?.ruledLine.amplitudePx ?? 0);
}

/** 획이 지나간 자리에서 벗어나 칠하는 거리. 넉넉히 잡는 `studioDrawPaintBounds`와 달리, 칠하지 않을 자리는 되도록 넣지 않는다. */
export const studioDrawReach = (el: DrawEl): number => Math.max(el.strokeWidth / 2, dabReach(el));

/** `page`를 주면 그 밖은 뺀다. 페이지 밖은 화면에도 파일에도 나오지 않는다. */
export function studioDrawPaintBounds(el: DrawEl, page?: { readonly width: number; readonly height: number }): StudioDrawPaintBounds {
  let [left, top, right, bottom, longestGap] = [Infinity, Infinity, -Infinity, -Infinity, 0];
  for (let i = 0; i + 1 < el.points.length; i += 2) {
    const [x, y] = [el.points[i]!, el.points[i + 1]!];
    left = Math.min(left, x);
    top = Math.min(top, y);
    right = Math.max(right, x);
    bottom = Math.max(bottom, y);
    if (i >= 2) longestGap = Math.max(longestGap, Math.hypot(x - el.points[i - 2]!, y - el.points[i - 1]!));
  }
  if (left > right) return { x: 0, y: 0, width: 0, height: 0 };
  // 점 사이를 곡선으로 이으면 점이 드물수록 바깥으로 더 부푼다.
  const reach = FIXED_REACH_PX + REACH_PER_STROKE_WIDTH * el.strokeWidth + dabReach(el) + longestGap / 2;
  const corners = [[left - reach, top - reach], [right + reach, top - reach], [left - reach, bottom + reach], [right + reach, bottom + reach]];
  const copies = studioBrushSymmetryTransforms(el.symmetry).flatMap(({ a, b, c, d, e, f }) =>
    corners.map(([x, y]) => [a * x! + c * y! + e, b * x! + d * y! + f] as const));
  const xs = copies.map(([x]) => (page ? Math.max(0, Math.min(page.width, x)) : x));
  const ys = copies.map(([, y]) => (page ? Math.max(0, Math.min(page.height, y)) : y));
  const [x, y] = [Math.min(...xs), Math.min(...ys)];
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}
