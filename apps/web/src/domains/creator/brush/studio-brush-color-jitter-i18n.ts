/**
 * 브러시 "색상 변화 및 지터"의 명도 지터를 밝게·어둡게 두 범위로 나눈 슬라이더와 획마다 보조색 무작위 문구(Procreate Color dynamics 의
 * Lightness·Darkness, Stroke color jitter › Secondary color).
 *
 * 컨트롤 청크가 평가될 때 ko/en 을 동기 등록한다. 화면은 `t(key, 한국어 폴백)` 으로 부르므로 키가 등록되기 전이나 누락돼도 한국어
 * 문구가 보인다. 두 로케일의 키 목록은 시험이 고정한다.
 */
import { registerI18nLocaleEntries } from "@/shared/lib/i18n";

export const STUDIO_BRUSH_COLOR_JITTER_I18N_KO = Object.freeze({
  "studio.brushColorJitter.lightness": "밝게 지터 (Lightness)",
  "studio.brushColorJitter.darkness": "어둡게 지터 (Darkness)",
  "studio.brushColorJitter.strokeSecondary": "획마다 보조색 (Stroke secondary)",
});

export const STUDIO_BRUSH_COLOR_JITTER_I18N_EN = Object.freeze({
  "studio.brushColorJitter.lightness": "Lightness jitter",
  "studio.brushColorJitter.darkness": "Darkness jitter",
  "studio.brushColorJitter.strokeSecondary": "Secondary color per stroke",
});

registerI18nLocaleEntries("ko", STUDIO_BRUSH_COLOR_JITTER_I18N_KO);
registerI18nLocaleEntries("en", STUDIO_BRUSH_COLOR_JITTER_I18N_EN);
