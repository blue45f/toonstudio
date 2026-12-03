/**
 * `.clip` 벡터 목록(`VectorObjectList.VectorData`가 가리키는 외부 청크)의 객체와 점을 해석한다. 사실의 출처와 근거 수준은 설계 문서
 * 3.9절에 있다. 그리지는 않는다(획의 모양을 만드는 브러시 엔진은 공개되지 않았고 이 코덱의 범위 밖이다).
 *
 * 배치(빅엔디언): 객체가 이어 붙어 있고, 객체마다 머리(`headerSize` 바이트) 뒤에 점이 `pointCount`개(`pointSize` 바이트씩) 온다.
 * 컨테이너 파서가 외부 청크의 데이터 길이(u64)를 이미 떼므로 데이터는 첫 객체부터 시작한다. 길이가 남아 있는 입력(첫 u32가 0이고 둘째 u32가
 * 나머지 길이)도 받는다(머리 크기는 0일 수 없어 헷갈리지 않는다).
 *
 * 18차 개정: 곡선 종류(플래그 0x10·0x20·0x40·0x80)와 104·120바이트 점의 구간 조종점을 읽는다. 비트를 보는 순서는 CLIP STUDIO PAINT 5.1.5(맥)의
 * 구간 계산 함수를 정적 분석해 알았고(R1), 조종점이 다음 점까지의 구간에 속한다는 것은 CELSYS 공식 샘플(R0)로 맞춰 보았다.
 *
 * 27차 개정: 점의 나머지 칸(+40~+87)을 요청받았을 때만 읽는다(`pointDetails`). 칸의 뜻은 CSP가 점을 저장하고 구간을 그리는 코드(R1)와 R0의 분포로
 * 정했다(`CLIP_VECTOR_POINT_VALUE`).
 */

import { readClipVectorListRows, type ClipReaderContext, type ClipVectorListRow, type ClipVectorListRows } from "./chunked-sqlite-document-reader";
import { CLIP_VECTOR_POINT_VALUE, ClipDocumentError } from "./chunked-sqlite-document-types";
import { clipDiagnosticText } from "./chunked-sqlite-issues";
import { readClipVectorLinks } from "./chunked-sqlite-layer-cells";

import type { ClipVectorContent, ClipVectorCurve, ClipVectorList, ClipVectorObject, ClipVectorPointDetails, ClipVectorPoints } from "./chunked-sqlite-document-types";
import type { ClipIssueList } from "./chunked-sqlite-issues";
import type { ClipLayerVectorLinks } from "./chunked-sqlite-layer-model";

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
  /** 참이면 점의 나머지 칸(+40~+87)을 `points.details`에 싣는다(27차 개정). 기본은 false(null). */
  readonly pointDetails?: boolean;
}

export interface ClipVectorParseResult {
  readonly objects: readonly ClipVectorObject[];
  /** 모든 객체의 점 수 합. */
  readonly pointCount: number;
  readonly issues: readonly ClipVectorIssue[];
}

/** 머리의 공통 부분(+0~+71). 브러시 설정은 +72부터다. */
const COMMON_HEADER_BYTES = 72;
/** 머리 +4와 +12에 늘 오는 값(S1 05, S2의 머리 네 값 `(88, 72, 88, 88)`과 같다). */
const HEADER_MARK_4 = 72;
const HEADER_MARK_12 = 88;
const KNOWN_HEADER_SIZES: ReadonlySet<number> = new Set([76, 88, 92, 96]);
/**
 * 점은 x·y(f64), 구간 외접 사각형(i32 × 4), 플래그(u32), 필압(f32)까지 앞 40바이트를 읽고, 104·120이면 +88부터 조종점을 읽는다. 요청받으면
 * +40~+76의 실수 10개와 +80(u32)·+84(i32)도 읽는다(27차 개정).
 */
const KNOWN_POINT_SIZES: ReadonlySet<number> = new Set([88, 104, 120]);
/** 나머지 칸이 시작하는 점 안의 자리와 정수 둘의 자리(27차 개정). */
const DETAIL_VALUES_OFFSET = 40;
const RANDOM_STATE_OFFSET = 80;
const TIP_COUNTER_OFFSET = 84;
/** 조종점이 시작하는 점 안의 자리. 그 뒤가 104바이트 점은 실수 둘(조종점 하나), 120바이트 점은 실수 넷(둘)이다. */
const CONTROL_OFFSET = 88;
const CLOSED_FLAG = 0x1000;
/** 곡선 종류 비트. CSP의 구간 계산 함수는 0x80, 0x40, 0x10, 0x20 순서로 보고 처음 있는 비트를 따른다(R1). */
const CURVE_BITS: readonly (readonly [number, ClipVectorCurve])[] = [
  [0x80, "spline"],
  [0x40, "cubic-bezier"],
  [0x10, "polyline"],
  [0x20, "quadratic-bezier"],
];
const LENGTH_PREFIX_BYTES = 8;

