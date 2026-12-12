/**
 * 선 보정 패널 "보정 프리셋" 목록의 이름·설명 문구(손떨림 보정 프리셋 9종, studio-stroke-stabilizer-presets).
 *
 * 컨트롤 청크가 평가될 때 ko/en 을 동기 등록한다. 화면은 `t(key, 한국어 폴백)` 으로 부르므로 키가 등록되기 전이나 누락돼도
 * 프리셋에 적힌 한국어 문구가 보인다. 키는 프리셋 id 마다 고정 문자열이고, 두 로케일의 키 목록은 시험이 고정한다.
 */
import type { StudioStabilizerPresetId } from "./studio-stroke-stabilizer-presets";

import { registerI18nLocaleEntries } from "@/shared/lib/i18n";

export const STUDIO_STABILIZER_PRESET_COPY_KEYS: Readonly<
  Record<StudioStabilizerPresetId, { readonly label: string; readonly description: string }>
> = Object.freeze({
  subtle: { label: "studio.stabilizerPreset.subtle", description: "studio.stabilizerPreset.subtleHint" },
  "pulled-string": {
    label: "studio.stabilizerPreset.pulledString",
    description: "studio.stabilizerPreset.pulledStringHint",
  },
  massive: { label: "studio.stabilizerPreset.massive", description: "studio.stabilizerPreset.massiveHint" },
  weighted: { label: "studio.stabilizerPreset.weighted", description: "studio.stabilizerPreset.weightedHint" },
  "speed-smooth": {
    label: "studio.stabilizerPreset.speedSmooth",
    description: "studio.stabilizerPreset.speedSmoothHint",
  },
  "fast-strokes": {
    label: "studio.stabilizerPreset.fastStrokes",
    description: "studio.stabilizerPreset.fastStrokesHint",
  },
  "steady-fast": {
    label: "studio.stabilizerPreset.steadyFast",
    description: "studio.stabilizerPreset.steadyFastHint",
  },
  "precision-ink": {
    label: "studio.stabilizerPreset.precisionInk",
    description: "studio.stabilizerPreset.precisionInkHint",
  },
  "speed-range": {
    label: "studio.stabilizerPreset.speedRange",
    description: "studio.stabilizerPreset.speedRangeHint",
  },
});

export const STUDIO_STABILIZER_PRESET_I18N_KO = Object.freeze({
  "studio.stabilizerPreset.subtle": "은은하게",
  "studio.stabilizerPreset.subtleHint": "항상 켜 둬도 지연이 느껴지지 않는 최소 보정이에요.",
  "studio.stabilizerPreset.pulledString": "긴 선화",
  "studio.stabilizerPreset.pulledStringHint": "펜 끝이 끈에 매달린 듯 따라와 천천히 긴 곡선을 그리기 좋아요.",
  "studio.stabilizerPreset.massive": "큰 획",
  "studio.stabilizerPreset.massiveHint": "후행이 크지만 멈추면 따라잡아요. 굵고 표현적인 선에 적합해요.",
  "studio.stabilizerPreset.weighted": "무게 추",
  "studio.stabilizerPreset.weightedHint": "물리 관성으로 따라오고, 속도에서 필압을 도출해 획 끝이 자연스럽게 가늘어져요.",
  "studio.stabilizerPreset.speedSmooth": "느릴 때만",
  "studio.stabilizerPreset.speedSmoothHint": "천천히 그릴 때만 보정을 걸고 빠른 플릭은 그대로 둬요.",
  "studio.stabilizerPreset.fastStrokes": "빠를 때만",
  "studio.stabilizerPreset.fastStrokesHint": "빠르게 그을 때만 보정을 걸고, 천천히 그리면 펜을 바로 따라와요.",
  "studio.stabilizerPreset.steadyFast": "고정 + 빠를 때",
  "studio.stabilizerPreset.steadyFastHint": "늘 약하게 보정하고, 빠르게 그을수록 보정을 더 세게 걸어요.",
  "studio.stabilizerPreset.precisionInk": "펜 정밀",
  "studio.stabilizerPreset.precisionInkHint": "SAI식 강한 단계 보정이에요. 마감 선화 전용으로 권해요.",
  "studio.stabilizerPreset.speedRange": "느리면 세게",
  "studio.stabilizerPreset.speedRangeHint": "천천히 그릴 때는 보정 강도 8, 빠르게 그을 때는 강도 2를 쓰고 그 사이를 잇는다. 정수로 고른 강도는 속도에 따라 줄지 않는다.",
});

export const STUDIO_STABILIZER_PRESET_I18N_EN = Object.freeze({
  "studio.stabilizerPreset.subtle": "Subtle",
  "studio.stabilizerPreset.subtleHint": "Minimal smoothing you can leave on without feeling any lag.",
  "studio.stabilizerPreset.pulledString": "Long line art",
  "studio.stabilizerPreset.pulledStringHint": "The tip follows as if on a string, good for slow, long curves.",
  "studio.stabilizerPreset.massive": "Big strokes",
  "studio.stabilizerPreset.massiveHint": "Trails far behind but catches up when you stop. Suits bold, expressive lines.",
  "studio.stabilizerPreset.weighted": "Weighted",
  "studio.stabilizerPreset.weightedHint":
    "Follows with physical inertia and derives pressure from speed, so stroke ends taper naturally.",
  "studio.stabilizerPreset.speedSmooth": "Slow only",
  "studio.stabilizerPreset.speedSmoothHint": "Smooths only slow drawing and leaves fast flicks as drawn.",
  "studio.stabilizerPreset.fastStrokes": "Fast only",
  "studio.stabilizerPreset.fastStrokesHint": "Smooths only fast strokes; slow drawing follows the pen directly.",
  "studio.stabilizerPreset.steadyFast": "Constant + fast",
  "studio.stabilizerPreset.steadyFastHint": "Always smooths lightly, and smooths harder the faster you draw.",
  "studio.stabilizerPreset.precisionInk": "Precision ink",
  "studio.stabilizerPreset.precisionInkHint": "Strong step smoothing in the style of SAI. Best for final line art.",
  "studio.stabilizerPreset.speedRange": "Strong when slow",
  "studio.stabilizerPreset.speedRangeHint": "Slow drawing uses stabilizer strength 8 and fast drawing uses strength 2, blending the two in between. An integer strength does not ease off with speed.",
});

registerI18nLocaleEntries("ko", STUDIO_STABILIZER_PRESET_I18N_KO);
registerI18nLocaleEntries("en", STUDIO_STABILIZER_PRESET_I18N_EN);
