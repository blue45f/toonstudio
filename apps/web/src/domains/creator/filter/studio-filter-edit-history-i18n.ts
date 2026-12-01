/**
 * 필터 대화상자(단일 필터·필터 갤러리)의 되돌리기·다시 하기 문구(Procreate 조정 화면의 Undo the last change).
 *
 * 대화상자 청크가 평가될 때 ko/en 을 동기 등록한다. 화면은 `t(key, 값, 한국어 폴백)` 으로 부르므로 키가 등록되기 전이나
 * 누락돼도 한국어 문구가 보인다. 두 로케일의 키 목록은 시험이 고정한다.
 */
import { registerI18nLocaleEntries } from "@/shared/lib/i18n";

export const STUDIO_FILTER_EDIT_HISTORY_I18N_KO = Object.freeze({
  "studio.filterHistory.undo": "되돌리기",
  "studio.filterHistory.redo": "다시 하기",
  "studio.filterHistory.undone": "변경을 하나 되돌렸어요. 더 되돌릴 수 있는 변경은 {count}개예요.",
  "studio.filterHistory.redone": "되돌린 변경을 다시 적용했어요. 더 다시 할 수 있는 변경은 {count}개예요.",
});

export const STUDIO_FILTER_EDIT_HISTORY_I18N_EN = Object.freeze({
  "studio.filterHistory.undo": "Undo",
  "studio.filterHistory.redo": "Redo",
  "studio.filterHistory.undone": "Undid one change. {count} more can be undone.",
  "studio.filterHistory.redone": "Redid one change. {count} more can be redone.",
});

registerI18nLocaleEntries("ko", STUDIO_FILTER_EDIT_HISTORY_I18N_KO);
registerI18nLocaleEntries("en", STUDIO_FILTER_EDIT_HISTORY_I18N_EN);