/** 머리 크기 96의 도형 종류(S1 05). */
export const CLIP_VECTOR_SHAPE_TYPES = Object.freeze({ balloon: 0x130, tail: Object.freeze([0x111, 0x311]), frame: 0x410 });

/**
 * 플래그와 상관없이 닫힌 모양인 도형 종류. S1 05: 말풍선은 0x1000 비트가 없어도(타원 0x188) 모두 닫힌 모양으로 그리고, 같은 레이어의 말풍선과
 * 꼬리는 안쪽을 보조 색으로 채워 합친다. S1 03: 컷 틀의 마스크는 닫힌 틀 경로의 안쪽이다.
 */
const CLOSED_SHAPE_TYPES: ReadonlySet<number> = new Set([CLIP_VECTOR_SHAPE_TYPES.balloon, ...CLIP_VECTOR_SHAPE_TYPES.tail, CLIP_VECTOR_SHAPE_TYPES.frame]);

/**
 * 점이 없는 객체가 함께 쓰는 빈 점 묶음을 만든다(객체마다 빈 타입 배열을 만들지 않아 메모리를 아낀다). 목록 하나를 풀 때마다 새로 만들어 그 목록의
 * 객체끼리만 함께 쓴다. 모듈 전역 하나를 쓰면 어느 결과의 버퍼를 `transfer`로 넘겼을 때 그 뒤 모든 결과의 빈 점 묶음이 떨어져 나간다.
 */
function emptyPoints(withDetails: boolean): ClipVectorPoints {
  const details = withDetails ? Object.freeze({ values: new Float32Array(0), randomState: new Uint32Array(0), tipCounter: new Int32Array(0) }) : null;
  return Object.freeze({ count: 0, x: new Float64Array(0), y: new Float64Array(0), flags: new Uint32Array(0), pressure: new Float32Array(0), controls: null, details });
}

function curveOf(flags: number): ClipVectorCurve | null {
  for (const [bit, curve] of CURVE_BITS) if ((flags & bit) !== 0) return curve;
  return null;
}

function colorAt(view: DataView, at: number): { readonly r: number; readonly g: number; readonly b: number } {
  // 색 하나는 32비트 값의 상위 8비트다(S1 05).
  return { r: view.getUint32(at, false) >>> 24, g: view.getUint32(at + 4, false) >>> 24, b: view.getUint32(at + 8, false) >>> 24 };
}

/** 점의 나머지 칸(+40~+87)을 읽는다(27차 개정). 실수 칸은 점마다 `CLIP_VECTOR_POINT_VALUE.stride`개씩 이어 붙인다. */
function readPointDetails(view: DataView, start: number, count: number, pointSize: number): ClipVectorPointDetails {
  const stride = CLIP_VECTOR_POINT_VALUE.stride;
  const values = new Float32Array(count * stride);
  const randomState = new Uint32Array(count);
  const tipCounter = new Int32Array(count);
  for (let index = 0; index < count; index += 1) {
    const at = start + index * pointSize;
    for (let value = 0; value < stride; value += 1) values[index * stride + value] = view.getFloat32(at + DETAIL_VALUES_OFFSET + value * 4, false);
    randomState[index] = view.getUint32(at + RANDOM_STATE_OFFSET, false);
    tipCounter[index] = view.getInt32(at + TIP_COUNTER_OFFSET, false);
  }
  return { values, randomState, tipCounter };
}

