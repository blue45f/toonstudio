/**
 * @file chunked-sqlite-quad-rows.ts
 * @description 그림을 붙인 사각형을 화소의 줄마다 자른다(31·36차 개정, 설계 문서 3.19·3.25절). 리본의 토막(`chunked-sqlite-ribbon-paint.ts`)과 돌려 찍는
 *              끝 모양 그림(`chunked-sqlite-stamp-image.ts`)이 같이 쓴다.
 *
 * 사실의 출처: CLIP STUDIO PAINT 5.1.5(macOS)가 사각형을 칠하는 코드의 정적 분석(R1). 디컴파일한 코드는 옮기지 않았고 식만 자체 표현으로 적었다.
 */

/** 네 모서리와, 그 모서리에 놓이는 그림의 자리. 변 i는 모서리 i에서 다음 모서리로 간다. */
export interface ClipQuad {
  readonly x: readonly number[];
  readonly y: readonly number[];
  readonly u: readonly number[];
  readonly v: readonly number[];
}

/** 변이 가로줄과 만난 자리와, 거기에 놓이는 그림의 자리. */
export interface ClipQuadCrossing {
  readonly edge: number;
  readonly x: number;
  readonly u: number;
  readonly v: number;
}

export type ClipQuadSpan = readonly [left: ClipQuadCrossing, right: ClipQuadCrossing];

/** 사각형 하나를 줄마다 자른다. 돌려준 구간은 다음에 부를 때 다시 쓰므로 그 전에 다 써야 한다. */
export interface ClipQuadScan {
  /** 가로줄 `row`가 사각형 안을 지나는 구간. 꼬인 사각형이면 둘일 수 있다(R1). */
  readonly spansAt: (row: number) => readonly ClipQuadSpan[];
  /** 방금 `spansAt`이 준 구간을 그보다 아래인 가로줄 `row`에서 다시 잰다. 거기까지 닿지 않는 변은 다른 변으로 잇는다(R1). */
  readonly spanBelow: (span: ClipQuadSpan, row: number) => ClipQuadSpan;
}

/** 가로로 누운 변과 겹친 자리를 가리는 여유(R1). */
const TOLERANCE = 1e-8;

/** 변 하나. 위쪽 끝의 값과, 한 줄 내려갈 때 바뀌는 양이다. */
interface QuadEdge {
  readonly edge: number;
  readonly isLevel: boolean;
  readonly top: number;
  readonly bottom: number;
  readonly x: number;
  readonly u: number;
  readonly v: number;
  readonly dx: number;
  readonly du: number;
  readonly dv: number;
}

type Crossing = { -readonly [Key in keyof ClipQuadCrossing]: ClipQuadCrossing[Key] };

function quadEdge({ x, y, u, v }: ClipQuad, edge: number): QuadEdge {
  const next = (edge + 1) % 4;
  const [top, bottom] = y[next]! <= y[edge]! ? [next, edge] : [edge, next];
  const rate = 1 / (y[bottom]! - y[top]!);
  return {
    edge,
    isLevel: !(y[bottom]! - y[top]! > TOLERANCE),
    top: y[top]!,
    bottom: y[bottom]!,
    x: x[top]!,
    u: u[top]!,
    v: v[top]!,
    dx: rate * (x[bottom]! - x[top]!),
    du: rate * (u[bottom]! - u[top]!),
    dv: rate * (v[bottom]! - v[top]!),
  };
}

const newCrossing = (): Crossing => ({ edge: 0, x: 0, u: 0, v: 0 });
const newCrossings = (): readonly [Crossing, Crossing, Crossing, Crossing] => [newCrossing(), newCrossing(), newCrossing(), newCrossing()];
const isSame = (one: ClipQuadCrossing, other: ClipQuadCrossing): boolean => Math.abs(one.x - other.x) <= TOLERANCE;
const meets = ({ isLevel, top, bottom }: QuadEdge, row: number): boolean => !isLevel && row >= top && row <= bottom;

/** 변을 잇는 직선이 가로줄 `row`와 만나는 자리를 `at`에 적는다. 변이 거기까지 닿지 않으면 곧게 늘인 자리다. */
function cross(at: Crossing, { edge, top, x, u, v, dx, du, dv }: QuadEdge, row: number): void {
  const down = row - top;
  at.edge = edge;
  at.x = dx * down + x;
  at.u = du * down + u;
  at.v = dv * down + v;
}

export function scanClipQuad(quad: ClipQuad): ClipQuadScan {
  const edges = [quadEdge(quad, 0), quadEdge(quad, 1), quadEdge(quad, 2), quadEdge(quad, 3)] as const;
  const upper = newCrossings();
  const lower = newCrossings();
  /** 만난 자리를 왼쪽부터 늘어놓은 것. */
  const order: [Crossing, Crossing, Crossing, Crossing] = [...upper];
  const pairs: readonly [[ClipQuadCrossing, ClipQuadCrossing], [ClipQuadCrossing, ClipQuadCrossing]] = [[upper[0], upper[1]], [upper[2], upper[3]]];
  const [none, one] = [[], [pairs[0]]] as const;
  let count = 0;
  return {
    spansAt: (row) => {
      count = 0;
      for (const edge of edges) {
        if (!meets(edge, row)) continue;
        cross(upper[count]!, edge, row);
        count += 1;
      }
      if (count < 2) return none;
      if (count < 4) {
        const first = upper[0];
        const second = count === 3 && isSame(first, upper[1]) ? upper[2] : upper[1];
        const isOrdered = second.x > first.x;
        pairs[0][0] = isOrdered ? first : second;
        pairs[0][1] = isOrdered ? second : first;
        return one;
      }
      for (let index = 0; index < 4; index += 1) {
        const next = upper[index]!;
        let at = index;
        for (; at > 0 && order[at - 1]!.x > next.x; at -= 1) order[at] = order[at - 1]!;
        order[at] = next;
      }
      const [a, b, c, d] = order;
      pairs[0][0] = a;
      if (isSame(a, b) && isSame(c, d)) {
        pairs[0][1] = d;
        return one;
      }
      pairs[0][1] = b;
      pairs[1][0] = c;
      pairs[1][1] = d;
      return pairs;
    },
    spanBelow: ([left, right], row) => {
      let nearest: Crossing | null = null;
      let farthest: Crossing | null = null;
      if (count < 4) {
        for (const edge of edges) {
          if (edge.edge === left.edge || edge.edge === right.edge || !meets(edge, row)) continue;
          const at: Crossing = nearest === null ? lower[2] : lower[3];
          cross(at, edge, row);
          if (nearest === null || at.x < nearest.x) nearest = at;
          if (farthest === null || at.x >= farthest.x) farthest = at;
        }
      }
      // 네 변을 다 만난 줄에서는 변을 그대로 늘인다.
      const follow = (side: ClipQuadCrossing, own: Crossing, other: Crossing | null): ClipQuadCrossing => {
        const edge = edges[side.edge]!;
        if (count < 4 && !meets(edge, row)) return other ?? side;
        cross(own, edge, row);
        return own;
      };
      return [follow(left, lower[0], nearest), follow(right, lower[1], farthest)];
    },
  };
}
