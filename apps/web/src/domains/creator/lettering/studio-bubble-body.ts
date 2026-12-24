/**
 * 말풍선의 몸통을 이루는 도형과 색.
 *
 * 캔버스와 SVG 내보내기가 함께 읽는다. 따로 그리던 때는 그라데이션, 점선, 손그림 외곽선, 뾰족한 끝의 수, 옮겨 둔 생각 꼬리가 SVG에 나가지 않았다.
 */
import { normalizeStrokeStyle, strokeDashArray } from "../brush/studio-stroke-shapes";

import {
  computeBubbleShapeGeometry, hasCustomBubbleShape, normalizeCustomShapePoints, sampleBubblePathDataToPolygon, type BubbleShapeTheme,
} from "./studio-bubble-custom-shape";
import { normalizeBubbleOutlineStyle, styledBubblePathData, styledBubblePolygonPathData } from "./studio-bubble-outline-style";
import {
  BURST_STAR_VARIANT_PARAMS, bubblePathData, bubblePathDataMulti, burstStarPathData, doubleBubblePathData, heartBubblePathData,
  normalizeBurstStarPoints, normalizeExtraTails, scaredBubblePathData, thoughtBubbleBodyPath, thoughtTailDots,
} from "./studio-bubble-path";
import { readStudioBubbleShadow, type StudioBubbleShadow } from "./studio-bubble-shadow";

import type { BubbleEl } from "../studio-element-model";
import type { StudioGradientSpec } from "../workspace/gradient-engine";

export type StudioBubbleBodySource = Pick<
  BubbleEl,
  | "id" | "variant" | "width" | "height" | "fill" | "gradient" | "stroke" | "strokeWidth" | "strokeStyle" | "outlineStyle" | "customShapePoints"
  | "tail" | "tailDirection" | "tailXRatio" | "tailHeight" | "tailBase" | "tailBend" | "extraTails" | "starAmplitude" | "starPoints"
  | "shadowColor" | "shadowBlur" | "shadowOffsetX" | "shadowOffsetY" | "shadowOpacity"
>;

interface StudioBubblePaint {
  readonly fill: string;
  /** 있으면 `fill` 대신 말풍선 상자에 맞춰 칠한다. */
  readonly gradient?: StudioGradientSpec;
  readonly stroke: string;
  readonly strokeWidth: number;
  readonly dash?: readonly number[];
  readonly opacity?: number;
  readonly shadow?: StudioBubbleShadow;
}

/** 말풍선의 왼쪽 위를 원점으로 둔 도형 하나. */
export type StudioBubblePart = StudioBubblePaint & (
  | { readonly shape: "path"; readonly data: string }
  | { readonly shape: "polygon"; readonly points: number[] }
  | { readonly shape: "rect"; readonly x: number; readonly y: number; readonly width: number; readonly height: number; readonly radius: number }
  | { readonly shape: "ellipse"; readonly x: number; readonly y: number; readonly radiusX: number; readonly radiusY: number }
);

const LINE_WIDTHS: Readonly<Record<BubbleShapeTheme, readonly [small: number, medium: number, large: number]>> = {
  classic: [2.5, 3, 3.5], soft: [1.5, 1.8, 2], vivid: [1.2, 1.5, 1.8],
};
const LINE_COLORS: Readonly<Record<BubbleShapeTheme, string>> = { classic: "#1f1a16", soft: "#2d2d2d", vivid: "#444444" };
const ANGRY_COLORS: Readonly<Record<BubbleShapeTheme, string>> = { classic: "#991b1b", soft: "#dc2626", vivid: "#7f1d1d" };
const PHONE_RADIUS: Readonly<Record<BubbleShapeTheme, number>> = { classic: 8, soft: 10, vivid: 6 };
const BOX_RADIUS: Readonly<Record<BubbleShapeTheme, number>> = { classic: 4, soft: 6, vivid: 3 };
const SCARED_GLOW: StudioBubbleShadow = { color: "#2563eb", blur: 6, offsetX: 0, offsetY: 0, opacity: 0.16 };
const SYSTEM_GLOW: StudioBubbleShadow = { color: "#0ea5e9", blur: 8, offsetX: 0, offsetY: 0, opacity: 0.4 };

