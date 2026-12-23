/**
 * 획의 점이 늘어나는 대로 도장 자리를 이어서 구한다.
 *
 * 혼색·문지르기·닷지/번은 모두 앞에서부터 같은 간격으로 도장을 찍는다. 앞쪽 자리는 뒤에 점이 더 와도 바뀌지 않으므로
 * 긋는 동안 새로 생긴 자리만 계산해도, 획을 다 그은 뒤 한 번에 구한 자리와 같다. 끝점 도장만 획이 끝날 때 더한다.
 */

export interface RetouchDabPoint {
  readonly x: number;
  readonly y: number;
}

export interface RetouchDabPath {
  /** 지금까지 정해진 도장 자리. 한 번 정해진 자리는 바뀌지 않고 뒤에만 더해진다. */
  readonly dabs: readonly RetouchDabPoint[];
  /** 새로 온 점들을 받아, 거기서 생기는 도장 자리를 더한다. */
  extend: (added: readonly RetouchDabPoint[]) => void;
  /** 획을 끝낸다. 마지막 점에 도장이 없으면 하나 더한다. */
  end: () => void;
}

/** limit 개에 닿으면 끝점까지 포함해 더 찍지 않는다(병적으로 길거나 루프도는 입력 방어). */
export function createRetouchDabPath(step: number, limit: number): RetouchDabPath {
  const safeStep = Number.isFinite(step) && step > 0 ? step : 1;
  const dabs: RetouchDabPoint[] = [];
  let from: RetouchDabPoint | null = null;
  let carried = 0;
  let last: RetouchDabPoint | null = null;
  let ended = false;

  return {
    dabs,
    extend(added) {
      for (const point of added) {
        if (ended) return;
        last = point;
        if (!from) {
          from = point;
          dabs.push(point);
          continue;
        }
        const length = Math.hypot(point.x - from.x, point.y - from.y);
        if (length === 0) continue; // 멈춘 구간은 건너뛴다(겹친 도장·0 나눗셈 방지).
        let traveled = safeStep - carried;
        while (traveled <= length && dabs.length < limit) {
          const t = traveled / length;
          dabs.push({ x: from.x + (point.x - from.x) * t, y: from.y + (point.y - from.y) * t });
          traveled += safeStep;
        }
        if (dabs.length >= limit) {
          ended = true;
          return;
        }
        carried = length - (traveled - safeStep);
        from = point;
      }
    },
    end() {
      if (ended) return;
      ended = true;
      const tail = dabs[dabs.length - 1];
      if (tail && last && (tail.x !== last.x || tail.y !== last.y)) dabs.push(last);
    },
  };
}
