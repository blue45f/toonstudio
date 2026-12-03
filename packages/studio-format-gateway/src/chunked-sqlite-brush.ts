/**
 * `.clip` 브러시 설정(`BrushStyle`)의 효과 칸과 효과 그래프(`BrushEffectorGraphData`)를 읽고, CSP가 효과를 계산하는 식을 옮긴다(28차 개정).
 * 획은 그리지 않는다. 사실의 출처는 설계 문서 3.13절에 있다: 배치·읽는 차례·식은 CLIP STUDIO PAINT 5.1.5(macOS)의 브러시 설정 읽기와 효과
 * 계산 코드를 정적 분석해(R1) 알아냈고, CELSYS 공식 샘플의 효과 BLOB 69,998개와 그래프 64개(R0)로 맞춰 보았다. 디컴파일한 코드는 옮기지
 * 않았고 아래 배치와 식만 자체 표현으로 적었다.
 *
 * 효과 BLOB(빅엔디언). 빈 BLOB(NULL 포함)은 읽지 않고 기본값(비트 0, 기울기 최대 1)을 둔다. 아니면 차례로:
 * - `u32 비트`
 * - 0x10이면 `f32 필압 최소`, `u32 그래프 번호`. 0x20이면 `f32 기울기 최소`, `u32 그래프 번호`.
 * - 0x40이면 `f32 속도 최소`, 0x80이면 `f32 난수 최소`, 0x100이면 `f32 입·출 최소`.
 * - 바이트가 남았고 0x20이면 `f32 기울기 최대`. 그 뒤 0x40이고 바이트가 남았으면 `u32 속도 그래프 번호`(옛 배치에는 없다).
 * - 그 뒤의 바이트는 읽지 않는다. 그래프 번호는 읽은 그래프 목록에서 찾고, 없으면(속도는 번호가 없어도) 그 효과의 기본 곡선을 쓴다.
 *
 * 그래프 행: `ControlNumber`(점 수, 17 이상이면 16), `ControlDataSize`(점 간격), `ControlPoints`(점 i는 i × 간격 자리의 `f64 x`, `f64 y`).
 * 행은 `BrushStyleManager`의 `FirstBrushStyle`·`FirstGraphData`에서 시작해 `NextIndex`를 따라가는 사슬로만 읽는다(CSP는 사슬 밖의 행을 읽지
 * 않는다).
 */

import {
  chunkClipIds,
  selectRows,
  tableColumns,
  type ClipReaderContext,
} from "./chunked-sqlite-document-reader";
import { CLIP_SQLITE_MAX_IN_VALUES, ClipDocumentError, type ClipSqliteColumn, type ClipSqliteValue } from "./chunked-sqlite-document-types";
import { clipDiagnosticText, type ClipIssueList } from "./chunked-sqlite-issues";
import { clipNumberColumn, readClipInteger, readClipNumber } from "./chunked-sqlite-layer-model";

import type { ClipBrushEffector, ClipBrushEffectorColumn, ClipBrushGraph, ClipBrushInput, ClipBrushStyle } from "./chunked-sqlite-brush-types";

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

/** `ClipBrushStyle.values`로 싣는 실수 열(R0의 `BrushStyle` 표에 있던 REAL 열). */
export const CLIP_BRUSH_VALUE_COLUMNS: readonly string[] = Object.freeze([
  "PenRadius",
  "FlowBase",
  "Hardness",
  "IntervalBase",
  "ThicknessBase",
  "RotationBase",
  "RotationInSprayBase",
  "RotationRandom",
  "RotationRandomInSpray",
  "TextureScale",
  "TextureRotate",
  "TextureOffsetX",
  "TextureOffsetY",
  "TextureBrightness",
  "TextureContrast",
  "TextureDensityBase",
  "MixColorBase",
  "MixAlphaBase",
  "ColorExtension",
  "BlurBase",
  "SubColorBase",
  "HueChangeBase",
  "SaturationChangeBase",
  "ValueChangeBase",
  "SpraySizeBase",
  "SprayDensityBase",
  "SprayBias",
  "WaterEdgeRadius",
  "WaterEdgeAlphaPower",
  "WaterEdgeValuePower",
  "WaterEdgeBlur",
]);

