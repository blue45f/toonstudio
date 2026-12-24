/**
 * 요소를 통째로 옮긴다.
 *
 * 요소에는 놓인 자리 말고도 원고 좌표로 적은 값이 여럿 있다: 획의 점과 대칭 축, 교정한 도형에 보관한 원래 획, 말풍선 꼬리를 고정한 점.
 * 하나라도 빠뜨리면 그 부분만 제자리에 남는다. 컷의 꼭짓점, 그림 가리개, 도형에 흘린 글의 어긋난 거리, 타임라인 키프레임은
 * 요소에서 잰 값이라 옮기지 않는다.
 */

interface TranslatableElement {
  readonly id: string;
  readonly type?: unknown;
}

export interface StudioPagePoint {
  readonly x: number;
  readonly y: number;
}

type Round = (value: number) => number;

const exact: Round = (value) => value;
const isNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isPoint = (value: unknown): value is StudioPagePoint => isRecord(value) && isNumber(value.x) && isNumber(value.y);

/** 말풍선 꼬리를 고정한 점을 뺀 나머지를 옮긴다. */
export function translateStudioElementBody<E extends TranslatableElement>(element: E, dx: number, dy: number, round: Round = exact): E {
  if (dx === 0 && dy === 0) return element;
  const source = element as unknown as Readonly<Record<string, unknown>>;
  const moved: Record<string, unknown> = {};
  if (element.type === "draw" && Array.isArray(source.points)) {
    const points: readonly unknown[] = source.points;
    moved.points = points.map((value, index) => (isNumber(value) ? round(value + (index % 2 === 0 ? dx : dy)) : value));
    const { symmetry, smartShape } = source;
    if (isRecord(symmetry) && isNumber(symmetry.centerX) && isNumber(symmetry.centerY)) {
      moved.symmetry = { ...symmetry, centerX: round(symmetry.centerX + dx), centerY: round(symmetry.centerY + dy) };
    }
    if (isRecord(smartShape) && isRecord(smartShape.original)) {
      moved.smartShape = {
        ...smartShape,
        original: translateStudioElementBody(smartShape.original as unknown as TranslatableElement, dx, dy, round),
      };
    }
  } else {
    if (isNumber(source.x)) moved.x = round(source.x + dx);
    if (isNumber(source.y)) moved.y = round(source.y + dy);
  }
  return { ...element, ...moved };
}

/** 말풍선 꼬리를 고정한 점만 옮긴다. 달라진 점이 없으면 받은 요소를 그대로 준다. */
export function mapStudioTailPoints<E extends TranslatableElement>(element: E, map: (point: StudioPagePoint) => StudioPagePoint): E {
  const { tailAnchorPoint: main, extraTailAnchorPoints: extra } = element as unknown as Readonly<Record<string, unknown>>;
  let changed = false;
  const follow = (value: unknown): unknown => {
    if (!isPoint(value)) return value;
    const next = map(value);
    if (next.x === value.x && next.y === value.y) return value;
    changed = true;
    return { x: next.x, y: next.y };
  };
  const nextMain = follow(main);
  const nextExtra: unknown = Array.isArray(extra) ? extra.map(follow) : undefined;
  if (!changed) return element;
  return {
    ...element,
    ...(nextMain === undefined ? {} : { tailAnchorPoint: nextMain }),
    ...(nextExtra === undefined ? {} : { extraTailAnchorPoints: nextExtra }),
  };
}

export function translateStudioElement<E extends TranslatableElement>(element: E, dx: number, dy: number, round: Round = exact): E {
  if (dx === 0 && dy === 0) return element;
  return mapStudioTailPoints(
    translateStudioElementBody(element, dx, dy, round),
    (point) => ({ x: round(point.x + dx), y: round(point.y + dy) }),
  );
}
