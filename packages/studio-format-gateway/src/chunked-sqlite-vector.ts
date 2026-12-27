/**
 * `.clip` 벡터 목록의 객체와 점을 해석한다. 사실의 출처와 근거 수준은 설계 문서 3.9절에 있다. 그리지는 않는다(획의 모양을 만드는 브러시 엔진은
 * 이 코덱의 범위 밖이다).
 *
 * 배치(빅엔디언): 객체가 이어 붙어 있고, 객체마다 머리(`headerSize` 바이트) 뒤에 점이 `pointCount`개(`pointSize` 바이트씩) 온다. 컨테이너 파서가
 * 외부 청크의 데이터 길이(u64)를 이미 떼므로 데이터는 첫 객체부터 시작한다. 길이가 남아 있는 입력(첫 u32가 0이고 둘째 u32가 나머지 길이)도
 * 받는다(머리 크기는 0일 수 없어 헷갈리지 않는다).
 *
 * 18차 개정: 곡선 종류와 2차·3차 베지에 점의 구간 조종점을 읽는다. 27차 개정: 점의 나머지 칸(+40~+87)을 요청받았을 때만 읽는다(`pointDetails`).
 *
 * 30차 개정: CLIP STUDIO PAINT 5.1.5(맥)가 객체를 쓰고 읽는 코드를 정적 분석해(R1) 머리를 다시 맞췄고 CELSYS 공식 샘플(R0)로 확인했다. 머리는
 * 크기 넷(머리·공통 머리·점·점 공통)과 점 수, 플래그, 외접 사각형, 색 둘, 불투명도의 공통 머리(R0는 72바이트, CSP 5.1.5는 +72의 u32를 더해 76)
 * 뒤에 종류별 칸(획 16·채움 4·말풍선 24바이트)이 온다. 종류는 목록이 정한다. 곡선 종류는 플래그 0x20·0x40·0x80 순서로 보고, 닫힌 모양은
 * 0x100이다. CSP는 크기를 검사하지 않는다(어긋나면 겹쳐 읽거나 멈추지 않는다). 이 판독기는 칸이 겹치거나 앞으로 나아가지 않는 크기를 만나면 그
 * 객체에서 멈추고 알린다. 큰 크기의 남는 바이트는 CSP처럼 건너뛴다.
 */

import {
  CLIP_VECTOR_EXTERNAL_BYTES,
  clipVectorDataCell,
  clipVectorListKey,
  readClipVectorListData,
  readClipVectorListRows,
  type ClipReaderContext,
  type ClipVectorDataCell,
  type ClipVectorListKey,
  type ClipVectorListRow,
  type ClipVectorListRows,
} from "./chunked-sqlite-document-reader";
import { CLIP_VECTOR_POINT_VALUE, ClipDocumentError } from "./chunked-sqlite-document-types";
import { clipDiagnosticText } from "./chunked-sqlite-issues";
import { readClipLayerCell, readClipVectorManagers } from "./chunked-sqlite-layer-cells";

import type {
  ClipSqliteValue,
  ClipVectorContent,
  ClipVectorCurve,
  ClipVectorList,
  ClipVectorObject,
  ClipVectorObjectKind,
  ClipVectorPointDetails,
  ClipVectorPoints,
} from "./chunked-sqlite-document-types";
import type { ClipIssueList } from "./chunked-sqlite-issues";
import type { ClipLayerVectorManager } from "./chunked-sqlite-layer-model";

/** 벡터 해석의 상한. */
export interface ClipVectorLimits {
  /** 목록 하나의 객체 수. 넘는 객체는 읽지 않고 알린다. */
  readonly maxObjectsPerList: number;
  /** 객체 하나의 점 수. 넘는 객체에서 목록 읽기를 멈추고 알린다. */
  readonly maxPointsPerObject: number;
}

export const CLIP_VECTOR_LIMITS: ClipVectorLimits = Object.freeze({
  maxObjectsPerList: 262_144,
  maxPointsPerObject: 1_048_576,
});

/** 한 목록을 풀 때 남은 문서 전체의 몫. */
export interface ClipVectorBudget {
  readonly objects: number;
  readonly points: number;
}

const UNLIMITED: ClipVectorBudget = Object.freeze({ objects: Number.POSITIVE_INFINITY, points: Number.POSITIVE_INFINITY });

export interface ClipVectorIssue {
  readonly code: string;
  readonly message: string;
}

/** 벡터 데이터 해석의 선택. */
export interface ClipVectorParseOptions {
  /** 참이면 점의 구간 사각형(+16~+31)과 나머지 칸(+40~+87)을 `points.details`에 싣는다(27차·30차 개정). 기본은 false(null). */
  readonly pointDetails?: boolean;
  /**
   * 객체 종류(30차 개정). CSP는 목록마다 종류가 정해져 있고 그 종류의 칸을 읽는다. 생략하면 머리 크기 - 공통 머리 크기가 16이면 획, 4면 채움,
   * 24면 말풍선으로 짐작하고 그 밖에는 종류별 칸을 읽지 않는다(null).
   */
  readonly kind?: ClipVectorObjectKind;
}

