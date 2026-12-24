/** SVG 텍스트 블록·세로쓰기·루비·다각형 도형 조판·혼합 기준선 배치의 순수 마크업 직렬화. */
import type { StudioVerticalRubyLayoutPlan } from "../lettering/studio-dialogue-ruby-layout";
import type { StudioLineLayout } from "../lettering/studio-line-layout";
import type { ShapeFlowLayout } from "../lettering/studio-text-shape-flow";
import {
  verticalTextItemGeometry,
  type VerticalTextItem,
  type VerticalTextLayout,
  type VerticalTextMeasurer,
} from "../studio-vertical-text";

import { att, escapeXml, fmt } from "./studio-svg-export-geometry";

// 알파벳 기준선 근사 오프셋(em) — Konva 10 은 폰트 메트릭 (ascent-descent)/2 를 쓰고,
// 한글/라틴 통상 메트릭(ascent≈0.86em, descent≈0.14em)에서 0.36em 에 수렴한다.
const BASELINE_EM = 0.36;

/** 한 줄 폭 근사(px) — CJK/전각 1em, 그 외 0.55em + 자간. 세로쓰기 열 계산에만 쓴다. */
function estimateLineWidth(line: string, fontSize: number, letterSpacing: number): number {
  let units = 0;
  for (const ch of line) {
    const code = ch.codePointAt(0) ?? 0;
    units += code > 0x2e7f ? 1 : 0.55;
  }
  return units * fontSize + Math.max(0, line.length - 1) * letterSpacing;
}

interface TextBlockOptions {
  text: string;
  x: number; // 정렬 기준 박스 로컬 x
  y: number; // 박스 로컬 y(첫 줄 상단)
  boxWidth: number; // 정렬 박스 폭(0 이면 왼쪽 앵커 고정)
  boxHeight?: number; // verticalAlign middle 용(미지정 시 상단 정렬)
  fontSize: number;
  lineHeight: number; // 배수
  letterSpacing: number;
  align: "left" | "center" | "right";
  fontFamily: string;
  fontStyle: "normal" | "bold" | "italic" | "bold italic";
  fill: string; // 색 또는 url(#...)
  stroke?: string;
  strokeWidth?: number;
  paintOrder?: "fill" | "stroke";
  filter?: string;
}

/** 여러 줄 텍스트 <text> 마크업 — Konva Text 의 줄 중앙(midline) 배치와 동일 산식. */
export function textBlockMarkup(opts: TextBlockOptions): string {
  const lines = opts.text.split("\n");
  const lineHeightPx = opts.fontSize * opts.lineHeight;
  const alignY = opts.boxHeight !== undefined ? (opts.boxHeight - lines.length * lineHeightPx) / 2 : 0;
  const anchor = opts.align === "center" ? "middle" : opts.align === "right" ? "end" : "start";
  const anchorX = opts.align === "center" ? opts.x + opts.boxWidth / 2 : opts.align === "right" ? opts.x + opts.boxWidth : opts.x;
  const weight = opts.fontStyle.includes("bold") ? "bold" : undefined;
  const style = opts.fontStyle.includes("italic") ? "italic" : undefined;
  const spans = lines
    .map((line, i) => {
      const baseline = opts.y + alignY + (i + 0.5) * lineHeightPx + opts.fontSize * BASELINE_EM;
      return `<tspan x="${fmt(anchorX)}" y="${fmt(baseline)}">${escapeXml(line)}</tspan>`;
    })
    .join("");
  const strokeAttrs =
    opts.stroke && (opts.strokeWidth ?? 0) > 0
      ? `${att("stroke", opts.stroke)}${att("stroke-width", opts.strokeWidth)} paint-order="${opts.paintOrder === "fill" ? "fill" : "stroke"}" stroke-linejoin="round"`
      : "";
  return (
    `<text xml:space="preserve" font-family="${escapeXml(opts.fontFamily)}" font-size="${fmt(opts.fontSize)}"` +
    `${att("font-weight", weight)}${att("font-style", style)}` +
    `${opts.letterSpacing !== 0 ? att("letter-spacing", opts.letterSpacing) : ""}` +
    ` text-anchor="${anchor}" fill="${escapeXml(opts.fill)}"${strokeAttrs}${opts.filter ? att("filter", opts.filter) : ""}>` +
    `${spans}</text>`
  );
}

