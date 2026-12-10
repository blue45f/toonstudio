/**
 * 문지르기 패널(`StudioSmudgePanel`)의 "색 섞기" 칩과 "가장자리 단단함" 슬라이더 문구.
 *
 * 패널 청크가 평가될 때 ko/en 을 동기 등록한다. 화면은 `t(key, 한국어 폴백)` 으로 부르므로 키가 등록되기 전이나 누락돼도 한국어
 * 문구가 보인다. `{label}` 은 패널이 칩 이름을 채우는 자리다. 두 로케일의 키 목록과 자리 표시는 시험이 고정한다.
 */
import { registerI18nLocaleEntries } from "@/shared/lib/i18n";

export const STUDIO_SMUDGE_MIX_I18N_KO = Object.freeze({
  "studio.smudgeMix.hardness": "가장자리 단단함",
  "studio.smudgeMix.heading": "색 섞기",
  "studio.smudgeMix.chipLabel": "색 섞기: {label}",
  "studio.smudgeMix.model.rgb.label": "기본",
  "studio.smudgeMix.model.rgb.description": "지금까지 쓰던 방식이에요. 두 색의 중간 색으로 섞여요.",
  "studio.smudgeMix.model.pigment.label": "물감",
  "studio.smudgeMix.model.pigment.description": "물감은 파랑과 노랑이 만나면 초록이 돼요. 기본보다 조금 느려요.",
});

export const STUDIO_SMUDGE_MIX_I18N_EN = Object.freeze({
  "studio.smudgeMix.hardness": "Edge hardness",
  "studio.smudgeMix.heading": "Color mixing",
  "studio.smudgeMix.chipLabel": "Color mixing: {label}",
  "studio.smudgeMix.model.rgb.label": "Standard",
  "studio.smudgeMix.model.rgb.description": "The mixing used so far. Two colors meet at the color halfway between them.",
  "studio.smudgeMix.model.pigment.label": "Pigment",
  "studio.smudgeMix.model.pigment.description": "With Pigment, blue and yellow meet as green. It is a little slower than Standard.",
});

registerI18nLocaleEntries("ko", STUDIO_SMUDGE_MIX_I18N_KO);
registerI18nLocaleEntries("en", STUDIO_SMUDGE_MIX_I18N_EN);