export interface ClipVectorParseResult {
  readonly objects: readonly ClipVectorObject[];
  /** 모든 객체의 점 수 합. */
  readonly pointCount: number;
  readonly issues: readonly ClipVectorIssue[];
}

/** 공통 머리에서 늘 읽는 앞부분(+0~+71): 크기 넷, 점 수, 플래그, 외접 사각형, 색 둘, 불투명도. */
const COMMON_HEAD_BYTES = 72;
/** 공통 머리가 이보다 작지 않으면 +72에 u32(`redraw`)가 있다(CSP 5.1.5는 76을 쓴다). 72와 76 사이는 칸이 겹친다. */
const REDRAW_HEAD_BYTES = 76;
/** 종류별 칸의 바이트 수(CSP 5.1.5의 쓰기·읽기 함수). */
const CLASS_BYTES: Readonly<Record<ClipVectorObjectKind, number>> = Object.freeze({ stroke: 16, fill: 4, balloon: 24 });
/** 머리 크기 - 공통 머리 크기로 종류를 짐작한다(종류를 받지 않았을 때만). */
const KIND_BY_CLASS_BYTES: ReadonlyMap<number, ClipVectorObjectKind> = new Map([
  [16, "stroke"],
  [4, "fill"],
  [24, "balloon"],
]);
/** 점의 공통 부분(+0~+87). CSP는 점 공통 크기와 상관없이 이만큼 읽는다. */
const COMMON_POINT_BYTES = 88;
/** 점 안의 자리: 구간 사각형(i32 × 4), 플래그, 필압, 나머지 칸의 실수 10개, 난수 상태, 끝 모양 카운터(27차 개정). */
const SEGMENT_BOUNDS_OFFSET = 16;
const POINT_FLAGS_OFFSET = 32;
const PRESSURE_OFFSET = 36;
const DETAIL_VALUES_OFFSET = 40;
const RANDOM_STATE_OFFSET = 80;
const TIP_COUNTER_OFFSET = 84;
/** CSP가 점을 읽을 때 모서리 방향을 0으로 두는 모서리 길이의 경계. */
const CORNER_EPSILON = 1e-8;
/** 곡선 종류별 점 꼬리의 조종점 실수 수(2차 베지에 (x, y) 하나, 3차 베지에 둘). */
const CONTROL_VALUES: Readonly<Record<ClipVectorCurve, number>> = Object.freeze({ polyline: 0, "quadratic-bezier": 2, "cubic-bezier": 4, spline: 0 });
const CLOSED_FLAG = 0x100;
const LENGTH_PREFIX_BYTES = 8;
const KIND_NAMES: Readonly<Record<ClipVectorObjectKind, string>> = Object.freeze({ stroke: "획", fill: "채움", balloon: "말풍선" });

/**
 * 점이 없는 객체가 함께 쓰는 빈 점 묶음을 만든다(객체마다 빈 타입 배열을 만들지 않아 메모리를 아낀다). 목록 하나를 풀 때마다 새로 만들어 그 목록의
 * 객체끼리만 함께 쓴다. 모듈 전역 하나를 쓰면 어느 결과의 버퍼를 `transfer`로 넘겼을 때 그 뒤 모든 결과의 빈 점 묶음이 떨어져 나간다.
 */
function emptyPoints(withDetails: boolean): ClipVectorPoints {
  const details = withDetails
    ? Object.freeze({ segmentBounds: new Int32Array(0), values: new Float32Array(0), randomState: new Uint32Array(0), tipCounter: new Int32Array(0) })
    : null;
  return Object.freeze({ count: 0, x: new Float64Array(0), y: new Float64Array(0), flags: new Uint32Array(0), pressure: new Float32Array(0), controls: null, details });
}

/** 곡선 종류: CSP가 점 종류를 고르는 순서(0x20, 0x40, 0x80, 그 밖은 꺾은선). */
function curveOf(flags: number): ClipVectorCurve {
  if ((flags & 0x20) !== 0) return "quadratic-bezier";
  if ((flags & 0x40) !== 0) return "cubic-bezier";
  if ((flags & 0x80) !== 0) return "spline";
  return "polyline";
}

function colorAt(view: DataView, at: number): { readonly r: number; readonly g: number; readonly b: number } {
  // 색 하나는 32비트 값의 상위 8비트다(S1 05).
  return { r: view.getUint32(at, false) >>> 24, g: view.getUint32(at + 4, false) >>> 24, b: view.getUint32(at + 8, false) >>> 24 };
}

