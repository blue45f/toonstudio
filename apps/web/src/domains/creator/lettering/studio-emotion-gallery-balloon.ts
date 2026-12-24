/** 감정 갤러리의 카드 하나를, 캔버스에 넣을 말풍선으로 만든다. */
import { sampleBubblePathDataToPolygon } from "./studio-bubble-custom-shape";
import { emotionBubblePath, emotionShapeParams, scaleShapeIntensity, type EmotionShapeParams } from "./studio-bubble-emotion-shapes";
import { BUBBLE_FONT_SIZE_DEFAULT } from "./studio-bubble-text-fit";
import { shapeBalloon, type BalloonTailKind, type StudioShapedBalloon } from "./studio-shaped-balloon";

import type { SpeechEmotionKind } from "../ai/studio-ai-emotion-bubble-matcher";
import type { BubbleVariant } from "../studio-assets";
import type { StudioPathRing } from "../vector/studio-polygon-union";

const VARIANT: Readonly<Partial<Record<SpeechEmotionKind, BubbleVariant>>> = { "rage-shout": "shout", "whisper-secret": "whisper", "thought-monologue": "thought" };
const TAIL: Readonly<Record<EmotionShapeParams["tailStyle"], BalloonTailKind | null>> = { solid: "curved", jagged: "bolt", bubbles: "puffs", none: null };
const LINE_WIDTH = 2.5;

/** `strength`(0~1)가 0이면 감정이 없는 타원이고, 1이면 그 감정을 가장 강하게 드러낸다. */
export function planEmotionBalloon(
  { emotion, stroke, text, strength }: { readonly emotion: SpeechEmotionKind; readonly stroke: string; readonly text: string; readonly strength: number },
): Promise<StudioShapedBalloon | null> {
  const params = scaleShapeIntensity(emotionShapeParams(emotion), strength);
  // 가시가 깊으면 대사 자리가 좁아지므로 더 크게 그린다.
  const [width, height] = [260 + params.spikiness * 60, 150 + params.spikiness * 40];
  const flat = sampleBubblePathDataToPolygon(emotionBubblePath(width, height, params, 7).replaceAll(",", " "), 2);
  const body: StudioPathRing = Array.from({ length: flat.length / 2 }, (_, index) => [flat[index * 2]!, flat[index * 2 + 1]!]);
  return shapeBalloon({
    body, tail: TAIL[params.tailStyle],
    style: {
      variant: VARIANT[emotion] ?? "speech", text, stroke, strokeWidth: Math.round(LINE_WIDTH * params.strokeScale * 10) / 10,
      fontSize: Math.round(BUBBLE_FONT_SIZE_DEFAULT * params.fontScale),
    },
  });
}
