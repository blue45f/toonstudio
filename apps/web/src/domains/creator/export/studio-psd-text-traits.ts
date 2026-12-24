import { BUBBLE_TEXT_MEASURER } from "../lettering/studio-bubble-text-runtime";
import { studioTextLines, studioTextNeedsLines } from "../lettering/studio-element-lines";
import { computeTextScaleTransform, readStudioTextBoxStyleFromElement } from "../lettering/studio-text-box-style";

import type { TextEl } from "../studio-element-model";

/** 편집할 수 있는 PSD 글자 레이어에는 담을 자리가 없는 설정. */
export type PsdTextOnlyDrawn = Pick<TextEl, "rangeFormats" | "glyphOffsets" | "dynamicText" | "textBackgroundEnabled" | "textBackgroundPaddingPx"
  | "textHorizontalRatio" | "textVerticalRatio" | "stickyNoteFill" | "flowInsideCircle" | "flowInsideTriangle" | "flowShapeId">;

interface PsdTextTraits extends PsdTextOnlyDrawn {
  readonly rotation: number;
  readonly vertical?: boolean;
  readonly textPath?: { readonly shape?: string } | null;
  readonly fillType?: string;
  readonly stroke?: string;
  readonly strokeWidth?: number;
  readonly shadowColor?: string;
  readonly shadowOpacity?: number;
  readonly skewX?: number;
  readonly skewY?: number;
  readonly rubySpans?: unknown;
}

export function psdTextHasRuby(el: { readonly rubySpans?: unknown }): boolean {
  return Array.isArray(el.rubySpans) ? el.rubySpans.length > 0 : el.rubySpans != null;
}

/** 편집할 수 있는 글자로 옮기면 사라지거나 달라지는 것. 하나라도 있으면 화면에 보이는 그림으로 옮긴다. */
export function psdTextTraitsOnlyDrawn(el: PsdTextTraits): string[] {
  const box = readStudioTextBoxStyleFromElement(el);
  const { scaleX, scaleY } = computeTextScaleTransform(box);
  const rotation = Number(el.rotation);
  const traits: readonly (readonly [string, boolean])[] = [
    ["회전", !Number.isFinite(rotation) || Math.abs(rotation) > 1e-6],
    ["세로쓰기", el.vertical === true],
    ["곡선 텍스트", !!el.textPath && el.textPath.shape !== "none"],
    ["그라데이션 채우기", el.fillType === "gradient"],
    ["외곽선 효과", !!el.stroke && (el.strokeWidth ?? 0) > 0],
    ["그림자 효과", !!el.shadowColor && (el.shadowOpacity ?? 0) > 0],
    ["기울이기 효과", (el.skewX ?? 0) !== 0 || (el.skewY ?? 0) !== 0],
    ["루비/리치 텍스트", psdTextHasRuby(el)],
    ["구간 서식이나 글자 이동", studioTextNeedsLines({ rangeFormats: el.rangeFormats, glyphOffsets: el.glyphOffsets })],
    ["배경 상자나 카드", box.textBackgroundEnabled],
    ["가로·세로 비율", scaleX !== 1 || scaleY !== 1],
    ["도형 안에 흘린 글", !!el.flowInsideCircle || !!el.flowInsideTriangle || !!el.flowShapeId],
  ];
  return traits.filter(([, present]) => present).map(([label]) => label);
}

/** 편집할 수 있는 글자로 옮길 글. 고르게 나눈 줄은 다른 앱이 다시 접으면 달라지므로, 나눈 자리에서 줄을 바꿔 적는다. */
export function psdEditableText(el: Pick<TextEl, "text" | "width" | "fontSize" | "fontStyle" | "lineHeight" | "letterSpacing" | "font" | "dynamicText">): string {
  if (!el.dynamicText) return el.text;
  const { lines } = studioTextLines(el, el.font ?? "Pretendard, sans-serif", BUBBLE_TEXT_MEASURER);
  return lines.map(({ pieces }) => pieces.map(({ text }) => text).join("")).join("\n");
}
