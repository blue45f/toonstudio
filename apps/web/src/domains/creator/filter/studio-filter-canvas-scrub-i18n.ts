/**
 * 필터 대화상자 캔버스 끌기 조절 안내 문구(Procreate 조정 화면의 Slide to adjust).
 *
 * 대화상자 청크가 평가될 때 ko/en 을 동기 등록한다. 화면은 `t(key, 값, 한국어 폴백)` 으로 부르므로 키가 등록되기 전이나
 * 누락돼도 한국어 문구가 보인다. 두 로케일의 키 목록은 시험이 고정한다.
 */
import { registerI18nLocaleEntries } from "@/shared/lib/i18n";

export const STUDIO_FILTER_CANVAS_SCRUB_I18N_KO = Object.freeze({
  "studio.filterCanvasScrub.hint": "캔버스를 가로로 끌어 조절해요 · {label}",
  "studio.filterCanvasScrub.motionHint": "캔버스를 끄는 방향과 길이로 모션 블러를 정해요",
});

export const STUDIO_FILTER_CANVAS_SCRUB_I18N_EN = Object.freeze({
  "studio.filterCanvasScrub.hint": "Drag across the canvas to adjust · {label}",
  "studio.filterCanvasScrub.motionHint": "Drag on the canvas to set the motion blur direction and length",
});

registerI18nLocaleEntries("ko", STUDIO_FILTER_CANVAS_SCRUB_I18N_KO);
registerI18nLocaleEntries("en", STUDIO_FILTER_CANVAS_SCRUB_I18N_EN);
