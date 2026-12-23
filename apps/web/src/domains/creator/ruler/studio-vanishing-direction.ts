/**
 * 방향을 뜻하는 아주 먼 소실점. 원근자에는 "가로로만", "세로로만" 같은 방향이 없어서, 그쪽으로 아주 먼 소실점을 놓아 나란한 선에 붙게 한다.
 * 먼 소실점을 가르는 기준은 `isDistantVanishingPoint`에 있다.
 */

export interface StudioVanishingCanvas {
  readonly width: number;
  readonly height: number;
}

/**
 * 캔버스 가운데에서 소실점까지의 거리(문서 px). 자의 좌표 한도(1천만) 안이고, 길이 3만 px인 페이지의 끝에서도 선이 0.1도 넘게 기울지 않는다.
 */
const DIRECTION_DISTANCE = 9_000_000;

const roundHundredth = (value: number): number => Math.round(value * 100) / 100;

/** `angleDeg`로 나란한 선들이 모이는 소실점. 각도는 오른쪽이 0이고 시계 방향으로 커진다. */
export function vanishingPointToward(angleDeg: number, { width, height }: StudioVanishingCanvas): { readonly x: number; readonly y: number } {
  const radians = (angleDeg * Math.PI) / 180;
  return {
    x: roundHundredth(width / 2 + Math.cos(radians) * DIRECTION_DISTANCE),
    y: roundHundredth(height / 2 + Math.sin(radians) * DIRECTION_DISTANCE),
  };
}

/** 먼 소실점 쪽으로 나란한 선의 각도. 앞뒤를 가리지 않아 0도 이상 180도 미만이고, 100분의 1도까지 적는다. */
export function vanishingPointAngle({ x, y }: { readonly x: number; readonly y: number }, { width, height }: StudioVanishingCanvas): number {
  const degrees = (Math.atan2(y - height / 2, x - width / 2) * 180) / Math.PI;
  // 반올림한 뒤에 한 번 더 접어야 180이 남지 않는다.
  return roundHundredth((degrees + 360) % 180) % 180;
}
