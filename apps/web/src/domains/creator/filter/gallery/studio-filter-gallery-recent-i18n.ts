/**
 * 필터 갤러리 "기록" 분류 문구(ibisPaint 필터 분류 메뉴의 History).
 *
 * 대화상자 청크가 평가될 때 ko/en 을 동기 등록한다. 화면은 `t(key, 한국어 폴백)` 으로 부르므로 키가 등록되기 전이나 누락돼도
 * 한국어 문구가 보인다. 두 로케일의 키 목록은 시험이 고정한다.
 */
import { registerI18nLocaleEntries } from "@/shared/lib/i18n";

export const STUDIO_FILTER_GALLERY_RECENT_I18N_KO = Object.freeze({
  "studio.filterGallery.recentCategory": "기록",
  "studio.filterGallery.recentCategoryHint": "최근에 적용한 효과를 최대 20개까지 보여 줘요.",
});

export const STUDIO_FILTER_GALLERY_RECENT_I18N_EN = Object.freeze({
  "studio.filterGallery.recentCategory": "History",
  "studio.filterGallery.recentCategoryHint": "Shows up to 20 effects you applied recently.",
});

registerI18nLocaleEntries("ko", STUDIO_FILTER_GALLERY_RECENT_I18N_KO);
registerI18nLocaleEntries("en", STUDIO_FILTER_GALLERY_RECENT_I18N_EN);