/** 말풍선이 작을수록 가늘게 긋는다. */
function lineWidth({ width, height, strokeWidth }: StudioBubbleBodySource, theme: BubbleShapeTheme): number {
  const [small, medium, large] = LINE_WIDTHS[theme], size = (width + height) / 2;
  return strokeWidth ?? (size < 300 ? small : size < 500 ? medium : large);
}

/** 뒤에 놓인 것부터 준다. 그림자는 바깥 윤곽을 이루는 도형에만 단다. 묶음이나 대사에 달면 캔버스가 그리지 못하거나 글자가 번진다. */
export function studioBubbleBody(el: StudioBubbleBodySource, theme: BubbleShapeTheme): readonly StudioBubblePart[] {
  const { id, variant, width, height, fill, gradient } = el;
  const stroke = el.stroke ?? LINE_COLORS[theme], strokeWidth = lineWidth(el, theme);
  const outlineStyle = normalizeBubbleOutlineStyle(el.outlineStyle);
  const styled = (data: string): string => styledBubblePathData(data, outlineStyle, id, strokeWidth);
  const chosen = readStudioBubbleShadow(el);
  /** 고른 그림자. 켜지 않았으면 모양에 딸린 빛이다. */
  const shade = (glow?: StudioBubbleShadow): { readonly shadow?: StudioBubbleShadow } => {
    const shadow = chosen ?? glow;
    return shadow && shadow.opacity > 0 ? { shadow } : {};
  };
  const line = { fill, stroke, strokeWidth, ...shade() };
  const dash = el.strokeStyle ? strokeDashArray(normalizeStrokeStyle(el.strokeStyle).dash, strokeWidth) : variant === "whisper" ? [8, 5] : undefined;
  const paint: StudioBubblePaint = { ...line, ...(gradient ? { gradient } : {}), ...(dash ? { dash } : {}) };

  const custom = normalizeCustomShapePoints(el.customShapePoints);
  if (hasCustomBubbleShape(custom)) {
    return [outlineStyle
      ? { ...paint, shape: "path", data: styledBubblePolygonPathData(custom, outlineStyle, id, strokeWidth) }
      : { ...paint, shape: "polygon", points: custom }];
  }

  const { radius, tailSpec, extraTails } = computeBubbleShapeGeometry({
    width, height, theme, tail: el.tail ?? "left", tailDirection: el.tailDirection ?? "bottom", tailXRatio: el.tailXRatio ?? 0.35, tailHeight: el.tailHeight ?? 30,
    tailBase: el.tailBase, tailBend: el.tailBend, extraTails: normalizeExtraTails(el.extraTails),
  });
  const undashed: StudioBubblePaint = { ...paint, dash: undefined };
  const star = ({ points, outer, innerRatio }: { readonly points: number; readonly outer: number; readonly innerRatio: number }): string =>
    burstStarPathData(width, height, normalizeBurstStarPoints(el.starPoints, points), outer * Math.min(0.95, Math.max(0.1, el.starAmplitude ?? innerRatio)), outer);

  switch (variant) {
    case "double":
      return [{ ...paint, shape: "path", data: styled(doubleBubblePathData(width, height, tailSpec)) }];
    case "shout":
      return [{ ...paint, shape: "path", data: styled(star(BURST_STAR_VARIANT_PARAMS.shout)) }];
    case "angry":
      return [{ ...undashed, shape: "path", data: styled(star(BURST_STAR_VARIANT_PARAMS.angry)), stroke: ANGRY_COLORS[theme], strokeWidth: Math.max(strokeWidth, 3.5) }];
    case "thought": {
      const { tail = "left", tailDirection = "bottom", tailXRatio, tailHeight } = el;
      const dots = tail === "none" ? [] : thoughtTailDots({
        width, height, direction: tailDirection, mirror: tail, ratio: tailXRatio, length: tailHeight,
      });
      // 방울을 몸통보다 위에 두면 방울의 그림자가 몸통에 묻는다.
      return [
        ...dots.map(({ x, y, rx, ry }): StudioBubblePart => ({ ...line, shape: "ellipse", x, y, radiusX: rx, radiusY: ry, strokeWidth: strokeWidth * 0.8 })),
        { ...paint, shape: "path", data: styled(thoughtBubbleBodyPath(width, height)) },
      ];
    }
    case "scared":
      return [{ ...undashed, shape: "path", data: styled(scaredBubblePathData(width, height, tailSpec)), fill: fill === "#ffffff" ? "#f5f3ff" : fill, stroke: "#2563eb", strokeWidth: 2, ...shade(SCARED_GLOW) }];
    case "system":
      return [
        { shape: "rect", x: 0, y: 0, width, height, radius: 4, fill: "#0a0f24", stroke: "#0ea5e9", strokeWidth: 2.5, opacity: 0.88, ...shade(SYSTEM_GLOW) },
        { shape: "rect", x: 4, y: 4, width: width - 8, height: height - 8, radius: 2, fill: "transparent", stroke: "#38bdf8", strokeWidth: 1, opacity: 0.5 },
      ];
    case "phone": {
      const side = Math.min(width, height);
      // 메신저는 짧은 꼬리(채팅 꼬리 느낌)를 단다. 꼬리가 없으면 본체만 그린다.
      const phoneTail = tailSpec && { ...tailSpec, length: Math.min(tailSpec.length, Math.max(8, side * 0.1)), base: Math.min(tailSpec.base, Math.max(6, side * 0.12)) };
      return [{ ...paint, shape: "path", data: styled(bubblePathData(width, height, PHONE_RADIUS[theme], phoneTail)) }];
    }
    case "heart":
      return [{ ...paint, shape: "path", data: styled(heartBubblePathData(width, height)) }];
    case "box":
      return [outlineStyle
        ? { ...paint, shape: "path", data: styled(bubblePathData(width, height, BOX_RADIUS[theme], null)) }
        : { ...paint, shape: "rect", x: 0, y: 0, width, height, radius: BOX_RADIUS[theme] }];
    default:
      return [{
        ...paint, shape: "path",
        data: styled(extraTails.length > 0 ? bubblePathDataMulti(width, height, radius, [...(tailSpec ? [tailSpec] : []), ...extraTails]) : bubblePathData(width, height, radius, tailSpec)),
      }];
  }
}

/** 도형이 놓이는 칸. 테두리는 넣지 않는다. */
export function studioBubblePartBox(part: StudioBubblePart): { readonly x: number; readonly y: number; readonly width: number; readonly height: number } {
  if (part.shape === "rect") return part;
  if (part.shape === "ellipse") return { x: part.x - part.radiusX, y: part.y - part.radiusY, width: part.radiusX * 2, height: part.radiusY * 2 };
  const points = part.shape === "polygon" ? part.points : sampleBubblePathDataToPolygon(part.data);
  // Imported contours can contain many points. Keep bounds constant-space and
  // avoid calling Math.min/Math.max with unbounded argument lists.
  let x = Infinity, y = Infinity, right = -Infinity, bottom = -Infinity;
  for (let index = 0; index + 1 < points.length; index += 2) {
    const px = points[index]!, py = points[index + 1]!;
    x = Math.min(x, px);
    y = Math.min(y, py);
    right = Math.max(right, px);
    bottom = Math.max(bottom, py);
  }
  return { x, y, width: right - x, height: bottom - y };
}
