/** 그림자를 지닌 도형. Konva의 도형이 그대로 맞는다. */
export interface StudioShadowShape {
  hasShadow(): boolean;
  shadowBlur(): number;
  shadowOffsetX(): number;
  shadowOffsetY(): number;
  getAbsoluteScale(top?: unknown): { readonly x: number; readonly y: number };
}

/**
 * 그림자가 도형의 칸 밖으로 나가는 거리. `top`에서 본 길이다.
 *
 * 그림자는 요소를 돌려도 원고의 같은 쪽에 지는데, Konva가 재는 네모는 그림자까지 요소와 함께 돌린다. 그 네모만큼만 떠 두면 그림자가 잘리므로, 그림자를
 * 뺀 네모를 이만큼 사방으로 넓혀 뜬다. 번짐은 흐림 값의 두 배까지 보인다.
 */
export function studioShadowReach(shapes: readonly StudioShadowShape[], top: unknown): number {
  return Math.max(0, ...shapes.filter((shape) => shape.hasShadow()).map((shape) => {
    const { x, y } = shape.getAbsoluteScale(top);
    return Math.max(Math.abs(shape.shadowOffsetX() * x), Math.abs(shape.shadowOffsetY() * y)) + 2 * shape.shadowBlur() * Math.min(Math.abs(x), Math.abs(y));
  }));
}
