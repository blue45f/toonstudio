/**
 * `.clip` 벡터 목록의 객체를 무엇으로 칠하고 어디를 감추는지 정하는 규칙(31차 개정, 설계 문서 3.9절).
 *
 * 사실의 출처: CLIP STUDIO PAINT 5.1.5(macOS)가 채움 객체와 말풍선을 그리는 코드를 정적 분석해(R1) 알아냈다. 디컴파일한 코드는 옮기지 않았고 규칙만
 * 자체 표현으로 적었다. CELSYS 공식 샘플(R0)에서 렌더가 저장된 말풍선 레이어 네 장으로 안쪽, 꼬리의 색과 선 크기, 겹친 테두리 감추기를 맞춰 보았다
 * (설계 문서 7.1절).
 *
 * 그리는 차례: 목록마다 안쪽을 모두 칠한 다음 선을 그린다. `vectorType`이 1이면 말풍선 목록만(안쪽들 다음 테두리들), 아니면 채움 목록 다음 획
 * 목록이다. 안쪽은 객체마다 다각형 하나(`clipVectorFillPolygon`, 짝홀 규칙)이고 서로 합치지 않는다. 꼬리가 주 말풍선과 이어져 보이는 것은 색이 같고,
 * 서로의 안쪽에 든 테두리를 찍지 않기 때문이다.
 */

import { clipVectorPolyline, isInsideClipVectorShape, type ClipVectorPolyline, type ClipVectorShape } from "./chunked-sqlite-vector-path";
import { CLIP_VECTOR_BALLOON_FLAG, CLIP_VECTOR_OBJECT_FLAG, type ClipVectorObject } from "./chunked-sqlite-vector-types";

import type { ClipFillStyle } from "./chunked-sqlite-fill-style";

type ClipColor = ClipVectorObject["mainColor"];

const hasBalloonFlag = (object: ClipVectorObject, flag: number): boolean => ((object.balloonFlags ?? 0) & flag) !== 0;

/**
 * 말풍선 목록의 객체마다 따르는 주 말풍선(R1): 꼬리(0x1)가 아니면 자신이고, 꼬리면 그 앞에서 가장 가까운 꼬리 아닌 말풍선이다. 앞에 없으면 자신이다.
 */
export function clipMainBalloons(objects: readonly ClipVectorObject[]): readonly ClipVectorObject[] {
  let main: ClipVectorObject | null = null;
  return objects.map((object) => {
    if (object.balloonFlags === null) main = null;
    else if (!hasBalloonFlag(object, CLIP_VECTOR_BALLOON_FLAG.tail)) main = object;
    return main ?? object;
  });
}

/** 객체 안쪽을 칠하는 값. */
export interface ClipVectorFillPaint {
  readonly color: ClipColor;
  /** 불투명도(보통 1). CSP는 1/32768 단위로 반올림해 쓰고, 0이 되면 칠하지 않는다. */
  readonly opacity: number;
  /** 채움 설정(`FillStyle.MainId`). 가져오기 결과의 `fillStyles`에 없으면(말풍선은 0일 때도) CSP는 안쪽을 칠하지 않는다. */
  readonly fillStyleId: number;
}

/**
 * 객체 안쪽을 무엇으로 칠하는지(R1). `main`은 `clipMainBalloons`가 정한 주 말풍선이다. 획이거나, 주 말풍선이 `noFill`이면 null이다.
 * - 채움 객체: 주 색, 자기 불투명도, 자기 채움 설정.
 * - 말풍선: 주 말풍선의 보조 색. 불투명도와 채움 설정도 주 말풍선의 것인데, 자기 플래그에 `ownFill`이 있으면 불투명도 1과 자기 채움 설정이다.
 */
export function clipVectorFillPaint(object: ClipVectorObject, main: ClipVectorObject): ClipVectorFillPaint | null {
  if (object.kind === "fill") return { color: object.mainColor, opacity: object.opacity, fillStyleId: object.fillStyleId ?? 0 };
  if (object.kind !== "balloon" || hasBalloonFlag(main, CLIP_VECTOR_BALLOON_FLAG.noFill)) return null;
  const own = hasBalloonFlag(object, CLIP_VECTOR_BALLOON_FLAG.ownFill);
  return { color: main.subColor, opacity: own ? 1 : main.opacity, fillStyleId: (own ? object : main).fillStyleId ?? 0 };
}

