/**
 * 선택 워크벤치 "안쪽 플래시" 상자 문구.
 *
 * 컨트롤 청크가 평가될 때 ko/en 을 동기 등록한다. 화면은 `t(key, 한국어 폴백)` 으로 부르므로 키가
 * 등록되기 전이나 누락돼도 한국어 문구가 보인다. 두 로케일의 키 목록은 시험이 고정한다.
 */
import { registerI18nLocaleEntries } from "@/shared/lib/i18n";

export const STUDIO_SELECTION_INNER_FLASH_I18N_KO = Object.freeze({
  "studio.selectionInnerFlash.title": "안쪽 플래시",
  "studio.selectionInnerFlash.settings": "설정",
  "studio.selectionInnerFlash.settingsAria": "안쪽 플래시 설정",
  "studio.selectionInnerFlash.hint": "선택 경계에서 안쪽으로 뻗는 선을 현재 색으로 레이어에 그려요. 선택 밖에는 칠하지 않고 페더는 쓰지 않아요.",
  "studio.selectionInnerFlash.lengthPercent": "선 길이 (가운데까지 %)",
  "studio.selectionInnerFlash.lengthJitter": "길이 무작위 (%)",
  "studio.selectionInnerFlash.lineWidthPx": "선 굵기 (px)",
  "studio.selectionInnerFlash.density": "밀도 (경계 100px당 선 수)",
  "studio.selectionInnerFlash.densityJitter": "간격 무작위 (%)",
  "studio.selectionInnerFlash.offsetJitter": "시작 위치 무작위 (%)",
  "studio.selectionInnerFlash.taperPosition": "가장 굵은 곳 (0 경계 · 100 안쪽 끝)",
  "studio.selectionInnerFlash.pattern": "모양 {seed}번",
  "studio.selectionInnerFlash.reroll": "다른 모양",
  "studio.selectionInnerFlash.rerollAria": "다른 무작위 모양 고르기",
  "studio.selectionInnerFlash.reset": "기본값으로",
  "studio.selectionInnerFlash.resetAria": "안쪽 플래시 설정을 기본값으로 되돌리기",
  "studio.selectionInnerFlash.draw": "현재 색으로 안쪽 플래시 그리기",
  "studio.selectionInnerFlash.drawAria": "현재 색으로 안쪽 플래시 그리기 ({color})",
  "studio.selectionInnerFlash.drawing": "현재 색으로 안쪽 플래시를 그리고 있어요.",
  "studio.selectionInnerFlash.applied": "안쪽 플래시(모양 {seed}번)를 현재 색으로 그렸어요. 실행 취소로 되돌릴 수 있어요.",
  "studio.selectionInnerFlash.empty": "그릴 선이 없어요. 선택을 넓히거나 선 길이·밀도를 바꿔 보세요.",
  "studio.selectionInnerFlash.stale": "그리는 동안 그림이나 선택이 바뀌어서 반영하지 않았어요. 다시 시도해 주세요.",
  "studio.selectionInnerFlash.locked": "지금은 이 레이어를 바꿀 수 없어 안쪽 플래시를 그리지 않았어요.",
  "studio.selectionInnerFlash.failed": "안쪽 플래시를 그리지 못했어요. 다시 시도해 주세요.",
});

export const STUDIO_SELECTION_INNER_FLASH_I18N_EN = Object.freeze({
  "studio.selectionInnerFlash.title": "Inner flash",
  "studio.selectionInnerFlash.settings": "Settings",
  "studio.selectionInnerFlash.settingsAria": "Inner flash settings",
  "studio.selectionInnerFlash.hint": "Draws lines that grow inward from the selection edge on the layer in the current color. Nothing is painted outside the selection and feather is not used.",
  "studio.selectionInnerFlash.lengthPercent": "Line length (% to the middle)",
  "studio.selectionInnerFlash.lengthJitter": "Length randomness (%)",
  "studio.selectionInnerFlash.lineWidthPx": "Line width (px)",
  "studio.selectionInnerFlash.density": "Density (lines per 100px of edge)",
  "studio.selectionInnerFlash.densityJitter": "Spacing randomness (%)",
  "studio.selectionInnerFlash.offsetJitter": "Start offset randomness (%)",
  "studio.selectionInnerFlash.taperPosition": "Thickest point (0 edge · 100 inner end)",
  "studio.selectionInnerFlash.pattern": "Pattern {seed}",
  "studio.selectionInnerFlash.reroll": "Another pattern",
  "studio.selectionInnerFlash.rerollAria": "Pick another random pattern",
  "studio.selectionInnerFlash.reset": "Reset",
  "studio.selectionInnerFlash.resetAria": "Reset inner flash settings to defaults",
  "studio.selectionInnerFlash.draw": "Draw inner flash with current color",
  "studio.selectionInnerFlash.drawAria": "Draw inner flash with current color ({color})",
  "studio.selectionInnerFlash.drawing": "Drawing the inner flash in the current color.",
  "studio.selectionInnerFlash.applied": "Drew the inner flash (pattern {seed}) in the current color. You can undo it.",
  "studio.selectionInnerFlash.empty": "There are no lines to draw. Try a larger selection or another length or density.",
  "studio.selectionInnerFlash.stale": "The image or selection changed while drawing, so nothing was applied. Please try again.",
  "studio.selectionInnerFlash.locked": "This layer can't be changed right now, so no inner flash was drawn.",
  "studio.selectionInnerFlash.failed": "Couldn't draw the inner flash. Please try again.",
});

registerI18nLocaleEntries("ko", STUDIO_SELECTION_INNER_FLASH_I18N_KO);
registerI18nLocaleEntries("en", STUDIO_SELECTION_INNER_FLASH_I18N_EN);
