import { stepStudioViewZoom } from "../studio-view-controls";

/** 보기 영역 사각형의 화면 중앙. 키보드 확대·축소가 고정할 점이다. */
export function studioViewportCenterClientPoint(rect: {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}): { readonly clientX: number; readonly clientY: number } {
  const left = Number.isFinite(rect.left) ? rect.left : 0;
  const top = Number.isFinite(rect.top) ? rect.top : 0;
  const width = Number.isFinite(rect.width) ? rect.width : 0;
  const height = Number.isFinite(rect.height) ? rect.height : 0;
  return { clientX: left + width / 2, clientY: top + height / 2 };
}

/**
 * 키보드 확대·축소. 보기 중앙을 고정하는 콜백이 있으면 그쪽으로 보내고,
 * 없으면 배율만 바꾼다.
 */
export function applyStudioKeyboardZoom(
  direction: 1 | -1,
  setZoom: (action: (current: number) => number) => void,
  zoomFromKeyboard?: (direction: 1 | -1) => void,
): void {
  if (zoomFromKeyboard) {
    zoomFromKeyboard(direction);
    return;
  }
  setZoom((current) => stepStudioViewZoom(current, direction));
}
