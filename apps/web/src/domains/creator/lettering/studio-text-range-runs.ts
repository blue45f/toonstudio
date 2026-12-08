import { glyphWidth } from "./studio-text-box-wrap";

import type { StudioDialogueRangeFormat, TextEl } from "../studio-element-model";

export interface StudioTextRangeRun {
  readonly text: string;
  readonly x: number;
  readonly y: number;
  readonly fontSize: number;
  readonly fontStyle: TextEl["fontStyle"];
  readonly fill: string;
}

interface RunStyle {
  readonly fontSize: number;
  readonly fontStyle: TextEl["fontStyle"];
  readonly fill: string;
}

function sameStyle(left: RunStyle, right: RunStyle): boolean {
  return left.fontSize === right.fontSize && left.fontStyle === right.fontStyle && left.fill === right.fill;
}

function runTop(baseSize: number, size: number, baseline: TextEl["dominantBaseline"]): number {
  if (baseline === "hanging") return 0;
  if (baseline === "central") return (baseSize - size) / 2;
  return baseSize - size;
}

/** 구간 서식이 있는 한 줄을 기준선에 맞춘 조각으로 나눈다. 구간이 없으면 null이다. */
export function planStudioTextRangeRuns(input: {
  readonly text: string;
  readonly fontSize: number;
  readonly fill: string;
  readonly fontStyle?: TextEl["fontStyle"];
  readonly letterSpacing: number;
  readonly align: "left" | "center" | "right";
  readonly boxWidth: number;
  readonly dominantBaseline?: TextEl["dominantBaseline"];
  readonly alignmentBaseline?: TextEl["alignmentBaseline"];
  readonly ranges?: readonly StudioDialogueRangeFormat[];
}): StudioTextRangeRun[] | null {
  if (!input.ranges?.length || input.text.includes("\n") || !(input.fontSize > 0)) return null;
  const base: RunStyle = {
    fontSize: input.fontSize,
    fontStyle: input.fontStyle,
    fill: input.fill,
  };
  const styles: RunStyle[] = [];
  for (let index = 0; index < input.text.length; index += 1) {
    const range = input.ranges.find((item) => index >= item.start && index < item.end);
    styles.push({
      fontSize: range?.fontSize && range.fontSize > 0 ? range.fontSize : base.fontSize,
      fontStyle: range?.fontStyle ?? base.fontStyle,
      fill: range?.textColor ?? base.fill,
    });
  }
  if (styles.every((style) => sameStyle(style, base))) return null;
  const pieces: Array<{ text: string; style: RunStyle }> = [];
  let cursor = 0;
  while (cursor < input.text.length) {
    let end = cursor + 1;
    while (end < input.text.length && sameStyle(styles[end]!, styles[cursor]!)) end += 1;
    pieces.push({ text: input.text.slice(cursor, end), style: styles[cursor]! });
    cursor = end;
  }
  const widths = pieces.map((piece) => Array.from(piece.text).reduce(
    (sum, char) => sum + glyphWidth(char, piece.style.fontSize, input.letterSpacing),
    0,
  ));
  const natural = widths.reduce((sum, width) => sum + width, 0);
  const origin = input.align === "center"
    ? (input.boxWidth - natural) / 2
    : input.align === "right"
      ? input.boxWidth - natural
      : 0;
  let x = origin;
  return pieces.map((piece, index) => {
    const run = {
      text: piece.text,
      x,
      y: runTop(input.fontSize, piece.style.fontSize, input.alignmentBaseline ?? input.dominantBaseline),
      fontSize: piece.style.fontSize,
      fontStyle: piece.style.fontStyle,
      fill: piece.style.fill,
    };
    x += widths[index]!;
    return run;
  });
}