/** 점의 구간 사각형과 나머지 칸을 읽는다(27차·30차 개정). 실수 칸은 점마다 `CLIP_VECTOR_POINT_VALUE.stride`개씩 이어 붙인다. */
function readPointDetails(view: DataView, start: number, count: number, pointSize: number): ClipVectorPointDetails {
  const stride = CLIP_VECTOR_POINT_VALUE.stride;
  const segmentBounds = new Int32Array(count * 4);
  const values = new Float32Array(count * stride);
  const randomState = new Uint32Array(count);
  const tipCounter = new Int32Array(count);
  for (let index = 0; index < count; index += 1) {
    const at = start + index * pointSize;
    for (let side = 0; side < 4; side += 1) segmentBounds[index * 4 + side] = view.getInt32(at + SEGMENT_BOUNDS_OFFSET + side * 4, false);
    for (let value = 0; value < stride; value += 1) values[index * stride + value] = view.getFloat32(at + DETAIL_VALUES_OFFSET + value * 4, false);
    // CSP는 점을 읽을 때 모서리 길이가 1e-8보다 작으면 모서리 방향을 0으로 둔다(NaN은 비교가 거짓이라 그대로다).
    if (values[index * stride + CLIP_VECTOR_POINT_VALUE.cornerLength]! < CORNER_EPSILON) {
      values[index * stride + CLIP_VECTOR_POINT_VALUE.cornerX] = 0;
      values[index * stride + CLIP_VECTOR_POINT_VALUE.cornerY] = 0;
    }
    randomState[index] = view.getUint32(at + RANDOM_STATE_OFFSET, false);
    tipCounter[index] = view.getInt32(at + TIP_COUNTER_OFFSET, false);
  }
  return { segmentBounds, values, randomState, tipCounter };
}

/** 점을 읽는다. 조종점은 점 시작 + `commonPointSize`에서 곡선 종류가 정한 수만큼 읽는다. 비유한 실수(NaN/Infinity)가 있으면 null을 돌려준다. */
function readPoints(view: DataView, start: number, count: number, pointSize: number, commonPointSize: number, controlValues: number, withDetails: boolean): ClipVectorPoints | null {
  const x = new Float64Array(count);
  const y = new Float64Array(count);
  const flags = new Uint32Array(count);
  const pressure = new Float32Array(count);
  const controls = controlValues > 0 ? new Float64Array(count * controlValues) : null;
  for (let index = 0; index < count; index += 1) {
    const at = start + index * pointSize;
    const vx = view.getFloat64(at, false);
    const vy = view.getFloat64(at + 8, false);
    const vp = view.getFloat32(at + PRESSURE_OFFSET, false);
    if (!Number.isFinite(vx) || !Number.isFinite(vy) || !Number.isFinite(vp)) return null;
    x[index] = vx;
    y[index] = vy;
    flags[index] = view.getUint32(at + POINT_FLAGS_OFFSET, false);
    pressure[index] = vp;
    if (controls !== null) {
      for (let value = 0; value < controlValues; value += 1) {
        const vc = view.getFloat64(at + commonPointSize + value * 8, false);
        if (!Number.isFinite(vc)) return null;
        controls[index * controlValues + value] = vc;
      }
    }
  }
  return { count, x, y, flags, pressure, controls, details: withDetails ? readPointDetails(view, start, count, pointSize) : null };
}

type ClassFields = Pick<ClipVectorObject, "brushStyleId" | "brushSize" | "fillStyleId" | "lineSize" | "balloonFlags" | "seed">;

const NO_CLASS_FIELDS: ClassFields = Object.freeze({ brushStyleId: null, brushSize: null, fillStyleId: null, lineSize: null, balloonFlags: null, seed: null });

/** 종류별 칸(`at` = 객체 시작 + 공통 머리 크기). CSP 5.1.5의 쓰기 함수와 읽기 함수가 같은 순서와 폭으로 다룬다. */
function classFields(view: DataView, at: number, kind: ClipVectorObjectKind | null): ClassFields {
  switch (kind) {
    case "stroke":
      return { ...NO_CLASS_FIELDS, brushStyleId: view.getUint32(at, false), brushSize: view.getFloat64(at + 4, false), seed: view.getUint32(at + 12, false) };
    case "fill":
      return { ...NO_CLASS_FIELDS, fillStyleId: view.getUint32(at, false) };
    case "balloon":
      return {
        brushStyleId: view.getUint32(at + 4, false),
        brushSize: null,
        fillStyleId: view.getUint32(at + 8, false),
        lineSize: view.getFloat64(at + 12, false),
        balloonFlags: view.getUint32(at, false),
        seed: view.getUint32(at + 20, false),
      };
    default:
      return NO_CLASS_FIELDS;
  }
}

