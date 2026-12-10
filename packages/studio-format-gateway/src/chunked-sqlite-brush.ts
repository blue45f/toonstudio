/**
 * `.clip` 브러시 설정(`BrushStyle`)의 효과 칸과 효과 그래프(`BrushEffectorGraphData`)를 풀고, CSP가 효과를 계산하는 식을 옮긴다(28차 개정).
 * 획은 그리지 않는다. 사실의 출처는 설계 문서 3.13절에 있다: 배치·읽는 차례·식은 CLIP STUDIO PAINT 5.1.5(macOS)의 브러시 설정 읽기와 효과
 * 계산 코드를 정적 분석해(R1) 알아냈고, CELSYS 공식 샘플의 효과 BLOB 69,998개와 그래프 64개(R0)로 맞춰 보았다. 디컴파일한 코드는 옮기지
 * 않았고 아래 배치와 식만 자체 표현으로 적었다. 행을 읽는 코드는 `chunked-sqlite-brush-reader.ts`, 수 열의 기본값은
 * `chunked-sqlite-brush-defaults.ts`, 한 번 찍는 값의 식은 `chunked-sqlite-brush-stamp.ts`에 있다(29차 개정).
 *
 * 효과 BLOB(빅엔디언). 빈 BLOB(NULL 포함)은 읽지 않고 기본값(비트 0, 기울기 최대 1)을 둔다. 아니면 차례로:
 * - `u32 비트`
 * - 0x10이면 `f32 필압 최소`, `u32 그래프 번호`. 0x20이면 `f32 기울기 최소`, `u32 그래프 번호`.
 * - 0x40이면 `f32 속도 최소`, 0x80이면 `f32 난수 최소`, 0x100이면 `f32 입·출 최소`.
 * - 바이트가 남았고 0x20이면 `f32 기울기 최대`. 그 뒤 0x40이고 바이트가 남았으면 `u32 속도 그래프 번호`(옛 배치에는 없다).
 * - 그 뒤의 바이트는 읽지 않는다. 그래프 번호는 읽은 그래프 목록에서 찾고, 없으면(속도는 번호가 없어도) 그 효과의 기본 곡선을 쓴다.
 *
 * 그래프 행: `ControlNumber`(점 수, 17 이상이면 16), `ControlDataSize`(점 간격), `ControlPoints`(점 i는 i × 간격 자리의 `f64 x`, `f64 y`).
 */

import { clipBrushInt32 } from "./chunked-sqlite-brush-defaults";

import type { ClipBrushEffector, ClipBrushEffectorColumn, ClipBrushGraph, ClipBrushInput } from "./chunked-sqlite-brush-types";
import type { ClipSqliteValue } from "./chunked-sqlite-document-types";

/**
 * 효과 BLOB 첫 칸의 비트(R1). 효과 계산(`applyClipBrushEffector`)은 0x10~0x100만 본다. 0x1은 그 값을 쓰는 쪽이 보는 켬 표지다(두께는 0x1이
 * 없으면 1이고, 두께·크기·흐름은 비트가 0x1뿐이면 기준값을 그대로 쓴다).
 */
export const CLIP_BRUSH_EFFECTOR_FLAG = Object.freeze({
  enabled: 0x1,
  pressure: 0x10,
  tilt: 0x20,
  velocity: 0x40,
  random: 0x80,
  fade: 0x100,
} as const);

/** 효과 BLOB 열(R1: CSP의 브러시 설정 읽기가 이 열들을 같은 효과 해석 함수로 푼다). */
export const CLIP_BRUSH_EFFECTOR_COLUMNS: readonly ClipBrushEffectorColumn[] = Object.freeze([
  "SizeEffector",
  "OpacityEffector",
  "FlowEffector",
  "IntervalEffector",
  "ThicknessEffector",
  "TextureDensityEffector",
  "MixColorEffector",
  "MixAlphaEffector",
  "BlurEffector",
  "SubColorEffector",
  "SpraySizeEffector",
  "SprayDensityEffector",
  "HueChangeEffector",
  "SaturationChangeEffector",
  "ValueChangeEffector",
]);

