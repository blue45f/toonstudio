/** 컷을 옮길 때 보는 요소와, 그 요소가 차지하는 칸. */
import { placedBox } from "../workspace/placed-box";

import { verticalBlockAlign, verticalTextLayout, BUBBLE_TEXT_MEASURER } from "./studio-bubble-text-runtime";
import { resolveElementSpeakerMouthPoint } from "./studio-bubble-viewport-tail-snap";
import { studioTextLines } from "./studio-element-lines";

import type { TextEl } from "../studio-element-model";
import type { StudioElementBoundsRect } from "../workspace/element-geometry";
import type { StudioPagePoint } from "../workspace/element-translate";

type WordFields = Partial<Pick<TextEl, "text" | "font" | "fontStyle" | "lineHeight" | "letterSpacing" | "align" | "vertical" | "rangeFormats" | "glyphOffsets" | "rubySpans" | "dynamicText">>;

/** 자리를 정할 때 보는 칸. 캔버스의 요소와 대본에서 만든 요소가 모두 이 모양이다. */
export interface CutRowElement extends WordFields {
  readonly id: string;
  readonly type: string;
  readonly name?: string;
  readonly x?: number;
  readonly y?: number;
  readonly width?: number;
  readonly height?: number;
  readonly rotation?: number;
  readonly fontSize?: number;
  readonly points?: readonly number[];
  readonly hidden?: boolean;
  readonly noClip?: boolean;
  readonly clipBelow?: boolean;
  readonly clipToBelow?: boolean;
  readonly adjustmentLayer?: { readonly scope: string };
  readonly groupId?: string;
  readonly frameId?: string;
  readonly frameClipId?: string;
  readonly src?: string;
  readonly maskSrc?: string;
  readonly maskEnabled?: boolean;
  readonly flipped?: boolean;
  readonly flippedY?: boolean;
  readonly blendMode?: string;
  readonly layerRole?: string;
  readonly fillReference?: boolean;
}

export const isNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

/** 화면이 속을 자를 컷을 고를 때 쓰는 칸과 같다. 글은 한 줄로 보고 돌린 각도는 보지 않는다. */
export function clipBoxOf(element: CutRowElement): StudioElementBoundsRect | null {
  const { type, points, x, y, width = 0, height = 0, fontSize = 0 } = element;
  if (type === "draw" && points && points.length >= 2) {
    const xs = points.filter((_, index) => index % 2 === 0), ys = points.filter((_, index) => index % 2 === 1);
    const left = xs.reduce((least, value) => Math.min(least, value), Infinity), top = ys.reduce((least, value) => Math.min(least, value), Infinity);
    return { x: left, y: top, w: xs.reduce((most, value) => Math.max(most, value), left) - left, h: ys.reduce((most, value) => Math.max(most, value), top) - top };
  }
  if (!isNumber(x) || !isNumber(y)) return null;
  if (type === "sticker") return { x, y, w: fontSize, h: fontSize };
  return { x, y, w: width, h: type === "text" ? fontSize * 1.4 : height };
}

/** 줄을 접거나 세로로 세운 뒤의 글이 차지하는 크기. */
function wordsSize(element: CutRowElement): { readonly width: number; readonly height: number } {
  const { text = "", width = 0, fontSize = 0, font = "Pretendard, sans-serif", fontStyle = "bold", lineHeight, letterSpacing = 0, align } = element;
  if (element.vertical) {
    return verticalTextLayout({ text, fontSize, lineHeight: lineHeight ?? 1.4, letterSpacing, fontFamily: font, fontStyle, maxColumnLength: width, blockAlign: verticalBlockAlign(align) });
  }
  const { height } = studioTextLines({ ...element, text, width, fontSize, fontStyle, lineHeight, letterSpacing, align }, font, BUBBLE_TEXT_MEASURER);
  return { width, height: Math.max(fontSize, height) };
}

/** 눈에 보이는 칸. 글은 실제 줄 수만큼 높고, 돌린 것은 돌린 자리를 감싼다. */
export function seenBoxOf(element: CutRowElement): StudioElementBoundsRect | null {
  const box = clipBoxOf(element);
  if (!box || element.type === "draw") return box;
  const size = element.type === "text" ? wordsSize(element) : { width: box.w, height: box.h };
  const { x, y, width, height } = placedBox({ x: box.x, y: box.y, rotation: element.rotation }, { x: 0, y: 0, ...size });
  return { x, y, w: width, h: height };
}

/** 말풍선 꼬리가 이 요소를 가리킬 때 겨누는 점. */
export function cutRowElementAim(element: CutRowElement): StudioPagePoint | undefined {
  const box = clipBoxOf(element);
  return box ? resolveElementSpeakerMouthPoint(box, element.type) : undefined;
}

export function cutRowElementBottom(element: CutRowElement): number {
  const box = seenBoxOf(element);
  return box ? box.y + box.h : 0;
}