/**
 * 채움 설정의 합성 번호(`FillStyle.CompositeMode`) 가운데 이 규칙이 쓰는 것. 도구 전용 번호는 27~29·31~35이고 나머지는 레이어 합성 번호와 같다
 * (설계 문서 3.3절). `replaceAlpha`는 겹친 곳을 섞지 않고 바꾼다. 불투명한 안쪽에서는 `normal`과 같다.
 */
export const CLIP_FILL_COMPOSITE = Object.freeze({
  normal: 0,
  erase: 27,
  replaceAlpha: 31,
} as const);

/** 안쪽을 칠하는 합성 번호(R1): 객체 플래그에 말풍선 비트(0x8)가 있으면 0을 31(알파 바꾸기)로 바꾸고, 아니면 채움 설정의 번호 그대로다. */
export function clipVectorFillComposite(object: Pick<ClipVectorObject, "flags">, style: Pick<ClipFillStyle, "compositeMode">): number {
  const balloon = (object.flags & CLIP_VECTOR_OBJECT_FLAG.balloon) !== 0;
  return balloon && style.compositeMode === CLIP_FILL_COMPOSITE.normal ? CLIP_FILL_COMPOSITE.replaceAlpha : style.compositeMode;
}

/** 말풍선 테두리를 찍는 값(R1: 모두 주 말풍선의 값이다). 불투명도는 늘 1이다. */
export interface ClipBalloonOutline {
  readonly color: ClipColor;
  /** 브러시 크기(획의 `brushSize`와 같은 반지름 px). */
  readonly size: number;
  /** 테두리 브러시 설정(`BrushStyle.MainId`). 가져오기 결과의 `brushStyles`에 없으면 CSP는 테두리를 그리지 않는다. */
  readonly brushStyleId: number;
}

/** CSP가 테두리를 그리지 않는 크기(R1). */
const OUTLINE_MIN_SIZE = 1e-8;

/** 주 말풍선이 `main`인 말풍선의 테두리를 무엇으로 찍는지(R1). `outline`이 없거나 브러시 설정이 0이거나 크기가 1e-8보다 작으면 null이다. */
export function clipBalloonOutline(main: ClipVectorObject): ClipBalloonOutline | null {
  const { brushStyleId, lineSize } = main;
  if (!hasBalloonFlag(main, CLIP_VECTOR_BALLOON_FLAG.outline) || !brushStyleId || lineSize === null || lineSize < OUTLINE_MIN_SIZE) return null;
  return { color: main.mainColor, size: lineSize, brushStyleId };
}

/** 테두리의 찍기를 감추는 규칙: 모양 가운데 하나라도 안에 들었는지가 `visibleInside`와 같으면 찍는다. */
interface OutlineRule {
  readonly shapes: readonly ClipVectorShape[];
  readonly visibleInside: boolean;
}

/**
 * `index`번째 말풍선의 테두리를 감추는 규칙(R1). 상대 객체의 안쪽 판정은 `isInsideClipVectorShape`라 닫힌 모양만 감춘다.
 * - 자기 플래그에 `merge`가 있으면 같은 목록의 다른 객체 모두를 본다. 하나라도 안에 들면 감추고, `ownFill`도 있으면 거꾸로 안에 든 것만 찍는다.
 * - 없으면 뒤에 이어진 말풍선 가운데 `frame`인 것만 보고, 안에 들면 감춘다.
 */
function outlineRule(objects: readonly ClipVectorObject[], shapes: readonly (ClipVectorShape | null)[], index: number): OutlineRule {
  const own = objects[index]!;
  const chosen: ClipVectorShape[] = [];
  const merge = hasBalloonFlag(own, CLIP_VECTOR_BALLOON_FLAG.merge);
  for (let at = merge ? 0 : index + 1; at < objects.length; at += 1) {
    if (!merge && objects[at]!.balloonFlags === null) break;
    const shape = shapes[at];
    if (at !== index && shape != null && (merge || hasBalloonFlag(objects[at]!, CLIP_VECTOR_BALLOON_FLAG.frame))) chosen.push(shape);
  }
  return { shapes: chosen, visibleInside: merge && hasBalloonFlag(own, CLIP_VECTOR_BALLOON_FLAG.ownFill) };
}

