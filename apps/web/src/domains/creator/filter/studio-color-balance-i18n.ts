/**
 * 색 균형 패널의 밝기 유지 문구(CSP 사용 설명서 Tonal Correction › Color balance › Keep brightness).
 *
 * 패널 청크가 평가될 때 ko/en 을 동기 등록한다. 화면은 `t(key, 한국어 폴백)` 으로 부르므로 키가 등록되기 전이나 누락돼도 한국어
 * 문구가 보인다. 두 로케일의 키 목록은 시험이 고정한다.
 */
import { registerI18nLocaleEntries } from "@/shared/lib/i18n";

export const STUDIO_COLOR_BALANCE_I18N_KO = Object.freeze({
  "studio.colorBalance.keepBrightness": "밝기 유지",
  "studio.colorBalance.keepBrightnessHint": "색 균형을 바꿔도 픽셀마다 밝기는 그대로 둬요.",
});

export const STUDIO_COLOR_BALANCE_I18N_EN = Object.freeze({
  "studio.colorBalance.keepBrightness": "Keep brightness",
  "studio.colorBalance.keepBrightnessHint": "Keeps each pixel's brightness after shifting the color balance.",
});

registerI18nLocaleEntries("ko", STUDIO_COLOR_BALANCE_I18N_KO);
registerI18nLocaleEntries("en", STUDIO_COLOR_BALANCE_I18N_EN);
