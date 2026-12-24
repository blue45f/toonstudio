/**
 * 보정 레이어의 마스크를 요소가 놓인 칸에 그린다. 칸 밖은 비워 두어 보정이 걸리지 않는다.
 *
 * 가져온 보정의 마스크는 처음에 페이지 전체를 덮는다. 페이지를 위로 늘리거나 자르면 그림과 함께 칸도 옮겨지므로, 늘 페이지 전체에 맞춰 그리면
 * 마스크가 다른 그림 위에 놓인다. 화면과 PSD 내보내기가 이 함수를 함께 쓴다.
 */
export interface StudioAdjustmentMaskPlace {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly rotation?: number;
  /** 마스크를 담을 그림의 크기를 재는 페이지. */
  readonly page: { readonly width: number; readonly height: number };
}

export function drawStudioAdjustmentMask(
  context: Pick<CanvasRenderingContext2D, "drawImage" | "save" | "restore" | "scale" | "translate" | "rotate">,
  mask: CanvasImageSource, place: StudioAdjustmentMaskPlace, output: { readonly width: number; readonly height: number },
): void {
  const { x, y, width, height, rotation = 0, page } = place, across = output.width / page.width, down = output.height / page.height;
  if (rotation === 0) {
    context.drawImage(mask, x * across, y * down, width * across, height * down);
    return;
  }
  context.save();
  context.scale(across, down);
  context.translate(x, y);
  context.rotate((rotation * Math.PI) / 180);
  context.drawImage(mask, 0, 0, width, height);
  context.restore();
}
