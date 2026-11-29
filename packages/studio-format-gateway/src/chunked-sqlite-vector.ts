/**
 * `.clip` 벡터 목록(`VectorObjectList.VectorData`가 가리키는 외부 청크)의 객체와 점을 해석한다. 사실의 출처와 근거 수준은 설계 문서
 * 3.9절에 있다. 그리지는 않는다(획의 모양을 만드는 브러시 엔진은 공개되지 않았고 이 코덱의 범위 밖이다).
 *
 * 배치(빅엔디언): 객체가 이어 붙어 있고, 객체마다 머리(`headerSize` 바이트) 뒤에 점이 `pointCount`개(`pointSize` 바이트씩) 온다.
 * 컨테이너 파서가 외부 청크의 데이터 길이(u64)를 이미 떼므로 데이터는 첫 객체부터 시작한다. 길이가 남아 있는 입력(첫 u32가 0이고 둘째 u32가
 * 나머지 길이)도 받는다(머리 크기는 0일 수 없어 헷갈리지 않는다).
 */

import {
  readClipVectorLinks,
  readClipVectorListRows,
  type ClipLayerVectorLinks,
  type ClipReaderContext,
  type ClipVectorListRow,
} from "./chunked-sqlite-document-reader";
import { ClipDocumentError } from "./chunked-sqlite-document-types";
import { clipDiagnosticText } from "./chunked-sqlite-issues";

import type { ClipVectorContent, ClipVectorList, ClipVectorObject, ClipVectorPoints } from "./chunked-sqlite-document-types";
import type { ClipIssueList } from "./chunked-sqlite-issues";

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

