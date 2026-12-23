/**
 * Studio SVG Vector Export — 일러스트레이터급 벡터 내보내기 직렬화 엔진.
 *
 * 래스터 내보내기(studio-export, png/jpg/webp)가 "캔버스 픽셀 캡처"라면, 이 모듈은
 * StudioPage 의 요소(El) 배열을 **SVG 마크업으로 직접 직렬화**해 도형·텍스트·말풍선·
 * 프레임·효과선을 벡터로 보존한다(Illustrator/Inkscape/브라우저에서 무손실 확대·재편집).
 *
 * 재현 규약(캔버스 렌더와 동일 지오메트리 소스 공유):
 *  - 도형(draw): studio-stroke-shapes 의 별/다각형 포인트·점선 프리셋·화살촉 지오메트리,
 *    studio-gradient-engine 그라데이션(defs), studio-pattern-fill 패턴(defs <pattern>).
 *    채우기 우선순위는 캔버스와 동일: 패턴 > 그라데이션 > 단색.
 *  - 말풍선: studio-bubble-path 의 bubblePathData/Multi 를 그대로 재사용(이음새 없는 단일 path).
 *  - 텍스트: 글꼴/크기/자간/행간/정렬 + 곡선 텍스트(studio-text-path)는 <textPath> 로.
 *  - 이미지: <image> 태그(data URL 은 그대로 임베드), 프레임은 <clipPath> 클립.
 *  - 회전/기울이기: Konva 변환 순서(translate→rotate→skew)와 동일한 transform 문자열.
 *  - 집중선/속도선: StudioPage 와 동일한 seededRandom(id) 시드 난수로 같은 선 배치를 재현.
 *
 * 정직성 규약: 완벽 재현이 불가한 것은 그리지 않거나 근사하고, 전부 skipped 목록으로
 * 집계해 반환한다(콜러가 사용자에게 고지). 예: 픽셀 필터/보정(제외 아님, 원본 이미지로
 * 근사), 아래 레이어 클리핑(근사), 자동 줄바꿈(근사). 지우개는 그 시점 이전 콘텐츠에만
 * 적용되는 causal luminance mask로 destination-out 순서와 투명도를 보존한다.
 * 말풍선 그룹 그림자는 캔버스에서도 그려지지 않으므로(Konva 컨테이너 그림자는 cache 필요)
 * 내보내지 않는다 — 화면과 동일.
 *
 * Konva 무의존. 곡선 글자 폭은 화면과 같은 캔버스 실측/서버 추정치를 쓴다. Blob 생성·다운로드는
 * 콜러(StudioPage) 몫이다. 사용자 노출 문자열은 한글.
 */

import {
  bubblePathData,
  bubblePathDataMulti,
  burstStarPathData,
  doubleBubblePathData,
  heartBubblePathData,
  normalizeExtraTails,
  scaredBubblePathData,
  thoughtBubbleBodyPath,
  type BubbleTailSpec,
} from "../lettering/studio-bubble-path";
import {
  planDialogueRubyOverlayPlacements,
  planDialogueVerticalRubyOverlayPlacements,
  readDialogueRubySpans,
  type StudioVerticalRubyLayoutPlan,
} from "../lettering/studio-dialogue-ruby-layout";
import { studioTextRaisedPx } from "../lettering/studio-text-baseline-shift";
import { computeTextBoxBackgroundRect, computeTextScaleTransform, readStudioTextBoxStyleFromElement } from "../lettering/studio-text-box-style";
import { wrapTextInBox } from "../lettering/studio-text-box-wrap";
import { buildTextPathData, isFlatTextPath, normalizeTextPath, textPathAdvanceWidth } from "../lettering/studio-text-path";
import { planStudioTextRangeRuns } from "../lettering/studio-text-range-runs";
import {
  layoutTextInShape,
  readShapeFlowOutline,
  resolveStudioTextShapeFlow,
  textWithShapeFlow,
} from "../lettering/studio-text-shape-flow";
import { estimateTextGradientBBox, legacyTextGradientToSpec } from "../workspace/gradient-engine";
import { isEffectivelyHidden, type LayerGroup } from "../layer/layers";
import {
  layoutVerticalText,
  verticalBlockAlign,
} from "../studio-vertical-text";

import { isStudioFrameClipHidden } from "@toonstudio/studio-project-model/frame-clip";
import { resolveSvgExportResultMessage } from "../status-i18n/studio-producer-error-i18n-exports";

import { addSkip, gradientDef, shadowFilterDef } from "./studio-svg-export-defs";
import { serializeDraw, serializeEraserMaskDraw } from "./studio-svg-export-draw";
import { StudioSvgSurface, studioSvgCompositeFolder, studioSvgElementTree } from "./studio-svg-export-surface";
import {
  containingPanel, serializeFocusLines, serializeFrame, serializeFramePaperBackdrop, serializeImage, serializeSpeedLines, serializeSticker, studioSvgBlend,
} from "./studio-svg-export-elements";
import {
  att,
  escapeXml,
  fmt,
  nodeTransform,
  pointsToPathD,
} from "./studio-svg-export-geometry";
import { nextId } from "./studio-svg-export-png";
import { studioSvgPanelClip } from "./studio-svg-panel-clip";
import {
  estimateLineWidth,
  horizontalRubyBlockMarkup,
  rangeRunsTextBlockMarkup,
  shapeFlowTextBlockMarkup,
  SVG_VERTICAL_MEASURER,
  textBlockMarkup,
  verticalRubyBlockMarkup,
  verticalTextBlockMarkup,
} from "./studio-svg-text-block";

