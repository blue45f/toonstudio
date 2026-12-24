/** 목록용 썸네일의 그라데이션과 그림자. 캔버스와 같은 기하와 값을 SVG가 읽는 꼴로 옮긴다. */
import { linearGradientPoints, normalizeGradientSpec, radialGradientGeometry, type GradientBBox, type GradientStop, type StudioGradientSpec } from "../workspace/gradient-engine";

/** 자리는 노드의 좌표로 적는다. `line`이면 두 끝 사이로, `circle`이면 가운데에서 퍼지며 바뀐다. */
export interface ThumbGradient {
  readonly stops: readonly GradientStop[];
  readonly line?: { readonly x1: number; readonly y1: number; readonly x2: number; readonly y2: number };
  readonly circle?: { readonly cx: number; readonly cy: number; readonly r: number };
}

export interface ThumbShadow {
  readonly color: string;
  readonly blur: number;
  readonly offsetX: number;
  readonly offsetY: number;
  readonly opacity: number;
}

/** 그라데이션으로 칠한 노드의 칠. `fill`에는 첫 색을 남긴다. 그라데이션이 아니면 `fill` 그대로다. */
export function thumbFill<Fill extends string | null>(
  spec: StudioGradientSpec | null | undefined, box: GradientBBox, fill: Fill,
): { readonly fill: Fill | string; readonly gradient?: ThumbGradient } {
  if (!spec) return { fill };
  const { type, angleDeg, stops } = normalizeGradientSpec(spec);
  const first = stops[0]!.color;
  if (type === "radial") {
    const { center, endRadius } = radialGradientGeometry(box);
    return { fill: first, gradient: { stops, circle: { cx: center.x, cy: center.y, r: endRadius } } };
  }
  const { start, end } = linearGradientPoints({ angleDeg }, box);
  return { fill: first, gradient: { stops, line: { x1: start.x, y1: start.y, x2: end.x, y2: end.y } } };
}

interface ShadowFields {
  readonly shadowColor?: string;
  readonly shadowBlur?: number;
  readonly shadowOffsetX?: number;
  readonly shadowOffsetY?: number;
  readonly shadowOpacity?: number;
}
/** 요소에 켠 그림자. 불투명도를 적지 않았을 때의 값은 요소마다 다르다. */
export function thumbShadow(element: object, defaultOpacity: number): { readonly shadow?: ThumbShadow } {
  const { shadowColor: color, shadowBlur: blur = 0, shadowOffsetX: offsetX = 0, shadowOffsetY: offsetY = 0, shadowOpacity: opacity = defaultOpacity } = element as ShadowFields;
  return color && opacity > 0 ? { shadow: { color, blur, offsetX, offsetY, opacity } } : {};
}

/** 그림자가 잘리지 않게 도형의 세 배까지 넓힌 필터의 칸. */
export const THUMB_SHADOW_REGION = { x: "-100%", y: "-100%", width: "300%", height: "300%" } as const;
