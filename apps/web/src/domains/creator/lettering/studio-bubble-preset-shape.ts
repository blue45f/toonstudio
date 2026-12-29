import { DEFAULT_STROKE_STYLE, strokeDashArray, type StrokeDashKind } from "../brush/studio-stroke-shapes";
import type { StudioPathRing } from "../vector/studio-polygon-union";
import type { SerialStudioBubbleAssetTemplate } from "./bubble-preset-editor-engine";
import type { LINE_NAMES, TAIL_NAMES } from "./studio-bubble-preset-copy";
import { sampleBubblePathDataToPolygon } from "./studio-bubble-custom-shape";
import { frameBalloonOutline, type StudioShapedBalloon } from "./studio-shaped-balloon";

type Line = keyof typeof LINE_NAMES;
type Tail = keyof typeof TAIL_NAMES;

// 144 × 86 안에서 아래 두 점 사이를 비워 두고 꼬리를 잇는다. 같은 경로를 미리보기와 원고가 쓴다.
const CONTOURS = [
  "M 46 62 C -7 60 -7 6 72 6 C 151 6 151 60 98 62",
  "M 46 62 H 26 Q 8 62 8 44 V 24 Q 8 6 26 6 H 118 Q 136 6 136 24 V 44 Q 136 62 118 62 H 98",
  "M 46 62 Q 34 70 25 56 C 7 58 -1 33 15 26 Q 10 9 34 13 Q 42 1 64 9 Q 80 1 94 11 Q 118 4 120 22 Q 149 25 131 47 Q 135 66 98 62",
  "M 46 62 H 8 V 6 H 136 V 62 H 98",
  "M 46 62 L 13 67 L 27 50 L 5 39 L 20 29 L 10 10 L 46 16 L 58 4 L 80 13 L 110 5 L 113 18 L 139 20 L 126 38 L 137 58 L 106 52 L 98 62",
  "M 46 62 L 11 54 L 19 12 L 138 7 L 126 62 H 98",
  "M 46 62 Q 27 68 21 54 Q 2 45 16 25 Q 13 5 47 14 Q 61 1 75 11 Q 104 1 114 18 Q 140 14 129 39 Q 139 57 114 53 Q 108 67 98 62",
  "M 46 62 H 24 L 5 34 L 24 6 H 120 L 139 34 L 120 62 H 98",
  "M 46 62 C 12 62 13 34 24 15 Q 46 1 72 16 Q 98 1 120 15 C 131 34 132 62 98 62",
  "M 46 62 H 8 L 19 34 L 8 6 H 136 L 125 34 L 136 62 H 98",
  "M 46 62 H 31 V 55 H 17 V 47 H 9 V 22 H 17 V 13 H 31 V 6 H 113 V 13 H 127 V 22 H 135 V 47 H 127 V 55 H 113 V 62 H 98",
];
export const PRESET_LINES: readonly Line[] = ["plain", "bold", "dashed", "dotted", "dashDot", "solid"];

export const PRESET_SHAPES = CONTOURS.length;

const DASHES: Partial<Record<Line, StrokeDashKind>> = { dashed: "dash", dotted: "dot", dashDot: "dashDot" };

export function presetIllustration(template: SerialStudioBubbleAssetTemplate, tail: Tail) {
  const index = template.id - 1;
  const effect = template.category === "effect";
  const body = CONTOURS[effect ? 4 : index % CONTOURS.length]!;
  const line = PRESET_LINES[effect ? index * 2 + 1 : Math.floor(index / CONTOURS.length)]!;
  const tip = tail === "bottom-left" ? "L 68 62 L 39 80" : tail === "bottom-right" ? "L 105 80 L 76 62" : "";
  return { path: `${body} ${tip} Z`, body: `${body} Z`, line, ...presetLineStyle(line) };
}

export function presetLineStyle(line: Line) {
  const dash = DASHES[line] ?? "solid";
  const weight = line === "bold" ? 3.5 : line === "dotted" ? 2 : 1.75;
  const filled = line === "solid";
  const ink = "#111111";
  const paper = "#ffffff";
  return {
    dash, weight, pattern: strokeDashArray(dash, weight),
    stroke: ink, fill: filled ? ink : paper, textFill: filled ? paper : ink,
  };
}

const SCALE = 2;
export const PRESET_SAMPLE_FONT_SIZE = 12;

function scaledRing(path: string): StudioPathRing {
  const coords = sampleBubblePathDataToPolygon(path, 12);
  const points: StudioPathRing = [];
  for (let i = 0; i < coords.length; i += 2) points.push([SCALE * coords[i]!, SCALE * coords[i + 1]!]);
  return points;
}

/** 꼬리는 윤곽에만 넣고 글상자 크기는 본체 안에서 잰다. 예시 문구는 원고에 넣지 않는다. */
export function makePresetBalloon(template: SerialStudioBubbleAssetTemplate, tail: Tail, font: string): StudioShapedBalloon {
  const { path, body, dash, weight, fill, stroke, textFill } = presetIllustration(template, tail);
  const fontSize = PRESET_SAMPLE_FONT_SIZE * SCALE;
  const { width, height, x, customShapePoints } = frameBalloonOutline(scaledRing(path), scaledRing(body), fontSize);
  const direction: "left" | "right" = tail === "bottom-left" ? "left" : "right";
  // 꼬리가 향하는 쪽 가장자리에서 시작점을 잰다. 오른쪽 꼬리는 렌더러에서 1 - 비율로 읽는다.
  const rootRatio = Math.max(0, Math.min(1, (SCALE * (direction === "left" ? 57 : 87) - x) / width));
  return {
    variant: template.category === "effect" ? "shout" : "speech",
    width, height, customShapePoints, text: "", font, fontSize, autoShrinkText: true,
    fill, textFill, stroke, strokeWidth: weight * SCALE,
    strokeStyle: { ...DEFAULT_STROKE_STYLE, dash },
    ...(tail === "none" ? { tail: "none" as const } : {
      tail: direction, tailDirection: "bottom" as const,
      tailXRatio: direction === "right" ? 1 - rootRatio : rootRatio,
      tailHeight: 18 * SCALE, tailBase: 22 * SCALE,
    }),
  };
}
