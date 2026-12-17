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
  "studio.brushGrainTexture.proceduralSameAsMultiply": "절차적 노이즈에서는 이 방식이 곱하기와 똑같이 보여요.",
  "studio.brushGrainTexture.proceduralNoTexture": "절차적 노이즈에서는 이 방식으로 질감이 보이지 않아요.",
  "studio.brushGrainTexture.proceduralSoftNoTexture": "절차적 노이즈에서는 부드러운 질감을 켠 채로 이 방식을 쓰면 질감이 보이지 않아요.",
  "studio.brushGrainTexture.proceduralDarkestSpecks": "절차적 노이즈에서는 이 방식으로 질감의 가장 어두운 점만 남아요. 질감 선명도를 올리거나 다른 그레인 소스를 고르면 더 잘 보여요.",
  "studio.brushGrainTexture.depthJitter": "깊이 흔들림",
  "studio.brushGrainTexture.depthJitterHint": "획마다 질감 깊이가 달라지고, 값이 클수록 차이가 커져요.",
  "studio.brushGrainTexture.minimumDepth": "최소 깊이",
  "studio.brushGrainTexture.minimumDepthInactive": "깊이 흔들림을 올리면 조절할 수 있어요.",
  "studio.brushGrainTexture.minimumDepthHeightFloor": "높이·선형 높이에서는 한 획의 깊이가 1% 밑으로 내려가지 않게 질감 진하기와 깊이 흔들림에 따라 최소 깊이의 하한이 정해져요. 높이 방식은 질감이 매끄러우면 깊이 흔들림이 클 때 색이 묻지 않는 획이 생길 수 있어요.",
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
  "studio.brushGrainTexture.proceduralSameAsMultiply": "With procedural noise, this mode looks the same as Multiply.",
  "studio.brushGrainTexture.proceduralNoTexture": "With procedural noise, this mode shows no texture.",
  "studio.brushGrainTexture.proceduralSoftNoTexture": "With procedural noise, this mode shows no texture while Soft texture is on.",
  "studio.brushGrainTexture.proceduralDarkestSpecks": "With procedural noise, this mode keeps only the darkest specks of the texture. Raise texture sharpness or pick another grain source to see more.",
  "studio.brushGrainTexture.depthJitter": "Depth jitter",
  "studio.brushGrainTexture.depthJitterHint": "Texture depth changes from stroke to stroke; higher values vary it more.",
  "studio.brushGrainTexture.minimumDepth": "Minimum depth",
  "studio.brushGrainTexture.minimumDepthInactive": "Raise depth jitter to adjust this.",
  "studio.brushGrainTexture.minimumDepthHeightFloor": "In Height and Linear Height, texture strength and depth jitter set how low minimum depth can go, so no stroke's depth drops below 1%. In Height, smooth textures can still leave some strokes empty when depth jitter is strong.",
  "studio.brushGrainTexture.invert": "Invert texture",
  "studio.brushGrainTexture.soft": "Soft texture",
  "studio.brushGrainTexture.invertForEraser": "Invert texture when erasing",
});

registerI18nLocaleEntries("ko", STUDIO_BRUSH_GRAIN_TEXTURE_I18N_KO);
registerI18nLocaleEntries("en", STUDIO_BRUSH_GRAIN_TEXTURE_I18N_EN);