function readPoints(view: DataView, start: number, count: number, pointSize: number, withDetails: boolean): ClipVectorPoints {
  const x = new Float64Array(count);
  const y = new Float64Array(count);
  const flags = new Uint32Array(count);
  const pressure = new Float32Array(count);
  // 점 하나의 조종점 실수 수: 88바이트 점은 0, 104는 2, 120은 4.
  const perPoint = (pointSize - CONTROL_OFFSET) / 8;
  const controls = perPoint > 0 ? new Float64Array(count * perPoint) : null;
  for (let index = 0; index < count; index += 1) {
    const at = start + index * pointSize;
    x[index] = view.getFloat64(at, false);
    y[index] = view.getFloat64(at + 8, false);
    flags[index] = view.getUint32(at + 32, false);
    pressure[index] = view.getFloat32(at + 36, false);
    if (controls !== null) {
      for (let value = 0; value < perPoint; value += 1) controls[index * perPoint + value] = view.getFloat64(at + CONTROL_OFFSET + value * 8, false);
    }
  }
  return { count, x, y, flags, pressure, controls, details: withDetails ? readPointDetails(view, start, count, pointSize) : null };
}

/**
 * 머리 크기별 브러시 설정. 88과 96은 S1이 확인했다고 적었고 92·76은 추측이라 풀지 않는다(null). 96은 도형 종류(말풍선 0x130, 꼬리 0x111·0x311,
 * 컷 틀 0x410)를 담는다.
 */
function brushFields(view: DataView, at: number, headerSize: number): Pick<ClipVectorObject, "brushStyleId" | "brushSize" | "shapeType" | "shapeBrushStyleIds" | "lineSize"> {
  if (headerSize === 88) {
    return { brushStyleId: view.getUint32(at + 72, false), brushSize: view.getFloat64(at + 76, false), shapeType: null, shapeBrushStyleIds: null, lineSize: null };
  }
  if (headerSize === 96) {
    return {
      brushStyleId: null,
      brushSize: null,
      shapeType: view.getUint32(at + 72, false),
      shapeBrushStyleIds: [view.getUint32(at + 76, false), view.getUint32(at + 80, false)],
      lineSize: view.getFloat64(at + 84, false),
    };
  }
  return { brushStyleId: null, brushSize: null, shapeType: null, shapeBrushStyleIds: null, lineSize: null };
}

/**
 * 벡터 목록 하나의 데이터를 객체 목록으로 푼다. 머리가 명세와 맞지 않거나 바이트가 모자라면 그 자리에서 멈추고, 앞에서 읽은 객체는 쓴다.
 * 좌표는 레이어 화소다(캔버스 위치는 `LayerOffsetX/Y`를 더한다). `budget`은 이 목록에서 읽을 수 있는 객체 수와 점 수의 상한이다(문서 전체의
 * 남은 몫). 넘는 객체부터 읽지 않고 알린다. 한도와 몫은 머리와 점의 바이트가 다 있는 객체에만 적용한다. 그래서 손상된 점 수나 한도 뒤의 망가진
 * 꼬리는 한도가 아니라 잘린 데이터·머리 오류로 알린다. 점 없는 객체들은 이 호출에서 만든 빈 점 묶음 하나를 함께 쓴다.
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
    if (remaining < COMMON_HEADER_BYTES) return stop("clip-vector-data-truncated", `머리(${COMMON_HEADER_BYTES}바이트 이상)를 읽을 바이트가 ${remaining}바이트뿐이다`);
    const headerSize = view.getUint32(offset, false);
    const pointSize = view.getUint32(offset + 8, false);
    if (view.getUint32(offset + 4, false) !== HEADER_MARK_4 || view.getUint32(offset + 12, false) !== HEADER_MARK_12) {
      return stop("clip-vector-header-unexpected", `머리 +4·+12가 명세의 ${HEADER_MARK_4}·${HEADER_MARK_12}가 아니다`);
    }
    if (!KNOWN_HEADER_SIZES.has(headerSize)) return stop("clip-vector-header-unexpected", `머리 크기 ${headerSize}는 명세에 없다(76·88·92·96)`);
    if (!KNOWN_POINT_SIZES.has(pointSize)) return stop("clip-vector-header-unexpected", `점 크기 ${pointSize}는 명세에 없다(88·104·120)`);
    if (remaining < headerSize) return stop("clip-vector-data-truncated", `머리 ${headerSize}바이트를 읽을 바이트가 ${remaining}바이트뿐이다`);
    const count = view.getUint32(offset + 16, false);
    // 점 수(u32) × 점 크기(최대 120)는 안전 정수 범위 안이다.
    const pointBytes = count * pointSize;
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
    const flags = view.getUint32(offset + 20, false);
    const brush = brushFields(view, offset, headerSize);
    objects.push({
      headerSize,
      pointSize,
      flags,
      curve: curveOf(flags),
      closed: (flags & CLOSED_FLAG) !== 0 || (brush.shapeType !== null && CLOSED_SHAPE_TYPES.has(brush.shapeType)),
      bounds: { left: view.getInt32(offset + 24, false), top: view.getInt32(offset + 28, false), right: view.getInt32(offset + 32, false), bottom: view.getInt32(offset + 36, false) },
      mainColor: colorAt(view, offset + 40),
      subColor: colorAt(view, offset + 52),
      opacity: view.getFloat64(offset + 64, false),
      ...brush,
      points: count === 0 ? (empty ??= emptyPoints(withDetails)) : readPoints(view, offset + headerSize, count, pointSize, withDetails),
    });
    pointCount += count;
    offset += headerSize + pointBytes;
  }
  return { objects, pointCount, issues };
}

// ---------------------------------------------------------------------------
// 가져오기 경로
// ---------------------------------------------------------------------------

/** 문서 하나에서 읽는 벡터 목록 수, 객체 수, 점 수의 상한. */
export interface ClipVectorDocumentLimits {
  readonly maxLists: number;
  readonly maxObjects: number;
  readonly maxPoints: number;
}

