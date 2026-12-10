/**
 * 브러시 그레인 질감 섹션(섞는 방식·깊이 흔들림·최소 깊이·뒤집기) 문구.
 *
 * 섞는 방식 이름은 레이어 혼합 모드 화면이 이미 쓰는 말(곱하기·어둡게·오버레이·색상 닷지·색상 번·선형 번·하드 믹스·빼기)을
 * 그대로 따르고, 높이·선형 높이만 이 섹션의 말이다.
 *
 * 컨트롤 청크가 평가될 때 ko/en 을 동기 등록한다. 화면은 `t(key, 한국어 폴백)` 으로 부르므로 키가 등록되기 전이나 누락돼도 한국어
 * 문구가 보인다. 두 로케일의 키 목록은 시험이 고정한다.
 */
import { registerI18nLocaleEntries } from "@/shared/lib/i18n";

export const STUDIO_BRUSH_GRAIN_TEXTURE_I18N_KO = Object.freeze({
  "studio.brushGrainTexture.mode": "질감 섞는 방식",
  "studio.brushGrainTexture.modeMultiply": "곱하기",
  "studio.brushGrainTexture.modeSubtract": "빼기",
  "studio.brushGrainTexture.modeDarken": "어둡게",
  "studio.brushGrainTexture.modeOverlay": "오버레이",
  "studio.brushGrainTexture.modeColorDodge": "색상 닷지",
  "studio.brushGrainTexture.modeColorBurn": "색상 번",
  "studio.brushGrainTexture.modeLinearBurn": "선형 번",
  "studio.brushGrainTexture.modeHardMix": "하드 믹스",
  "studio.brushGrainTexture.modeHeight": "높이",
  "studio.brushGrainTexture.modeLinearHeight": "선형 높이",
  "studio.brushGrainTexture.heightHint": "질감을 울퉁불퉁한 높낮이로 보고, 질감 진하기가 낮을수록 움푹한 곳에만 색이 묻어요.",
  "studio.brushGrainTexture.depthJitter": "깊이 흔들림",
  "studio.brushGrainTexture.depthJitterHint": "획마다 질감 깊이가 조금씩 달라져요.",
  "studio.brushGrainTexture.minimumDepth": "최소 깊이",
  "studio.brushGrainTexture.minimumDepthInactive": "깊이 흔들림을 올리면 조절할 수 있어요.",
  "studio.brushGrainTexture.invert": "질감 뒤집기",
  "studio.brushGrainTexture.soft": "부드러운 질감",
  "studio.brushGrainTexture.invertForEraser": "지우개에서 질감 반전",
});

export const STUDIO_BRUSH_GRAIN_TEXTURE_I18N_EN = Object.freeze({
  "studio.brushGrainTexture.mode": "Texture blend mode",
  "studio.brushGrainTexture.modeMultiply": "Multiply",
  "studio.brushGrainTexture.modeSubtract": "Subtract",
  "studio.brushGrainTexture.modeDarken": "Darken",
  "studio.brushGrainTexture.modeOverlay": "Overlay",
  "studio.brushGrainTexture.modeColorDodge": "Color Dodge",
  "studio.brushGrainTexture.modeColorBurn": "Color Burn",
  "studio.brushGrainTexture.modeLinearBurn": "Linear Burn",
  "studio.brushGrainTexture.modeHardMix": "Hard Mix",
  "studio.brushGrainTexture.modeHeight": "Height",
  "studio.brushGrainTexture.modeLinearHeight": "Linear Height",
  "studio.brushGrainTexture.heightHint": "Treats the texture as bumps: the lower the texture strength, the more the ink stays only in the hollows.",
  "studio.brushGrainTexture.depthJitter": "Depth jitter",
  "studio.brushGrainTexture.depthJitterHint": "Texture depth varies a little from stroke to stroke.",
  "studio.brushGrainTexture.minimumDepth": "Minimum depth",
  "studio.brushGrainTexture.minimumDepthInactive": "Raise depth jitter to adjust this.",
  "studio.brushGrainTexture.invert": "Invert texture",
  "studio.brushGrainTexture.soft": "Soft texture",
  "studio.brushGrainTexture.invertForEraser": "Invert texture when erasing",
});

registerI18nLocaleEntries("ko", STUDIO_BRUSH_GRAIN_TEXTURE_I18N_KO);
registerI18nLocaleEntries("en", STUDIO_BRUSH_GRAIN_TEXTURE_I18N_EN);
