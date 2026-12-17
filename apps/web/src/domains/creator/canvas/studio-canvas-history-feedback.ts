export type StudioCanvasHistoryDirection = "undo" | "redo";
export const STUDIO_CANVAS_HISTORY_EVENT = "studio:canvas-history-feedback";

export function signalStudioCanvasHistory(
  viewport: HTMLElement | null,
  direction: StudioCanvasHistoryDirection,
): void {
  const Event = viewport?.ownerDocument.defaultView?.CustomEvent;
  if (viewport && Event) viewport.dispatchEvent(new Event(STUDIO_CANVAS_HISTORY_EVENT, { detail: direction }));
}
