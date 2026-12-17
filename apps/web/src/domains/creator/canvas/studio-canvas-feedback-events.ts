/**
 * 캔버스 손맛 신호. 핫패스에서 React 상태를 바꾸지 않도록 DOM 이벤트로만 흘린다.
 * - 되돌리기·다시하기: 단추·단축키·두/세 손가락 톡이 모두 같은 신호를 낸다.
 * - 확대 미리보기: 핀치 중 프레임마다 목표 배율을 알린다(쪽 렌더 없이 배율 표시만 갱신).
 */
export type StudioHistoryFeedbackAction = "undo" | "redo";

export const STUDIO_HISTORY_FEEDBACK_EVENT = "studio:history-feedback";
export const STUDIO_ZOOM_PREVIEW_EVENT = "studio:zoom-preview";

export function signalStudioHistoryFeedback(action: StudioHistoryFeedbackAction): void {
  if (typeof globalThis.dispatchEvent !== "function" || typeof CustomEvent !== "function") return;
  globalThis.dispatchEvent(new CustomEvent<StudioHistoryFeedbackAction>(STUDIO_HISTORY_FEEDBACK_EVENT, { detail: action }));
}

export function signalStudioZoomPreview(node: EventTarget, zoom: number): void {
  if (!Number.isFinite(zoom) || typeof CustomEvent !== "function") return;
  node.dispatchEvent(new CustomEvent<number>(STUDIO_ZOOM_PREVIEW_EVENT, { detail: zoom }));
}