/**
 * 벡터 목록 하나의 데이터를 객체 목록으로 푼다. 머리의 크기로 칸이 겹치거나 바이트가 모자라면 그 자리에서 멈추고, 앞에서 읽은 객체는 쓴다.
 * 좌표는 레이어 화소다(캔버스 위치는 `LayerOffsetX/Y`를 더한다). `budget`은 이 목록에서 읽을 수 있는 객체 수와 점 수의 상한이다(문서 전체의
 * 남은 몫). 넘는 객체부터 읽지 않고 알린다. 한도와 몫은 머리와 점의 바이트가 다 있는 객체에만 적용한다. 그래서 손상된 점 수나 한도 뒤의 망가진
 * 꼬리는 한도가 아니라 잘린 데이터·머리 오류로 알린다. 점 없는 객체들은 이 호출에서 만든 빈 점 묶음 하나를 함께 쓴다.
 *
 * 멈추는 머리(`clip-vector-header-unexpected`, 30차 개정): 공통 머리가 72보다 작거나 72와 76 사이, 머리가 공통 머리와 종류별 칸을 담지 못함, 점
 * 수가 음수, 점이 있는데 점 공통 크기가 88보다 작거나 점 크기가 점 공통 크기와 조종점을 담지 못함. CSP는 이런 머리를 검사하지 않고 칸을 겹쳐
 * 읽거나(크기가 작을 때) 같은 자리를 끝없이 다시 읽는다(나아가는 길이가 0 이하일 때). 점이 없는 객체의 점 크기와 점 공통 크기는 보지 않는다(CSP
 * 5.1.5는 0을 쓴다).
 */
export function parseClipVectorData(
  data: Uint8Array,
  limits: ClipVectorLimits = CLIP_VECTOR_LIMITS,
  budget: ClipVectorBudget = UNLIMITED,
  options: ClipVectorParseOptions = {},
): ClipVectorParseResult {
  const withDetails = options.pointDetails === true;
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const issues: ClipVectorIssue[] = [];
  const objects: ClipVectorObject[] = [];
  let pointCount = 0;
  let offset = 0;
  if (data.byteLength >= LENGTH_PREFIX_BYTES && view.getUint32(0, false) === 0 && view.getUint32(4, false) === data.byteLength - LENGTH_PREFIX_BYTES) {
    offset = LENGTH_PREFIX_BYTES;
  }
  const stop = (code: string, message: string): ClipVectorParseResult => {
    issues.push({ code, message: `객체 ${objects.length + 1}(위치 ${offset}): ${message}` });
    return { objects, pointCount, issues };
  };
  let empty: ClipVectorPoints | null = null;

  while (offset < data.byteLength) {
    const remaining = data.byteLength - offset;
    if (remaining < COMMON_HEAD_BYTES) return stop("clip-vector-data-truncated", `머리(${COMMON_HEAD_BYTES}바이트 이상)를 읽을 바이트가 ${remaining}바이트뿐이다`);
    // CSP처럼 크기와 점 수를 부호 있는 32비트로 읽는다.
    const headerSize = view.getInt32(offset, false);
    const commonSize = view.getInt32(offset + 4, false);
    const pointSize = view.getInt32(offset + 8, false);
    const commonPointSize = view.getInt32(offset + 12, false);
    const count = view.getInt32(offset + 16, false);
    const flags = view.getUint32(offset + 20, false);
    if (commonSize < COMMON_HEAD_BYTES || (commonSize > COMMON_HEAD_BYTES && commonSize < REDRAW_HEAD_BYTES)) {
      return stop("clip-vector-header-unexpected", `공통 머리 크기 ${commonSize}로는 칸이 겹친다(72이거나 76 이상이어야 한다)`);
    }
    const kind = options.kind ?? KIND_BY_CLASS_BYTES.get(headerSize - commonSize) ?? null;
    const classBytes = kind === null ? 0 : CLASS_BYTES[kind];
    if (headerSize < commonSize + classBytes) {
      const part = kind === null ? "" : `와 ${KIND_NAMES[kind]} 칸 ${classBytes}바이트`;
      return stop("clip-vector-header-unexpected", `머리 크기 ${headerSize}로는 공통 머리 ${commonSize}바이트${part}를 담지 못한다`);
    }
    if (count < 0) return stop("clip-vector-header-unexpected", `점 수 ${count}가 음수다`);
    const curve = curveOf(flags);
    const controlValues = CONTROL_VALUES[curve];
    if (count > 0 && (commonPointSize < COMMON_POINT_BYTES || pointSize < commonPointSize + controlValues * 8)) {
      return stop(
        "clip-vector-header-unexpected",
        `점 크기 ${pointSize}·점 공통 크기 ${commonPointSize}로는 점(공통 ${COMMON_POINT_BYTES}바이트와 조종점 ${controlValues * 8}바이트)이 겹친다`,
      );
    }
    if (remaining < headerSize) return stop("clip-vector-data-truncated", `머리 ${headerSize}바이트를 읽을 바이트가 ${remaining}바이트뿐이다`);
    // 점 수(i32) × 점 크기(i32)는 2^62보다 작아 남은 바이트(안전 정수)와의 비교가 틀리지 않는다. 점이 없으면 점 크기를 보지 않는다.
    const pointBytes = count === 0 ? 0 : count * pointSize;
    if (pointBytes > remaining - headerSize) {
      return stop("clip-vector-data-truncated", `점 ${count}개(${pointBytes}바이트)가 남은 ${remaining - headerSize}바이트를 넘는다`);
    }
    if (objects.length >= limits.maxObjectsPerList) {
      issues.push({ code: "clip-vector-objects-exceeded", message: `객체가 ${limits.maxObjectsPerList}개를 넘어 나머지는 읽지 않았다` });
      break;
    }
    if (objects.length >= budget.objects) return stop("clip-vector-object-budget-exceeded", "객체 수가 문서 한도를 넘어 이 객체부터 읽지 않았다");
    if (count > limits.maxPointsPerObject) {
      return stop("clip-vector-points-exceeded", `점이 ${count}개로 객체당 한도 ${limits.maxPointsPerObject}개를 넘어 이 객체부터 읽지 않았다`);
    }
    if (pointCount + count > budget.points) return stop("clip-vector-point-budget-exceeded", "점 수가 문서 한도를 넘어 이 객체부터 읽지 않았다");
    const opacity = view.getFloat64(offset + 64, false);
    const fields = classFields(view, offset + commonSize, kind);
    if (
      !Number.isFinite(opacity) ||
      (fields.brushSize !== null && !Number.isFinite(fields.brushSize)) ||
      (fields.lineSize !== null && !Number.isFinite(fields.lineSize))
    ) {
      return stop("clip-vector-data-invalid", "유한하지 않은 벡터 실수(NaN/Infinity)가 들어 있다");
    }
    const points = count === 0 ? (empty ??= emptyPoints(withDetails)) : readPoints(view, offset + headerSize, count, pointSize, commonPointSize, controlValues, withDetails);
    if (points === null) return stop("clip-vector-data-invalid", "점 좌표나 필압에 유한하지 않은 실수(NaN/Infinity)가 들어 있다");
    objects.push({
      kind,
      headerSize,
      commonSize,
      pointSize,
      commonPointSize,
      flags,
      curve,
      closed: (flags & CLOSED_FLAG) !== 0,
      bounds: { left: view.getInt32(offset + 24, false), top: view.getInt32(offset + 28, false), right: view.getInt32(offset + 32, false), bottom: view.getInt32(offset + 36, false) },
      mainColor: colorAt(view, offset + 40),
      subColor: colorAt(view, offset + 52),
      opacity,
      redraw: commonSize >= REDRAW_HEAD_BYTES ? view.getUint32(offset + COMMON_HEAD_BYTES, false) : null,
      ...fields,
      points,
    });
    pointCount += count;
    offset += headerSize + pointBytes;
  }
  return { objects, pointCount, issues };
}

