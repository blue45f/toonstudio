/**
 * 투명색으로 칠하기 단추의 이름과 도움말.
 *
 * 단추가 평가될 때 ko/en 을 동기 등록한다. 화면은 `t(key, 한국어 폴백)` 으로 부르므로 키가 등록되기 전이나 누락돼도 한국어
 * 문구가 보인다. 두 로케일의 키 목록은 시험이 고정한다.
 */
import { registerI18nLocaleEntries } from "@/shared/lib/i18n";

export const STUDIO_TRANSPARENT_COLOR_I18N_KO = Object.freeze({
  "studio.transparentColor.label": "투명색으로 칠하기",
  "studio.transparentColor.hint": "지금 브러시의 모양·질감·필압 그대로 지워요. 다시 누르거나 색을 고르면 원래 색으로 돌아와요.",
});

export const STUDIO_TRANSPARENT_COLOR_I18N_EN = Object.freeze({
  "studio.transparentColor.label": "Draw with transparent color",
  "studio.transparentColor.hint": "Erases with this brush's shape, texture and pressure. Press again or pick a color to go back to your color.",
});

registerI18nLocaleEntries("ko", STUDIO_TRANSPARENT_COLOR_I18N_KO);
registerI18nLocaleEntries("en", STUDIO_TRANSPARENT_COLOR_I18N_EN);