/** 닫힌 도형(`flowShapeId`) 내부 가로 구간에 맞춘 줄별 `<text>` 마크업 (Konva `shapeLayout` 1:1 대응). */
export function shapeFlowTextBlockMarkup(opts: {
  readonly layout: ShapeFlowLayout;
  readonly fontSize: number;
  readonly letterSpacing: number;
  readonly fontFamily: string;
  readonly fontStyle: "normal" | "bold" | "italic" | "bold italic";
  readonly fill: string;
  readonly stroke?: string;
  readonly strokeWidth?: number;
  readonly paintOrder?: TextBlockOptions["paintOrder"];
  readonly filter?: string;
}): string {
  return opts.layout.lines
    .map((line) =>
      textBlockMarkup({
        text: line.text,
        x: line.x - opts.layout.originX,
        y: line.y - opts.layout.originY,
        boxWidth: Math.max(1, line.width),
        fontSize: opts.fontSize,
        lineHeight: 1,
        letterSpacing: opts.letterSpacing,
        align: "left",
        fontFamily: opts.fontFamily,
        fontStyle: opts.fontStyle,
        fill: opts.fill,
        stroke: opts.stroke,
        strokeWidth: opts.strokeWidth,
        paintOrder: opts.paintOrder,
        filter: opts.filter,
      }),
    )
    .join("");
}

const weightOf = (fontStyle: string) => (fontStyle.includes("bold") ? "bold" : undefined);
const slantOf = (fontStyle: string) => (fontStyle.includes("italic") ? "italic" : undefined);

/**
 * 줄과 자리를 미리 정한 글. 줄마다 자리를 적어, 글꼴이 다른 프로그램에서 열어도 줄이 바뀌지 않는다.
 * 한 모양으로 된 줄은 맞춤 기준점에 걸어 두어 폭이 조금 달라도 가운데와 오른쪽이 맞는다.
 */
export function lineLayoutMarkup(layout: StudioLineLayout, opts: {
  /** 글자 상자의 왼쪽 위. */
  readonly left?: number;
  readonly top?: number;
  readonly width: number;
  readonly align: "left" | "center" | "right";
  readonly fontSize: number;
  readonly fontFamily: string;
  readonly fontStyle: string;
  readonly letterSpacing: number;
  readonly fill: string;
  /** 루비의 색. 그라데이션 글에서도 한 색으로 쓴다. */
  readonly rubyFill: string;
  readonly stroke?: string;
  readonly strokeWidth?: number;
  readonly paintOrder?: "fill" | "stroke";
  readonly filter?: string;
}): string {
  const { left = 0, top = 0 } = opts;
  const anchor = opts.align === "center" ? "middle" : opts.align === "right" ? "end" : "start";
  const anchorX = opts.align === "center" ? opts.width / 2 : opts.align === "right" ? opts.width : 0;
  const spans = layout.lines.flatMap(({ x, pieces }) => pieces.map((piece) => {
    const alone = pieces.length === 1 && piece.x === x;
    const weight = weightOf(piece.fontStyle) ?? "normal", slant = slantOf(piece.fontStyle) ?? "normal";
    return `<tspan x="${fmt(left + (alone ? anchorX : piece.x))}" y="${fmt(top + piece.baseline)}"`
      + (alone || anchor === "start" ? "" : ` text-anchor="start"`)
      + (piece.fontSize === opts.fontSize ? "" : att("font-size", piece.fontSize))
      + (piece.fontStyle === opts.fontStyle ? "" : `${att("font-weight", weight)}${att("font-style", slant)}`)
      + (piece.color === undefined ? "" : att("fill", piece.color))
      + `>${escapeXml(piece.text)}</tspan>`;
  })).join("");
  const face = `<text xml:space="preserve" font-family="${escapeXml(opts.fontFamily)}"`;
  const looks = `${att("font-weight", weightOf(opts.fontStyle))}${att("font-style", slantOf(opts.fontStyle))}`;
  const strokeAttrs = opts.stroke && (opts.strokeWidth ?? 0) > 0
    ? `${att("stroke", opts.stroke)}${att("stroke-width", opts.strokeWidth)} paint-order="${opts.paintOrder === "fill" ? "fill" : "stroke"}" stroke-linejoin="round"`
    : "";
  const words = `${face} font-size="${fmt(opts.fontSize)}"${looks}`
    + `${opts.letterSpacing !== 0 ? att("letter-spacing", opts.letterSpacing) : ""} text-anchor="${anchor}" fill="${escapeXml(opts.fill)}"`
    + `${strokeAttrs}${opts.filter ? att("filter", opts.filter) : ""}>${spans}</text>`;
  const ruby = layout.ruby.map(({ text, x, baseline, width, fontSize }) => (
    `${face} font-size="${fmt(fontSize)}"${looks} text-anchor="middle" fill="${escapeXml(opts.rubyFill)}">`
      + `<tspan x="${fmt(left + x + width / 2)}" y="${fmt(top + baseline)}">${escapeXml(text)}</tspan></text>`
  )).join("");
  return `${words}${ruby}`;
}