/** CSP가 그래프 번호를 찾지 못했을 때 만드는 기본 곡선의 점 (x, y)(R1). */
export const CLIP_BRUSH_DEFAULT_GRAPH_POINTS = Object.freeze({
  pressure: Object.freeze([Object.freeze([0, 0] as const), Object.freeze([1, 1] as const)]),
  tilt: Object.freeze([Object.freeze([0, 1] as const), Object.freeze([0.5, 1] as const), Object.freeze([0.8, 0] as const), Object.freeze([1, 0] as const)]),
  velocity: Object.freeze([Object.freeze([0, 1] as const), Object.freeze([1, 0] as const)]),
});

/** 기본 곡선 셋. 결과마다 새로 만들어 그 결과의 효과들이 함께 쓴다(타입 배열은 얼릴 수 없어 결과 사이에 나누지 않는다). */
export interface ClipBrushDefaultGraphs {
  readonly pressure: ClipBrushGraph;
  readonly tilt: ClipBrushGraph;
  readonly velocity: ClipBrushGraph;
}

export function createClipBrushDefaultGraphs(): ClipBrushDefaultGraphs {
  const graph = (points: readonly (readonly [number, number])[]): ClipBrushGraph => ({
    id: null,
    x: Float64Array.from(points, (point) => point[0]),
    y: Float64Array.from(points, (point) => point[1]),
  });
  return { pressure: graph(CLIP_BRUSH_DEFAULT_GRAPH_POINTS.pressure), tilt: graph(CLIP_BRUSH_DEFAULT_GRAPH_POINTS.tilt), velocity: graph(CLIP_BRUSH_DEFAULT_GRAPH_POINTS.velocity) };
}

// ---------------------------------------------------------------------------
// 효과 BLOB
// ---------------------------------------------------------------------------

/**
 * 효과 BLOB에서 판독기에게 요청하는 바이트 수. 칸은 모두 합쳐 40바이트이고, "바이트가 남았는가"는 앞 36바이트 안에서만 묻는다. 그래서 앞 64바이트만
 * 받아도 뜻이 같다(R0의 효과 BLOB은 32바이트까지였다). 판독기는 이보다 긴 셀에도 실제 앞부분을 돌려줘야 한다(`ClipSqliteColumn.limit`의 약속.
 * 다른 값을 돌려주면 그 값이 효과로 읽힌다).
 */
export const CLIP_BRUSH_EFFECTOR_READ_BYTES = 64;

/** 효과 BLOB에서 읽은 칸(그래프를 아직 찾지 않은 값). 행을 읽는 쪽이 그래프 번호를 모으려고 쓴다. */
export interface ClipBrushRawEffector {
  readonly flags: number;
  readonly pressureMin: number;
  readonly pressureGraphId: number | null;
  readonly tiltMin: number;
  readonly tiltGraphId: number | null;
  readonly tiltMax: number;
  readonly velocityMin: number;
  readonly velocityGraphId: number | null;
  readonly randomMin: number;
  readonly fadeMin: number;
}

/** 빈 BLOB·NULL·없는 열의 효과(R1: CSP가 효과를 만들 때 두는 값이다. 비트 0, 최소 0, 기울기 최대 1, 그래프 없음). */
export const CLIP_BRUSH_EMPTY_EFFECTOR: ClipBrushRawEffector = Object.freeze({
  flags: 0,
  pressureMin: 0,
  pressureGraphId: null,
  tiltMin: 0,
  tiltGraphId: null,
  tiltMax: 1,
  velocityMin: 0,
  velocityGraphId: null,
  randomMin: 0,
  fadeMin: 0,
});

/**
 * 효과 BLOB 바이트를 푼다. 칸을 다 읽기 전에 바이트가 끝나면(남은 바이트가 1~3이라 칸 하나에 모자란 경우도) 이유를 문자열로 돌려준다.
 *
 * 29차 개정(R1): CSP는 그때 0이나 읽은 데까지의 값을 쓰지 않고 예외를 던진다. 효과 해석, 설정 행 읽기, 사슬 따라가기, 그래프 읽기, 관리자 읽기
 * 어디에도 그 예외를 받는 곳이 없어 브러시 관리자 읽기 전체가 그 자리에서 끝난다(한 칸이나 한 행만 건너뛰지 않는다). 그 뒤는 관리자를 읽는
 * 경로마다 다르다: 예외를 받아 관리자 없이(또는 실패로) 돌아오는 경로들이 있고, 캔버스를 읽는 경로에서는 예외가 더 위로 올라간다. 그 끝에서 문서가
 * 열리지 않는지는 호출 관계를 끝까지 확인하지 못했다(실행하지도 않았다). 판독기는 그 칸만 null로 두고 나머지를 읽는다. 끊기는 자리의 판정(어느
 * 길이까지가 온전한가)은 CSP와 같다.
 */
