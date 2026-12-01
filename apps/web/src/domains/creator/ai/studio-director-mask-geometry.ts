/**
 * AI 코믹 디렉터 마스크 편집기의 포인터 좌표 변환.
 *
 * 후보 그림은 object-contain으로 상자 안에 비율을 지켜 들어가고(남는 곳은 띠), 마스크 캔버스도 같은 방식으로
 * 그림과 같은 자리에 그려진다. 포인터 위치를 상자 전체가 아니라 그 안쪽 그림 사각형 기준으로 캔버스 픽셀에
 * 옮겨야, 칠한 자리와 마스크 픽셀이 어긋나지 않는다(정사각형 1024² 후보를 16:9 상자에 넣는 경우 등).
 */

/** 화면에서 캔버스 요소가 차지하는 상자(getBoundingClientRect와 같은 모양). */
export interface StudioDirectorMaskBox {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/** 포인터 화면 좌표를 마스크 캔버스 픽셀 좌표로 옮긴다. 띠 위의 포인터는 가장 가까운 그림 가장자리로 붙인다. */
export function mapStudioDirectorMaskPointer(
  box: StudioDirectorMaskBox,
  canvasWidth: number,
  canvasHeight: number,
  clientX: number,
  clientY: number,
): { readonly x: number; readonly y: number } {
  if (canvasWidth < 1 || canvasHeight < 1 || box.width <= 0 || box.height <= 0) return { x: 0, y: 0 };
  const scale = Math.min(box.width / canvasWidth, box.height / canvasHeight);
  const offsetX = (box.width - canvasWidth * scale) / 2;
  const offsetY = (box.height - canvasHeight * scale) / 2;
  return {
    x: Math.min(canvasWidth, Math.max(0, (clientX - box.left - offsetX) / scale)),
    y: Math.min(canvasHeight, Math.max(0, (clientY - box.top - offsetY) / scale)),
  };
}