export const SVG_VERTICAL_MEASURER: VerticalTextMeasurer = {
  measureWidth: (text, fontPx) => estimateLineWidth(text, fontPx, 0),
};

interface VerticalTextBlockOptions {
  layout: VerticalTextLayout;
  fontSize: number;
  letterSpacing: number;
  fontFamily: string;
  fontStyle: "normal" | "bold" | "italic" | "bold italic";
  fill: (item: VerticalTextItem) => string;
  stroke?: string;
  strokeWidth?: number;
  filter?: string;
}

export function verticalTextBlockMarkup(opts: VerticalTextBlockOptions): string {
  const parts: string[] = [];
  for (const column of opts.layout.columns) {
    for (const item of column.items) {
      const { boxWidth, lineHeight, scaleX } = verticalTextItemGeometry(item, opts.fontSize);
      const rotated = item.rotation === 90;
      const block = textBlockMarkup({
        text: item.text,
        x: 0,
        y: 0,
        boxWidth: rotated ? 0 : boxWidth,
        fontSize: opts.fontSize,
        lineHeight,
        letterSpacing: rotated ? opts.letterSpacing : 0,
        align: rotated ? "left" : "center",
        fontFamily: opts.fontFamily,
        fontStyle: opts.fontStyle,
        fill: opts.fill(item),
        stroke: opts.stroke,
        strokeWidth: opts.strokeWidth,
        filter: opts.filter,
      });
      const transform =
        `translate(${fmt(item.x)} ${fmt(item.y)})`
        + `${rotated ? " rotate(90)" : ""}`
        + `${scaleX !== 1 ? ` scale(${fmt(scaleX)} 1)` : ""}`;
      parts.push(`<g transform="${transform}">${block}</g>`);
    }
  }
  return parts.join("");
}

export function verticalRubyBlockMarkup(
  plan: StudioVerticalRubyLayoutPlan,
  options: {
    readonly fontFamily: string;
    readonly fontStyle: "normal" | "bold" | "italic" | "bold italic";
    readonly fill: string;
  },
): string {
  return plan.placements
    .map((placement) => textBlockMarkup({
      text: [...placement.ruby].join("\n"),
      x: placement.x,
      y: placement.y,
      boxWidth: placement.width,
      boxHeight: placement.height,
      fontSize: placement.rubyFontSize,
      lineHeight: placement.rubyGlyphAdvance / placement.rubyFontSize,
      letterSpacing: 0,
      align: "center",
      fontFamily: options.fontFamily,
      fontStyle: options.fontStyle,
      fill: options.fill,
    }))
    .join("");
}