// ---------------------------------------------------------------------------
// 가져오기 경로
// ---------------------------------------------------------------------------

/** 문서 하나에서 읽는 벡터 목록 행 수, 객체 수, 점 수와 인라인 목록 데이터를 따로 읽는 바이트 수의 상한. */
export interface ClipVectorDocumentLimits {
  /** `VectorObjectList`에서 받는 행 수. 연결 열이 가리키는 `MainId`로 온 행을 캔버스·레이어가 맞지 않아도 센다. */
  readonly maxLists: number;
  readonly maxObjects: number;
  readonly maxPoints: number;
  /**
   * 인라인 목록 데이터(외부 ID가 아닌 BLOB)를 따로 읽는 조회가 받는 바이트 수의 문서 전체 합(30차 개정). 조회 하나는 같은 `MainId`의 앞선 행
   * 칸까지 받을 수 있어 그 몫까지 센다. 넘는 목록은 읽지 않고 알린다(`clip-vector-inline-budget-exceeded`).
   */
  readonly maxInlineBytes: number;
}

export const CLIP_VECTOR_DOCUMENT_LIMITS: ClipVectorDocumentLimits = Object.freeze({
  maxLists: 65_536,
  maxObjects: 262_144,
  maxPoints: 4_194_304,
  maxInlineBytes: 268_435_456,
});

/** 외부 ID로 컨테이너의 외부 블록 데이터를 찾는다. 없으면 저장된 데이터가 없다(`absent`)고 단정할 수 있는지에 따라 `absent`나 `missing`이다. */
export type ClipVectorChunkLookup = (externalId: string) => { readonly kind: "found"; readonly data: Uint8Array } | { readonly kind: "absent" | "missing" };

/** 벡터 목록을 읽을 레이어: 결과 배열의 위치, `Layer.MainId`, 진단에 붙일 경로. */
export interface ClipVectorTarget {
  readonly index: number;
  readonly id: number;
  readonly path: string;
}

export interface ClipVectorReadOptions {
  readonly limits?: ClipVectorLimits;
  readonly documentLimits?: ClipVectorDocumentLimits;
  /** 목록 하나를 풀기 전마다 부른다(이벤트 루프 양보와 중단 확인). */
  readonly pace?: () => Promise<void>;
  /** 참이면 점의 나머지 칸을 싣는다(`ClipVectorParseOptions.pointDetails`). */
  readonly pointDetails?: boolean;
}

