/**
 * 목록용 썸네일의 글과 말풍선.
 *
 * 줄은 캔버스와 같은 자로 재어 같은 곳에서 나누고, 말풍선의 몸통은 캔버스와 같은 함수로 만든다. 이 크기에서 보이지 않는 루비와 구간
 * 서식은 그리지 않는다. 목록은 원고의 테마를 받지 않으므로 말풍선은 기본 테마로 그린다. 글과 말풍선을 살피는 미리보기는
 * `reader-preview/page-picture`가 캔버스와 똑같이 그린다.
 */
import { studioBubbleBody } from "../lettering/studio-bubble-body";
import { polygonPointsToPathData } from "../lettering/studio-bubble-custom-shape";
import { BUBBLE_TEXT_MEASURER, verticalBlockAlign, verticalTextItemGeometry, verticalTextLayout, type VerticalTextLayout } from "../lettering/studio-bubble-text-runtime";
import { layoutStudioBubbleWords, resolveStudioBubbleWords } from "../lettering/studio-bubble-words";
import { readDialogueRubySpans } from "../lettering/studio-dialogue-ruby-layout";
import { studioTextLines, studioTextWidth } from "../lettering/studio-element-lines";
import { studioTextRaisedPx } from "../lettering/studio-text-baseline-shift";
import { computeTextBoxBackgroundRect, computeTextScaleTransform, readStudioTextBoxStyleFromElement } from "../lettering/studio-text-box-style";
import { isFlatTextPath, normalizeTextPath } from "../lettering/studio-text-path";
import { resolveStudioTextShapeFlow } from "../lettering/studio-text-shape-flow";
import { legacyTextGradientToSpec } from "../workspace/gradient-engine";

import { thumbFill, thumbShadow } from "./studio-thumbnail-paint";
import { clampThumbStroke } from "./studio-thumbnail-stroke";
import { joinTransforms, round2, svgLocalTransform, svgRotateAround, svgScaleFrom } from "./studio-thumbnail-transform";

import type { StudioLineLayout } from "../lettering/studio-line-layout";
import type { BubbleEl, TextEl } from "../studio-element-model";
import type { ThumbElement, ThumbNode } from "../studio-page-thumbs";
import type { StudioGradientSpec } from "../workspace/gradient-engine";

const THEME = "soft";
const DEFAULT_FONT = "Pretendard, sans-serif";

type ThumbText = Extract<ThumbNode, { readonly kind: "text" }>;
type Lettering = Pick<ThumbText, "key" | "fontSize" | "font" | "bold" | "fill" | "stroke" | "strokeWidth" | "opacity" | "shadow">;

const ANCHORS = { left: "start", center: "middle", right: "end" } as const;
/** 폭이 `width`인 상자에서 정렬한 글이 매달리는 자리. */
const anchorX = (align: keyof typeof ANCHORS, width: number) => (align === "center" ? width / 2 : align === "right" ? width : 0);

/** 그릴 줄과 첫 줄의 기준선, 줄 사이. 넘치는 줄은 이어진다고만 표시한다. */
function inkedLines({ lines, top }: StudioLineLayout, fontSize: number, lineHeight: number, maxLines: number): Pick<ThumbText, "lines" | "lineStep"> & { readonly baseline: number } {
  const written = lines.map(({ pieces }) => pieces.map(({ text }) => text).join("").trimEnd());
  const inked = lines.flatMap(({ pieces: [piece] }, index) => (piece ? [{ index, baseline: piece.baseline }] : []));
  const first = inked[0], last = inked.at(-1);
  const lineStep = first && last && last.index > first.index ? (last.baseline - first.baseline) / (last.index - first.index) : fontSize * lineHeight;
  return {
    lines: written.length <= maxLines ? written : [...written.slice(0, maxLines - 1), `${written[maxLines - 1]}…`],
    lineStep: round2(lineStep),
    baseline: first ? first.baseline - first.index * lineStep : top + fontSize * 0.85,
  };
}

/** 세로쓰기의 열. 오른쪽 열부터 놓고, 글자는 위에서 아래로 쌓는다. `transform`은 글 묶음의 왼쪽 위로 옮기는 변환이다. */
function columnNodes(layout: VerticalTextLayout, lettering: Lettering, transform: string, maxLines: number, gradient?: StudioGradientSpec | null): ThumbText[] {
  const { fontSize } = lettering;
  return layout.columns.slice(0, maxLines).flatMap((column) => column.items.map((item, index): ThumbText => {
    const { boxWidth, lineHeight, scaleX } = verticalTextItemGeometry(item, fontSize);
    const isUpright = item.rotation === 0;
    return {
      kind: "text", ...lettering, key: `${lettering.key}-${column.index}-${index}`,
      x: isUpright ? round2(boxWidth / 2) : 0,
      y: round2(fontSize * (lineHeight / 2 + 0.35)),
      lines: isUpright ? item.text.split("\n") : [item.text],
      lineStep: round2(fontSize * lineHeight),
      anchor: isUpright ? "middle" : "start",
      transform: joinTransforms(transform, svgLocalTransform(item.x, item.y, item.rotation), scaleX === 1 ? null : `scale(${round2(scaleX)} 1)`),
      ...thumbFill(gradient, { x: -item.x, y: -item.y, width: layout.width, height: layout.height }, lettering.fill),
    };
  }));
}