const isVisibleBy = (rule: OutlineRule, x: number, y: number): boolean =>
  rule.shapes.some((shape) => isInsideClipVectorShape(shape, x, y)) === rule.visibleInside;

/**
 * 말풍선 테두리의 찍기 하나(가운데 (`x`, `y`))가 보이는지(R1). `shapes`는 목록의 객체 차례로 만든 `clipVectorShape`다. 획의 찍기에는 쓰지 않는다
 * (CSP는 말풍선의 테두리만 이렇게 감춘다).
 */
export function isClipBalloonStampVisible(objects: readonly ClipVectorObject[], shapes: readonly (ClipVectorShape | null)[], index: number, x: number, y: number): boolean {
  return isVisibleBy(outlineRule(objects, shapes, index), x, y);
}

/** 꺾은선의 한 변(`at - 1`에서 `at`까지) 안의 자리 `u`(0~1)를 꼭짓점으로 만든다. */
function vertexAt(line: ClipVectorPolyline, at: number, u: number): readonly [number, number, number, number] {
  if (u === 0 || u === 1) {
    const vertex = at - 1 + u;
    return [line.x[vertex]!, line.y[vertex]!, line.segment[vertex]!, line.t[vertex]!];
  }
  const x = line.x[at - 1]!;
  const y = line.y[at - 1]!;
  const t = line.t[at - 1]!;
  const segment = line.segment[at - 1]!;
  const end = line.segment[at] === segment ? line.t[at]! : 1;
  return [x + (line.x[at]! - x) * u, y + (line.y[at]! - y) * u, segment, t + (end - t) * u];
}

/** 변이 모양들의 둘레와 만나는 자리(0과 1 사이, 작은 것부터). */
function crossings(line: ClipVectorPolyline, at: number, shapes: readonly ClipVectorShape[]): number[] {
  const x = line.x[at - 1]!;
  const y = line.y[at - 1]!;
  const dx = line.x[at]! - x;
  const dy = line.y[at]! - y;
  const found: number[] = [];
  for (const { outline } of shapes) {
    for (let other = 1; other < outline.x.length; other += 1) {
      const fromX = outline.x[other - 1]! - x;
      const fromY = outline.y[other - 1]! - y;
      const alongX = outline.x[other]! - outline.x[other - 1]!;
      const alongY = outline.y[other]! - outline.y[other - 1]!;
      const area = dx * alongY - dy * alongX;
      // 나란한 변은 0이라 아래 두 몫이 유한하지 않고, 견주기가 모두 거짓이 된다.
      const u = (fromX * alongY - fromY * alongX) / area;
      const v = (fromX * dy - fromY * dx) / area;
      if (u > 0 && u < 1 && v >= 0 && v <= 1) found.push(u);
    }
  }
  return found.sort((a, b) => a - b);
}

/** 꺾은선에서 보이는 부분들. 꼭짓점은 `vertexAt`의 묶음이다. */
function visibleRuns(line: ClipVectorPolyline, rule: OutlineRule): (readonly [number, number, number, number])[][] {
  const runs: (readonly [number, number, number, number])[][] = [];
  let run: (readonly [number, number, number, number])[] | null = null;
  for (let at = 1; at < line.x.length; at += 1) {
    let from = 0;
    for (const to of [...crossings(line, at, rule.shapes), 1]) {
      if (to === from) continue;
      const [x, y] = vertexAt(line, at, (from + to) / 2);
      if (isVisibleBy(rule, x, y)) {
        if (run === null) {
          run = [vertexAt(line, at, from)];
          runs.push(run);
        }
        run.push(vertexAt(line, at, to));
      } else {
        run = null;
      }
      from = to;
    }
  }
  return runs;
}

const polylineOf = (vertices: readonly (readonly [number, number, number, number])[]): ClipVectorPolyline => ({
  x: Float64Array.from(vertices, ([x]) => x),
  y: Float64Array.from(vertices, ([, y]) => y),
  segment: Uint32Array.from(vertices, ([, , segment]) => segment),
  t: Float64Array.from(vertices, ([, , , t]) => t),
});