export interface ClipVectorIssue {
  readonly code: string;
  readonly message: string;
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
/** 점은 x·y(f64), 구간 외접 사각형(i32 × 4), 플래그(u32), 필압(f32)까지 앞 40바이트를 읽으므로 점 크기는 모두 40 이상이어야 한다. */
const KNOWN_POINT_SIZES: ReadonlySet<number> = new Set([88, 104, 120]);
const CLOSED_FLAG = 0x1000;
const LENGTH_PREFIX_BYTES = 8;

function colorAt(view: DataView, at: number): { readonly r: number; readonly g: number; readonly b: number } {
  // 색 하나는 32비트 값의 상위 8비트다(S1 05).
  return { r: view.getUint32(at, false) >>> 24, g: view.getUint32(at + 4, false) >>> 24, b: view.getUint32(at + 8, false) >>> 24 };
}

function readPoints(view: DataView, start: number, count: number, pointSize: number): ClipVectorPoints {
  const x = new Float64Array(count);
  const y = new Float64Array(count);
  const flags = new Uint32Array(count);
  const pressure = new Float32Array(count);
  for (let index = 0; index < count; index += 1) {
    const at = start + index * pointSize;
    x[index] = view.getFloat64(at, false);
    y[index] = view.getFloat64(at + 8, false);
    flags[index] = view.getUint32(at + 32, false);
    pressure[index] = view.getFloat32(at + 36, false);
  }
  return { count, x, y, flags, pressure };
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
 * 좌표는 레이어 화소다(캔버스 위치는 `LayerOffsetX/Y`를 더한다). `pointBudget`은 이 목록에서 읽을 수 있는 점 수의 상한이다(문서 전체의
 * 남은 몫). 넘는 객체부터 읽지 않고 알린다.
 */
export function parseClipVectorData(data: Uint8Array, limits: ClipVectorLimits = CLIP_VECTOR_LIMITS, pointBudget = Number.POSITIVE_INFINITY): ClipVectorParseResult {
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

  while (offset < data.byteLength) {
    if (objects.length >= limits.maxObjectsPerList) {
      issues.push({ code: "clip-vector-objects-exceeded", message: `객체가 ${limits.maxObjectsPerList}개를 넘어 나머지는 읽지 않았다` });
      break;
    }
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
    if (count > limits.maxPointsPerObject) {
      return stop("clip-vector-points-exceeded", `점이 ${count}개로 객체당 한도 ${limits.maxPointsPerObject}개를 넘어 이 객체부터 읽지 않았다`);
    }
    if (pointCount + count > pointBudget) {
      return stop("clip-vector-point-budget-exceeded", "점 수가 문서 한도를 넘어 이 객체부터 읽지 않았다");
    }
    const pointBytes = count * pointSize;
    if (pointBytes > remaining - headerSize) {
      return stop("clip-vector-data-truncated", `점 ${count}개(${pointBytes}바이트)가 남은 ${remaining - headerSize}바이트를 넘는다`);
    }
    const flags = view.getUint32(offset + 20, false);
    objects.push({
      headerSize,
      pointSize,
      flags,
      closed: (flags & CLOSED_FLAG) !== 0,
      bounds: { left: view.getInt32(offset + 24, false), top: view.getInt32(offset + 28, false), right: view.getInt32(offset + 32, false), bottom: view.getInt32(offset + 36, false) },
      mainColor: colorAt(view, offset + 40),
      subColor: colorAt(view, offset + 52),
      opacity: view.getFloat64(offset + 64, false),
      ...brushFields(view, offset, headerSize),
      points: readPoints(view, offset + headerSize, count, pointSize),
    });
    pointCount += count;
    offset += headerSize + pointBytes;
  }
  return { objects, pointCount, issues };
}

/** 머리 크기 96의 도형 종류(S1 05). */
export const CLIP_VECTOR_SHAPE_TYPES = Object.freeze({ balloon: 0x130, tail: Object.freeze([0x111, 0x311]), frame: 0x410 });

// ---------------------------------------------------------------------------
// 가져오기 경로
// ---------------------------------------------------------------------------

/** 문서 하나에서 읽는 벡터 목록 수와 점 수의 상한. */
export const CLIP_VECTOR_DOCUMENT_LIMITS = Object.freeze({ maxLists: 65_536, maxPoints: 4_194_304 });

/** 외부 ID로 컨테이너의 외부 블록 데이터를 찾는다. 없으면 저장된 데이터가 없다(`absent`)고 단정할 수 있는지에 따라 `absent`나 `missing`이다. */
export type ClipVectorChunkLookup = (externalId: string) => { readonly kind: "found"; readonly data: Uint8Array } | { readonly kind: "absent" | "missing" };

/** 벡터 목록을 읽을 레이어: 결과 배열의 위치, `Layer.MainId`, 진단에 붙일 경로. */
export interface ClipVectorTarget {
  readonly index: number;
  readonly id: number;
  readonly path: string;
}

const NO_LINKS: ClipLayerVectorLinks = Object.freeze({ stroke: null, fill: null, balloon: null });

/** 한도 때문에 생긴 진단. 파일이 틀렸다는 뜻이 아니라서 `unsupported`의 resource로 보낸다. */
const RESOURCE_CODES: ReadonlySet<string> = new Set(["clip-vector-objects-exceeded", "clip-vector-points-exceeded", "clip-vector-point-budget-exceeded"]);

function roleOf(listId: number, links: ClipLayerVectorLinks): ClipVectorList["role"] {
  if (links.stroke === listId) return "stroke";
  if (links.fill === listId) return "fill";
  if (links.balloon === listId) return "balloon";
  return "other";
}

/**
 * 대상 레이어에 딸린 벡터 목록을 읽어 객체로 푼다. 목록의 데이터는 외부 블록에 있다. 외부 블록이 없을 때는 컨테이너를 끝까지 읽었으면 저장된
 * 데이터가 없는 것으로(`clip-vector-external-absent`), 아니면 판정할 수 없는 것으로(`clip-vector-external-missing`) 알린다. 문서 전체의 점 수가
 * 한도를 넘으면 그 뒤 목록은 읽지 않는다. 결과는 대상의 `index`로 찾는다.
 */
export async function readClipLayerVectors(
  ctx: ClipReaderContext,
  unsupported: ClipIssueList,
  targets: readonly ClipVectorTarget[],
  lookup: ClipVectorChunkLookup,
  limits: ClipVectorLimits = CLIP_VECTOR_LIMITS,
  documentLimits: { readonly maxLists: number; readonly maxPoints: number } = CLIP_VECTOR_DOCUMENT_LIMITS,
): Promise<Map<number, ClipVectorContent>> {
  const contents = new Map<number, ClipVectorContent>();
  if (targets.length === 0) return contents;
  let listed: { readonly rows: readonly ClipVectorListRow[]; readonly truncated: boolean };
  let links: ReadonlyMap<number, ClipLayerVectorLinks>;
  try {
    const ids = targets.map((target) => target.id);
    listed = await readClipVectorListRows(ctx, ids, documentLimits.maxLists);
    links = await readClipVectorLinks(ctx, [...new Set(listed.rows.map((row) => row.layerId))]);
  } catch (error) {
    // 벡터 목록은 보조 정보다. 판독기가 실패해도 가져오기를 멈추지 않는다(중단 신호는 그대로 던진다).
    if (error instanceof ClipDocumentError && error.code === "reader-failed") {
      ctx.warnings.add("semantic", "clip-vector-lists-unreadable", `벡터 목록을 읽지 못해 벡터 객체는 비었다: ${clipDiagnosticText(error.message, 200)}`);
      return contents;
    }
    throw error;
  }
  if (listed.truncated) {
    unsupported.add("resource", "clip-vector-document-limit", `벡터 목록이 ${documentLimits.maxLists}개를 넘어 그 뒤의 목록은 읽지 않았다`);
  }
  const rowsByLayer = new Map<number, ClipVectorListRow[]>();
  for (const row of listed.rows) {
    const rows = rowsByLayer.get(row.layerId);
    if (rows === undefined) rowsByLayer.set(row.layerId, [row]);
    else rows.push(row);
  }

  let points = 0;
  let exhausted = false;
  const seen = new Set<number>();
  for (const target of targets) {
    const rows = rowsByLayer.get(target.id);
    if (rows === undefined || seen.has(target.id)) continue;
    seen.add(target.id);
    const lists: ClipVectorList[] = [];
    for (const row of rows) {
      const role = roleOf(row.id, links.get(target.id) ?? NO_LINKS);
      const where = `${target.path} 벡터 목록 ${row.id}`;
      const empty = (truncated: boolean): ClipVectorList => ({ id: row.id, role, objects: [], pointCount: 0, truncated });
      if (exhausted) {
        lists.push(empty(true));
        continue;
      }
      if (row.externalIdInvalid) {
        ctx.warnings.add("semantic", "clip-vector-external-invalid", "VectorData가 외부 ID(글자·BLOB)가 아니라 숫자라서 읽지 않았다", where);
        lists.push(empty(true));
        continue;
      }
      if (row.externalId === null) {
        lists.push(empty(false));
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
      const parsed = parseClipVectorData(found.data, limits, documentLimits.maxPoints - points);
      for (const issue of parsed.issues) {
        if (RESOURCE_CODES.has(issue.code)) unsupported.add("resource", issue.code, issue.message, where);
        else ctx.warnings.add("semantic", issue.code, issue.message, where);
      }
      if (parsed.issues.some((issue) => issue.code === "clip-vector-point-budget-exceeded")) exhausted = true;
      points += parsed.pointCount;
      lists.push({ id: row.id, role, objects: parsed.objects, pointCount: parsed.pointCount, truncated: parsed.issues.length > 0 });
    }
    contents.set(target.index, { lists });
  }
  return contents;
}