export function thumbTextNodes(el: ThumbElement, maxLines: number): ThumbNode[] {
  const text = el.text ?? "";
  if (text.trim() === "") return [];
  const authored = { ...el, text, fontSize: el.fontSize ?? 24, width: el.width ?? 0 } as unknown as TextEl;
  const { fontSize, letterSpacing = 0, width } = authored;
  const [x, y, font, opacity] = [el.x ?? 0, (el.y ?? 0) - studioTextRaisedPx(authored), el.font ?? DEFAULT_FONT, el.opacity ?? 1];
  const turn = svgRotateAround(el.rotation ?? 0, x, y);
  const strokeWidth = el.stroke ? Math.max(0, el.strokeWidth ?? 0) : 0;
  const lettering: Lettering = {
    key: el.id, fontSize, font, opacity, strokeWidth,
    bold: (el.fontStyle ?? "bold").includes("bold"),
    fill: el.fill ?? "#111111",
    stroke: strokeWidth > 0 ? (el.stroke ?? null) : null,
    ...thumbShadow(el, 0),
  };
  // 여러 색을 정한 것이 옛 두 색보다 먼저다.
  const gradient = el.fillType === "gradient"
    ? authored.gradient ?? legacyTextGradientToSpec(authored.gradientColorStart, authored.gradientColorEnd, authored.gradientDirection) : null;
  const style = readStudioTextBoxStyleFromElement(el);
  const { scaleX, scaleY } = computeTextScaleTransform(style);
  const scale = svgScaleFrom(x, y, scaleX, scaleY);
  const boxed = (drawn: { readonly inset?: number; readonly width: number; readonly height: number }, words: ThumbNode[]): ThumbNode[] => {
    const inset = drawn.inset ?? 0;
    const box = computeTextBoxBackgroundRect({ x: inset * scaleX, y: 0, width: (drawn.width - inset * 2) * scaleX, height: drawn.height * scaleY }, style);
    return box ? [{
      kind: "rect", key: `${el.id}-box`, x: round2(x + box.x), y: round2(y + box.y), w: round2(box.width), h: round2(box.height), rx: box.cornerRadius ?? 0,
      fill: box.hexColor, fillOpacity: box.alpha, stroke: null, strokeWidth: 0, dashed: false, transform: turn, opacity,
    }, ...words] : words;
  };

  const isCurved = authored.textPath && !isFlatTextPath(normalizeTextPath(authored.textPath));
  if (authored.vertical && !isCurved) {
    const layout = verticalTextLayout({
      text, fontSize, lineHeight: authored.lineHeight ?? 1.4, letterSpacing, fontFamily: font, fontStyle: authored.fontStyle ?? "bold",
      maxColumnLength: width, blockAlign: verticalBlockAlign(authored.align),
    });
    // 상자는 글자 칸에 맞춘다. 첫 열과 끝 열의 바깥 여백은 뺀다.
    const inset = Math.max(0, (layout.width / Math.max(1, layout.columns.length) - fontSize) / 2);
    return boxed({ inset, width: layout.width, height: layout.height }, columnNodes(layout, lettering, joinTransforms(turn, scale, svgLocalTransform(x, y, 0))!, maxLines, gradient));
  }
  const flow = resolveStudioTextShapeFlow(authored, !!readDialogueRubySpans(authored.rubySpans), studioTextWidth(authored, font, BUBBLE_TEXT_MEASURER));
  // 곡선 글자와 도형 안에 흘린 글은 더 접지 않는다.
  const wrapsAt = isCurved || flow.inShape || width <= 0 ? Number.POSITIVE_INFINITY : width;
  const layout = studioTextLines({ ...authored, text: flow.text, width: wrapsAt, align: "left" }, font, BUBBLE_TEXT_MEASURER);
  const { baseline, ...lines } = inkedLines(layout, fontSize, authored.lineHeight ?? 1, maxLines);
  return boxed({ width, height: layout.height }, [{
    kind: "text", ...lettering, ...lines, ...thumbFill(gradient, { x, y, width: Math.max(1, width), height: Math.max(fontSize * 1.3, layout.height) }, lettering.fill),
    x: round2(x + anchorX(flow.align, width)), y: round2(y + baseline), anchor: ANCHORS[flow.align],
    transform: joinTransforms(turn, scale),
  }]);
}

