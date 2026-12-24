/** 감정 말풍선 패널에서 고른 모양과 값으로, 캔버스에 넣을 말풍선을 만든다. */
import {
  createParametricEmotionBubble,
  generateParametricBubbleGeometry,
  mapParametricShapeToBubbleVariant,
  type ParametricBubbleBaseShape,
  type ParametricBubbleEmotionPreset,
  type ParametricBubbleGeometryParams,
  type ParametricBubbleSliderKey,
} from "./studio-parametric-emotion-bubble";
import { shapeBalloon, type BalloonTailKind, type StudioShapedBalloon } from "./studio-shaped-balloon";

export interface ParametricBalloonChoice {
  readonly shape: ParametricBubbleBaseShape;
  readonly mood: ParametricBubbleEmotionPreset;
  readonly params: ParametricBubbleGeometryParams;
  readonly hasTail: boolean;
}

type Name = readonly [ko: string, en: string];
export interface ParametricBalloonSlider { readonly key: ParametricBubbleSliderKey; readonly name: Name }

const FULLNESS: ParametricBalloonSlider = { key: "convexity", name: ["볼록함", "Fullness"] };
const UNEVENNESS: ParametricBalloonSlider = { key: "dynamic", name: ["흐트러짐", "Unevenness"] };
const LINE_WIDTH: ParametricBalloonSlider = { key: "thickness", name: ["선 두께", "Line width"] };

/** 모양마다 낼 조절기. 그 모양에서 움직여도 윤곽이 거의 그대로인 값은 내지 않는다. */
export const PARAMETRIC_BALLOON_SLIDERS: Readonly<Record<ParametricBubbleBaseShape, readonly ParametricBalloonSlider[]>> = {
  ellipse: [FULLNESS, { key: "sharpness", name: ["잔물결", "Ripples"] }, UNEVENNESS, LINE_WIDTH],
  squircle: [FULLNESS, UNEVENNESS, LINE_WIDTH],
  rectangle: [{ key: "convexity", name: ["모서리 둥글기", "Corner roundness"] }, UNEVENNESS, LINE_WIDTH],
  "self-talk": [
    { key: "needleSpace", name: ["방사선 간격", "Ray gap"] }, { key: "length", name: ["방사선 길이", "Ray length"] }, FULLNESS, UNEVENNESS, LINE_WIDTH,
  ],
  shout: [{ key: "numPoints", name: ["가시 개수", "Spikes"] }, { key: "length", name: ["가시 길이", "Spike length"] }, UNEVENNESS, LINE_WIDTH],
  thought: [{ key: "numCurves", name: ["구름 개수", "Puffs"] }, { key: "length", name: ["구름 크기", "Puff size"] }, UNEVENNESS, LINE_WIDTH],
};

/** 캔버스에 놓을 크기. 가시와 구름이 안쪽을 많이 쓰는 모양은 대사 자리가 좁아지지 않게 더 크다. */
const SIZE: Readonly<Record<ParametricBubbleBaseShape, readonly [width: number, height: number]>> = {
  ellipse: [270, 150], squircle: [250, 134], rectangle: [250, 134], "self-talk": [310, 190], shout: [340, 210], thought: [300, 180],
};
const TAIL: Readonly<Record<ParametricBubbleBaseShape, BalloonTailKind>> = {
  ellipse: "curved", squircle: "curved", rectangle: "curved", "self-talk": "curved", shout: "bolt", thought: "puffs",
};
/** 고른 값대로 그린 말풍선. 윤곽 하나로 이을 수 없으면 null이다. */
export function planParametricBalloon({ shape, mood, params, hasTail }: ParametricBalloonChoice, text: string): Promise<StudioShapedBalloon | null> {
  const [width, height] = SIZE[shape];
  const { localRing, outlineRing } = generateParametricBubbleGeometry(
    createParametricEmotionBubble({ width, height, baseShape: shape, emotionPreset: mood, geometryParams: params, seed: 17 }),
  );
  return shapeBalloon({
    body: localRing, outline: outlineRing, tail: hasTail ? TAIL[shape] : null,
    style: { variant: mapParametricShapeToBubbleVariant(shape, mood), text, strokeWidth: params.thickness },
  });
}
