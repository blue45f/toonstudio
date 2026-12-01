/**
 * 캔버스 하단 상태 바의 캔버스만 보기·도구 보기 전환 버튼 ko/en 문구 사전.
 *
 * StudioCanvasStageHud는 `localizeText(t, 한국어 기본 문구, key)`로 두 문구를 부르지만 키가 어느 사전에도 없어서, 영어를
 * 비롯한 한국어 밖의 화면에도 한국어 기본 문구가 그대로 보였다. `registerI18nLocaleEntries`로 ko/en 키를 등록한다.
 * StudioCanvasStageHud는 스튜디오 진입 그래프(첫 청크)에 있으므로 지연 표면 문구를 끌어오지 않도록 이 버튼의 두 키만
 * 따로 둔다(status-i18n의 코어/본문 분리와 같은 이유). 같은 버튼의 나머지 키는 스튜디오 JSON 팩(canvas)이 맡는다.
 *
 * ko/en 밖의 로케일은 폴백 사슬(en → ko)을 따른다. 스튜디오 JSON 팩(키 수 래칫)에는 넣지 않는다.
 * 키 짝·실제 참조·기본 문구 일치는 studio-canvas-stage-hud-i18n.test.ts가 고정한다.
 */
import { registerI18nLocaleEntries } from "@/shared/lib/i18n";

registerI18nLocaleEntries("ko", {
  "studio.canvas.canvasOnlyModeShowTools": "도구 보기",
  "studio.canvas.canvasOnlyModeShowCanvasOnly": "캔버스만 보기",
});

registerI18nLocaleEntries("en", {
  "studio.canvas.canvasOnlyModeShowTools": "Show tools",
  "studio.canvas.canvasOnlyModeShowCanvasOnly": "Canvas only",
});
