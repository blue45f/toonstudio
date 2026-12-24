import type { StudioPageCanvasSize } from "./studio-page-canvas-size";

interface PlacedCut extends StudioPageCanvasSize {
  readonly x: number;
  readonly y: number;
}

/** 컷 둘을 먼저 읽는 쪽부터 놓는다. 높이가 절반 넘게 겹치면 양옆에 놓인 것이라 왼쪽이 먼저다. */
export function inStudioReadingOrder<T extends PlacedCut>([a, b]: readonly [T, T]): readonly [T, T] {
  const shared = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return (shared > Math.min(a.height, b.height) / 2 ? a.x <= b.x : a.y <= b.y) ? [a, b] : [b, a];
}
