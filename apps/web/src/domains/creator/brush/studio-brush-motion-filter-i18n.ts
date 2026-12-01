/**
 * 브러시 "입력원별 반응"의 모션 필터링 문구(Procreate Brush Studio › Stabilization › Motion Filtering·Expression).
 *
 * 컨트롤 청크가 평가될 때 ko/en 을 동기 등록한다. 화면은 `t(key, 한국어 폴백)` 으로 부르므로 키가 등록되기 전이나 누락돼도 한국어
 * 문구가 보인다. 두 로케일의 키 목록은 시험이 고정한다.
 */
import { registerI18nLocaleEntries } from "@/shared/lib/i18n";

export const STUDIO_BRUSH_MOTION_FILTER_I18N_KO = Object.freeze({
  "studio.brushInput.motionFilter": "모션 필터링",
  "studio.brushInput.motionFilterExpression": "표현 되살리기",
  "studio.brushInput.motionFilterHint": "작은 손떨림을 평균 내지 않고 지워요. 표현 되살리기를 높이면 지운 떨림을 그만큼 되돌려요.",
});

export const STUDIO_BRUSH_MOTION_FILTER_I18N_EN = Object.freeze({
  "studio.brushInput.motionFilter": "Motion filtering",
  "studio.brushInput.motionFilterExpression": "Expression",
  "studio.brushInput.motionFilterHint": "Removes small wobbles instead of averaging them. Higher expression puts that much of the wobble back.",
});

registerI18nLocaleEntries("ko", STUDIO_BRUSH_MOTION_FILTER_I18N_KO);
registerI18nLocaleEntries("en", STUDIO_BRUSH_MOTION_FILTER_I18N_EN);
