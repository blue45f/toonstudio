/**
 * 투시 맞춤 선의 상태 모양과 기본 자리.
 *
 * 좌표는 배경이 놓인 사각형(`resolveBackplateDisplayRect`, 배경이 없으면 그 자리인 출력 프레임) 안의 정규화
 * 값(0~1)이다. 배경은 비율을 지킨 채 표면에 담기므로, 표면 기준으로 저장하면 창 크기 · 기기 방향이 바뀔 때 선만
 * 따로 늘어나 그림에서 벗어난다. 배경 사각형 기준이면 같은 그림 자리를 가리키고, 투시 계산은 그때그때 표면 픽셀로
 * 바꿔 받는다. 선은 셰이퍼 화면 상태일 뿐 어디에도 저장하지 않는다.
 */
import type { BackplatePoint, BackplateSurfaceSize } from "./backplate-perspective";
import type { CharacterFrameRect } from "./character-shaper-framing";

export type PerspectiveLineKey = "a0" | "a1" | "b0" | "b1" | "horizon";
export type PerspectiveLines = Readonly<Record<PerspectiveLineKey, { readonly a: BackplatePoint; readonly b: BackplatePoint }>>;
export type PerspectiveMode = "two-point" | "one-point";
/** 선이 기대는 배경 사각형(캔버스 표면 정규화 좌표). */
export type PerspectiveAnchor = CharacterFrameRect;

export const DEFAULT_PERSPECTIVE_LINES: PerspectiveLines = {
  a0: { a: { x: 0.7, y: 0.3 }, b: { x: 0.42, y: 0.4 } },
  a1: { a: { x: 0.7, y: 0.8 }, b: { x: 0.42, y: 0.66 } },
  b0: { a: { x: 0.3, y: 0.3 }, b: { x: 0.58, y: 0.4 } },
  b1: { a: { x: 0.3, y: 0.8 }, b: { x: 0.58, y: 0.66 } },
  horizon: { a: { x: 0.12, y: 0.5 }, b: { x: 0.88, y: 0.5 } },
};

/** 배경 사각형 안 점 → 표면 정규화 점. */
export function perspectivePointToSurface(point: BackplatePoint, anchor: PerspectiveAnchor): BackplatePoint {
  return { x: anchor.x + point.x * anchor.width, y: anchor.y + point.y * anchor.height };
}

/** 표면 정규화 점 → 배경 사각형 안 점. */
export function perspectivePointFromSurface(point: BackplatePoint, anchor: PerspectiveAnchor): BackplatePoint {
  return { x: (point.x - anchor.x) / anchor.width, y: (point.y - anchor.y) / anchor.height };
}

/** 배경 사각형 안 점 → 표면 CSS 픽셀(왼쪽 위 원점). 투시 계산과 그리기가 쓰는 좌표다. */
export function perspectivePointInPixels(point: BackplatePoint, anchor: PerspectiveAnchor, size: BackplateSurfaceSize): BackplatePoint {
  const surface = perspectivePointToSurface(point, anchor);
  return { x: surface.x * size.width, y: surface.y * size.height };
}

export function perspectiveLinesInPixels(lines: PerspectiveLines, size: BackplateSurfaceSize, anchor: PerspectiveAnchor) {
  const px = (point: BackplatePoint) => perspectivePointInPixels(point, anchor, size);
  const segment = (key: PerspectiveLineKey) => ({ a: px(lines[key].a), b: px(lines[key].b) });
  return { a0: segment("a0"), a1: segment("a1"), b0: segment("b0"), b1: segment("b1"), horizon: segment("horizon") };
}

/** 맞춘 수평선 · 소실점도 선과 같은 배경 사각형 기준으로 둔다(창 크기가 바뀌어도 그림 위 같은 자리). */
export interface PerspectiveSolvedMarks {
  readonly horizon: { readonly a: BackplatePoint; readonly b: BackplatePoint };
  readonly vanishingPoints: readonly BackplatePoint[];
}

export function perspectiveMarksFromPixels(
  solve: { readonly horizon: { readonly a: BackplatePoint; readonly b: BackplatePoint }; readonly vanishingPoints: readonly BackplatePoint[] },
  anchor: PerspectiveAnchor,
  size: BackplateSurfaceSize,
): PerspectiveSolvedMarks {
  const from = (point: BackplatePoint) => perspectivePointFromSurface({ x: point.x / size.width, y: point.y / size.height }, anchor);
  return { horizon: { a: from(solve.horizon.a), b: from(solve.horizon.b) }, vanishingPoints: solve.vanishingPoints.map(from) };
}
