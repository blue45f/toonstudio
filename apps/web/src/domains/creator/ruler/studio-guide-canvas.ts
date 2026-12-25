/**
 * 안내선이 페이지 전체를 덮으면서도 싸게 그려지게 하는 계산. 자마다 안내선을 만드는 모듈이 함께 쓴다.
 *
 * 획은 페이지 어디에서나 자에 붙으므로 안내선도 페이지 끝까지 있어야 한다. 페이지 밖은 긋지 않는다. 점선은 길이만큼 조각이 생겨서, 100만 px까지
 * 그으면 열여섯 개를 한 번 그리는 데 0.3초가 든다.
 */

/** 안내선을 그을 페이지의 크기(문서 px). */
export interface StudioGuideCanvas {
  readonly width: number;
  readonly height: number;
}

/** 크기가 0보다 큰 유한한 페이지인지. */
export function isDrawableCanvas({ width, height }: StudioGuideCanvas): boolean {
  return Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0;
}

/** 자 하나의 안내선을 모두 이은 길이가 이쯤에서 멈추게 한다(px). */
const MAX_TOTAL_LENGTH = 300_000;
/** 간격이 정해진 안내선의 최대 수. 가장 긴 페이지(3만 px)에서 200px쯤마다 하나다. */
const MAX_SPACED_LINES = 160;
/** 방향이 이보다 작으면 나란히 가는 것이다. 90도의 코사인도 딱 0은 아니다. */
const LEAST_DIRECTION = 1e-12;

/** `from`에서 `direction`으로 갈 때 `low`와 `high` 사이에 있는 거리의 범위. 나란히 가면 늘 사이에 있거나 늘 밖에 있다. */
function crossing(from: number, direction: number, low: number, high: number): readonly [enter: number, leave: number] {
  if (Math.abs(direction) < LEAST_DIRECTION) return from >= low && from <= high ? [-Infinity, Infinity] : [Infinity, -Infinity];
  const first = (low - from) / direction;
  const second = (high - from) / direction;
  return [Math.min(first, second), Math.max(first, second)];
}

/** 점에서 한 방향으로 갈 때 페이지에 드는 거리와 나는 거리. 뒤쪽은 음수다. 페이지를 지나지 않으면 드는 거리가 더 크다. */
export function canvasCrossing(x: number, y: number, directionX: number, directionY: number, { width, height }: StudioGuideCanvas): readonly [enter: number, leave: number] {
  const [enterX, leaveX] = crossing(x, directionX, 0, width);
  const [enterY, leaveY] = crossing(y, directionY, 0, height);
  return [Math.max(enterX, enterY), Math.min(leaveX, leaveY)];
}

export function isInsideCanvas(x: number, y: number, { width, height }: StudioGuideCanvas): boolean {
  return x >= 0 && x <= width && y >= 0 && y <= height;
}

/** 페이지를 덮는 선의 간격이 이보다 좁으면 그리는 데 오래 걸린다. */
export function leastGuideGap({ width, height }: StudioGuideCanvas): number {
  return (width * height) / MAX_TOTAL_LENGTH;
}

/**
 * `low`와 `high` 사이에 있는 `spacing`의 배수들. 0에 가까운 것부터다. 수가 한도를 넘거나 `leastGap`보다 촘촘해지면 몇 개씩 건너뛴다.
 */
export function spacedGuides(low: number, high: number, spacing: number, leastGap: number): number[] {
  const gap = spacing * Math.max(1, Math.ceil(Math.max(leastGap, (high - low) / MAX_SPACED_LINES) / spacing));
  const first = Math.ceil(low / gap);
  const count = Math.floor(high / gap) - first + 1;
  return Array.from({ length: Math.max(0, count) }, (_value, index) => (first + index) * gap).sort((a, b) => Math.abs(a) - Math.abs(b) || a - b);
}
