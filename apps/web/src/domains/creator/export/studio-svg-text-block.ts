/** SVG 텍스트 블록·세로쓰기·루비 배치의 순수 마크업 직렬화. */
import type {
  StudioRubyOverlayPlacement,
  StudioVerticalRubyLayoutPlan,
} from "../lettering/studio-dialogue-ruby-layout";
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

/** 한 줄 폭 근사(px) — CJK/전각 1em, 그 외 0.55em + 자간. 자동 줄바꿈 경고 판정 전용. */
export function estimateLineWidth(line: string, fontSize: number, letterSpacing: number): number {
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
  filter?: string;
}

/** 여러 줄 텍스트 <text> 마크업 — Konva Text 의 줄 중앙(midline) 배치와 동일 산식. */
export function textBlockMarkup(opts: TextBlockOptions): string {
  const lines = opts.text.split("\n");
  const lineHeightPx = opts.fontSize * opts.lineHeight;
  // verticalAlign middle — 블록 높이를 박스 안 가운데로(Konva alignY 산식).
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
      ? `${att("stroke", opts.stroke)}${att("stroke-width", opts.strokeWidth)} paint-order="stroke" stroke-linejoin="round"`
      : "";
  return (
    `<text xml:space="preserve" font-family="${escapeXml(opts.fontFamily)}" font-size="${fmt(opts.fontSize)}"` +
    `${att("font-weight", weight)}${att("font-style", style)}` +
    `${opts.letterSpacing !== 0 ? att("letter-spacing", opts.letterSpacing) : ""}` +
    ` text-anchor="${anchor}" fill="${escapeXml(opts.fill)}"${strokeAttrs}${opts.filter ? att("filter", opts.filter) : ""}>` +
    `${spans}</text>`
  );
}

// ---------------------------------------------------------------------------
// 세로쓰기(縦組み) — studio-vertical-text 코어를 캔버스와 같은 지오메트리로 SVG에 옮긴다
// ---------------------------------------------------------------------------

/**
 * SVG 내보내기용 세로쓰기 글자 폭 측정기 — 이 모듈은 순수/Worker 안전이라 캔버스 measureText를
 * 쓸 수 없으므로 `estimateLineWidth` 근사를 쓴다. 한글/한자만 있는 세로쓰기는 회전 런이 없어
 * 폭 측정 자체가 호출되지 않으므로 화면과 열 나눔이 정확히 같다. 라틴/숫자 구간이 섞이면
 * 그 런의 길이만 근사가 되어 열 나눔 지점이 화면과 달라질 수 있고, 그때는 정직하게 고지한다.
 */
export const SVG_VERTICAL_MEASURER: VerticalTextMeasurer = {
  measureWidth: (text, fontPx) => estimateLineWidth(text, fontPx, 0),
};

interface VerticalTextBlockOptions {
  layout: VerticalTextLayout;
  fontSize: number;
  letterSpacing: number;
  fontFamily: string;
  fontStyle: "normal" | "bold" | "italic" | "bold italic";
  /** 단색이면 그대로, 그라데이션이면 아이템 로컬 좌표계마다 새 def를 만들어야 해 콜백으로 받는다. */
  fill: (item: VerticalTextItem) => string;
  stroke?: string;
  strokeWidth?: number;
  filter?: string;
}

/**
 * 세로쓰기 블록 마크업 — 아이템마다 `<g transform="translate(x y)[ rotate(90)]">` 안에 로컬
 * 원점 기준 `textBlockMarkup`을 하나 넣는다. Konva 쪽(StudioKonvaTextNodes의 세로쓰기 노드)이
 * 만드는 노드 트리와 **좌표계가 1:1로 대응**하므로(자식 노드 = 이 `<g>`), 그라데이션처럼 노드
 * 로컬 좌표계에서 해석되는 값도 캔버스와 같은 결과가 된다.
 */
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

export function horizontalRubyBlockMarkup(
  placements: readonly StudioRubyOverlayPlacement[],
  options: {
    readonly offsetX: number;
    readonly offsetY: number;
    readonly fontFamily: string;
    readonly fontStyle: "normal" | "bold" | "italic" | "bold italic";
    readonly fill: string;
  },
): string {
  return placements
    .map((placement) => textBlockMarkup({
      text: placement.ruby,
      x: options.offsetX + placement.x,
      y: options.offsetY + placement.y,
      boxWidth: Math.max(placement.baseWidth, 1),
      fontSize: placement.rubyFontSize,
      lineHeight: 1,
      letterSpacing: 0,
      align: "center",
      fontFamily: options.fontFamily,
      fontStyle: options.fontStyle,
      fill: options.fill,
    }))
    .join("");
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