export function decodeClipBrushEffector(bytes: Uint8Array): ClipBrushRawEffector | string {
  const length = bytes.byteLength;
  if (length === 0) return CLIP_BRUSH_EMPTY_EFFECTOR;
  if (length < 4) return `비트 칸(4바이트)보다 짧다(${length}바이트)`;
  const view = new DataView(bytes.buffer, bytes.byteOffset, length);
  let at = 4;
  const take = (size: number): boolean => at + size <= length;
  const f32 = (): number => {
    const value = view.getFloat32(at, false);
    at += 4;
    return value;
  };
  const u32 = (): number => {
    const value = view.getUint32(at, false);
    at += 4;
    return value;
  };
  const flags = view.getUint32(0, false);
  let { pressureMin, pressureGraphId, tiltMin, tiltGraphId, tiltMax, velocityMin, velocityGraphId, randomMin, fadeMin } = CLIP_BRUSH_EMPTY_EFFECTOR;
  if ((flags & CLIP_BRUSH_EFFECTOR_FLAG.pressure) !== 0) {
    if (!take(8)) return `필압 칸(8바이트)이 ${length}바이트 BLOB 밖으로 나간다`;
    pressureMin = f32();
    pressureGraphId = u32();
  }
  if ((flags & CLIP_BRUSH_EFFECTOR_FLAG.tilt) !== 0) {
    if (!take(8)) return `기울기 칸(8바이트)이 ${length}바이트 BLOB 밖으로 나간다`;
    tiltMin = f32();
    tiltGraphId = u32();
  }
  if ((flags & CLIP_BRUSH_EFFECTOR_FLAG.velocity) !== 0) {
    if (!take(4)) return `속도 칸이 ${length}바이트 BLOB 밖으로 나간다`;
    velocityMin = f32();
  }
  if ((flags & CLIP_BRUSH_EFFECTOR_FLAG.random) !== 0) {
    if (!take(4)) return `난수 칸이 ${length}바이트 BLOB 밖으로 나간다`;
    randomMin = f32();
  }
  if ((flags & CLIP_BRUSH_EFFECTOR_FLAG.fade) !== 0) {
    if (!take(4)) return `입·출 칸이 ${length}바이트 BLOB 밖으로 나간다`;
    fadeMin = f32();
  }
  if (at < length && (flags & CLIP_BRUSH_EFFECTOR_FLAG.tilt) !== 0) {
    if (!take(4)) return `기울기 최대 칸에 바이트가 ${length - at}개만 남았다`;
    tiltMax = f32();
  }
  if ((flags & CLIP_BRUSH_EFFECTOR_FLAG.velocity) !== 0 && at < length) {
    if (!take(4)) return `속도 그래프 번호 칸에 바이트가 ${length - at}개만 남았다`;
    velocityGraphId = u32();
  }
  return { flags, pressureMin, pressureGraphId, tiltMin, tiltGraphId, tiltMax, velocityMin, velocityGraphId, randomMin, fadeMin };
}

/** 읽은 칸의 그래프 번호를 `graphs`에서 찾아 효과를 만든다. 비트가 있는데 그래프를 찾지 못하면 `defaults`의 기본 곡선이다(R1). */
export function resolveClipBrushEffector(raw: ClipBrushRawEffector, graphs: ReadonlyMap<number, ClipBrushGraph>, defaults: ClipBrushDefaultGraphs): ClipBrushEffector {
  const pick = (bit: number, id: number | null, fallback: ClipBrushGraph): ClipBrushGraph | null => {
    if ((raw.flags & bit) === 0) return null;
    return (id === null ? undefined : graphs.get(id)) ?? fallback;
  };
  return {
    ...raw,
    pressureGraph: pick(CLIP_BRUSH_EFFECTOR_FLAG.pressure, raw.pressureGraphId, defaults.pressure),
    tiltGraph: pick(CLIP_BRUSH_EFFECTOR_FLAG.tilt, raw.tiltGraphId, defaults.tilt),
    velocityGraph: pick(CLIP_BRUSH_EFFECTOR_FLAG.velocity, raw.velocityGraphId, defaults.velocity),
  };
}