/** 한도 때문에 생긴 진단. 파일이 틀렸다는 뜻이 아니라서 `unsupported`의 resource로 보낸다. */
const RESOURCE_CODES: ReadonlySet<string> = new Set([
  "clip-vector-objects-exceeded",
  "clip-vector-points-exceeded",
  "clip-vector-object-budget-exceeded",
  "clip-vector-point-budget-exceeded",
]);
const BUDGET_CODES: ReadonlySet<string> = new Set(["clip-vector-object-budget-exceeded", "clip-vector-point-budget-exceeded"]);
/** 레이어 하나가 가지는 목록의 종류와 순서(CSP 벡터 관리자의 획·채움·말풍선 목록). */
const LIST_KINDS: readonly ClipVectorObjectKind[] = Object.freeze(["stroke", "fill", "balloon"]);
/** 옛 BLOB 목록 열(30차 개정, R1). 연결 열이 모두 NULL인 레이어의 목록 데이터를 이 칸에서 바로 읽는다. */
const STORED_COLUMNS: Readonly<Record<ClipVectorObjectKind, string>> = Object.freeze({
  stroke: "VectorNormalStroke",
  fill: "VectorNormalFill",
  balloon: "VectorNormalBalloon",
});
/** 옛 BLOB 목록 열이 글자일 때 받는 글자 수(외부 ID 칸과 같다). */
const STORED_TEXT_LIMIT = 1_024;
const NO_OBJECTS: readonly ClipVectorObject[] = Object.freeze([]);

function isReaderFailure(error: unknown): error is ClipDocumentError {
  return error instanceof ClipDocumentError && error.code === "reader-failed";
}

/** 연결 열로 목록을 찾는 레이어의 열쇠(0이 아닌 연결 열마다 하나, 되풀이는 뺀다). */
function listKeys(targets: readonly ClipVectorTarget[], managers: ReadonlyMap<number, ClipLayerVectorManager>): ClipVectorListKey[] {
  const keys: ClipVectorListKey[] = [];
  const seen = new Set<string>();
  for (const target of targets) {
    const manager = managers.get(target.id);
    if (manager?.source !== "index") continue;
    for (const kind of LIST_KINDS) {
      const id = manager.links[kind];
      if (id === null || id === 0) continue;
      const key = clipVectorListKey(id, target.id);
      if (seen.has(key)) continue;
      seen.add(key);
      keys.push({ id, layerId: target.id });
    }
  }
  return keys;
}

/**
 * 대상 레이어의 벡터 목록을 CSP처럼 찾아 객체로 푼다(30차 개정, R1). 레이어의 벡터 관리자(`ClipLayerRow.vectorManager`)가 없으면 결과에 없다
 * (`ClipLayer.vector`가 null). 관리자가 있으면 목록은 획·채움·말풍선 순서다.
 * - 연결 열 경로(연결 열 하나라도 NULL이 아님): 0이 아닌 연결 열마다 `MainId`·`CanvasId`·`LayerId`가 맞는 `VectorObjectList` 행을 찾는다. 행이
 *   없으면 목록이 없다(`clip-vector-list-missing`으로 묶어 알린다). 행의 `VectorData`가 NULL·빈 값이면 객체 없는 목록이다.
 * - 옛 열 경로(연결 열이 모두 NULL): 옛 BLOB 목록 열 셋에서 늘 목록 셋을 만든다(NULL·빈 칸은 객체 없는 목록).
 *
 * 목록 데이터 칸이 40바이트 BLOB이나 글자면 외부 블록의 ID다. 외부 블록이 없을 때는 컨테이너를 끝까지 읽었으면 저장된 데이터가 없는 것으로
 * (`clip-vector-external-absent`), 아니면 판정할 수 없는 것으로(`clip-vector-external-missing`) 알린다. 같은 종류로 같은 외부 블록을 가리키는
 * 목록이 여럿이면 한 번만 푼다. 그 밖의 BLOB은 칸의 바이트가 목록 데이터다(처음 받은 앞부분이 칸 전체가 아니면 따로 읽는다). 문서 전체의 객체
 * 수나 점 수가 한도를 넘으면 그 뒤에 풀어야 할 목록은 객체 없이 `truncated`로 둔다(저장된 데이터가 없는 목록과 이미 푼 블록을 가리키는 목록은
 * 몫이 들지 않아 그대로 읽는다). 결과는 대상의 `index`로 찾는다. 관리자나 목록 행을 읽다 판독기가 실패하면 빈 결과다.
 */
