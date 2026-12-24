import type { El, FrameEl } from "../studio-element-model";
import type { StudioPagePoint } from "./element-translate";
import { explicitStudioFrameClipTarget } from "@toonstudio/studio-project-model/frame-clip";
import { skewDegToKonva } from "./skew";

export interface StudioElementBounds {
  x: number;
  y: number;
  w: number;
  h: number;
}

// 요소의 대략적 바운딩 박스(중심·크기 판정용).
export function elBounds(el: El): StudioElementBounds {
  if (el.type === "draw") {
    const x0 = el.points[0] ?? 0;
    const y0 = el.points[1] ?? 0;
    let minX = x0;
    let minY = y0;
    let maxX = x0;
    let maxY = y0;
    for (let i = 2; i < el.points.length; i += 2) {
      const x = el.points[i] ?? maxX;
      const y = el.points[i + 1] ?? maxY;
      if (x < minX) minX = x;
      else if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      else if (y > maxY) maxY = y;
    }
    return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
  }
  if (el.type === "text") {
    return { x: el.x, y: el.y, w: el.width, h: el.fontSize * 1.4 };
  }
  if (el.type === "sticker") {
    return { x: el.x, y: el.y, w: el.fontSize, h: el.fontSize };
  }
  return { x: el.x, y: el.y, w: el.width, h: el.height };
}

type PlacedEl = Exclude<El, { type: "draw" | "adjustment" }>;

function boxAround(points: readonly number[], place: (x: number, y: number) => StudioPagePoint): StudioElementBounds {
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let index = 0; index + 1 < points.length; index += 2) {
    const { x, y } = place(points[index]!, points[index + 1]!);
    [left, top, right, bottom] = [Math.min(left, x), Math.min(top, y), Math.max(right, x), Math.max(bottom, y)];
  }
  return { x: left, y: top, w: right - left, h: bottom - top };
}

/** 요소가 그려지는 끝을 정하는 점. 왼쪽 위가 원점이고 돌리기 전이다. 직접 만든 윤곽의 말풍선은 대사 상자 밖으로 나간 점까지 품는다. */
function drawnPoints(el: PlacedEl): readonly number[] {
  const { w, h } = elBounds(el);
  const box = [0, 0, w, 0, w, h, 0, h];
  const outline = el.type === "bubble" && (el.customShapePoints?.length ?? 0) >= 6 ? el.customShapePoints! : null;
  if (!outline) return box;
  const around = boxAround(outline, (x, y) => ({ x, y }));
  // 윤곽이 품은 대사 상자는 그려지지 않는다. 돌리면 그 모서리가 윤곽 밖으로 나와 보이는 끝보다 넓게 잰다.
  const coversBox = around.x <= 0 && around.y <= 0 && around.x + around.w >= w && around.y + around.h >= h;
  return coversBox ? outline : [...box, ...outline];
}

/** 돌리고 기울이기 전에 그려지는 상자. 요소의 왼쪽 위가 원점이다. */
export function drawnElBox(el: PlacedEl): StudioElementBounds {
  return boxAround(drawnPoints(el), (x, y) => ({ x, y }));
}

/**
 * 원고에서 눈에 보이는 상자. 돌리거나 기울인 요소는 그려진 모서리까지 품는다.
 * 어느 컷에 담겼는지는 지금처럼 `elBounds`로 정한다.
 */
export function visibleElBounds(el: El): StudioElementBounds {
  if (el.type === "draw" || el.type === "adjustment") return elBounds(el);
  return boxAround(drawnPoints(el), (x, y) => elementPointOnPage(el, x, y));
}

/** 놓은 요소 안의 점이 원고에서 놓이는 곳. 요소는 (x, y)를 축으로 돌고 기울어 있다. */
export function elementPointOnPage(element: PlacedEl, localX: number, localY: number): StudioPagePoint {
  const { rotation = 0, skewX = 0, skewY = 0 } = element as { rotation?: number; skewX?: number; skewY?: number };
  const x = localX + skewDegToKonva(skewX) * localY, y = localY + skewDegToKonva(skewY) * localX;
  const radians = (rotation * Math.PI) / 180, cos = Math.cos(radians), sin = Math.sin(radians);
  return { x: element.x + x * cos - y * sin, y: element.y + x * sin + y * cos };
}

/** 축 정렬 경계 상자 — `elBounds`가 돌려주는 모양 그대로. */
export interface StudioElementBoundsRect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/**
 * `containingPanel`의 판정을 BOUNDS만으로 수행하는 순수 코어.
 *
 * 라이브 변형 프리뷰가 이걸 직접 씁니다: 제스처 중 커밋될 클립을 알려면 아직 존재하지 않는
 * 요소(= 변형 후 기하)에 대해 같은 판정을 내려야 하는데, 요소를 합성해 넘기는 것보다 경계
 * 상자를 넘기는 편이 정직합니다. `containingPanel`이 이 함수에 위임하므로 두 판정이 갈라질
 * 수 없습니다 — 프리뷰가 커밋과 다른 규칙을 쓰는 순간 이 기능의 의미가 사라집니다.
 */
export function panelContainingBounds(
  b: StudioElementBoundsRect,
  all: readonly El[]
): FrameEl | null {
  const cx = b.x + b.w / 2;
  const cy = b.y + b.h / 2;
  let best: FrameEl | null = null;
  let bestArea = Infinity;
  for (const f of all) {
    if (f.type !== "frame" || f.hidden) continue;
    if (cx < f.x || cx > f.x + f.width || cy < f.y || cy > f.y + f.height) {
      continue;
    }
    if (b.w > f.width * 1.4 || b.h > f.height * 1.4) continue;
    const area = f.width * f.height;
    if (area < bestArea) {
      bestArea = area;
      best = f;
    }
  }
  return best;
}

// 요소가 "들어가야 할" 패널(중심이 패널 안 + 패널보다 크게 넘치지 않음). 없으면 null.
// 전체 배경처럼 패널보다 훨씬 큰 요소는 제외해 백드롭이 한 칸에 갇히지 않게 한다.
export function containingPanel(el: El, all: readonly El[]): FrameEl | null {
  if (el.type === "frame") return null;
  if (el.frameClipId !== undefined) return explicitStudioFrameClipTarget(el.frameClipId,
    all.filter((value): value is FrameEl => value.type === "frame")) ?? null;
  return panelContainingBounds(elBounds(el), all);
}

/**
 * One resolver per immutable render projection. It preserves containingPanel semantics while
 * avoiding an all-elements scan for every painted element.
 */
export function createStudioPanelResolver(elements: readonly El[]): (element: El) => FrameEl | null {
  const panels = elements.filter((element): element is FrameEl => element.type === "frame" && !element.hidden);
  const cache = new WeakMap<El, FrameEl | null>();
  return (element) => {
    if (element.type === "frame" || panels.length === 0) return null;
    const cached = cache.get(element);
    if (cached !== undefined) return cached;
    const explicit = explicitStudioFrameClipTarget(element.frameClipId, panels);
    const panel = explicit !== undefined ? explicit : panelContainingBounds(elBounds(element), panels);
    cache.set(element, panel);
    return panel;
  };
}