/**
 * 효과 칸 하나를 푼다. NULL·빈 BLOB이면 효과가 없는 기본값이다. BLOB이 아니거나 칸이 BLOB 밖으로 나가면 이유를 문자열로 돌려준다. 그래프 번호는
 * `graphs`(그래프 사슬에서 읽은 그래프)에서 찾고, 없으면 `defaults`의 기본 곡선을 쓴다.
 *
 * CSP와 다른 점(29차 개정, R1): CSP는 BLOB이 아닌 칸을 거절하지 않고 SQLite가 그 값을 글자로 바꾼 UTF-16 바이트를 효과 칸으로 푼다. 판독기는
 * 그런 칸을 풀지 않는다.
 */
export function parseClipBrushEffector(
  cell: ClipSqliteValue | undefined,
  graphs: ReadonlyMap<number, ClipBrushGraph> = new Map(),
  defaults: ClipBrushDefaultGraphs = createClipBrushDefaultGraphs(),
): ClipBrushEffector | string {
  if (cell === null || cell === undefined) return resolveClipBrushEffector(CLIP_BRUSH_EMPTY_EFFECTOR, graphs, defaults);
  if (!(cell instanceof Uint8Array)) return "BLOB이 아니다";
  const raw = decodeClipBrushEffector(cell);
  return typeof raw === "string" ? raw : resolveClipBrushEffector(raw, graphs, defaults);
}

// ---------------------------------------------------------------------------
// 그래프
// ---------------------------------------------------------------------------

/** 그래프 점 하나(`f64 x`, `f64 y`)의 바이트 수. */
const GRAPH_POINT_BYTES = 16;
/** CSP가 그래프에 담는 점의 최대 개수(`ControlNumber`가 17 이상이면 16으로 읽는다, R1). */
export const CLIP_BRUSH_GRAPH_MAX_POINTS = 16;
/**
 * `ControlPoints`에서 읽는 바이트의 한도. 점 16개를 간격 272바이트까지 담는다. 읽는 쪽은 셀이 이 한도를 넘는지 알 수 있게 1바이트 더 청하고
 * (`parseClipBrushGraph`의 `limit`), 판독기는 긴 셀에도 실제 앞부분을 돌려줘야 한다(`ClipSqliteColumn.limit`의 약속).
 */
export const CLIP_BRUSH_GRAPH_READ_BYTES = 4096;

/**
 * 그래프 행 하나를 푼다(R1, 29차 개정에서 NULL과 32비트 규칙을 CSP에 맞췄다).
 * - 점 수는 `ControlNumber`의 아래 32비트(부호 있음)다. NULL이면 0이다(CSP가 0으로 둔 자리에 읽지 않는다). 17 이상이면 16, 0 이하면 점이 없는
 *   그래프다. 점이 없거나 하나뿐인 그래프도 번호로 찾아지고 계산 값은 0이다(기본 곡선으로 바뀌지 않는다).
 * - 간격은 `ControlDataSize`의 아래 32비트(부호 있음)이고 NULL이면 0이다(모든 점이 첫 점과 같다). 점이 하나면 간격을 쓰지 않는다.
 * - 점 i는 `ControlPoints`의 i × 간격 자리에서 `f64 x`, `f64 y`를 읽는다. 마지막 점이 BLOB 안에 다 들어와야 한다.
 *
 * 수가 아닌 칸(글자·BLOB), 점이 둘 이상인데 음수인 간격, BLOB이 아닌 `ControlPoints`, 마지막 점에 닿지 않는 BLOB이면 이유를 문자열로 돌려준다. CSP는
 * 이때 값을 채우지 않는다: 끝에 걸친 점과 음수 자리는 예외를 던져 브러시 읽기가 끝나고, BLOB 끝을 넘어 시작하는 점은 검사 없이 복사로 넘어간다(그 뒤는
 * 따라가지 않았다). 수가 아닌 칸과 BLOB이 아닌 칸은 CSP가 SQLite의 변환 규칙으로 읽지만 판독기는 따라 하지 않는다. `limit`은 셀을
 * `limit + 1`바이트까지 청했다는 뜻이다: 받은 바이트가 `limit`을 넘으면 원래 셀이 더 길 수 있으므로, 마지막 점이 받은 바이트 밖일 때 그런 셀은
 * `{ tooLarge: true }`다(이 한도는 판독기의 것이고 CSP에는 없다). `limit` 이하로 받은 셀은 전부 받은 것이라 모자라면 이유를 돌려준다.
 */