/** 말풍선의 몸통. 캔버스와 SVG 내보내기가 쓰는 도형을 옮기고, 이 크기에서 보이지 않는 안쪽 장식은 뺀다. */
function bubbleBodyNodes(el: BubbleEl, opacity: number, minStroke: number, transform: string): ThumbNode[] {
  const body = studioBubbleBody(el, THEME).filter((part) => part.fill !== "transparent" || part.opacity === undefined);
  return body.map((part, index): ThumbNode => {
    const strokeWidth = clampThumbStroke(part.strokeWidth, minStroke);
    const paint = {
      key: part.shape === "ellipse" ? `${el.id}-dot-${index}` : el.id,
      ...thumbFill(part.gradient, { x: 0, y: 0, width: el.width, height: el.height }, part.fill), stroke: part.stroke, strokeWidth,
      transform, opacity: opacity * (part.opacity ?? 1), ...(part.shadow ? { shadow: part.shadow } : {}),
      // 두껍게 그린 만큼 간격도 넓혀야 점선으로 보인다.
      ...(part.dash && part.strokeWidth > 0 ? { dash: part.dash.map((length) => round2(length * strokeWidth / part.strokeWidth)) } : {}),
    };
    const dashed = part.dash !== undefined;
    switch (part.shape) {
      case "rect": return { kind: "rect", ...paint, x: part.x, y: part.y, w: part.width, h: part.height, rx: part.radius, fillOpacity: 1, dashed };
      case "ellipse": return { kind: "ellipse", ...paint, cx: round2(part.x), cy: round2(part.y), rx: round2(part.radiusX), ry: round2(part.radiusY) };
      case "polygon": return { kind: "path", ...paint, d: polygonPointsToPathData(part.points), dashed };
      case "path": return { kind: "path", ...paint, d: part.data, dashed };
    }
  });
}

const TAIL_DIRECTIONS: ReadonlySet<string | undefined> = new Set<BubbleEl["tailDirection"]>(["bottom", "top", "left", "right"]);

export function thumbBubbleNodes(el: ThumbElement, minStroke: number, maxLines: number): ThumbNode[] {
  const authored = {
    ...el, text: el.text ?? "", width: el.width ?? 0, height: el.height ?? 0, fill: el.fill ?? "#ffffff",
    tailDirection: TAIL_DIRECTIONS.has(el.tailDirection) ? el.tailDirection : "bottom",
  } as unknown as BubbleEl;
  const opacity = el.opacity ?? 1;
  const local = svgLocalTransform(el.x ?? 0, el.y ?? 0, el.rotation ?? 0);
  const body = bubbleBodyNodes(authored, opacity, minStroke, local);
  if (authored.text.trim() === "") return body;

  const words = resolveStudioBubbleWords(authored, THEME, BUBBLE_TEXT_MEASURER);
  const { align, fontFamily, fontSize, fontStyle, left, letterSpacing, lineHeight, textHeight, textWidth, top } = words;
  const lettering: Lettering = {
    key: `${el.id}-text`, fontSize, font: el.font ?? fontFamily, opacity, bold: fontStyle.includes("bold"), fill: el.textFill ?? "#1f2937", stroke: null, strokeWidth: 0,
  };
  const { scaleX, scaleY } = computeTextScaleTransform(readStudioTextBoxStyleFromElement(el));
  const inside = joinTransforms(local, svgScaleFrom(left, top, scaleX, scaleY))!;
  if (authored.vertical) {
    const layout = verticalTextLayout({
      text: authored.text, fontSize, lineHeight, letterSpacing, fontFamily, fontStyle, maxColumnLength: textHeight, blockAlign: words.blockAlign,
    });
    const place = svgLocalTransform(left + Math.max(0, (textWidth - layout.width) / 2), top + Math.max(0, (textHeight - layout.height) / 2), 0);
    return [...body, ...columnNodes(layout, lettering, joinTransforms(inside, place)!, maxLines)];
  }
  const { layout, lift } = layoutStudioBubbleWords(authored.text, words, BUBBLE_TEXT_MEASURER);
  const { baseline, ...lines } = inkedLines(layout, fontSize, lineHeight, maxLines);
  return [...body, {
    kind: "text", ...lettering, ...lines, x: round2(left + anchorX(align, textWidth)), y: round2(top + lift + baseline), anchor: ANCHORS[align], transform: inside,
  }];
}