/** `ClipBrushStyle.integers`로 싣는 정수 열(R0의 `BrushStyle` 표에 있던 INTEGER 열. 행 연결 열 셋은 뺀다). */
export const CLIP_BRUSH_INTEGER_COLUMNS: readonly string[] = Object.freeze([
  "StyleFlag",
  "AntiAlias",
  "AutoIntervalType",
  "RotationEffector",
  "RotationEffectorInSpray",
  "PatternStyle",
  "CompositeMode",
  "DualCompositeMode",
  "TexturePattern",
  "TextureFlag",
  "TextureComposite",
  "UseWaterColor",
  "WaterColorType",
  "ChangeDrawColorTarget",
  "SprayFlag",
  "FixedSpray",
  "WaterEdgeFlag",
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
 * 받아도 뜻이 같다(R0의 효과 BLOB은 32바이트까지였다).
 */
export const CLIP_BRUSH_EFFECTOR_READ_BYTES = 64;

interface RawEffector {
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

const EMPTY_EFFECTOR: RawEffector = Object.freeze({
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
 * 효과 BLOB 바이트를 푼다. 칸을 다 읽기 전에 바이트가 끝나면(남은 바이트가 1~3이라 칸 하나에 모자란 경우도) 이유를 문자열로 돌려준다. CSP가 그때
 * 무엇을 하는지는 따라가지 않았다.
 */
function decodeEffector(bytes: Uint8Array): RawEffector | string {
  const length = bytes.byteLength;
  if (length === 0) return EMPTY_EFFECTOR;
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
  let { pressureMin, pressureGraphId, tiltMin, tiltGraphId, tiltMax, velocityMin, velocityGraphId, randomMin, fadeMin } = EMPTY_EFFECTOR;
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

function resolveEffector(raw: RawEffector, graphs: ReadonlyMap<number, ClipBrushGraph>, defaults: ClipBrushDefaultGraphs): ClipBrushEffector {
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
 */
export function parseClipBrushEffector(
  cell: ClipSqliteValue | undefined,
  graphs: ReadonlyMap<number, ClipBrushGraph> = new Map(),
  defaults: ClipBrushDefaultGraphs = createClipBrushDefaultGraphs(),
): ClipBrushEffector | string {
  if (cell === null || cell === undefined) return resolveEffector(EMPTY_EFFECTOR, graphs, defaults);
  if (!(cell instanceof Uint8Array)) return "BLOB이 아니다";
  const raw = decodeEffector(cell);
  return typeof raw === "string" ? raw : resolveEffector(raw, graphs, defaults);
}

// ---------------------------------------------------------------------------
// 그래프
// ---------------------------------------------------------------------------

/** 그래프 점 하나(`f64 x`, `f64 y`)의 바이트 수. */
const GRAPH_POINT_BYTES = 16;
/** CSP가 그래프에 담는 점의 최대 개수(`ControlNumber`가 17 이상이면 16으로 읽는다, R1). */
export const CLIP_BRUSH_GRAPH_MAX_POINTS = 16;
/** `ControlPoints`에서 판독기에게 요청하는 바이트 수. 점 16개를 간격 272바이트까지 담는다. 더 필요하면 한도 진단이다. */
export const CLIP_BRUSH_GRAPH_READ_BYTES = 4096;

/**
 * 그래프 행 하나를 푼다. 점 수가 0 이하면 점이 없는 그래프다(계산 값은 0). 점이 있는데 간격이 정수가 아니거나 음수이거나, `ControlPoints`가 BLOB이
 * 아니거나 마지막 점까지 닿지 않으면 이유를 문자열로 돌려준다(CSP가 그때 무엇을 하는지는 따라가지 않았다). `limit`이 있으면 판독기가 그 바이트에서
 * 잘랐을 수 있는 셀로 보고, 마지막 점이 그 밖이면 `{ tooLarge: true }`다.
 */
export function parseClipBrushGraph(
  id: number,
  controlNumber: ClipSqliteValue | undefined,
  controlDataSize: ClipSqliteValue | undefined,
  controlPoints: ClipSqliteValue | undefined,
  limit: number = Number.POSITIVE_INFINITY,
): ClipBrushGraph | string | { readonly tooLarge: true } {
  const declared = readClipInteger(controlNumber);
  if (declared === null) return "ControlNumber가 정수가 아니다";
  const count = Math.min(declared, CLIP_BRUSH_GRAPH_MAX_POINTS);
  if (count <= 0) return { id, x: new Float64Array(0), y: new Float64Array(0) };
  const stride = readClipInteger(controlDataSize);
  if (stride === null || stride < 0) return "ControlDataSize가 0 이상의 정수가 아니다";
  if (!(controlPoints instanceof Uint8Array)) return "ControlPoints가 BLOB이 아니다";
  const needed = (count - 1) * stride + GRAPH_POINT_BYTES;
  if (needed > controlPoints.byteLength) {
    if (controlPoints.byteLength >= limit) return { tooLarge: true };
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

/** CSP의 효과 난수(선형 합동, R1): 상태 × 0x41C64E6D + 0x12D687(32비트), 결과의 비트 16~30을 32768로 나눈 값(0 이상 1 미만). */
function nextRandom(random: { state: number }): number {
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
 * 계산은 배정밀도이고 최소·최대는 f32로 읽은 값이다(f32가 아닌 값을 주면 f32로 반올림해 CSP와 맞춘다). CSP의 크기·흐름·두께 계산은 난수를 켜지 않는다.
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
    const draw = nextRandom(random);
    const min = Math.fround(effector.randomMin);
    result *= (1 - min) * draw + min;
  }
  if ((flags & CLIP_BRUSH_EFFECTOR_FLAG.fade) !== 0) {
    const min = Math.fround(effector.fadeMin);
    result *= (1 - min) * input.fade + min;
  }
  return result;
}

/** 두께(R1): `ThicknessEffector`의 비트에 0x1이 없으면 1, 비트가 0x1뿐이면 `ThicknessBase`, 아니면 `ThicknessBase`에 효과를 건 값이다. */
export function clipBrushThickness(base: number, effector: ClipBrushEffector, input: ClipBrushInput): number {
  if ((effector.flags & CLIP_BRUSH_EFFECTOR_FLAG.enabled) === 0) return 1;
  if (effector.flags === CLIP_BRUSH_EFFECTOR_FLAG.enabled) return base;
  return applyClipBrushEffector(base, effector, input);
}

/**
 * 흐름(R1): `FlowEffector`의 비트가 0x1뿐이거나 `direct`면 `FlowBase`, 아니면 `FlowBase`에 효과를 건 값을 1로 누른 값이다(1보다 클 때만 1. NaN은
 * 그대로). `direct`는 점의 불투명도 배율을 바로 쓰는 구간(양 끝 점이 모두 플래그 0x2000, 설계 문서 3.9절)이다.
 */
export function clipBrushFlow(base: number, effector: ClipBrushEffector, input: ClipBrushInput, direct: boolean): number {
  if (effector.flags === CLIP_BRUSH_EFFECTOR_FLAG.enabled || direct) return base;
  const flow = applyClipBrushEffector(base, effector, input);
  return 1 < flow ? 1 : flow;
}

/**
 * 크기(R1): `SizeEffector`의 비트가 0x1뿐이거나 `direct`면 크기 그대로, 아니면 크기에 효과를 건 값이다. `direct`는 점의 폭 배율을 바로 쓰는 구간
 * (양 끝 점이 모두 플래그 0x1000)이다. CSP는 이 값에 점의 폭 배율을 곱하고 하한을 두는 단계를 더 거친다(이 함수에는 없다, 설계 문서 3.13절).
 */
export function clipBrushSize(size: number, effector: ClipBrushEffector, input: ClipBrushInput, direct: boolean): number {
  if (effector.flags === CLIP_BRUSH_EFFECTOR_FLAG.enabled || direct) return size;
  return applyClipBrushEffector(size, effector, input);
}

// ---------------------------------------------------------------------------
// 읽기
// ---------------------------------------------------------------------------

export interface ClipBrushLimits {
  /** `BrushStyle`·`BrushEffectorGraphData` 표마다 사슬을 만들려고 읽는 행(`MainId`·`NextIndex`)의 최대 수(R0 최대 1,579). */
  readonly maxChainRows: number;
}

export const CLIP_BRUSH_LIMITS: ClipBrushLimits = Object.freeze({ maxChainRows: 65_536 });

export interface ClipBrushReadOptions {
  readonly limits?: ClipBrushLimits;
  /** 묶음 조회 앞과 설정 500개를 만들 때마다 부른다(이벤트 루프 양보와 중단 확인, `createClipPacer`). */
  readonly pace?: () => Promise<void>;
}

interface ChainTable {
  /** 사슬에 든 `MainId`(사슬 순서). */
  readonly chain: ReadonlySet<number>;
  /** 표에 있는 `MainId`마다 행 수. */
  readonly rows: ReadonlyMap<number, number>;
}

/** 표의 `MainId`·`NextIndex`를 읽어 `first`에서 시작하는 사슬을 만든다. 표나 열이 없거나 행이 한도를 넘으면 진단을 남기고 null이다. */
async function readChain(
  ctx: ClipReaderContext,
  unsupported: ClipIssueList,
  table: "BrushStyle" | "BrushEffectorGraphData",
  first: number,
  limits: ClipBrushLimits,
): Promise<ChainTable | null> {
  const columns = await tableColumns(ctx, table);
  if (columns === null || !columns.has("MainId") || !columns.has("NextIndex")) {
    ctx.warnings.add("semantic", "clip-brush-table-missing", `${table} 표나 그 MainId·NextIndex 열이 없어 이 표의 행을 읽지 않았다`);
    return null;
  }
  const limit = limits.maxChainRows + 1;
  const found = await selectRows(ctx, { table, columns: [clipNumberColumn("MainId"), clipNumberColumn("NextIndex")], orderBy: "MainId", limit });
  if (found.length >= limit) {
    unsupported.add("resource", "clip-brush-chain-too-long", `${table} 행이 한도 ${limits.maxChainRows}개를 넘어 이 표의 행을 읽지 않았다`);
    return null;
  }
  const rows = new Map<number, number>();
  const next = new Map<number, ClipSqliteValue>();
  for (const [idCell, nextCell] of found) {
    const id = readClipInteger(idCell);
    if (id === null) continue;
    rows.set(id, (rows.get(id) ?? 0) + 1);
    if (!next.has(id)) next.set(id, nextCell ?? null);
  }
  const duplicates = [...rows].filter(([, count]) => count > 1).length;
  if (duplicates > 0) {
    ctx.warnings.add("semantic", "clip-brush-chain-invalid", `${table}에서 MainId가 겹치는 행이 ${duplicates}종 있어 MainId마다 처음 행을 따랐다`);
  }
  const chain = new Set<number>();
  let current = first;
  while (current !== 0) {
    if (chain.has(current)) {
      ctx.warnings.add("semantic", "clip-brush-chain-invalid", `${table} 사슬이 MainId ${current}로 돌아와 거기서 멈췄다`);
      break;
    }
    if (!next.has(current)) {
      // CSP도 행이 없으면 사슬을 거기서 끝낸다.
      ctx.warnings.add("semantic", "clip-brush-chain-invalid", `${table} 사슬이 가리키는 MainId ${current} 행이 없어 거기서 끝났다`);
      break;
    }
    chain.add(current);
    const cell = next.get(current) ?? null;
    const following = cell === null ? 0 : readClipInteger(cell);
    if (following === null) {
      ctx.warnings.add("semantic", "clip-brush-chain-invalid", `${table} MainId ${current}의 NextIndex가 정수가 아니라 사슬을 거기서 끝냈다`);
      break;
    }
    current = following;
  }
  return { chain, rows };
}

/** 사슬의 첫 번호 칸. NULL이면 CSP처럼 읽지 않아 0(빈 사슬)이다. */
function chainStart(ctx: ClipReaderContext, column: string, cell: ClipSqliteValue | undefined): number {
  if (cell === null || cell === undefined) return 0;
  const value = readClipInteger(cell);
  if (value !== null) return value;
  ctx.warnings.add("semantic", "clip-brush-chain-invalid", `BrushStyleManager.${column}가 정수가 아니라 그 사슬을 비웠다`);
  return 0;
}

/** 이 캔버스의 `BrushStyleManager` 행(사슬의 첫 번호 둘). 없으면 경고하고 null. */
async function readManager(ctx: ClipReaderContext, canvasId: number): Promise<{ readonly styles: number; readonly graphs: number } | null> {
  const columns = await tableColumns(ctx, "BrushStyleManager");
  if (columns === null || !columns.has("MainId") || !columns.has("CanvasId") || !columns.has("FirstBrushStyle")) {
    ctx.warnings.add("semantic", "clip-brush-manager-missing", "BrushStyleManager 표나 그 MainId·CanvasId·FirstBrushStyle 열이 없어 브러시 설정을 찾지 못했다");
    return null;
  }
  const withGraphs = columns.has("FirstGraphData");
  const rows = await selectRows(ctx, {
    table: "BrushStyleManager",
    columns: [clipNumberColumn("MainId"), clipNumberColumn("FirstBrushStyle"), ...(withGraphs ? [clipNumberColumn("FirstGraphData")] : [])],
    where: { column: "CanvasId", in: [canvasId] },
    orderBy: "MainId",
    limit: 2,
  });
  const row = rows[0];
  if (row === undefined) {
    ctx.warnings.add("semantic", "clip-brush-manager-missing", `캔버스 ${canvasId}의 BrushStyleManager 행이 없어 브러시 설정을 찾지 못했다`);
    return null;
  }
  if (rows.length > 1) {
    ctx.warnings.add("semantic", "clip-brush-manager-ambiguous", `캔버스 ${canvasId}의 BrushStyleManager 행이 둘 이상이라 MainId가 가장 작은 행을 따랐다`);
  }
  return { styles: chainStart(ctx, "FirstBrushStyle", row[1]), graphs: withGraphs ? chainStart(ctx, "FirstGraphData", row[2]) : 0 };
}

/** 묶음 조회의 행 한도: 묶음의 `MainId`마다 표에 있는 행 수의 합. */
function batchLimit(batch: readonly number[], rows: ReadonlyMap<number, number>): number {
  return batch.reduce((sum, id) => sum + (rows.get(id) ?? 1), 0);
}

const effectorColumn = (name: string): ClipSqliteColumn => ({ name, limit: CLIP_BRUSH_EFFECTOR_READ_BYTES, textLimit: 0 });

/**
 * 벡터 객체가 가리키는 브러시 설정을 읽는다(`styleIds`, 0은 "설정 없음"이라 건너뛴다). 이 캔버스의 `BrushStyleManager` 행에서 시작하는 사슬에 든
 * 설정만 읽고(CSP처럼), 사슬에 없는 번호는 `clip-brush-style-unresolved`로 알린다. 효과 칸의 그래프는 그래프 사슬에서 찾는다. 판독기가 실패하면
 * `clip-brush-unreadable`을 남기고 그때까지 만든 설정만 돌려준다(중단 신호는 그대로 던진다).
 */
export async function readClipBrushStyles(
  ctx: ClipReaderContext,
  unsupported: ClipIssueList,
  canvasId: number,
  styleIds: Iterable<number>,
  options: ClipBrushReadOptions = {},
): Promise<Map<number, ClipBrushStyle>> {
  const limits = options.limits ?? CLIP_BRUSH_LIMITS;
  const pace = options.pace;
  const styles = new Map<number, ClipBrushStyle>();
  const wanted = [...new Set(styleIds)].filter((id) => id !== 0).sort((left, right) => left - right);
  if (wanted.length === 0) return styles;
  try {
    const manager = await readManager(ctx, canvasId);
    if (manager === null) return styles;
    const styleTable = await readChain(ctx, unsupported, "BrushStyle", manager.styles, limits);
    if (styleTable === null) return styles;
    const listed = wanted.filter((id) => styleTable.chain.has(id));
    for (const id of wanted) {
      if (styleTable.chain.has(id)) continue;
      const where = styleTable.rows.has(id) ? "BrushStyle 표에는 있지만 관리자 사슬 밖이라" : "BrushStyle 표에 없어";
      ctx.warnings.add("semantic", "clip-brush-style-unresolved", `벡터 객체가 가리키는 브러시 설정 ${id}가 ${where} CSP처럼 읽지 않았다`);
    }
    if (listed.length === 0) return styles;

    const columns = (await tableColumns(ctx, "BrushStyle")) ?? new Set<string>();
    const effectorNames = CLIP_BRUSH_EFFECTOR_COLUMNS.filter((name) => columns.has(name));
    const valueNames = CLIP_BRUSH_VALUE_COLUMNS.filter((name) => columns.has(name));
    const integerNames = CLIP_BRUSH_INTEGER_COLUMNS.filter((name) => columns.has(name));
    const request: ClipSqliteColumn[] = [
      clipNumberColumn("MainId"),
      ...effectorNames.map(effectorColumn),
      ...valueNames.map(clipNumberColumn),
      ...integerNames.map(clipNumberColumn),
    ];
    const raw = new Map<number, { effectors: Map<ClipBrushEffectorColumn, RawEffector | string>; values: Record<string, number>; integers: Record<string, number> }>();
    for (const batch of chunkClipIds(listed, CLIP_SQLITE_MAX_IN_VALUES)) {
      await pace?.();
      const found = await selectRows(ctx, { table: "BrushStyle", columns: request, where: { column: "MainId", in: batch }, orderBy: "MainId", limit: batchLimit(batch, styleTable.rows) });
      for (const row of found) {
        const id = readClipInteger(row[0]);
        if (id === null || raw.has(id) || !styleTable.chain.has(id)) continue;
        const effectors = new Map<ClipBrushEffectorColumn, RawEffector | string>();
        effectorNames.forEach((name, at) => {
          const cell = row[1 + at];
          effectors.set(name, cell === null || cell === undefined ? EMPTY_EFFECTOR : cell instanceof Uint8Array ? decodeEffector(cell) : "BLOB이 아니다");
        });
        const values: Record<string, number> = {};
        valueNames.forEach((name, at) => {
          const value = readClipNumber(row[1 + effectorNames.length + at]);
          if (value !== null) values[name] = value;
        });
        const integers: Record<string, number> = {};
        integerNames.forEach((name, at) => {
          const value = readClipInteger(row[1 + effectorNames.length + valueNames.length + at]);
          if (value !== null) integers[name] = value;
        });
        raw.set(id, { effectors, values, integers });
      }
    }

    const graphIds = new Set<number>();
    for (const style of raw.values()) {
      for (const effector of style.effectors.values()) {
        if (typeof effector === "string") continue;
        for (const [bit, id] of [
          [CLIP_BRUSH_EFFECTOR_FLAG.pressure, effector.pressureGraphId],
          [CLIP_BRUSH_EFFECTOR_FLAG.tilt, effector.tiltGraphId],
          [CLIP_BRUSH_EFFECTOR_FLAG.velocity, effector.velocityGraphId],
        ] as const) {
          if ((effector.flags & bit) !== 0 && id !== null) graphIds.add(id);
        }
      }
    }
    const graphs = await readGraphs(ctx, unsupported, manager.graphs, [...graphIds].sort((left, right) => left - right), limits, pace);
    const defaults = createClipBrushDefaultGraphs();
    for (const [id, style] of raw) {
      if (styles.size % CLIP_SQLITE_MAX_IN_VALUES === 0) await pace?.();
      const effectors = {} as Record<ClipBrushEffectorColumn, ClipBrushEffector | null>;
      for (const name of CLIP_BRUSH_EFFECTOR_COLUMNS) {
        const decoded = style.effectors.get(name) ?? EMPTY_EFFECTOR;
        if (typeof decoded === "string") {
          ctx.warnings.add("semantic", "clip-brush-effector-invalid", `브러시 설정 ${id}의 ${name}를 읽지 못해 null로 두었다: ${decoded}`);
          effectors[name] = null;
          continue;
        }
        effectors[name] = resolveEffector(decoded, graphs.loaded, defaults);
        for (const graphId of [decoded.pressureGraphId, decoded.tiltGraphId, decoded.velocityGraphId]) {
          if (graphId !== null && graphs.unlisted.has(graphId)) {
            ctx.warnings.add("semantic", "clip-brush-graph-missing", `브러시 설정 ${id}의 ${name}가 가리키는 그래프 ${graphId}가 그래프 사슬에 없어 CSP처럼 기본 곡선을 썼다`);
          }
        }
      }
      styles.set(id, { id, effectors, values: style.values, integers: style.integers });
    }
  } catch (error) {
    if (error instanceof ClipDocumentError && error.code === "reader-failed") {
      ctx.warnings.add("semantic", "clip-brush-unreadable", `브러시 설정을 끝까지 읽지 못했다: ${clipDiagnosticText(error.message, 200)}`);
      return styles;
    }
    throw error;
  }
  return styles;
}

/**
 * 효과가 가리키는 그래프를 그래프 사슬에서 읽는다. `loaded`는 읽은 그래프, `unlisted`는 사슬에 없는 번호다(둘 다 아니면 사슬에 있지만 풀지 못한
 * 그래프다. 셋 모두 효과는 기본 곡선을 쓴다).
 */
async function readGraphs(
  ctx: ClipReaderContext,
  unsupported: ClipIssueList,
  first: number,
  ids: readonly number[],
  limits: ClipBrushLimits,
  pace: (() => Promise<void>) | undefined,
): Promise<{ readonly loaded: ReadonlyMap<number, ClipBrushGraph>; readonly unlisted: ReadonlySet<number> }> {
  const loaded = new Map<number, ClipBrushGraph>();
  if (ids.length === 0) return { loaded, unlisted: new Set() };
  const table = first === 0 ? { chain: new Set<number>(), rows: new Map<number, number>() } : await readChain(ctx, unsupported, "BrushEffectorGraphData", first, limits);
  if (table === null) return { loaded, unlisted: new Set() };
  const listed = ids.filter((id) => table.chain.has(id));
  const unlisted = new Set(ids.filter((id) => !table.chain.has(id)));
  if (listed.length === 0) return { loaded, unlisted };
  const columns = (await tableColumns(ctx, "BrushEffectorGraphData")) ?? new Set<string>();
  const absent = ["ControlNumber", "ControlDataSize", "ControlPoints"].filter((name) => !columns.has(name));
  if (absent.length > 0) {
    ctx.warnings.add("semantic", "clip-brush-graph-invalid", `BrushEffectorGraphData에 ${absent.join(", ")} 열이 없어 그래프를 읽지 않고 기본 곡선을 썼다`);
    return { loaded, unlisted };
  }
  const request: ClipSqliteColumn[] = [
    clipNumberColumn("MainId"),
    clipNumberColumn("ControlNumber"),
    clipNumberColumn("ControlDataSize"),
    { name: "ControlPoints", limit: CLIP_BRUSH_GRAPH_READ_BYTES, textLimit: 0 },
  ];
  const seen = new Set<number>();
  for (const batch of chunkClipIds(listed, CLIP_SQLITE_MAX_IN_VALUES)) {
    await pace?.();
    const found = await selectRows(ctx, { table: "BrushEffectorGraphData", columns: request, where: { column: "MainId", in: batch }, orderBy: "MainId", limit: batchLimit(batch, table.rows) });
    for (const row of found) {
      const id = readClipInteger(row[0]);
      if (id === null || seen.has(id) || !table.chain.has(id)) continue;
      seen.add(id);
      const parsed = parseClipBrushGraph(id, row[1], row[2], row[3], CLIP_BRUSH_GRAPH_READ_BYTES);
      if (typeof parsed === "string") {
        ctx.warnings.add("semantic", "clip-brush-graph-invalid", `그래프 ${id}를 읽지 못해 이 그래프를 가리키는 효과는 기본 곡선을 썼다: ${parsed}`);
      } else if ("tooLarge" in parsed) {
        unsupported.add("resource", "clip-brush-graph-too-large", `그래프 ${id}의 점이 ${CLIP_BRUSH_GRAPH_READ_BYTES}바이트 밖까지 있어 읽지 않고 기본 곡선을 썼다`);
      } else {
        loaded.set(id, parsed);
      }
    }
  }
  return { loaded, unlisted };
}
