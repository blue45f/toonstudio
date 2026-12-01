/**
 * 원클릭 룩 강도 슬라이더 문구(빈자리 순위 72 "퀵 필터 강도").
 *
 * 룩 패널 청크가 평가될 때 ko/en 을 동기 등록한다. 화면은 `t(key, 값, 한국어 폴백)` 으로 부르므로 키가 등록되기 전이나
 * 누락돼도 한국어 문구가 보인다. 두 로케일의 키 목록은 시험이 고정한다.
 */
import { registerI18nLocaleEntries } from "@/shared/lib/i18n";

export const STUDIO_LOOK_STRENGTH_I18N_KO = Object.freeze({
  "studio.looks.strength": "룩 강도",
  "studio.looks.strengthHint": "마지막에 적용한 룩({label})에 바로 반영돼요.",
  "studio.looks.strengthIdle": "룩을 고르면 이 강도로 적용해요.",
});

export const STUDIO_LOOK_STRENGTH_I18N_EN = Object.freeze({
  "studio.looks.strength": "Look strength",
  "studio.looks.strengthHint": "Applies right away to the last look you applied ({label}).",
  "studio.looks.strengthIdle": "Looks you pick use this strength.",
});

registerI18nLocaleEntries("ko", STUDIO_LOOK_STRENGTH_I18N_KO);
registerI18nLocaleEntries("en", STUDIO_LOOK_STRENGTH_I18N_EN);