import type { StudioClipNode } from "@toonstudio/contracts/studio-clip-run";
import type { El, TextEl } from "../studio-element-model";
import type {
  ExportCtx,
  SvgBubbleElLike,
  SvgExportEl,
  SvgExportPageInput,
  SvgExportResult,
  SvgExportTheme,
  SvgTextElLike,
} from "./studio-svg-export-types";

export {
  SVG_EXPORT_MIME,
  svgExportFileName,
  type SvgElMeta,
  type SvgImageElLike,
  type SvgTextElLike,
  type SvgBubbleElLike,
  type SvgFrameElLike,
  type SvgStickerElLike,
  type SvgDrawElLike,
  type SvgFocusLinesElLike,
  type SvgSpeedLinesElLike,
  type SvgExportEl,
  type SvgExportTheme,
  type SvgExportPageInput,
  type SvgExportSkip,
  type SvgExportResult,
  type ExportCtx,
} from "./studio-svg-export-types";

export { escapeXml } from "./studio-svg-export-geometry";
export { svgSegmentedDynamicDabVariations } from "./studio-svg-export-draw";
export { planStudioWebDrawingKitOwnedDabs } from "../workspace/web-drawing-stroke-bridge";

function reportVerticalRubyPlan(
  ctx: ExportCtx,
  el: { readonly id: string; readonly type: string },
  plan: StudioVerticalRubyLayoutPlan,
): void {
  for (const warning of plan.warnings) {
    addSkip(ctx, el, "approximated", { code: "rubyVerticalWarning", params: { code: warning.code, message: warning.message } });
  }
  for (const unsupported of plan.unsupported) {
    addSkip(ctx, el, "skipped", { code: "rubyVerticalUnsupported", params: { code: unsupported.code, message: unsupported.message } });
  }
}

