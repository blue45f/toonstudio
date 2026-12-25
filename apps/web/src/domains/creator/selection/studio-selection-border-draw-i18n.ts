/**
 * 선택 워크벤치 "현재 색으로 테두리 그리기" 문구.
 *
 * 컨트롤 청크가 평가될 때 ko/en 을 동기 등록한다. 화면은 `t(key, 한국어 폴백)` 으로 부르므로 키가
 * 등록되기 전이나 누락돼도 한국어 문구가 보인다. 두 로케일의 키 목록은 시험이 고정한다.
 */
import { registerI18nLocaleEntries } from "@/shared/lib/i18n";

export const STUDIO_SELECTION_BORDER_DRAW_I18N_KO = Object.freeze({
  "studio.selectionBorderDraw.canvasEdge": "캔버스 가장자리에도 그리기",
  "studio.selectionBorderDraw.draw": "현재 색으로 테두리 그리기",
  "studio.selectionBorderDraw.drawAria": "선택 테두리를 현재 색 {color}(으)로 그리기",
  "studio.selectionBorderDraw.hint": "고른 위치·두께로 레이어에 선을 그려요. 선택은 그대로 두고 페더는 쓰지 않아요.",
  "studio.selectionBorderDraw.placement.inside": "안쪽",
  "studio.selectionBorderDraw.placement.center": "중앙",
  "studio.selectionBorderDraw.placement.outside": "바깥쪽",
  "studio.selectionBorderDraw.drawing": "현재 색으로 선택 테두리를 그리고 있어요.",
  "studio.selectionBorderDraw.applied": "{placement} 테두리 {width}px를 현재 색으로 그렸어요. 실행 취소로 되돌릴 수 있어요.",
  "studio.selectionBorderDraw.empty": "그릴 테두리가 없어요. 위치나 캔버스 가장자리 설정을 바꿔 보세요.",
  "studio.selectionBorderDraw.stale": "그리는 동안 그림이나 선택이 바뀌어서 반영하지 않았어요. 다시 시도해 주세요.",
  "studio.selectionBorderDraw.locked": "지금은 이 레이어를 바꿀 수 없어 테두리를 그리지 않았어요.",
  "studio.selectionBorderDraw.failed": "선택 테두리를 그리지 못했어요. 다시 시도해 주세요.",
});

export const STUDIO_SELECTION_BORDER_DRAW_I18N_EN = Object.freeze({
  "studio.selectionBorderDraw.canvasEdge": "Also draw along the canvas edge",
  "studio.selectionBorderDraw.draw": "Draw border with current color",
  "studio.selectionBorderDraw.drawAria": "Draw the selection border in the current color {color}",
  "studio.selectionBorderDraw.hint": "Draws a line on the layer at the chosen position and width. The selection stays and feather is not used.",
  "studio.selectionBorderDraw.placement.inside": "Inside",
  "studio.selectionBorderDraw.placement.center": "Center",
  "studio.selectionBorderDraw.placement.outside": "Outside",
  "studio.selectionBorderDraw.drawing": "Drawing the selection border in the current color.",
  "studio.selectionBorderDraw.applied": "Drew a {width}px {placement} border in the current color. You can undo it.",
  "studio.selectionBorderDraw.empty": "There is no border to draw. Try another position or canvas edge setting.",
  "studio.selectionBorderDraw.stale": "The image or selection changed while drawing, so nothing was applied. Please try again.",
  "studio.selectionBorderDraw.locked": "This layer can't be changed right now, so no border was drawn.",
  "studio.selectionBorderDraw.failed": "Couldn't draw the selection border. Please try again.",
});

registerI18nLocaleEntries("ko", STUDIO_SELECTION_BORDER_DRAW_I18N_KO);
registerI18nLocaleEntries("en", STUDIO_SELECTION_BORDER_DRAW_I18N_EN);
