/** 선 스타일 칩의 영어 이름과 설명. 한국어는 `studio-stroke-shapes.ts`와 `workspace/rough-shape.ts`의 표에서 온다. */
import type { StudioSketchFillStyle } from "../workspace/rough-shape";
import type { StrokeArrowHead, StrokeDashKind, StrokeLineCap } from "./studio-stroke-shapes";

type Bilingual = (ko: string, en: string) => string;
type Copy = Readonly<{ label: string; tip: string }>;
type English<Id extends string> = Readonly<Record<Id, readonly [label: string, tip: string]>>;

const DASHES_EN: English<StrokeDashKind> = {
  solid: ["Solid", "An unbroken line"], dash: ["Dashed", "Short dashes"], longDash: ["Long dashes", "Long dashes with gaps"],
  dot: ["Dotted", "Closely spaced dots"], dashDot: ["Dash-dot", "Dashes and dots by turns"], sparse: ["Sparse dots", "Widely spaced dots"],
};
const CAPS_EN: English<StrokeLineCap> = {
  butt: ["Flat", "Cuts the line off right at its end."], round: ["Round", "Rounds the ends."], square: ["Square", "Extends the ends by half the line width."],
};
const ARROWS_EN: English<StrokeArrowHead> = {
  none: ["None", "Draws no arrowhead."], arrow: ["Arrow", "Draws a triangle arrowhead."], dot: ["Dot", "Puts a filled circle at the end."],
};
const SKETCH_FILLS_EN: English<StudioSketchFillStyle> = {
  hachure: ["Hatching", "Fills with slanted hand-drawn lines."], solid: ["Solid", "Fills the wobbly outline with one color."],
  "cross-hatch": ["Crosshatch", "Fills closely with lines in two directions."], zigzag: ["Zigzag", "Fills roughly with zigzag strokes."],
};

function copyFrom<Id extends string>(english: English<Id>) {
  return (bt: Bilingual, { id, label, tip }: Copy & { readonly id: Id }): Copy => ({ label: bt(label, english[id][0]), tip: bt(tip, english[id][1]) });
}

export const strokeDashCopy = copyFrom(DASHES_EN);
export const strokeCapCopy = copyFrom(CAPS_EN);
export const strokeArrowCopy = copyFrom(ARROWS_EN);
export const sketchFillCopy = copyFrom(SKETCH_FILLS_EN);
