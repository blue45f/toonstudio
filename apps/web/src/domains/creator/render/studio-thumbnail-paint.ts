/** 목록용 썸네일의 그라데이션과 그림자. 캔버스와 같은 기하와 값을 SVG와 2D 캔버스가 읽는 꼴로 옮긴다. */
import { hexColorWithAlphaToRgba } from "../lettering/studio-text-box-style";
import { linearGradientPoints, normalizeGradientSpec, radialGradientGeometry, type GradientBBox, type GradientStop, type StudioGradientSpec } from "../workspace/gradient-engine";
import { isHexColor } from "../workspace/hex-color-check";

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

/** 2D 캔버스의 그림자는 변환을 따르지 않으므로 지금 배율을 곱한다. */
export function castThumbShadow(context: CanvasRenderingContext2D, shadow: ThumbShadow): void {
  const { a, b } = context.getTransform();
  const scale = Math.hypot(a, b);
  context.shadowColor = isHexColor(shadow.color) ? hexColorWithAlphaToRgba(shadow.color, shadow.opacity) : shadow.color;
  context.shadowBlur = shadow.blur * scale;
  context.shadowOffsetX = shadow.offsetX * scale;
  context.shadowOffsetY = shadow.offsetY * scale;
}

export function thumbCanvasGradient(context: CanvasRenderingContext2D, { stops, line, circle }: ThumbGradient): CanvasGradient {
  const gradient = line
    ? context.createLinearGradient(line.x1, line.y1, line.x2, line.y2)
    : context.createRadialGradient(circle?.cx ?? 0, circle?.cy ?? 0, 0, circle?.cx ?? 0, circle?.cy ?? 0, circle?.r ?? 0);
  for (const { offset, color } of stops) gradient.addColorStop(offset, color);
  return gradient;
}