/** 꺾은선이 담기는 사각형 [왼쪽, 위, 오른쪽, 아래]. */
function extentOf(line: ClipVectorPolyline): readonly [number, number, number, number] {
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let at = 0; at < line.x.length; at += 1) {
    left = Math.min(left, line.x[at]!);
    right = Math.max(right, line.x[at]!);
    top = Math.min(top, line.y[at]!);
    bottom = Math.max(bottom, line.y[at]!);
  }
  return [left, top, right, bottom];
}

/** 닫힌 둘레의 시작점에서 끊긴 두 부분이 모두 보이면 한 줄로 잇는다. 이은 자리의 꼭짓점은 첫 구간의 시작으로 적는다. */
function joinAtStart(runs: (readonly [number, number, number, number])[][], line: ClipVectorPolyline): void {
  const first = runs[0];
  const last = runs.at(-1);
  if (first === undefined || last === undefined || first === last) return;
  const [, , startSegment, startT] = first[0]!;
  const [, , endSegment, endT] = last.at(-1)!;
  if (startSegment !== 0 || startT !== 0 || endSegment !== line.segment.at(-1) || endT !== 1) return;
  runs[0] = [...last.slice(0, -1), ...first];
  runs.pop();
}

export interface ClipBalloonOutlineOptions {
  /** 둘레를 꺾은선으로 나눌 때 벗어나도 되는 거리(px, `clipVectorPolyline`). */
  readonly tolerance: number;
  /** 목록의 둘레들을 나눈 꼭짓점 수의 한도. 기본값은 1,000,000이다. */
  readonly maxVertices?: number;
  /** 둘레끼리 견줄 변의 짝 수 한도. 기본값은 20,000,000이다. */
  readonly maxComparisons?: number;
}

const DEFAULT_MAX_VERTICES = 1_000_000;
const DEFAULT_MAX_COMPARISONS = 20_000_000;

/**
 * 말풍선 목록에서 객체마다 보이는 테두리를 꺾은선으로 구한다(감추는 규칙은 R1, 나누는 방법은 이 저장소의 것이다). 테두리가 없는 객체와 모두 감춰진
 * 객체는 빈 배열이다. 목록이 커서 한도 안에 구하지 못하면 null이다.
 *
 * CSP는 찍기의 가운데 자리로 감출지를 정하므로, 보이는 꺾은선을 둥근 끝으로 그으면 찍기들이 덮는 자리와 같다. 닫힌 둘레가 시작점에서 이어지면 한
 * 줄로 잇는다. 모두 보이는 닫힌 둘레는 첫 꼭짓점과 끝 꼭짓점의 자리가 같다.
 */
export function clipBalloonOutlinePieces(objects: readonly ClipVectorObject[], options: ClipBalloonOutlineOptions): readonly (readonly ClipVectorPolyline[])[] | null {
  let vertices = options.maxVertices ?? DEFAULT_MAX_VERTICES;
  let comparisons = options.maxComparisons ?? DEFAULT_MAX_COMPARISONS;
  const lines: ClipVectorPolyline[] = [];
  for (const object of objects) {
    const line = clipVectorPolyline(object, options.tolerance, vertices);
    if (line === null) return null;
    vertices -= line.x.length;
    lines.push(line);
  }
  const shapes = objects.map((object, index) => (object.closed ? { bounds: object.bounds, outline: lines[index]! } : null));
  const mains = clipMainBalloons(objects);
  const pieces: (readonly ClipVectorPolyline[])[] = [];
  for (const [index, object] of objects.entries()) {
    if (object.kind !== "balloon" || clipBalloonOutline(mains[index]!) === null) {
      pieces.push([]);
      continue;
    }
    comparisons -= objects.length;
    if (comparisons < 0) return null;
    const line = lines[index]!;
    const rule = outlineRule(objects, shapes, index);
    const [left, top, right, bottom] = extentOf(line);
    // 외접 사각형이 테두리와 만나지 않는 모양은 테두리의 자리를 하나도 담지 못한다.
    const near = rule.shapes.filter(({ bounds }) => right >= bounds.left && left < bounds.right && bottom >= bounds.top && top < bounds.bottom);
    for (const { outline } of near) comparisons -= line.x.length * outline.x.length;
    if (comparisons < 0) return null;
    const runs = visibleRuns(line, { ...rule, shapes: near });
    if (object.closed) joinAtStart(runs, line);
    pieces.push(runs.map(polylineOf));
  }
  return pieces;
}