function serializeText(ctx: ExportCtx, el: SvgTextElLike): string {
  const fontFamily = el.font ?? "Pretendard, sans-serif";
  const fontStyle = el.fontStyle ?? "bold";
  ctx.fonts.add(fontFamily);
  const raisedPx = studioTextRaisedPx(el);
  const transform = nodeTransform(el.x, el.y - raisedPx, el.rotation, el);
  const opacity = el.opacity ?? 1;
  const shadowEnabled = !!el.shadowColor && (el.shadowOpacity ?? 0) > 0;
  const filter = shadowEnabled
    ? shadowFilterDef(ctx, {
        color: el.shadowColor ?? "#000000",
        blur: el.shadowBlur ?? 0,
        offsetX: el.shadowOffsetX ?? 0,
        offsetY: el.shadowOffsetY ?? 0,
        opacity: el.shadowOpacity ?? 1,
      })
    : undefined;

  const textPath = normalizeTextPath(el.textPath);
  const usesPath = el.textPath && !isFlatTextPath(textPath);
  const rubySpans = readDialogueRubySpans(el.rubySpans);
  const boxStyle = readStudioTextBoxStyleFromElement(el);
  const scaleSpec = computeTextScaleTransform(boxStyle);
  const decorateBoxAndScale = (inner: string, w: number, h: number): string => {
    const scaled =
      scaleSpec.scaleX !== 1 || scaleSpec.scaleY !== 1
        ? `<g transform="scale(${fmt(scaleSpec.scaleX)} ${fmt(scaleSpec.scaleY)})">${inner}</g>`
        : inner;
    const bg = computeTextBoxBackgroundRect(
      { x: 0, y: 0, width: Math.max(1, w * scaleSpec.scaleX), height: Math.max(1, h * scaleSpec.scaleY) },
      boxStyle,
    );
    const bgRect = bg
      ? `<rect x="${fmt(bg.x)}" y="${fmt(bg.y)}" width="${fmt(bg.width)}" height="${fmt(bg.height)}"${bg.cornerRadius ? att("rx", bg.cornerRadius) : ""} fill="${escapeXml(bg.hexColor)}"${bg.alpha !== 1 ? att("fill-opacity", bg.alpha) : ""}/>`
      : "";
    return `${bgRect}${scaled}`;
  };

  // 채우기 — 그라데이션이면 로컬(0,0 원점) bbox 로 defs 생성(그룹 translate 안이라 로컬 좌표).
  const gradientSpec =
    el.fillType === "gradient"
      ? (el.gradient ?? legacyTextGradientToSpec(el.gradientColorStart, el.gradientColorEnd, el.gradientDirection))
      : null;

  if (usesPath) {
    if (rubySpans) addSkip(ctx, el, "skipped", { code: "rubyCurvedTextUnsupported" });
    const pathData = buildTextPathData(textPath, el.width, el.fontSize, textPathAdvanceWidth({ ...el, fontFamily, fontStyle }));
    const pathId = nextId(ctx, "stp");
    ctx.defs.push(`<path id="${pathId}" d="${escapeXml(pathData)}" fill="none"/>`);
    const fill = gradientSpec
      ? gradientDef(ctx, gradientSpec, { x: 0, y: 0, width: Math.max(1, el.width), height: el.fontSize * 2.8 }, { x: 0, y: 0 })
      : el.fill;
    const align = el.align ?? "left";
    const startOffset = align === "center" ? "50%" : align === "right" ? "100%" : "0";
    const anchor = align === "center" ? "middle" : align === "right" ? "end" : "start";
    const weight = (el.fontStyle ?? "bold").includes("bold") ? "bold" : undefined;
    const style = (el.fontStyle ?? "bold").includes("italic") ? "italic" : undefined;
    const strokeAttrs =
      el.stroke && (el.strokeWidth ?? 0) > 0
        ? `${att("stroke", el.stroke)}${att("stroke-width", el.strokeWidth)} paint-order="stroke" stroke-linejoin="round"`
        : "";
    const curvedNode =
      `<text xml:space="preserve" font-family="${escapeXml(fontFamily)}" font-size="${fmt(el.fontSize)}"` +
      `${att("font-weight", weight)}${att("font-style", style)}` +
      `${(el.letterSpacing ?? 0) !== 0 ? att("letter-spacing", el.letterSpacing ?? 0) : ""}` +
      ` fill="${escapeXml(fill)}"${strokeAttrs}${filter ? att("filter", filter) : ""}>` +
      `<textPath href="#${pathId}" startOffset="${startOffset}" text-anchor="${anchor}">${escapeXml(el.text)}</textPath></text>`;
    return `<g${transform ? att("transform", transform) : ""}${opacity !== 1 ? att("opacity", opacity) : ""}>${decorateBoxAndScale(curvedNode, el.width, el.fontSize * 2.8)}</g>`;
  }

  if (el.vertical) {
    // 세로쓰기 — studio-vertical-text 코어가 캔버스와 같은 열/런 배치를 계산하고 <g transform> 으로 옮긴다.
    const verticalLetterSpacing = el.letterSpacing ?? 0;
    const verticalLayout = layoutVerticalText(
      {
        text: el.text,
        fontSize: el.fontSize,
        lineHeight: el.lineHeight ?? 1.4,
        letterSpacing: verticalLetterSpacing,
        fontFamily,
        fontStyle: el.fontStyle ?? "bold",
        maxColumnLength: el.width,
        blockAlign: verticalBlockAlign(el.align),
      },
      SVG_VERTICAL_MEASURER
    );
    if (verticalLayout.columns.some((col) => col.items.some((it) => it.rotation === 90 || it.form === "tate-chu-yoko"))) {
      addSkip(ctx, el, "approximated", { code: "verticalLatinApprox" });
    }
    const verticalBlock = verticalTextBlockMarkup({
      layout: verticalLayout,
      fontSize: el.fontSize,
      letterSpacing: verticalLetterSpacing,
      fontFamily,
      fontStyle,
      fill: (item) =>
        gradientSpec
          ? gradientDef(ctx, gradientSpec, { x: -item.x, y: -item.y, width: Math.max(1, verticalLayout.width), height: Math.max(1, verticalLayout.height) }, { x: 0, y: 0 })
          : el.fill,
      stroke: el.stroke,
      strokeWidth: el.strokeWidth,
      filter,
    });
    const verticalRuby = planDialogueVerticalRubyOverlayPlacements(el.text, rubySpans, verticalLayout, {
      fontSize: el.fontSize,
      lineHeight: el.lineHeight ?? 1.4,
      letterSpacing: verticalLetterSpacing,
    });
    reportVerticalRubyPlan(ctx, el, verticalRuby);
    const rubyBlock = verticalRubyBlockMarkup(verticalRuby, { fontFamily, fontStyle, fill: el.fill });
    const inner = decorateBoxAndScale(`${verticalBlock}${rubyBlock}`, Math.max(1, verticalLayout.width), Math.max(1, verticalLayout.height));
    return `<g${transform ? att("transform", transform) : ""}${opacity !== 1 ? att("opacity", opacity) : ""}>${inner}</g>`;
  }

  const lineHeight = el.lineHeight ?? 1;
  const letterSpacing = el.letterSpacing ?? 0;
  const shapeOutline = rubySpans ? undefined : readShapeFlowOutline(el as unknown as TextEl);
  const shapeLayout = shapeOutline
    ? layoutTextInShape(el.text, shapeOutline, el.fontSize, letterSpacing, lineHeight, {
        fontFamily, fontStyle: el.fontStyle,
      })
    : null;
  if (shapeLayout) {
    const shapeTransform = nodeTransform(shapeLayout.originX + (el.flowShiftX ?? 0), shapeLayout.originY - raisedPx + (el.flowShiftY ?? 0), el.rotation, el);
    const maxLineW = Math.max(1, ...shapeLayout.lines.map((line) => line.width));
    const fill = gradientSpec
      ? gradientDef(ctx, gradientSpec, { x: 0, y: 0, width: shapeLayout.width, height: shapeLayout.height }, { x: 0, y: 0 })
      : el.fill;
    const shapeBlock = shapeFlowTextBlockMarkup({
      layout: shapeLayout,
      fontSize: el.fontSize,
      letterSpacing,
      fontFamily,
      fontStyle,
      fill,
      stroke: el.stroke,
      strokeWidth: el.strokeWidth,
      paintOrder: el.paintOrder,
      filter,
    });
    return `<g${shapeTransform ? att("transform", shapeTransform) : ""}${opacity !== 1 ? att("opacity", opacity) : ""}>${decorateBoxAndScale(shapeBlock, maxLineW, shapeLayout.height)}</g>`;
  }

  const shapeFlow = resolveStudioTextShapeFlow(el, !!rubySpans);
  const content = shapeFlow.inShape
    ? shapeFlow.text
    : el.wrapInBox && !rubySpans
      ? wrapTextInBox(el.text, el.width, el.fontSize, letterSpacing)
      : el.text;
  const rangeRuns = !shapeFlow.inShape && !el.wrapInBox && !rubySpans && !gradientSpec
    ? planStudioTextRangeRuns({
        text: content,
        fontSize: el.fontSize,
        fill: el.fill,
        fontStyle,
        letterSpacing,
        align: shapeFlow.align,
        boxWidth: el.width,
        dominantBaseline: el.dominantBaseline,
        alignmentBaseline: el.alignmentBaseline,
        ranges: el.rangeFormats,
      })
    : null;
  if (rangeRuns) {
    const runsBlock = rangeRunsTextBlockMarkup({
      runs: rangeRuns,
      letterSpacing,
      fontFamily,
      defaultFontStyle: fontStyle,
      stroke: el.stroke,
      strokeWidth: el.strokeWidth,
      filter,
    });
    const estRunHeight = Math.max(el.fontSize, ...rangeRuns.map((run) => run.y + run.fontSize));
    return `<g${transform ? att("transform", transform) : ""}${opacity !== 1 ? att("opacity", opacity) : ""}>${decorateBoxAndScale(runsBlock, el.width, estRunHeight)}</g>`;
  }

  const fill = gradientSpec
    ? gradientDef(ctx, gradientSpec, estimateTextGradientBBox({ width: el.width, text: content, fontSize: el.fontSize, lineHeight }), { x: 0, y: 0 })
    : el.fill;
  // 자동 줄바꿈은 SVG 에 없음 — 수동 줄바꿈이나 wrapInBox 없이 박스 폭을 넘길 것으로 추정되면 근사 고지.
  if (!el.wrapInBox && content.split("\n").some((line) => estimateLineWidth(line, el.fontSize, letterSpacing) > el.width * 1.02)) {
    addSkip(ctx, el, "approximated", { code: "manualWrapOnly" });
  }
  const block = textBlockMarkup({
    text: content, x: 0, y: 0, boxWidth: el.width, fontSize: el.fontSize, lineHeight, letterSpacing,
    align: shapeFlow.align, fontFamily, fontStyle, fill, stroke: el.stroke, strokeWidth: el.strokeWidth, filter,
  });
  const horizontalRuby = rubySpans
    ? planDialogueRubyOverlayPlacements(content, rubySpans, { fontSize: el.fontSize, letterSpacing, textWidth: el.width, align: el.align ?? "left" })
    : [];
  if (horizontalRuby.length > 0) addSkip(ctx, el, "approximated", { code: "rubyPositionApprox" });
  else if (rubySpans) addSkip(ctx, el, "skipped", { code: "rubyRangeMissing" });
  const rubyBlock = horizontalRubyBlockMarkup(horizontalRuby, { offsetX: 0, offsetY: 0, fontFamily, fontStyle, fill: el.fill });
  const estHeight = Math.max(el.fontSize, content.split("\n").length * el.fontSize * lineHeight);
  const inner = decorateBoxAndScale(`${block}${rubyBlock}`, el.width, estHeight);
  return `<g${transform ? att("transform", transform) : ""}${opacity !== 1 ? att("opacity", opacity) : ""}>${inner}</g>`;
}

