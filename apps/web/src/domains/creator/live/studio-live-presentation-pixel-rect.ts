export interface PresentationPixelRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export function unionPresentationPixelRects(
  left: PresentationPixelRect | null,
  right: PresentationPixelRect,
): PresentationPixelRect {
  if (!left) return right;
  const minimumX = Math.min(left.x, right.x);
  const minimumY = Math.min(left.y, right.y);
  return {
    x: minimumX,
    y: minimumY,
    width: Math.max(left.x + left.width, right.x + right.width) - minimumX,
    height: Math.max(left.y + left.height, right.y + right.height) - minimumY,
  };
}