export const CLIP_VECTOR_DOCUMENT_LIMITS: ClipVectorDocumentLimits = Object.freeze({ maxLists: 65_536, maxObjects: 262_144, maxPoints: 4_194_304 });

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

const NO_LINKS: ClipLayerVectorLinks = Object.freeze({ stroke: null, fill: null, balloon: null });

/** 한도 때문에 생긴 진단. 파일이 틀렸다는 뜻이 아니라서 `unsupported`의 resource로 보낸다. */
const RESOURCE_CODES: ReadonlySet<string> = new Set([
  "clip-vector-objects-exceeded",
  "clip-vector-points-exceeded",
  "clip-vector-object-budget-exceeded",
  "clip-vector-point-budget-exceeded",
]);
const BUDGET_CODES: ReadonlySet<string> = new Set(["clip-vector-object-budget-exceeded", "clip-vector-point-budget-exceeded"]);

function roleOf(listId: number, links: ClipLayerVectorLinks): ClipVectorList["role"] {
  if (links.stroke === listId) return "stroke";
  if (links.fill === listId) return "fill";
  if (links.balloon === listId) return "balloon";
  return "other";
}

/**
 * 대상 레이어에 딸린 벡터 목록을 읽어 객체로 푼다. 목록의 데이터는 외부 블록에 있다. 외부 블록이 없을 때는 컨테이너를 끝까지 읽었으면 저장된
 * 데이터가 없는 것으로(`clip-vector-external-absent`), 아니면 판정할 수 없는 것으로(`clip-vector-external-missing`) 알린다. 같은 외부 블록을
 * 가리키는 목록이 여럿이면 한 번만 풀고 결과를 함께 쓴다. 문서 전체의 객체 수나 점 수가 한도를 넘으면 그 뒤에 풀어야 할 목록은 객체 없이
 * `truncated`로 둔다(저장된 데이터가 없는 목록과 이미 푼 블록을 가리키는 목록은 몫이 들지 않아 그대로 읽는다). 결과는 대상의 `index`로 찾는다. 목록 행이 없는 레이어와 판독기가 실패한 경우는 결과에 없다(`ClipLayer.vector`가 null).
 */
