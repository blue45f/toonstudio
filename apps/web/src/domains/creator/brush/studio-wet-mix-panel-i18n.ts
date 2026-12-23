/**
 * 혼색 브러시 패널(`StudioWetMixPanel`)의 문구 — 현재 색 견본, 켜고 끄는 칩, 기본 슬라이더 다섯 개, "섞는 방식" 네 가지의 이름과
 * 설명, 종이 기울기·건조 구역. 물감 질감 슬라이더 여섯 개는 `studio-wet-mix-texture-i18n` 에 있다.
 *
 * 패널 청크가 평가될 때 ko/en 을 동기 등록한다. 화면은 `t(key, 한국어 폴백)` 으로 부르므로 키가 등록되기 전이나 누락돼도 한국어
 * 문구가 보인다. `{name}`·`{summary}`·`{label}` 은 패널이 값을 채우는 자리다(도구 이름·요약은 `workspace/retouch-help` 에서 온다).
 * 두 로케일의 키 목록과 자리 표시는 시험이 고정한다.
 */
import { registerI18nLocaleEntries } from "@/shared/lib/i18n";

export const STUDIO_WET_MIX_PANEL_I18N_KO = Object.freeze({
  "studio.wetMix.paintSwatchLabel": "현재 칠할 색",
  "studio.wetMix.paintSwatchHint": "현재 그리기 색이에요. 이 색이 안료로 섞여요.",
  "studio.wetMix.toggleOnLabel": "{name} 켜기",
  "studio.wetMix.toggleOffLabel": "{name} 끄기",
  "studio.wetMix.toggleHint": "{summary} 긋는 동안 바로 보이고, 손을 떼면 한 획으로 저장돼요.",
  "studio.wetMix.start": "섞어 칠하기 시작",
  "studio.wetMix.stop": "섞어 칠하기 끝내기",
  "studio.wetMix.radius": "브러시 크기",
  "studio.wetMix.strength": "칠하는 양",
  "studio.wetMix.wetness": "바닥색 섞기",
  "studio.wetMix.pickup": "색 줍기",
  "studio.wetMix.hardness": "가장자리 단단함",
  "studio.wetMix.blendHint": "칠하는 양(새 색)과 바닥색 섞기·색 줍기(이전 색 끌어오기)를 조절해 자연스럽게 블렌딩해요.",
  "studio.wetMix.modelHeading": "섞는 방식",
  "studio.wetMix.modelChipLabel": "섞는 방식: {label}",
  "studio.wetMix.model.lerp.label": "RGB 평균",
  "studio.wetMix.model.lerp.description": "지금까지 쓰던 방식이에요. 두 색의 RGB 값을 그대로 평균해요.",
  "studio.wetMix.model.spectral-wgm.label": "분광 물감",
  "studio.wetMix.model.spectral-wgm.description": "빛의 파장별 반사율로 섞어서 실제 물감처럼 깊고 어둡게 섞여요.",
  "studio.wetMix.model.latent-pigment.label": "잠재 안료",
  "studio.wetMix.model.latent-pigment.description": "물감 네 가지의 농도로 섞어서 파랑과 노랑을 섞으면 맑은 초록이 돼요. 처음 쓸 때 혼합표를 한 번 만들어요.",
  "studio.wetMix.model.ryb.label": "빨노파 색상환",
  "studio.wetMix.model.ryb.description": "빨강, 노랑, 파랑 전통 색상환을 따라 섞어요.",
  "studio.wetMix.paperEnvironment.title": "중력 번짐 기울기 · 건조 조절",
  "studio.wetMix.paperEnvironment.statusDry": "건조",
  "studio.wetMix.paperEnvironment.statusRewet": "재적심",
  "studio.wetMix.paperEnvironment.statusLevel": "수평",
  "studio.wetMix.paperEnvironment.tiltX": "좌우 기울기",
  "studio.wetMix.paperEnvironment.tiltY": "상하 기울기",
  "studio.wetMix.paperEnvironment.dry": "말리기",
  "studio.wetMix.paperEnvironment.dryLabel": "종이 말리기",
  "studio.wetMix.paperEnvironment.rewet": "다시 적시기",
  "studio.wetMix.paperEnvironment.rewetLabel": "종이 다시 적시기",
  "studio.wetMix.paperEnvironment.reset": "수평 복원",
  "studio.wetMix.paperEnvironment.resetLabel": "기울기 및 건조 초기화",
  "studio.wetMix.paperEnvironment.nextStrokeHint": "다음에 그리는 획부터 적용돼요. 이미 그린 획은 바뀌지 않아요.",
});

