/**
 * 브러시 "테이퍼 세부 조정"의 획 진행 감쇠 문구(Procreate Stroke path › Fall Off).
 *
 * 컨트롤 청크가 평가될 때 ko/en 을 동기 등록한다. 화면은 `t(key, 한국어 폴백)` 으로 부르므로 키가 등록되기 전이나 누락돼도 한국어
 * 문구가 보인다. 두 로케일의 키 목록은 시험이 고정한다.
 */
import { registerI18nLocaleEntries } from "@/shared/lib/i18n";

export const STUDIO_BRUSH_TAPER_I18N_KO = Object.freeze({
  "studio.brushTaper.strokeFalloff": "획 진행 감쇠 (Fall Off)",
});

export const STUDIO_BRUSH_TAPER_I18N_EN = Object.freeze({
  "studio.brushTaper.strokeFalloff": "Stroke fall-off",
});

registerI18nLocaleEntries("ko", STUDIO_BRUSH_TAPER_I18N_KO);
registerI18nLocaleEntries("en", STUDIO_BRUSH_TAPER_I18N_EN);