export async function readClipLayerVectors(
  ctx: ClipReaderContext,
  unsupported: ClipIssueList,
  targets: readonly ClipVectorTarget[],
  lookup: ClipVectorChunkLookup,
  options: ClipVectorReadOptions = {},
): Promise<Map<number, ClipVectorContent>> {
  const limits = options.limits ?? CLIP_VECTOR_LIMITS;
  const documentLimits = options.documentLimits ?? CLIP_VECTOR_DOCUMENT_LIMITS;
  const contents = new Map<number, ClipVectorContent>();
  if (targets.length === 0) return contents;
  let listed: ClipVectorListRows;
  let links: ReadonlyMap<number, ClipLayerVectorLinks>;
  try {
    listed = await readClipVectorListRows(ctx, targets.map((target) => target.id), documentLimits.maxLists);
    links = await readClipVectorLinks(ctx, [...new Set(listed.rows.map((row) => row.layerId))]);
  } catch (error) {
    // 벡터 목록은 보조 정보다. 판독기가 실패해도 가져오기를 멈추지 않는다(중단 신호는 그대로 던진다).
    if (error instanceof ClipDocumentError && error.code === "reader-failed") {
      ctx.warnings.add("semantic", "clip-vector-lists-unreadable", `벡터 목록을 읽지 못해 벡터 객체를 읽지 않았다(vector는 null): ${clipDiagnosticText(error.message, 200)}`);
      return contents;
    }
    throw error;
  }
  const incomplete = new Set(listed.incompleteLayerIds);
  if (incomplete.size > 0) {
    unsupported.add(
      "resource",
      "clip-vector-document-limit",
      `벡터 목록이 ${documentLimits.maxLists}개를 넘었거나 다 읽었는지 알 수 없어 그 뒤의 목록은 읽지 않았다(레이어 ${incomplete.size}개는 listsTruncated)`,
    );
  }
  const rowsByLayer = new Map<number, ClipVectorListRow[]>();
  for (const row of listed.rows) {
    const rows = rowsByLayer.get(row.layerId);
    if (rows === undefined) rowsByLayer.set(row.layerId, [row]);
    else rows.push(row);
  }

  const parsedByChunk = new Map<string, ClipVectorParseResult>();
  let objectsRead = 0;
  let pointsRead = 0;
  let exhausted = false;
  const seen = new Set<number>();
  for (const target of targets) {
    const rows = rowsByLayer.get(target.id);
    const listsTruncated = incomplete.has(target.id);
    if ((rows === undefined && !listsTruncated) || seen.has(target.id)) continue;
    seen.add(target.id);
    const lists: ClipVectorList[] = [];
    for (const row of rows ?? []) {
      const role = roleOf(row.id, links.get(target.id) ?? NO_LINKS);
      const where = `${target.path} 벡터 목록 ${row.id}`;
      const empty = (truncated: boolean): ClipVectorList => ({ id: row.id, role, objects: [], pointCount: 0, truncated });
      // 몫이 들지 않는 판정(숫자 VectorData, 저장된 데이터 없음, 이미 푼 블록, 없는 외부 블록)을 몫이 바닥났는지보다 먼저 본다.
      if (row.externalIdInvalid) {
        ctx.warnings.add("semantic", "clip-vector-external-invalid", "VectorData가 외부 ID(글자·BLOB)가 아니라 숫자라서 읽지 않았다", where);
        lists.push(empty(true));
        continue;
      }
      if (row.externalId === null) {
        lists.push(empty(false));
        continue;
      }
      const chunkKey = row.externalId.toLowerCase();
      const cached = parsedByChunk.get(chunkKey);
      if (cached !== undefined) {
        lists.push({ id: row.id, role, objects: cached.objects, pointCount: cached.pointCount, truncated: cached.issues.length > 0 });
        continue;
      }
      const found = lookup(row.externalId);
      if (found.kind !== "found") {
        if (found.kind === "absent") {
          ctx.warnings.add("semantic", "clip-vector-external-absent", "외부 블록이 컨테이너에 없어 저장된 벡터 데이터가 없는 것으로 보았다", where);
        } else {
          ctx.warnings.add("semantic", "clip-vector-external-missing", "외부 블록이 컨테이너에 없다. 컨테이너를 끝까지 읽지 못해 데이터가 없는지 판정할 수 없다", where);
        }
        lists.push(empty(found.kind === "missing"));
        continue;
      }
      if (exhausted) {
        lists.push(empty(true));
        continue;
      }
      await options.pace?.();
      const parsed = parseClipVectorData(
        found.data,
        limits,
        { objects: documentLimits.maxObjects - objectsRead, points: documentLimits.maxPoints - pointsRead },
        { pointDetails: options.pointDetails === true },
      );
      parsedByChunk.set(chunkKey, parsed);
      for (const issue of parsed.issues) {
        if (RESOURCE_CODES.has(issue.code)) unsupported.add("resource", issue.code, issue.message, where);
        else ctx.warnings.add("semantic", issue.code, issue.message, where);
      }
      if (parsed.issues.some((issue) => BUDGET_CODES.has(issue.code))) exhausted = true;
      objectsRead += parsed.objects.length;
      pointsRead += parsed.pointCount;
      lists.push({ id: row.id, role, objects: parsed.objects, pointCount: parsed.pointCount, truncated: parsed.issues.length > 0 });
    }
    contents.set(target.index, { lists, listsTruncated });
  }
  return contents;
}