export async function readClipLayerVectors(
  ctx: ClipReaderContext,
  unsupported: ClipIssueList,
  canvasId: number,
  targets: readonly ClipVectorTarget[],
  lookup: ClipVectorChunkLookup,
  options: ClipVectorReadOptions = {},
): Promise<Map<number, ClipVectorContent>> {
  const limits = options.limits ?? CLIP_VECTOR_LIMITS;
  const documentLimits = options.documentLimits ?? CLIP_VECTOR_DOCUMENT_LIMITS;
  const contents = new Map<number, ClipVectorContent>();
  if (targets.length === 0) return contents;
  let managers: ReadonlyMap<number, ClipLayerVectorManager>;
  let listed: ClipVectorListRows;
  try {
    managers = await readClipVectorManagers(ctx, targets.map((target) => target.id));
    listed = await readClipVectorListRows(ctx, listKeys(targets, managers), canvasId, documentLimits.maxLists);
  } catch (error) {
    // 벡터 목록은 보조 정보다. 판독기가 실패해도 가져오기를 멈추지 않는다(중단 신호는 그대로 던진다).
    if (!isReaderFailure(error)) throw error;
    ctx.warnings.add("semantic", "clip-vector-lists-unreadable", `벡터 목록을 읽지 못해 벡터 객체를 읽지 않았다(vector는 null): ${clipDiagnosticText(error.message, 200)}`);
    return contents;
  }

  const parsedByChunk = new Map<string, ClipVectorParseResult>();
  let objectsRead = 0;
  let pointsRead = 0;
  let inlineRead = 0;
  let exhausted = false;

  const parse = async (data: Uint8Array, kind: ClipVectorObjectKind, where: string): Promise<ClipVectorParseResult> => {
    await options.pace?.();
    const parsed = parseClipVectorData(
      data,
      limits,
      { objects: documentLimits.maxObjects - objectsRead, points: documentLimits.maxPoints - pointsRead },
      { pointDetails: options.pointDetails === true, kind },
    );
    for (const issue of parsed.issues) {
      if (RESOURCE_CODES.has(issue.code)) unsupported.add("resource", issue.code, issue.message, where);
      else ctx.warnings.add("semantic", issue.code, issue.message, where);
    }
    if (parsed.issues.some((issue) => BUDGET_CODES.has(issue.code))) exhausted = true;
    objectsRead += parsed.objects.length;
    pointsRead += parsed.pointCount;
    return parsed;
  };

  /** `bytes`바이트까지 받는 조회를 인라인 몫 안에서 한다. 몫을 넘거나 판독기가 실패하면 알리고 null이다. */
  const readInline = async <T>(bytes: number, where: string, read: () => Promise<T>): Promise<{ readonly value: T } | null> => {
    if (bytes > documentLimits.maxInlineBytes - inlineRead) {
      unsupported.add(
        "resource",
        "clip-vector-inline-budget-exceeded",
        `인라인 벡터 데이터를 따로 읽는 몫(문서 전체 ${documentLimits.maxInlineBytes}바이트)을 넘어 이 목록(${bytes}바이트까지 받는 조회)은 읽지 않았다`,
        where,
      );
      return null;
    }
    inlineRead += bytes;
    try {
      return { value: await read() };
    } catch (error) {
      if (!isReaderFailure(error)) throw error;
      ctx.warnings.add("semantic", "clip-vector-inline-unreadable", `인라인 벡터 데이터를 읽지 못했다: ${clipDiagnosticText(error.message, 200)}`, where);
      return null;
    }
  };

  const deferredRow = async (row: ClipVectorListRow, byteLength: number, where: string): Promise<Uint8Array | null> => {
    const read = await readInline((row.ordinal + 1) * byteLength, where, () => readClipVectorListData(ctx, row, canvasId, byteLength));
    if (read === null) return null;
    if (read.value === null) {
      ctx.warnings.add("semantic", "clip-vector-inline-unreadable", "인라인 벡터 데이터를 다시 읽은 행이 처음 찾은 행과 맞지 않아 읽지 않았다", where);
    }
    return read.value;
  };

  /** 옛 BLOB 목록 열의 칸(`length`바이트)을 읽는다. 읽지 못하면 알리고 null이다. */
  const storedCell = async (layerId: number, column: string, length: number, where: string): Promise<ClipVectorDataCell | null> => {
    const bytes = length === CLIP_VECTOR_EXTERNAL_BYTES ? 0 : length;
    const read = await readInline(bytes, where, async () => {
      let value: ClipSqliteValue | undefined;
      await readClipLayerCell(ctx, "옛 벡터 목록 열", { name: column, limit: length, textLimit: STORED_TEXT_LIMIT }, [layerId], 1, (_id, cell) => {
        value = cell;
      });
      return value;
    });
    if (read === null) return null;
    const cell = read.value === undefined ? null : clipVectorDataCell(read.value, length, length);
    if (cell === null || cell.kind === "deferred") {
      ctx.warnings.add("semantic", "clip-vector-inline-unreadable", `${column} 칸을 다시 읽지 못했거나 레이어 행에서 잰 길이(${length}바이트)와 달라 읽지 않았다`, where);
      return null;
    }
    return cell;
  };

  const resolve = async (
    kind: ClipVectorObjectKind,
    id: number | null,
    cell: ClipVectorDataCell,
    where: string,
    readDeferred: (byteLength: number) => Promise<Uint8Array | null>,
  ): Promise<ClipVectorList> => {
    const list = (objects: readonly ClipVectorObject[], pointCount: number, truncated: boolean): ClipVectorList => ({ id, role: kind, objects, pointCount, truncated });
    // 몫이 들지 않는 판정(빈 칸, 수, 이미 푼 블록, 없는 외부 블록)을 몫이 바닥났는지보다 먼저 본다.
    switch (cell.kind) {
      case "empty":
        return list(NO_OBJECTS, 0, false);
      case "invalid":
        ctx.warnings.add("semantic", "clip-vector-data-invalid", "목록 데이터 칸이 BLOB·글자가 아니라 수라서 읽지 않았다", where);
        return list(NO_OBJECTS, 0, true);
      case "external": {
        const chunkKey = `${kind}:${cell.externalId.toLowerCase()}`;
        const cached = parsedByChunk.get(chunkKey);
        if (cached !== undefined) return list(cached.objects, cached.pointCount, cached.issues.length > 0);
        const found = lookup(cell.externalId);
        if (found.kind !== "found") {
          if (found.kind === "absent") {
            ctx.warnings.add("semantic", "clip-vector-external-absent", "외부 블록이 컨테이너에 없어 저장된 벡터 데이터가 없는 것으로 보았다", where);
          } else {
            ctx.warnings.add("semantic", "clip-vector-external-missing", "외부 블록이 컨테이너에 없다. 컨테이너를 끝까지 읽지 못해 데이터가 없는지 판정할 수 없다", where);
          }
          return list(NO_OBJECTS, 0, found.kind === "missing");
        }
        if (exhausted) return list(NO_OBJECTS, 0, true);
        const parsed = await parse(found.data, kind, where);
        parsedByChunk.set(chunkKey, parsed);
        return list(parsed.objects, parsed.pointCount, parsed.issues.length > 0);
      }
      case "inline":
      case "deferred": {
        if (exhausted) return list(NO_OBJECTS, 0, true);
        const data = cell.kind === "inline" ? cell.data : await readDeferred(cell.byteLength);
        if (data === null) return list(NO_OBJECTS, 0, true);
        const parsed = await parse(data, kind, where);
        return list(parsed.objects, parsed.pointCount, parsed.issues.length > 0);
      }
    }
  };

  let missingLists = 0;
  let truncatedLayers = 0;
  const seen = new Set<number>();
  for (const target of targets) {
    const manager = managers.get(target.id);
    if (manager === undefined || seen.has(target.id)) continue;
    seen.add(target.id);
    const lists: ClipVectorList[] = [];
    let listsTruncated = false;
    for (const kind of LIST_KINDS) {
      if (manager.source === "index") {
        const id = manager.links[kind];
        if (id === null || id === 0) continue;
        const key = clipVectorListKey(id, target.id);
        const row = listed.rows.get(key);
        if (row === undefined) {
          if (listed.incomplete.has(key)) listsTruncated = true;
          else if (!listed.unreadable) missingLists += 1;
          continue;
        }
        const where = `${target.path} ${KIND_NAMES[kind]} 목록 ${id}`;
        lists.push(await resolve(kind, id, row.cell, where, (byteLength) => deferredRow(row, byteLength, where)));
        continue;
      }
      const length = manager.stored[kind];
      const column = STORED_COLUMNS[kind];
      const where = `${target.path} ${KIND_NAMES[kind]} 목록(${column})`;
      if (length === null || length === 0) {
        lists.push({ id: null, role: kind, objects: NO_OBJECTS, pointCount: 0, truncated: false });
        continue;
      }
      // 외부 ID 칸(40바이트)은 이미 푼 블록이거나 없는 블록일 수 있어 몫이 바닥나도 읽는다.
      const cell = exhausted && length !== CLIP_VECTOR_EXTERNAL_BYTES ? null : await storedCell(target.id, column, length, where);
      lists.push(cell === null ? { id: null, role: kind, objects: NO_OBJECTS, pointCount: 0, truncated: true } : await resolve(kind, null, cell, where, async () => null));
    }
    if (listsTruncated) truncatedLayers += 1;
    contents.set(target.index, { vectorType: manager.type, source: manager.source, lists, listsTruncated });
  }
  if (missingLists > 0) {
    ctx.warnings.add(
      "semantic",
      "clip-vector-list-missing",
      listed.tableMissing
        ? `VectorObjectList 표가 없어 레이어의 연결 열이 가리키는 벡터 목록 ${missingLists}개가 없다(CSP도 목록을 만들지 않는다)`
        : `레이어의 연결 열이 가리키는 VectorObjectList 행(MainId·CanvasId·LayerId가 맞는 행)이 없는 벡터 목록 ${missingLists}개는 읽지 않았다(CSP도 목록을 만들지 않는다)`,
    );
  }
  if (truncatedLayers > 0) {
    unsupported.add(
      "resource",
      "clip-vector-document-limit",
      `VectorObjectList 행이 ${documentLimits.maxLists}개를 넘어 찾지 못한 벡터 목록이 있다(레이어 ${truncatedLayers}개는 listsTruncated)`,
    );
  }
  return contents;
}
