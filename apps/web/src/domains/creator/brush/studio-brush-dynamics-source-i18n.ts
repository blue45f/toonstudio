/**
 * 브러시 동역학 "입력원별 반응" 목록에 더한 입력원 문구.
 *
 * 컨트롤 청크가 평가될 때 ko/en 을 동기 등록한다. 화면은 `t(key, 한국어 폴백)` 으로 부르므로 키가
 * 등록되기 전이나 누락돼도 한국어 문구가 보인다. 두 로케일의 키 목록은 시험이 고정한다.
 */
import { registerI18nLocaleEntries } from "@/shared/lib/i18n";

export const STUDIO_BRUSH_DYNAMICS_SOURCE_I18N_KO = Object.freeze({
  "studio.brushDynamics.source.strokeRandom": "획 무작위",
  "studio.brushDynamics.source.strokeRandomHint": "획을 시작할 때 한 번 정해 획 끝까지 유지하는 값",
});

export const STUDIO_BRUSH_DYNAMICS_SOURCE_I18N_EN = Object.freeze({
  "studio.brushDynamics.source.strokeRandom": "Stroke random",
  "studio.brushDynamics.source.strokeRandomHint": "Picked once when a stroke starts and held to its end",
});

registerI18nLocaleEntries("ko", STUDIO_BRUSH_DYNAMICS_SOURCE_I18N_KO);
registerI18nLocaleEntries("en", STUDIO_BRUSH_DYNAMICS_SOURCE_I18N_EN);
