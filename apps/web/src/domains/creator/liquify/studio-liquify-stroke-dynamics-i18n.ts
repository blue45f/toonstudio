/**
 * 리퀴파이 패널 흐트러짐·관성 슬라이더 문구.
 *
 * 패널 청크가 평가될 때 ko/en 을 동기 등록한다. 화면은 `t(key, 한국어 폴백)` 으로 부르므로 키가
 * 등록되기 전이나 누락돼도 한국어 문구가 보인다. 두 로케일의 키 목록은 시험이 고정한다.
 */
import { registerI18nLocaleEntries } from "@/shared/lib/i18n";

export const STUDIO_LIQUIFY_STROKE_DYNAMICS_I18N_KO = Object.freeze({
  "studio.liquifyDynamics.distortion": "흐트러짐",
  "studio.liquifyDynamics.momentum": "관성",
  "studio.liquifyDynamics.hint":
    "흐트러짐은 획을 따라 방향과 비틀림을 고르지 않게 흔들고, 관성은 손을 뗀 뒤에도 획이 나가던 쪽으로 효과를 조금 더 이어 가요.",
});

export const STUDIO_LIQUIFY_STROKE_DYNAMICS_I18N_EN = Object.freeze({
  "studio.liquifyDynamics.distortion": "Distortion",
  "studio.liquifyDynamics.momentum": "Momentum",
  "studio.liquifyDynamics.hint":
    "Distortion unevenly wobbles direction and twist along the stroke; momentum carries the effect a little further after you lift off.",
});

registerI18nLocaleEntries("ko", STUDIO_LIQUIFY_STROKE_DYNAMICS_I18N_KO);
registerI18nLocaleEntries("en", STUDIO_LIQUIFY_STROKE_DYNAMICS_I18N_EN);