export function parseClipBrushGraph(
  id: number,
  controlNumber: ClipSqliteValue | undefined,
  controlDataSize: ClipSqliteValue | undefined,
  controlPoints: ClipSqliteValue | undefined,
  limit: number = Number.POSITIVE_INFINITY,
): ClipBrushGraph | string | { readonly tooLarge: true } {
  const declared = controlNumber === null || controlNumber === undefined ? 0 : clipBrushInt32(controlNumber, false);
  if (declared === null) return "ControlNumber가 수가 아니다";
  const count = Math.min(declared, CLIP_BRUSH_GRAPH_MAX_POINTS);
  if (count <= 0) return { id, x: new Float64Array(0), y: new Float64Array(0) };
  let stride = 0;
  if (count > 1 && controlDataSize !== null && controlDataSize !== undefined) {
    const parsed = clipBrushInt32(controlDataSize, false);
    if (parsed === null) return "ControlDataSize가 수가 아니다";
    if (parsed < 0) return `점이 ${count}개인데 ControlDataSize(${parsed})가 음수다`;
    stride = parsed;
  }
  if (!(controlPoints instanceof Uint8Array)) return "ControlPoints가 BLOB이 아니다";
  const needed = (count - 1) * stride + GRAPH_POINT_BYTES;
  if (needed > controlPoints.byteLength) {
    if (controlPoints.byteLength > limit) return { tooLarge: true };
    return `점 ${count}개(간격 ${stride})에 ${needed}바이트가 필요한데 ControlPoints는 ${controlPoints.byteLength}바이트다`;
  }
  const view = new DataView(controlPoints.buffer, controlPoints.byteOffset, controlPoints.byteLength);
  const x = new Float64Array(count);
  const y = new Float64Array(count);
  for (let index = 0; index < count; index += 1) {
    x[index] = view.getFloat64(index * stride, false);
    y[index] = view.getFloat64(index * stride + 8, false);
  }
  return { id, x, y };
}

const EPSILON = 1e-8;

/** CSP의 선형 보간(R1): 두 x가 1e-8 안으로 가까우면 첫 y. */
function lerp(x0: number, y0: number, x1: number, y1: number, x: number): number {
  if (x0 >= x1 - EPSILON && x1 + EPSILON >= x0) return y0;
  return (x - x0) * ((y1 - y0) / (x1 - x0)) + y0;
}

/**
 * CSP의 2차 베지에 구간 값(R1): 시작·조종·끝점의 x로 `x(t) = 입력`인 t를 근의 공식으로 구하고, 차례로 처음 [0, 1)에 든 근의 y(t)를 쓴다. 근이 없으면
 * 시작·끝점을 잇는 직선이다. 근의 공식은 CSP의 식과 계산 순서를 그대로 따른다(계수 1e-8 이하는 0으로 본다).
 */
function piece(sx: number, sy: number, cx: number, cy: number, ex: number, ey: number, x: number): number {
  const a = sx - (cx + cx) + ex;
  const b = cx + cx - (sx + sx);
  const c = sx - x;
  let first = Number.NaN;
  let second = Number.NaN;
  if (EPSILON >= Math.abs(a)) {
    if (!(EPSILON >= Math.abs(b))) first = -c / b;
  } else {
    const discriminant = b * b + -4 * a * c;
    if (!(-EPSILON > discriminant)) {
      if (discriminant > EPSILON) {
        const root = Math.sqrt(discriminant);
        const scale = -0.5 / a;
        first = scale * (root + b);
        second = scale * (b - root);
      } else {
        first = -b / (a + a);
        second = first;
      }
    }
  }
  if (first >= 0 && first < 1) return bezierY(first, sy, cy, ey);
  if (second >= 0 && second < 1) return bezierY(second, sy, cy, ey);
  return lerp(sx, sy, ex, ey, x);
}

/** 2차 베지에의 y(t). 곱하고 더하는 순서는 CSP와 같다. */
function bezierY(t: number, sy: number, cy: number, ey: number): number {
  const u = 1 - t;
  return t * t * ey + (u * u * sy + (u + u) * t * cy);
}

