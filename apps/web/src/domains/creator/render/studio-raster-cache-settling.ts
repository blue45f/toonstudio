import type Konva from "konva";

/** 캐시한 묶음을 다시 볼 때(ms). */
const SETTLE_TIMES = [120, 350, 700, 1200] as const;

export interface StudioRasterCacheSettling {
  /** 캐시를 만든 직후에 부른다. */
  readonly remember: (isCached: boolean) => void;
  /** 정해진 때마다 `refresh`를 부른다. 돌려준 함수로 멈춘다. */
  readonly start: (refresh: () => void) => () => void;
}

/** 묶음에 든 그림. 그림이 아닌 것이 섞였으면 언제 달라지는지 알 수 없으므로 null이다. */
function picturesIn(node: Konva.Group): readonly unknown[] | null {
  const shapes = node.find((child: Konva.Node) => child.nodeType === "Shape");
  return shapes.every((shape) => shape.getClassName() === "Image") ? shapes.map((shape) => shape.getAttr("image") as unknown) : null;
}

/**
 * 늦게 도착하는 글꼴과 질감까지 담기도록, 캐시한 묶음을 잠시 뒤에 몇 번 더 캐시한다.
 *
 * 그림은 도착할 때 자기를 담은 캐시에 알린다(`refreshStudioRasterPresentationCaches`). 그래서 그림만 든 묶음은 그림이 그대로면 다시 만들지 않는다.
 * 다시 만들 때마다 레이어를 통째로 그리므로, 큰 그림이 많은 원고에서는 이 일만으로 몇 분을 멈춘다.
 */
export function createStudioRasterCacheSettling(node: Konva.Group): StudioRasterCacheSettling {
  let cached: readonly unknown[] | null = null;
  const isCurrent = () => {
    const now = picturesIn(node);
    return now !== null && cached !== null && now.length === cached.length && now.every((picture, index) => picture === cached?.[index]);
  };
  return {
    remember: (isCached) => { cached = isCached ? picturesIn(node) : null; },
    start: (refresh) => {
      const timers = SETTLE_TIMES.map((ms) => globalThis.setTimeout(() => { if (!isCurrent()) refresh(); }, ms));
      return () => { timers.forEach((timer) => globalThis.clearTimeout(timer)); };
    },
  };
}
