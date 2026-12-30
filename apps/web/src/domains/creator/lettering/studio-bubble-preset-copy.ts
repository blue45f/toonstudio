import type { SerialStudioCanvasAlignType, SerialStudioClipFrameType } from "./bubble-preset-editor-engine";

type Label = readonly [ko: string, en: string];

export const FRAME_NAMES: Readonly<Record<SerialStudioClipFrameType, Label>> = {
  none: ["없음", "None"],
  circle: ["원", "Circle"],
  rect: ["사각형", "Rectangle"],
  roundRect: ["둥근 사각형", "Rounded rectangle"],
  hexagon: ["육각형", "Hexagon"],
  pentagon: ["오각형", "Pentagon"],
  triangle: ["삼각형", "Triangle"],
  diamond: ["마름모", "Diamond"],
  star: ["별", "Star"],
};

export const ALIGN_NAMES: Readonly<Record<SerialStudioCanvasAlignType, Label>> = {
  left: ["왼쪽 정렬", "Align left"],
  "center-h": ["가로 가운데 정렬", "Center horizontally"],
  right: ["오른쪽 정렬", "Align right"],
  top: ["위쪽 정렬", "Align top"],
  "center-v": ["세로 가운데 정렬", "Center vertically"],
  bottom: ["아래쪽 정렬", "Align bottom"],
};

export const TAIL_NAMES: Readonly<Record<"bottom-left" | "bottom-right" | "none", Label>> = {
  "bottom-left": ["왼쪽", "Left"],
  "bottom-right": ["오른쪽", "Right"],
  none: ["없음", "None"],
};

export const LINE_NAMES: Readonly<Record<"plain" | "bold" | "dashed" | "dotted" | "dashDot" | "solid", Label>> = {
  plain: ["가는 선", "Fine"],
  bold: ["굵은 선", "Bold"],
  dashed: ["파선", "Dashed"],
  dotted: ["점선", "Dotted"],
  dashDot: ["선과 점", "Dash and dot"],
  solid: ["채움", "Filled"],
};
