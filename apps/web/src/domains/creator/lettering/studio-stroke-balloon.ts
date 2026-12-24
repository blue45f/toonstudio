/** 닫힌 획 하나로 그 선을 테두리로 쓰는 말풍선을 만든다. 닫혔는지는 `studio-closed-stroke.ts`가 본다. */
import { studioInkPressureDiameter } from "../brush/studio-ink-pressure-model";
import { computeWcagContrastRatio } from "../color/oklch-colorblind-softproof";
import { formatRgbToHex, parseHexToRgb } from "../color/oklch-scene-temperature-palette";
import { ringSignedArea, unionStudioPolygons, type StudioPathRing } from "../vector/studio-polygon-union";
import { isPressureWidthBrush } from "../workspace/node-edit";

import { authorBalloonFromFreehandStroke, type BalloonPoint2D } from "./studio-balloon-pen-and-tails";
import { readStrokeForBalloon } from "./studio-closed-stroke";
import { frameBalloonOutline } from "./studio-shaped-balloon";

import type { DrawEl, El } from "../studio-element-model";
import type { StudioStrokeBalloon } from "./studio-stroke-balloon-swap";

/** 점마다 편집 손잡이가 붙는다. */
const MAX_POINTS = 240;
/** 본체에 비해 이보다 작은 조각은 손떨림으로 생긴 고리다. */
const TREMOR_SHARE = 0.05;

const isFreehand = (stroke: DrawEl): boolean => stroke.kind === undefined || stroke.kind === "freehand";
const areaOf = (ring: StudioPathRing): number => Math.abs(ringSignedArea(ring));
const round = (value: number): number => Math.round(value * 100) / 100 + 0;

/** 이 바탕에서 더 잘 읽히는 글자색. 비쳐 보이는 색은 흰 종이에 얹힌 밝기로 본다. */
function readableTextOn(fill: string): string {
  const [, solid = fill, alpha = "ff"] = /^(#[\da-f]{6})([\da-f]{2})$/iu.exec(fill.trim()) ?? [];
  const [r, g, b] = parseHexToRgb(solid).map((channel) => 255 - (255 - channel) * (Number.parseInt(alpha, 16) / 255)) as [number, number, number];
  const seen = formatRgbToHex([r, g, b]);
  return computeWcagContrastRatio("#ffffff", seen) > computeWcagContrastRatio("#111111", seen) ? "#ffffff" : "#111111";
}

/** 필압으로 굵기가 달라지는 획은 가운데 굵기로 옮겨야 눈에 보이던 선과 비슷하다. */
function visibleLineWidth(stroke: DrawEl): number {
  const pressures = [...(stroke.pressures ?? [])].sort((a, b) => a - b);
  if (pressures.length === 0 || !isFreehand(stroke) || !isPressureWidthBrush(stroke.brush, stroke.mode)) return stroke.strokeWidth;
  const middle = pressures[Math.floor(pressures.length / 2)]!;
  return Math.max(0.5, round(studioInkPressureDiameter(stroke.strokeWidth, middle, stroke.pressureModel)));
}

/** 그린 선을 다듬은 닫힌 선 하나. 선이 크게 엇갈려 둘로 나뉘면 null이다. */
async function balloonRing(stroke: DrawEl, outline: readonly BalloonPoint2D[]): Promise<StudioPathRing | null> {
  const freehand = isFreehand(stroke);
  // 도형은 꼭짓점이 그대로 모양이므로 원만 부드럽게 편다.
  const chaikinIterations = freehand || stroke.kind === "ellipse" ? 2 : 0;
  for (const simplifyEpsilonPx of freehand ? [1, 2, 3.5, 6] : [0.1]) {
    const drawn = authorBalloonFromFreehandStroke(outline, { simplifyEpsilonPx, chaikinIterations });
    if (!drawn) return null;
    const pieces = await unionStudioPolygons([[drawn.localVertices.map(({ x, y }): [number, number] => [x + drawn.x, y + drawn.y])]]);
    const [largest, second] = pieces.map(([ring]) => ring!).sort((a, b) => areaOf(b) - areaOf(a));
    if (!largest || (second && areaOf(second) > areaOf(largest) * TREMOR_SHARE)) return null;
    if (largest.length <= MAX_POINTS) return largest;
  }
  return null;
}

/** 획과 바꿔 끼울 말풍선. 닫힌 선 하나로 만들 수 없으면 null이다. */
export async function planStrokeBalloon(stroke: DrawEl, id: string): Promise<StudioStrokeBalloon | null> {
  const source = stroke as Extract<El, { type: "draw" }>;
  const { outline } = readStrokeForBalloon(source);
  const ring = outline && await balloonRing(source, outline);
  if (!ring) return null;
  const fill = source.fill ?? "#ffffff";
  return {
    id,
    type: "bubble",
    variant: "speech",
    text: "",
    ...frameBalloonOutline(ring, ring),
    rotation: 0,
    fill,
    // 도형을 채우면 펜 색이 바탕이 된다. 검은 바탕에 검은 글자를 쓰면 대사가 보이지 않는다.
    textFill: readableTextOn(fill),
    stroke: source.stroke,
    strokeWidth: visibleLineWidth(source),
    tail: "none",
    // 둘레가 정해져 있으므로 대사가 길면 상자를 키우지 않고 글자를 줄인다.
    autoShrinkText: true,
    // 역할(밑그림 등)·불투명도·합성 모드는 선에 걸었던 것이라 대사를 담는 말풍선에는 옮기지 않는다.
    ...(source.name === undefined ? {} : { name: source.name }),
    ...(source.hidden === undefined ? {} : { hidden: source.hidden }),
    ...(source.groupId === undefined ? {} : { groupId: source.groupId }),
    ...(source.frameClipId === undefined ? {} : { frameClipId: source.frameClipId }),
    ...(source.noClip === undefined ? {} : { noClip: source.noClip }),
    ...(source.clipBelow === undefined ? {} : { clipBelow: source.clipBelow }),
    ...(source.layerColor === undefined ? {} : { layerColor: source.layerColor }),
  };
}
