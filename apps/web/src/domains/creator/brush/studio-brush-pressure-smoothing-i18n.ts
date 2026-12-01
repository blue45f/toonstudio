/**
 * 브러시 "입력원별 반응"의 필압 평활 문구(Krita Freehand Brush Tool › Smoothing › Smooth Pressure).
 *
 * 컨트롤 청크가 평가될 때 ko/en 을 동기 등록한다. 화면은 `t(key, 한국어 폴백)` 으로 부르므로 키가 등록되기 전이나 누락돼도 한국어
 * 문구가 보인다. 두 로케일의 키 목록은 시험이 고정한다.
 */
import { registerI18nLocaleEntries } from "@/shared/lib/i18n";

export const STUDIO_BRUSH_PRESSURE_SMOOTHING_I18N_KO = Object.freeze({
  "studio.brushInput.pressureSmoothing": "필압 평활",
  "studio.brushInput.pressureSmoothingHint": "필압이 갑자기 튀지 않게 획을 따라 부드럽게 이어요. 높을수록 필압 변화를 천천히 따라가요.",
});

export const STUDIO_BRUSH_PRESSURE_SMOOTHING_I18N_EN = Object.freeze({
  "studio.brushInput.pressureSmoothing": "Pressure smoothing",
  "studio.brushInput.pressureSmoothingHint": "Smooths sudden pressure jumps along the stroke. Higher values follow pressure changes more slowly.",
});

registerI18nLocaleEntries("ko", STUDIO_BRUSH_PRESSURE_SMOOTHING_I18N_KO);
registerI18nLocaleEntries("en", STUDIO_BRUSH_PRESSURE_SMOOTHING_I18N_EN);
