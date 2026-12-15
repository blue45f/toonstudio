const VIEWPORT_LAYOUT_CHANGE_EVENT = "toonstudio:bg3d-viewport-layout-change";

/** 커밋된 배치의 DOM 범위 안에서만 뷰포트 좌표를 다시 확인한다. */
export function notifyStudioBg3dViewportLayoutChange(scope: Element | null): void {
  scope?.dispatchEvent(new Event(VIEWPORT_LAYOUT_CHANGE_EVENT, { bubbles: true }));
}

export function subscribeStudioBg3dViewportLayoutChange(
  target: Element,
  onLayoutChange: () => void,
): () => void {
  const ownerDocument = target.ownerDocument;
  const onChange = (event: Event) => {
    const scope = event.target;
    if (scope instanceof Element && scope.contains(target)) onLayoutChange();
  };
  ownerDocument.addEventListener(VIEWPORT_LAYOUT_CHANGE_EVENT, onChange, true);
  return () => ownerDocument.removeEventListener(VIEWPORT_LAYOUT_CHANGE_EVENT, onChange, true);
}
