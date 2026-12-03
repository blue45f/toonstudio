/**
 * 투시 맞춤 선의 상태 모양과 기본 자리. 좌표는 캔버스 표면 정규화 값(0~1)이라 창 크기가 바뀌어도
 * 원고 위 같은 자리에 남는다.
 */
import type { BackplatePoint, BackplateSurfaceSize } from "./backplate-perspective";

export type PerspectiveLineKey = "a0" | "a1" | "b0" | "b1" | "horizon";
export type PerspectiveLines = Readonly<Record<PerspectiveLineKey, { readonly a: BackplatePoint; readonly b: BackplatePoint }>>;
export type PerspectiveMode = "two-point" | "one-point";

export const DEFAULT_PERSPECTIVE_LINES: PerspectiveLines = {
  a0: { a: { x: 0.7, y: 0.3 }, b: { x: 0.42, y: 0.4 } },
  a1: { a: { x: 0.7, y: 0.8 }, b: { x: 0.42, y: 0.66 } },
  b0: { a: { x: 0.3, y: 0.3 }, b: { x: 0.58, y: 0.4 } },
  b1: { a: { x: 0.3, y: 0.8 }, b: { x: 0.58, y: 0.66 } },
  horizon: { a: { x: 0.12, y: 0.5 }, b: { x: 0.88, y: 0.5 } },
};

export function perspectiveLinesInPixels(lines: PerspectiveLines, size: BackplateSurfaceSize) {
  const px = (point: BackplatePoint) => ({ x: point.x * size.width, y: point.y * size.height });
  const segment = (key: PerspectiveLineKey) => ({ a: px(lines[key].a), b: px(lines[key].b) });
  return { a0: segment("a0"), a1: segment("a1"), b0: segment("b0"), b1: segment("b1"), horizon: segment("horizon") };
}