/**
 * 효과 그래프의 값(R1). 점이 둘이면 직선, 하나 이하면 0, 셋이면 2차 베지에 하나다. 넷 이상이면 이웃 점의 중점을 이음매로 삼는 2차 베지에 조각들
 * 가운데 입력이 든 조각을 쓴다: 둘째 점 x가 입력보다 크면 첫 조각, 입력이 끝에서 둘째 점 x 이상이면 마지막 조각, 아니면 x가 입력보다 큰 첫 점(셋째부터)
 * 앞의 이음매로 조각을 고른다. 비교 방향과 계산 순서는 CSP와 같다. 입력이나 점 x가 NaN이면 CSP는 정해지지 않은 값을 쓰는 자리에 닿을 수 있고, 그때는
 * NaN이다.
 */
export function evaluateClipBrushGraph(graph: Pick<ClipBrushGraph, "x" | "y">, input: number): number {
  const xs = graph.x;
  const ys = graph.y;
  const count = Math.min(xs.length, ys.length);
  const X = (index: number): number => xs[index]!;
  const Y = (index: number): number => ys[index]!;
  if (count === 2) return lerp(X(0), Y(0), X(1), Y(1), input);
  if (count < 2) return 0;
  if (count === 3) return piece(X(0), Y(0), X(1), Y(1), X(2), Y(2), input);
  const midX = (left: number): number => (X(left) + X(left + 1)) * 0.5;
  const midY = (left: number): number => (Y(left) + Y(left + 1)) * 0.5;
  if (X(1) > input) return piece(X(0), Y(0), X(1), Y(1), midX(1), midY(1), input);
  const last = count - 1;
  if (input >= X(last - 1)) return piece(midX(last - 2), midY(last - 2), X(last - 1), Y(last - 1), X(last), Y(last), input);
  for (let next = 2; next <= last - 1; next += 1) {
    if (!(X(next) > input)) continue;
    const at = next - 1;
    const seamX = midX(at);
    const seamY = midY(at);
    if (seamX > input) {
      if (at < 2) return piece(X(0), Y(0), X(at), Y(at), seamX, seamY, input);
      return piece(midX(at - 1), midY(at - 1), X(at), Y(at), seamX, seamY, input);
    }
    if (count - 3 <= at) return piece(seamX, seamY, X(at + 1), Y(at + 1), X(last), Y(last), input);
    return piece(seamX, seamY, X(at + 1), Y(at + 1), midX(at + 1), midY(at + 1), input);
  }
  return Number.NaN;
}

// ---------------------------------------------------------------------------
// 효과 계산
// ---------------------------------------------------------------------------

/** CSP의 효과 난수(선형 합동, R1): 상태 × 0x41C64E6D + 0x12D687(32비트), 결과의 비트 16~30을 32768로 나눈 값(0 이상 1 미만). `random.state`를 바꾼다. */
export function nextClipBrushRandom(random: { state: number }): number {
  random.state = (Math.imul(random.state, 0x41c64e6d) + 0x12d687) >>> 0;
  return ((random.state >>> 16) & 0x7fff) * 3.0517578125e-5;
}

/**
 * 기준값에 효과를 건다(R1). 차례로 곱한다:
 * - 필압(0x10, 그래프가 있을 때): (1 − 최소) × 그래프(필압) + 최소
 * - 기울기(0x20, 그래프가 있을 때): f32(최대 − 최소) × 그래프(기울기) + 최소
 * - 속도(0x40, 그래프가 있을 때): (1 − 최소) × 그래프(속도) + 최소
 * - 난수(`random`이 있고 0x80일 때): (1 − 최소) × 난수 + 최소. `random.state`를 바꾼다.
 * - 입·출(0x100): (1 − 최소) × 입출 계수 + 최소
 * 계산은 배정밀도이고 최소·최대는 f32로 읽은 값이다(f32가 아닌 값을 주면 f32로 반올림해 CSP와 맞춘다). 난수를 켜는지는 부르는 쪽이 정한다: 아래의
 * 크기·흐름·두께 함수(CSP의 값 조회 함수)는 켜지 않고, 한 번 찍는 값(`clipBrushStamp`)은 스프레이가 아닌 설정에서 켠다(29차 개정, R1).
 */