export const STUDIO_WET_MIX_PANEL_I18N_EN = Object.freeze({
  "studio.wetMix.paintSwatchLabel": "Current paint color",
  "studio.wetMix.paintSwatchHint": "This is the current drawing color. It mixes in as the pigment.",
  "studio.wetMix.toggleOnLabel": "Turn on {name}",
  "studio.wetMix.toggleOffLabel": "Turn off {name}",
  "studio.wetMix.toggleHint": "{summary} The result is applied as one stroke when you release.",
  "studio.wetMix.start": "Start mix painting",
  "studio.wetMix.stop": "Stop mix painting",
  "studio.wetMix.radius": "Brush size",
  "studio.wetMix.strength": "Paint amount",
  "studio.wetMix.wetness": "Canvas color mix",
  "studio.wetMix.pickup": "Color pickup",
  "studio.wetMix.hardness": "Edge hardness",
  "studio.wetMix.blendHint": "Adjust paint amount (new color), canvas color mix and color pickup (pulling in earlier color) for a natural blend.",
  "studio.wetMix.modelHeading": "Mixing method",
  "studio.wetMix.modelChipLabel": "Mixing method: {label}",
  "studio.wetMix.model.lerp.label": "RGB average",
  "studio.wetMix.model.lerp.description": "The method used until now. It averages the RGB values of the two colors.",
  "studio.wetMix.model.spectral-wgm.label": "Spectral paint",
  "studio.wetMix.model.spectral-wgm.description": "Mixes by reflectance at each wavelength of light, so colors blend deep and dark like real paint.",
  "studio.wetMix.model.latent-pigment.label": "Latent pigment",
  "studio.wetMix.model.latent-pigment.description": "Mixes by the concentration of four paints, so blue and yellow make a clear green. It builds a mixing table once on first use.",
  "studio.wetMix.model.ryb.label": "RYB color wheel",
  "studio.wetMix.model.ryb.description": "Mixes along the traditional red, yellow and blue color wheel.",
  "studio.wetMix.paperEnvironment.title": "Gravity bleed tilt · Drying",
  "studio.wetMix.paperEnvironment.statusDry": "Dry",
  "studio.wetMix.paperEnvironment.statusRewet": "Rewet",
  "studio.wetMix.paperEnvironment.statusLevel": "Level",
  "studio.wetMix.paperEnvironment.tiltX": "Left–right tilt",
  "studio.wetMix.paperEnvironment.tiltY": "Up–down tilt",
  "studio.wetMix.paperEnvironment.dry": "Dry",
  "studio.wetMix.paperEnvironment.dryLabel": "Dry the paper",
  "studio.wetMix.paperEnvironment.rewet": "Rewet",
  "studio.wetMix.paperEnvironment.rewetLabel": "Rewet the paper",
  "studio.wetMix.paperEnvironment.reset": "Reset to level",
  "studio.wetMix.paperEnvironment.resetLabel": "Reset tilt and drying",
  "studio.wetMix.paperEnvironment.nextStrokeHint": "Applies to the strokes you draw next. Strokes you already drew stay the same.",
});

registerI18nLocaleEntries("ko", STUDIO_WET_MIX_PANEL_I18N_KO);
registerI18nLocaleEntries("en", STUDIO_WET_MIX_PANEL_I18N_EN);