/** 말풍선 테마 파라미터(StudioPage 렌더의 classic/soft/vivid 분기 포트). */
function bubbleThemeParams(el: SvgBubbleElLike, theme: SvgExportTheme) {
  const avgSize = (el.width + el.height) / 2;
  let stroke = el.stroke ?? "#1f1a16";
  let strokeW = el.strokeWidth ?? (avgSize < 300 ? 2.5 : avgSize < 500 ? 3 : 3.5);
  let radius = 18;
  let tailHeightAdjust = 0;
  let borderRatio = 0.08;
  if (theme === "soft") {
    stroke = el.stroke ?? "#2d2d2d";
    strokeW = el.strokeWidth ?? (avgSize < 300 ? 1.5 : avgSize < 500 ? 1.8 : 2);
    radius = 24;
    tailHeightAdjust = -10;
  } else if (theme === "vivid") {
    stroke = el.stroke ?? "#444444";
    strokeW = el.strokeWidth ?? (avgSize < 300 ? 1.2 : avgSize < 500 ? 1.5 : 1.8);
    radius = Math.min(el.width, el.height) / 2;
    tailHeightAdjust = -14;
    borderRatio = 0.06;
  }
  return { stroke, strokeW, radius, tailHeightAdjust, borderRatio };
}

function serializeBubble(ctx: ExportCtx, el: SvgBubbleElLike): string {
  const theme = ctx.theme;
  const { stroke: bStroke, strokeW: bStrokeW, radius: bRadius, tailHeightAdjust, borderRatio } = bubbleThemeParams(el, theme);
  const tXRatio = el.tailXRatio ?? 0.35;
  const tHeight = el.tailHeight ?? 30;
  const tailDir = el.tail ?? "left";
  const tailDirection = el.tailDirection ?? "bottom";
  const showTail = tailDir !== "none";

  // 본체+꼬리 단일 path — StudioPage 와 동일 정규화(최소변 비례 꼬리 길이/밑동).
  const tailIsVertical = tailDirection === "bottom" || tailDirection === "top";
  const bMinDim = Math.min(el.width, el.height);
  const bTailLen = Math.max(bMinDim * 0.12, Math.min(Math.max(8, tHeight + tailHeightAdjust), bMinDim * 0.3));
  const automaticTailBase = Math.max(
    bMinDim * 0.1,
    (tailIsVertical ? el.width : el.height) * borderRatio * 1.8
  );
  const bTailBase = Math.max(4, Math.min(el.tailBase ?? automaticTailBase, bMinDim * 0.62));
  const bubbleTailSpec: BubbleTailSpec | null = showTail
    ? {
        direction: tailDirection,
        ratio: tailDir === "right" && tailIsVertical ? 1 - tXRatio : tXRatio,
        length: bTailLen,
        base: bTailBase,
        side: "center",
        bend: Math.max(-1, Math.min(el.tailBend ?? 0, 1)),
      }
    : null;
  const bubbleExtraTails = normalizeExtraTails(el.extraTails);
  const speechPathData =
    bubbleExtraTails.length > 0
      ? bubblePathDataMulti(el.width, el.height, bRadius, [...(bubbleTailSpec ? [bubbleTailSpec] : []), ...bubbleExtraTails])
      : bubblePathData(el.width, el.height, bRadius, bubbleTailSpec);

  const body: string[] = [];
  const strokeAttrs = `${att("stroke", bStroke)}${att("stroke-width", bStrokeW)}`;

  if (el.customShapePoints && el.customShapePoints.length >= 6) {
    body.push(
      `<path d="${pointsToPathD(el.customShapePoints, true)}" fill="${escapeXml(el.fill)}"${strokeAttrs} stroke-linejoin="round" stroke-linecap="round"/>`
    );
  } else if (el.variant === "shout" || el.variant === "angry") {
    const isShout = el.variant === "shout";
    const outer = isShout ? 68 : 64;
    const innerBase = isShout ? 36 / 68 : 28 / 64;
    const amp = el.starAmplitude ?? innerBase;
    const inner = outer * Math.min(0.95, Math.max(0.1, amp));
    const starStroke = isShout
      ? bStroke
      : theme === "soft"
        ? "#dc2626"
        : theme === "vivid"
          ? "#7f1d1d"
          : "#991b1b";
    const starStrokeW = isShout ? bStrokeW : Math.max(bStrokeW, 3.5);
    body.push(
      `<path d="${escapeXml(burstStarPathData(el.width, el.height, isShout ? 20 : 22, inner, outer))}" fill="${escapeXml(el.fill)}" stroke="${escapeXml(starStroke)}" stroke-width="${fmt(starStrokeW)}" stroke-linejoin="round" stroke-linecap="round"/>`
    );
  } else if (el.variant === "double") {
    body.push(
      `<path d="${escapeXml(doubleBubblePathData(el.width, el.height, bubbleTailSpec))}" fill="${escapeXml(el.fill)}"${strokeAttrs} stroke-linejoin="round" stroke-linecap="round"/>`
    );
  } else if (el.variant === "thought") {
    body.push(
      `<path d="${escapeXml(thoughtBubbleBodyPath(el.width, el.height))}" fill="${escapeXml(el.fill)}"${strokeAttrs} stroke-linejoin="round" stroke-linecap="round"/>`
    );
    if (showTail) {
      const thoughtSW = bStrokeW * 0.8;
      const bigX = tailDir === "right" ? el.width * 0.74 : el.width * 0.26;
      const smallX = tailDir === "right" ? el.width * 0.84 : el.width * 0.16;
      const bigY = tailDir === "right" ? el.height * 0.74 : el.height * 0.26;
      const smallY = tailDir === "right" ? el.height * 0.84 : el.height * 0.16;
      const dot = (x: number, y: number, rx: number, ry: number) =>
        `<ellipse cx="${fmt(x)}" cy="${fmt(y)}" rx="${fmt(rx)}" ry="${fmt(ry)}" fill="${escapeXml(el.fill)}" stroke="${escapeXml(bStroke)}" stroke-width="${fmt(thoughtSW)}"/>`;
      if (tailDirection === "bottom") {
        body.push(dot(bigX, el.height + 14, 14, 11), dot(bigX, el.height + 32, 10, 8), dot(smallX, el.height + 54, 6, 5));
      } else if (tailDirection === "top") {
        body.push(dot(bigX, -14, 14, 11), dot(bigX, -32, 10, 8), dot(smallX, -54, 6, 5));
      } else if (tailDirection === "left") {
        body.push(dot(-14, bigY, 11, 14), dot(-32, bigY, 8, 10), dot(-54, smallY, 5, 6));
      } else {
        body.push(dot(el.width + 14, bigY, 11, 14), dot(el.width + 32, bigY, 8, 10), dot(el.width + 54, smallY, 5, 6));
      }
    }
  } else if (el.variant === "whisper") {
    body.push(
      `<path d="${escapeXml(speechPathData)}" fill="${escapeXml(el.fill)}"${strokeAttrs} stroke-linejoin="round" stroke-linecap="round" stroke-dasharray="8 5"/>`
    );
  } else if (el.variant === "scared") {
    const scaredFill = el.fill === "transparent" ? "transparent" : el.fill === "#ffffff" ? "#f5f3ff" : el.fill;
    body.push(
      `<path d="${escapeXml(scaredBubblePathData(el.width, el.height, bubbleTailSpec))}" fill="${escapeXml(scaredFill)}" stroke="#7c3aed" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`
    );
  } else if (el.variant === "system") {
    body.push(
      `<rect width="${fmt(el.width)}" height="${fmt(el.height)}" rx="4" fill="#0a0f24" opacity="0.88" stroke="#0ea5e9" stroke-width="2.5"/>`,
      `<rect x="4" y="4" width="${fmt(el.width - 8)}" height="${fmt(el.height - 8)}" rx="2" fill="none" stroke="#38bdf8" stroke-width="1" opacity="0.5"/>`
    );
  } else if (el.variant === "phone") {
    const phoneRadius = theme === "soft" ? 10 : theme === "vivid" ? 6 : 8;
    const bMinDim = Math.min(el.width, el.height);
    const phoneTail =
      showTail && bubbleTailSpec
        ? {
            ...bubbleTailSpec,
            length: Math.min(bubbleTailSpec.length, Math.max(8, bMinDim * 0.1)),
            base: Math.min(bubbleTailSpec.base, Math.max(6, bMinDim * 0.12)),
          }
        : null;
    body.push(
      `<path d="${escapeXml(bubblePathData(el.width, el.height, phoneRadius, phoneTail))}" fill="${escapeXml(el.fill)}"${strokeAttrs} stroke-linejoin="round" stroke-linecap="round"/>`
    );
  } else if (el.variant === "heart") {
    body.push(
      `<path d="${escapeXml(heartBubblePathData(el.width, el.height))}" fill="${escapeXml(el.fill)}"${strokeAttrs} stroke-linejoin="round" stroke-linecap="round"/>`
    );
  } else if (el.variant === "box") {
    const boxRadius = theme === "soft" ? 6 : theme === "vivid" ? 3 : 4;
    body.push(
      `<rect width="${fmt(el.width)}" height="${fmt(el.height)}" rx="${fmt(boxRadius)}" fill="${escapeXml(el.fill)}"${strokeAttrs}/>`
    );
  } else {
    // speech(기본) — 본체+꼬리 단일 path.
    body.push(
      `<path d="${escapeXml(speechPathData)}" fill="${escapeXml(el.fill)}"${strokeAttrs} stroke-linejoin="round" stroke-linecap="round"/>`
    );
  }

  // 말풍선 텍스트 — StudioPage 여백/행간/자간 규약 그대로.
  const fontFamily = el.font ?? "Pretendard, sans-serif";
  ctx.fonts.add(fontFamily);
  const bFs = el.fontSize ?? 24;
  const bHPad = Math.max(12, Math.round(bFs * 0.6));
  const bVPadTop = Math.max(8, Math.round(bFs * 0.48));
  const bVPadBot = Math.max(10, Math.round(bFs * 0.64));
  const lineHeight = el.lineHeight ?? (el.vertical ? 1.4 : theme === "soft" ? 1.35 : theme === "vivid" ? 1.2 : 1.25);
  const letterSpacing = theme === "vivid" ? 0 : 0.3;
  const content = el.text;
  // 대사의 가로·세로 비율. 비율로 나눈 상자에 놓고 다시 늘이거나 줄인다(StudioKonvaBubbleNode와 같다).
  const { scaleX, scaleY } = computeTextScaleTransform(readStudioTextBoxStyleFromElement(el));
  const words: string[] = [];
  const boxWidth = Math.max(8, el.width - bHPad * 2) / scaleX;
  const boxHeight = Math.max(8, el.height - (bVPadTop + bVPadBot)) / scaleY;
  const bubbleFontStyle = el.fontStyle ?? "bold";
  const rubySpans = readDialogueRubySpans(el.rubySpans);
  if (el.vertical && content.trim().length > 0) {
    const verticalLayout = layoutVerticalText(
      {
        text: content,
        fontSize: bFs,
        lineHeight,
        letterSpacing,
        fontFamily,
        fontStyle: bubbleFontStyle,
        maxColumnLength: boxHeight,
        blockAlign: verticalBlockAlign(el.align),
      },
      SVG_VERTICAL_MEASURER,
    );
    if (
      verticalLayout.columns.some((column) =>
        column.items.some((item) => item.rotation === 90 || item.form === "tate-chu-yoko"),
      )
    ) {
      addSkip(ctx, el, "approximated", { code: "verticalBubbleLatinApprox" });
    }
    const verticalRuby = planDialogueVerticalRubyOverlayPlacements(
      content,
      rubySpans,
      verticalLayout,
      { fontSize: bFs, lineHeight, letterSpacing },
    );
    reportVerticalRubyPlan(ctx, el, verticalRuby);
    const baseMarkup = verticalTextBlockMarkup({
      layout: verticalLayout,
      fontSize: bFs,
      letterSpacing,
      fontFamily,
      fontStyle: bubbleFontStyle,
      fill: () => el.textFill,
    });
    const rubyMarkup = verticalRubyBlockMarkup(verticalRuby, {
      fontFamily,
      fontStyle: bubbleFontStyle,
      fill: el.textFill,
    });
    const verticalX = bHPad + Math.max(0, (boxWidth - verticalLayout.width) / 2);
    const verticalY = bVPadTop + Math.max(0, (boxHeight - verticalLayout.height) / 2);
    words.push(`<g transform="translate(${fmt(verticalX)} ${fmt(verticalY)})">${baseMarkup}${rubyMarkup}</g>`);
  } else if (content.trim().length > 0) {
    if (content.split("\n").some((line) => estimateLineWidth(line, bFs, letterSpacing) > boxWidth * 1.02)) {
      addSkip(ctx, el, "approximated", { code: "manualWrapOnly", params: { variant: "bubble" } });
    }
    words.push(
      textBlockMarkup({
        text: content,
        x: bHPad,
        y: bVPadTop,
        boxWidth,
        boxHeight,
        fontSize: bFs,
        lineHeight,
        letterSpacing,
        align: el.align ?? "center",
        fontFamily,
        fontStyle: bubbleFontStyle,
        fill: el.textFill,
      })
    );
    const horizontalRuby = rubySpans
      ? planDialogueRubyOverlayPlacements(content, rubySpans, {
          fontSize: bFs,
          letterSpacing,
          textWidth: boxWidth,
          align: el.align ?? "center",
        })
      : [];
    if (horizontalRuby.length > 0) {
      addSkip(ctx, el, "approximated", { code: "rubyPositionApprox", params: { variant: "bubble" } });
    } else if (rubySpans) {
      addSkip(ctx, el, "skipped", { code: "rubyRangeMissing", params: { variant: "bubble" } });
    }
    words.push(horizontalRubyBlockMarkup(horizontalRuby, {
      offsetX: bHPad,
      offsetY: bVPadTop,
      fontFamily,
      fontStyle: bubbleFontStyle,
      fill: el.textFill,
    }));
  }

  body.push(scaleX === 1 && scaleY === 1 ? words.join("")
    : `<g transform="translate(${fmt(bHPad * (1 - scaleX))} ${fmt(bVPadTop * (1 - scaleY))}) scale(${fmt(scaleX)} ${fmt(scaleY)})">${words.join("")}</g>`);
  const transform = nodeTransform(el.x, el.y, el.rotation);
  const opacity = el.opacity ?? 1;
  return `<g${transform ? att("transform", transform) : ""}${opacity !== 1 ? att("opacity", opacity) : ""}>${body.join("")}</g>`;
}

