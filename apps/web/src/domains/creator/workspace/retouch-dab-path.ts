/**
 * 획의 점이 늘어나는 대로 도장 자리를 이어서 구한다.
 *
 * 혼색·문지르기·닷지/번은 모두 앞에서부터 같은 간격으로 도장을 찍는다. 앞쪽 자리는 뒤에 점이 더 와도 바뀌지 않으므로
 * 긋는 동안 새로 생긴 자리만 계산해도, 획을 다 그은 뒤 한 번에 구한 자리와 같다. 끝점 도장만 획이 끝날 때 더한다.
 */

export interface RetouchDabPoint {
  readonly x: number;
  readonly y: number;
  /** 여기서 붓의 크기에 곱하는 값(0~1). 적지 않으면 1이다. 펜 필압이 정한다(`retouch-pressure`). */
  readonly size?: number;
  /** 여기서 붓의 세기에 곱하는 값(0~1). 적지 않으면 1이다. */
  readonly strength?: number;
}

/** 점에 적는 배율만. 고른 그대로인 것은 적지 않는다. */
export type RetouchDabWeights = Pick<RetouchDabPoint, "size" | "strength">;

export interface RetouchDab {
  readonly x: number;
  readonly y: number;
  readonly size: number;
  readonly strength: number;
}

export interface RetouchDabPath {
  /** 지금까지 정해진 도장. 한 번 정해진 것은 바뀌지 않고 뒤에만 더해진다. */
  readonly dabs: readonly RetouchDab[];
  /** 새로 온 점들을 받아, 거기서 생기는 도장 자리를 더한다. */
  extend: (added: readonly RetouchDabPoint[]) => void;
  /** 획을 끝낸다. 마지막 점에 도장이 없으면 하나 더한다. */
  end: () => void;
}

/** 긋는 동안 한 획이 찍을 수 있는 도장 수. 그 사이에는 새 도장만 계산하므로 아주 긴 획도 받는다. */
export const RETOUCH_MOST_DABS = 100_000;

/** 아주 작아진 도장도 이보다 촘촘히 찍지 않는다(px). */
const FINEST_GAP = 0.5;

function unit(value: number | undefined): number {
  return value === undefined ? 1 : Math.min(1, Math.max(0, value));
}

/** limit 개에 닿으면 끝점까지 포함해 더 찍지 않는다(병적으로 길거나 루프도는 입력 방어). */
export function createRetouchDabPath(step: number, limit: number): RetouchDabPath {
  const safeStep = Number.isFinite(step) && step > 0 ? step : 1;
  const dabs: RetouchDab[] = [];
  let from: RetouchDab | null = null;
  let carried = 0;
  /** 마지막 도장에서 다음 도장까지의 거리. 작아진 도장은 그만큼 촘촘히 찍어야 점선이 되지 않는다. */
  let gap = safeStep;
  let last: RetouchDab | null = null;
  let ended = false;

  const stamp = (dab: RetouchDab): void => {
    dabs.push(dab);
    gap = dab.size === 1 ? safeStep : Math.max(Math.min(safeStep, FINEST_GAP), safeStep * dab.size);
  };

  return {
    dabs,
    extend(added) {
      for (const given of added) {
        if (ended) return;
        const point: RetouchDab = { x: given.x, y: given.y, size: unit(given.size), strength: unit(given.strength) };
        last = point;
        if (!from) {
          from = point;
          stamp(point);
          continue;
        }
        const length = Math.hypot(point.x - from.x, point.y - from.y);
        if (length > 0) { // 멈춘 구간에는 찍지 않는다(겹친 도장·0 나눗셈 방지).
          let traveled = gap - carried;
          while (traveled <= length && dabs.length < limit) {
            const t = traveled / length;
            stamp({
              x: from.x + (point.x - from.x) * t,
              y: from.y + (point.y - from.y) * t,
              size: from.size + (point.size - from.size) * t,
              strength: from.strength + (point.strength - from.strength) * t,
            });
            traveled += gap;
          }
          if (dabs.length >= limit) {
            ended = true;
            return;
          }
          carried = length - (traveled - gap);
        }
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

/** 필압으로 크기나 세기를 바꾼 점이 있는지. */
export function hasRetouchDabWeights(points: readonly RetouchDabPoint[]): boolean {
  return points.some(({ size, strength }) => size !== undefined || strength !== undefined);
}

/** Worker로 보낼 점. 화면이 붙여 둔 다른 값은 빼고 계산에 쓰는 것만 옮긴다. */
export function copyRetouchDabPoint({ x, y, size, strength }: RetouchDabPoint): { x: number; y: number; size?: number; strength?: number } {
  return { x, y, ...(size === undefined ? {} : { size }), ...(strength === undefined ? {} : { strength }) };
}

/** 크기와 세기의 배율이 없거나 0~1 인지. */
export function isRetouchDabWeight(value: unknown): boolean {
  return value === undefined || (typeof value === "number" && value >= 0 && value <= 1);
}