export function applyClipBrushEffector(value: number, effector: ClipBrushEffector, input: ClipBrushInput, random: { state: number } | null = null): number {
  let result = value;
  const flags = effector.flags;
  if ((flags & CLIP_BRUSH_EFFECTOR_FLAG.pressure) !== 0 && effector.pressureGraph !== null) {
    const graph = evaluateClipBrushGraph(effector.pressureGraph, input.pressure);
    const min = Math.fround(effector.pressureMin);
    result *= (1 - min) * graph + min;
  }
  if ((flags & CLIP_BRUSH_EFFECTOR_FLAG.tilt) !== 0 && effector.tiltGraph !== null) {
    const graph = evaluateClipBrushGraph(effector.tiltGraph, input.tilt);
    const min = Math.fround(effector.tiltMin);
    result *= Math.fround(Math.fround(effector.tiltMax) - min) * graph + min;
  }
  if ((flags & CLIP_BRUSH_EFFECTOR_FLAG.velocity) !== 0 && effector.velocityGraph !== null) {
    const graph = evaluateClipBrushGraph(effector.velocityGraph, input.velocity);
    const min = Math.fround(effector.velocityMin);
    result *= (1 - min) * graph + min;
  }
  if (random !== null && (flags & CLIP_BRUSH_EFFECTOR_FLAG.random) !== 0) {
    const draw = nextClipBrushRandom(random);
    const min = Math.fround(effector.randomMin);
    result *= (1 - min) * draw + min;
  }
  if ((flags & CLIP_BRUSH_EFFECTOR_FLAG.fade) !== 0) {
    const min = Math.fround(effector.fadeMin);
    result *= (1 - min) * input.fade + min;
  }
  return result;
}

/**
 * 두께(R1): `ThicknessEffector`의 비트에 0x1이 없으면 1, 비트가 0x1뿐이면 `ThicknessBase`, 아니면 `ThicknessBase`에 효과를 건 값이다. 한 번 찍는
 * 값은 여기에 난수와 하한을 더한다(`clipBrushStamp`).
 */
export function clipBrushThickness(base: number, effector: ClipBrushEffector, input: ClipBrushInput): number {
  if ((effector.flags & CLIP_BRUSH_EFFECTOR_FLAG.enabled) === 0) return 1;
  if (effector.flags === CLIP_BRUSH_EFFECTOR_FLAG.enabled) return base;
  return applyClipBrushEffector(base, effector, input);
}

/**
 * 흐름(R1): `FlowEffector`의 비트가 0x1뿐이거나 `direct`면 `FlowBase`, 아니면 `FlowBase`에 효과를 건 값을 1로 누른 값이다(1보다 클 때만 1. NaN은
 * 그대로). `direct`는 점의 불투명도 배율을 바로 쓰는 구간(양 끝 점이 모두 플래그 0x2000, 설계 문서 3.9절)이다. 이 함수는 CSP의 값 조회 함수를 옮긴
 * 것이라 비트 0x1을 보지 않는다. 한 번 찍는 값은 0x1이 없으면 1이고 난수와 점의 배율이 더 들어간다(`clipBrushStamp`, 29차 개정).
 */
export function clipBrushFlow(base: number, effector: ClipBrushEffector, input: ClipBrushInput, direct: boolean): number {
  if (effector.flags === CLIP_BRUSH_EFFECTOR_FLAG.enabled || direct) return base;
  const flow = applyClipBrushEffector(base, effector, input);
  return 1 < flow ? 1 : flow;
}

/**
 * 크기(R1): `SizeEffector`의 비트가 0x1뿐이거나 `direct`면 크기 그대로, 아니면 크기에 효과를 건 값이다. `direct`는 점의 폭 배율을 바로 쓰는 구간
 * (양 끝 점이 모두 플래그 0x1000)이다. 한 번 찍는 값은 여기에 난수, 점의 폭 배율, 하한이 더 들어간다(`clipBrushStamp`, 29차 개정).
 */
export function clipBrushSize(size: number, effector: ClipBrushEffector, input: ClipBrushInput, direct: boolean): number {
  if (effector.flags === CLIP_BRUSH_EFFECTOR_FLAG.enabled || direct) return size;
  return applyClipBrushEffector(size, effector, input);
}
