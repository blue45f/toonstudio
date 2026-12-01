/**
 * 브러시 그레인 움직임(Procreate Brush Studio › Grain › Movement) 문구.
 *
 * 컨트롤 청크가 평가될 때 ko/en 을 동기 등록한다. 화면은 `t(key, 한국어 폴백)` 으로 부르므로 키가 등록되기 전이나 누락돼도 한국어
 * 문구가 보인다. 두 로케일의 키 목록은 시험이 고정한다.
 */
import { registerI18nLocaleEntries } from "@/shared/lib/i18n";

export const STUDIO_BRUSH_GRAIN_MOVEMENT_I18N_KO = Object.freeze({
  "studio.brushGrain.movement": "그레인 움직임",
  "studio.brushGrain.movementTexturized": "질감 고정",
  "studio.brushGrain.movementRolling": "굴리기",
});

export const STUDIO_BRUSH_GRAIN_MOVEMENT_I18N_EN = Object.freeze({
  "studio.brushGrain.movement": "Grain movement",
  "studio.brushGrain.movementTexturized": "Texturized",
  "studio.brushGrain.movementRolling": "Rolling",
});

registerI18nLocaleEntries("ko", STUDIO_BRUSH_GRAIN_MOVEMENT_I18N_KO);
registerI18nLocaleEntries("en", STUDIO_BRUSH_GRAIN_MOVEMENT_I18N_EN);