// ---------------------------------------------------------------------------
// 메인 — 페이지 → SVG
// ---------------------------------------------------------------------------

export function exportPageToSvg(input: SvgExportPageInput): SvgExportResult {
  const ctx: ExportCtx = {
    defs: [],
    skips: [],
    fonts: new Set<string>(),
    theme: input.theme ?? "classic",
    brushTextureAssets: new Map(),
    brushTextureAssetsByAlphaMap: new Map(),
    brushTextureSerializedUtf16Bytes: 0,
    r8EmbeddedRgbaBytes: 0,
    seq: 0, wetPaperBake: input.census ? "base-wash" : input.wetPaperBake, census: input.census,
  };
  const groups: LayerGroup[] = [...(input.groups ?? [])];
  const clipPanels = (input.clipPanels ?? input.elements).filter((el) => el.type === "frame");
  const backgroundBody: string[] = [];
  const page = new StudioSvgSurface();

  // 배경 — 캔버스 bg 레이어와 동일(그라데이션은 세로 2색).
  if (!input.transparentBg) {
    const grad = input.bgGrad;
    if (grad && grad.length >= 2) {
      const id = nextId(ctx, "sg");
      ctx.defs.push(
        `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="${fmt(input.height)}"><stop offset="0%" stop-color="${escapeXml(grad[0])}"/><stop offset="100%" stop-color="${escapeXml(grad[1])}"/></linearGradient>`
      );
      backgroundBody.push(`<rect width="${fmt(input.width)}" height="${fmt(input.height)}" fill="url(#${id})"/>`);
    } else {
      backgroundBody.push(`<rect width="${fmt(input.width)}" height="${fmt(input.height)}" fill="${escapeXml(input.bg ?? "#ffffff")}"/>`);
    }
    if (input.elements.some((el) => !isEffectivelyHidden(el, groups) && el.type === "draw" && el.mode === "eraser")) {
      for (const el of input.elements) {
        if (!isEffectivelyHidden(el, groups) && el.type === "frame" && (el.opacity ?? 1) >= 0.999) {
          backgroundBody.push(serializeFramePaperBackdrop(el));
        }
      }
    }
  }

  let elementCount = 0;
  const drawElement = (el: SvgExportEl, surface: StudioSvgSurface): void => {
    if (isEffectivelyHidden(el, groups) || isStudioFrameClipHidden(el, clipPanels)) return; // 숨긴 레이어·그룹과 숨긴 컷의 속은 캔버스처럼 제외
    elementCount += 1;

    if (el.type === "draw" && el.mode === "eraser") {
      // destination-out is causal: it subtracts only pixels already accumulated in the document
      // content layer. The page background lives on its own layer and must remain untouched.
      if (!surface.hasContent) return;
      let eraserMarkup = serializeEraserMaskDraw(ctx, el);
      if (!eraserMarkup) return;

      if (el.clipBelow) {
        addSkip(ctx, el, "approximated", { code: "clipMaskUnsupported" });
      }
      const panel = !el.noClip ? containingPanel(el, clipPanels) : null;
      if (panel) {
        const clipId = nextId(ctx, "sec");
        ctx.defs.push(studioSvgPanelClip(clipId, panel));
        eraserMarkup = `<g clip-path="url(#${clipId})">${eraserMarkup}</g>`;
      }

      // The coverage serializer may contain arbitrary authored colours or texture images. This
      // filter forces RGB to black while retaining alpha byte-for-byte. Black painted over the
      // mask's opaque white base produces luminance (1 - sourceAlpha), exactly the Porter-Duff
      // destination-out factor used by the Canvas renderer.
      const blackAlphaFilterId = nextId(ctx, "sef");
      ctx.defs.push(
        `<filter id="${blackAlphaFilterId}" filterUnits="userSpaceOnUse" x="0" y="0" width="${fmt(input.width)}" height="${fmt(input.height)}" color-interpolation-filters="sRGB">`
          + `<feColorMatrix type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1 0"/>`
          + `</filter>`
      );
      const maskId = nextId(ctx, "sem");
      ctx.defs.push(
        `<mask id="${maskId}" maskUnits="userSpaceOnUse" maskContentUnits="userSpaceOnUse" x="0" y="0" width="${fmt(input.width)}" height="${fmt(input.height)}" style="mask-type:luminance">`
          + `<rect x="0" y="0" width="${fmt(input.width)}" height="${fmt(input.height)}" fill="#ffffff"/>`
          + `<g filter="url(#${blackAlphaFilterId})">${eraserMarkup}</g>`
          + `</mask>`
      );
      surface.erase(maskId);
      return;
    }

    let markup = "";
    switch (el.type) {
      case "image":
        markup = serializeImage(ctx, el);
        break;
      case "frame":
        markup = serializeFrame(ctx, el);
        break;
      case "focusLines":
        markup = serializeFocusLines(el);
        break;
      case "speedLines":
        markup = serializeSpeedLines(el);
        break;
      case "draw":
        markup = serializeDraw(ctx, el);
        break;
      case "text": {
        const preparedText = el.flowShapeId
          ? (textWithShapeFlow(
              el as unknown as El,
              input.elements as unknown as readonly El[],
            ) as unknown as SvgTextElLike)
          : el;
        markup = serializeText(ctx, preparedText);
        break;
      }
      case "sticker":
        markup = serializeSticker(ctx, el);
        break;
      case "bubble":
        markup = serializeBubble(ctx, el);
        break;
    }
    if (!markup) return;

    // 아래 레이어 클리핑(알파 마스크) — SVG 로 재현 불가, 자르지 않고 표시(근사 고지).
    if (el.clipBelow) {
      addSkip(ctx, el, "approximated", { code: "clipMaskUnsupported" });
    }

    // 패널 클리핑 + 혼합 모드 — 캔버스 wrapClip 과 동일 조건.
    const panel = el.type !== "frame" && !el.noClip ? containingPanel(el, clipPanels) : null;
    const blend = studioSvgBlend(el.blendMode);
    const blendStyle = blend.css ? ` style="mix-blend-mode:${blend.css}"` : "";
    if (blend.notice) addSkip(ctx, el, "approximated", blend.notice);
    if (panel) {
      const clipId = nextId(ctx, "sc");
      ctx.defs.push(studioSvgPanelClip(clipId, panel));
      markup = `<g clip-path="url(#${clipId})"${blendStyle}>${markup}</g>`;
    } else if (blendStyle) {
      markup = `<g${blendStyle}>${markup}</g>`;
    }
    surface.draw(markup);
  };
  const drawNodes = (nodes: readonly StudioClipNode[], surface: StudioSvgSurface): void => {
    for (const node of nodes) {
      if (node.kind === "item") {
        const el = input.elements[node.index];
        if (el) drawElement(el, surface);
        continue;
      }
      const sheet = new StudioSvgSurface();
      drawNodes(node.children, sheet);
      if (!sheet.hasContent) continue;
      const lowest = input.elements.slice(node.first, node.last + 1).find((el) => !isEffectivelyHidden(el, groups));
      const { notice } = studioSvgBlend(node.folder.blendMode);
      if (lowest && node.folder.clipBelow) addSkip(ctx, lowest, "approximated", { code: "clipMaskUnsupported" });
      if (lowest && notice) addSkip(ctx, lowest, "approximated", notice);
      surface.draw(studioSvgCompositeFolder(node.folder, sheet.toMarkup()));
    }
  };
  drawNodes(studioSvgElementTree(input.elements, groups), page);

  const caveats: string[] = [];
  if (ctx.fonts.size > 0) {
    caveats.push("글꼴은 SVG 파일에 넣지 않아요. 그래서 보는 기기에 설치된 글꼴로 표시돼요.");
  }

  const defsMarkup = ctx.defs.length > 0 ? `<defs>${ctx.defs.join("")}</defs>` : "";
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${fmt(input.width)}" height="${fmt(input.height)}" viewBox="0 0 ${fmt(input.width)} ${fmt(input.height)}">` +
    defsMarkup +
    backgroundBody.join("") +
    page.toMarkup() +
    `</svg>`;

  return {
    svg,
    skipped: ctx.skips,
    fontFamilies: [...ctx.fonts],
    caveats,
    elementCount,
  };
}

/** 내보내기 결과 요약 한 줄(한글) — 내보내기 패널 상태 문구용. 정직하게 제외/근사 개수를 밝힌다. */
export function svgExportResultMessage(result: SvgExportResult): string {
  // 요약 함수는 생산자가 곧 표시 문구 함수라, 해석을 함수 내부로 옮긴
  // 집계 경계 예외로 전환한다(A4 D4, R15 — §3.11).
  const droppedIds = new Set(result.skipped.filter((s) => s.mode === "skipped").map((s) => s.id));
  const approxIds = new Set(result.skipped.filter((s) => s.mode === "approximated" && !droppedIds.has(s.id)).map((s) => s.id));
  return resolveSvgExportResultMessage({
    elementCount: result.elementCount,
    droppedCount: droppedIds.size,
    approxCount: approxIds.size,
  });
}
