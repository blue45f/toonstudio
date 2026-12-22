/**
 * @file chunked-sqlite-document-reader.ts
 * @description `CSFCHUNK` 문서의 SQLite 문서 DB에서 가져오기에 필요한 표를 읽는다: 캔버스, 레이어 행, 벡터 레이어 목록, 래스터 연결
 *              (`Layer → Mipmap → MipmapInfo → Offscreen`), 미리보기 PNG.
 *
 * 모든 조회는 주입된 `ClipSqliteDatabase`를 거치며, 표·열 이름은 상수와 `tableColumns`로 확인한 이름만 쓴다. 파일에 없는 표·열은 오류가
 * 아니라 "값 없음"으로 다룬다(제3자 명세 S1: 표와 열은 처음 필요할 때 만들어진다). 근거 수준과 출처는 `chunked-sqlite-layer-model.ts`·
 * `chunked-sqlite-document.ts` 머리말에 있다.
 */

import {
  ClipDocumentError,
  CLIP_SQLITE_MAX_IN_VALUES,
  type ClipCanvasInfo,
  type ClipCanvasUnit,
  type ClipDocumentLimits,
  type ClipSqliteColumn,
  type ClipSqliteDatabase,
  type ClipSqliteSelect,
  type ClipSqliteValue,
} from "./chunked-sqlite-document-types";
import { clipDiagnosticText, type ClipIssueList } from "./chunked-sqlite-issues";
import {
  CLIP_CANVAS_ID_COLUMN,
  CLIP_LAYER_COLUMNS,
  CLIP_ROW_ID_COLUMN,
  clipNumberColumn,
  projectClipLayerRow,
  readClipInteger,
  readClipNumber,
  type ClipLayerRow,
} from "./chunked-sqlite-layer-model";
import { stripTrailingNuls } from "./format-common";

export interface ClipReaderContext {
  readonly db: ClipSqliteDatabase;
  readonly limits: ClipDocumentLimits;
  readonly warnings: ClipIssueList;
  readonly signal: AbortSignal | undefined;
  /**
   * 가져오는 캔버스의 `Canvas.MainId`. 레이어 행(`layerRows`) 없이 레이어 칸을 `MainId`로 묶음 조회할 때(시험·도구의 직접 호출)만 돌아온 행의
   * `CanvasId`를 정수로 읽어 이 값과 견주는 데 쓴다. 레이어 행이 있으면 그 행의 `CanvasId` 셀(`canvasCell`)과 견준다.
   */
  readonly canvasId?: number;
  /**
   * `readClipLayerRows`가 레이어로 쓴 행. 있으면 벡터 연결 열은 이 행의 값을 쓰고, 텍스트 칸은 `Layer`에 `_PW_ID` 열이 있으면 각 행의 행 ID
   * (`rowId`)로 읽어 레이어 속성을 읽은 그 행에서 가져온다. 돌아온 행의 캔버스는 이 행의 `CanvasId` 셀과 견준다.
   */
  readonly layerRows?: ReadonlyMap<number, ClipLayerRow>;
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const LATIN1 = new TextDecoder("latin1");

export function throwIfClipAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted === true) throw new ClipDocumentError("`.clip` 가져오기가 중단되었다", "aborted");
}

function describeFailure(cause: unknown): string {
  const message = cause instanceof Error ? cause.message : String(cause);
  return clipDiagnosticText(message, 200);
}

/** 판독기 호출을 감싼다. 중단 신호가 서 있으면 `aborted`, 그 밖의 실패는 `reader-failed`로 바꿔 던진다. */
async function query<T>(ctx: ClipReaderContext, operation: () => Promise<T> | T): Promise<T> {
  throwIfClipAborted(ctx.signal);
  try {
    return await operation();
  } catch (error) {
    throwIfClipAborted(ctx.signal);
    if (error instanceof ClipDocumentError) throw error;
    throw new ClipDocumentError(`SQLite 판독기가 실패했다: ${describeFailure(error)}`, "reader-failed", { cause: error });
  }
}

/** 표의 열 이름 집합. 일반 표가 없으면 null. */
export async function tableColumns(ctx: ClipReaderContext, table: string): Promise<ReadonlySet<string> | null> {
  const columns = await query(ctx, () => ctx.db.tableColumns(table));
  if (columns === null) return null;
  if (!Array.isArray(columns)) throw new ClipDocumentError(`${table} 열 목록이 배열이 아니다`, "reader-failed");
  return new Set(columns.filter((name): name is string => typeof name === "string"));
}

/**
 * `select`를 부르고 판독기 약속을 확인한다: 행 수 ≤ `limit`, 행마다 열 수 일치, `limit`을 단 열의 셀 길이(BLOB은 `limit`바이트, TEXT는
 * `textLimit ?? limit`의 4배 UTF-16 단위 이하). 어기면 `reader-failed`다(옛 계약대로 TEXT를 글자로만 자르는 판독기를 조용히 넘기지 않는다).
 */
export async function selectRows(ctx: ClipReaderContext, request: ClipSqliteSelect): Promise<readonly (readonly ClipSqliteValue[])[]> {
  if (request.where !== undefined && request.where.in.length > CLIP_SQLITE_MAX_IN_VALUES) {
    throw new ClipDocumentError(`where.in 값이 ${CLIP_SQLITE_MAX_IN_VALUES}개를 넘는다`, "reader-failed");
  }
  const rows = await query(ctx, () => ctx.db.select(request));
  if (!Array.isArray(rows)) throw new ClipDocumentError(`${request.table} 조회 결과가 배열이 아니다`, "reader-failed");
  if (rows.length > request.limit) {
    throw new ClipDocumentError(`SQLite 판독기가 ${request.table}에서 한도 ${request.limit}행을 넘겨 ${rows.length}행을 돌려줬다`, "reader-failed");
  }
  for (const row of rows) {
    if (!Array.isArray(row) || row.length !== request.columns.length) {
      throw new ClipDocumentError(`${request.table} 조회 행의 열 수가 요청(${request.columns.length})과 다르다`, "reader-failed");
    }
    request.columns.forEach((column, at) => {
      const excess = cellLimitExcess(column, row[at]);
      if (excess !== null) {
        throw new ClipDocumentError(`SQLite 판독기가 ${request.table}.${column.name}의 셀을 약속보다 길게 돌려줬다(${excess})`, "reader-failed");
      }
    });
  }
  return rows;
}

/**
 * `limit`을 단 열의 셀이 판독기 약속보다 길면 그 길이와 상한을 적은 글을, 아니면 null을 돌려준다. BLOB은 `limit`바이트, TEXT는 UTF-16
 * `(textLimit ?? limit) × 4`단위까지다(TEXT를 그 수 × 4바이트로 자르면 UTF-16 단위도 그 수 이하다).
 */
function cellLimitExcess(column: ClipSqliteColumn, cell: ClipSqliteValue | undefined): string | null {
  if (column.limit === undefined || (column.mode ?? "value") !== "value") return null;
  if (cell instanceof Uint8Array) return cell.byteLength > column.limit ? `BLOB ${cell.byteLength}바이트, 상한 ${column.limit}바이트` : null;
  if (typeof cell !== "string") return null;
  const bound = (column.textLimit ?? column.limit) * 4;
  return cell.length > bound ? `TEXT ${cell.length}단위, 상한 ${bound}단위` : null;
}

function missing(required: readonly string[], present: ReadonlySet<string>): string[] {
  return required.filter((name) => !present.has(name));
}

/** 같은 일을 `size`개씩 나눠 한다. */
export function chunkClipIds(ids: readonly number[], size: number): number[][] {
  const batches: number[][] = [];
  for (let at = 0; at < ids.length; at += size) batches.push(ids.slice(at, at + size));
  return batches;
}

// ---------------------------------------------------------------------------
// 캔버스
// ---------------------------------------------------------------------------

const UNITS = new Map<number, ClipCanvasUnit>([
  [0, "px"],
  [1, "cm"],
  [2, "mm"],
  [3, "inch"],
  [4, "pica"],
  [5, "pt"],
  [6, "q"],
  [7, "jis-point"],
  [8, "didot-point"],
]);
/** 1인치가 몇 단위인지(R1: CSP의 단위 변환 함수가 쓰는 표의 값 그대로). */
const UNITS_PER_INCH: Readonly<Record<Exclude<ClipCanvasUnit, "px">, number>> = {
  cm: 2.54,
  mm: 25.4,
  inch: 1,
  pica: 6,
  pt: 72,
  q: 101.6,
  "jis-point": 72.28114285714285,
  "didot-point": 67.57116254322958,
};
/** CSP가 픽셀 크기를 반올림할 때 더하는 값(R1: 0.5보다 아주 조금 크다). */
const CSP_ROUNDING_HALF = 0.50000001;

/**
 * CSP의 캔버스 픽셀 반올림(R1). 0 이상이면 0.50000001을 더해, 음수면 빼서 0 쪽으로 자른다. 곧 0에서 먼 쪽으로 반올림하고
 * x.49999999 이상도 올린다.
 */
export function roundClipCanvasPixel(value: number): number {
  const rounded = value >= 0 ? Math.trunc(value + CSP_ROUNDING_HALF) : Math.trunc(value - CSP_ROUNDING_HALF);
  // −0.4 같은 값이 −0이 되지 않게 한다.
  return rounded === 0 ? 0 : rounded;
}

export interface ClipCanvasPixelSize {
  readonly unit: ClipCanvasUnit;
  readonly width: number;
  readonly height: number;
  readonly source: ClipCanvasInfo["sizeSource"];
}

/**
 * 단위 번호가 붙은 길이를 픽셀로 바꾼다(반올림하지 않는다). 캔버스 크기와 글자 테두리의 두께가 같은 번호를 쓴다: 0 px, 1 cm, 2 mm,
 * 3 inch, 4 파이카, 5 pt, 6 Q, 7 JIS 포인트, 8 디도 포인트. 픽셀이 아닌 단위는 `값 × dpi / (단위/인치)`를 이 순서로 계산한다. 단위를
 * 모르거나, 값이 유한하지 않거나, 픽셀이 아닌 단위에 쓸 해상도가 없으면 null이다.
 */
export function clipLengthPixels(unitCode: number, value: number, resolution: number | null): number | null {
  const unit = UNITS.get(unitCode);
  if (unit === undefined || !Number.isFinite(value)) return null;
  if (unit === "px") return value;
  return resolution === null || !Number.isFinite(resolution) || resolution <= 0 ? null : (value * resolution) / UNITS_PER_INCH[unit];
}

/**
 * 캔버스 크기를 픽셀로 환산하고 CSP처럼 반올림한다(16차 개정에서 R1의 캔버스 픽셀 함수와 단위 변환 함수에 맞췄다. `roundClipCanvasPixel`,
 * 예: 297 mm, 600 dpi → 7016). 폭과 높이는 같은 단위다(CSP는 읽은 뒤 높이의 단위를 `CanvasUnit`으로 맞춘다). 환산할 수 없으면 null이다.
 */
export function computeClipCanvasPixels(unitCode: number, widthValue: number, heightValue: number, resolution: number | null): ClipCanvasPixelSize | null {
  const unit = UNITS.get(unitCode);
  const width = clipLengthPixels(unitCode, widthValue, resolution);
  const height = clipLengthPixels(unitCode, heightValue, resolution);
  if (unit === undefined || width === null || height === null) return null;
  return { unit, width: roundClipCanvasPixel(width), height: roundClipCanvasPixel(height), source: unit === "px" ? "pixel-unit" : "unit-conversion" };
}

/** CSP의 내부 함수 생성자가 해상도 칸에 두는 값(19차 개정, R1). `CanvasResolution` 셀이 NULL이면 이 값이 남는다. */
const CSP_DEFAULT_RESOLUTION = 72;
const CANVAS_REQUIRED = ["MainId", "CanvasUnit", "CanvasWidth", "CanvasHeight", "CanvasResolution", "CanvasRootFolder"] as const;
const CANVAS_OPTIONAL = ["CanvasDefaultColorTypeIndex", "CanvasChannelBytes"] as const;

/**
 * `Project.ProjectCanvas`(rowid 순 첫 행)를 읽는다. CSP는 이 값과 `MainId`가 같은 `Canvas` 행만 연다(21차 개정, R1: 프로젝트 읽기가
 * 이 값을 캔버스 읽기에 넘기고 `MainId = 값` 조건으로 행을 고른다). 표나 열이 없으면
 * `"absent"`, 행이 없거나 값이 양의 정수가 아니면 null.
 */
async function readProjectCanvasId(ctx: ClipReaderContext): Promise<number | "absent" | null> {
  const columns = await tableColumns(ctx, "Project");
  if (columns === null || !columns.has("ProjectCanvas")) return "absent";
  const [row] = await selectRows(ctx, { table: "Project", columns: [clipNumberColumn("ProjectCanvas")], limit: 1 });
  const id = readClipInteger(row?.[0]);
  return id !== null && id > 0 ? id : null;
}

export async function readClipCanvas(ctx: ClipReaderContext): Promise<ClipCanvasInfo> {
  const columns = await tableColumns(ctx, "Canvas");
  if (columns === null) throw new ClipDocumentError("문서 DB에 Canvas 표가 없다", "database-invalid");
  const absent = missing(CANVAS_REQUIRED, columns);
  if (absent.length > 0) throw new ClipDocumentError(`Canvas 표에 필수 열이 없다: ${absent.join(", ")}`, "database-invalid");
  const names: string[] = [...CANVAS_REQUIRED, ...CANVAS_OPTIONAL.filter((name) => columns.has(name))];
  const canvasColumns = names.map((name) => clipNumberColumn(name));
  const rows = await selectRows(ctx, { table: "Canvas", columns: canvasColumns, orderBy: "MainId", limit: 2 });
  let row = rows[0];
  if (row === undefined) throw new ClipDocumentError("Canvas 표에 행이 없다", "database-invalid");
  // 21차 개정(R1): CSP처럼 `Project.ProjectCanvas`가 가리키는 행을 읽는다. 값이 없거나 가리키는 행이 없으면 CSP는 이 캔버스를 열지
  // 않으므로(0이면 쪽 관리용 `ProjectRootCanvasNode` 경로로 간다) 앞선 판처럼 `MainId`가 가장 작은 행을 읽고 알린다.
  const projectCanvas = await readProjectCanvasId(ctx);
  let chosen = "MainId가 가장 작은";
  if (projectCanvas === null) {
    ctx.warnings.add("metadata", "clip-canvas-project-invalid", "Project.ProjectCanvas가 양의 정수가 아니다. MainId가 가장 작은 캔버스를 읽는다");
  } else if (projectCanvas !== "absent") {
    const [target] = await selectRows(ctx, { table: "Canvas", columns: canvasColumns, where: { column: "MainId", in: [projectCanvas] }, limit: 1 });
    if (target === undefined) {
      ctx.warnings.add("metadata", "clip-canvas-project-invalid", `Project.ProjectCanvas ${projectCanvas}가 가리키는 Canvas 행이 없다. MainId가 가장 작은 캔버스를 읽는다`);
    } else {
      row = target;
      chosen = "Project.ProjectCanvas가 가리키는";
    }
  }
  if (rows.length > 1) ctx.warnings.add("metadata", "clip-canvas-multiple", `Canvas 행이 둘 이상이다. ${chosen} 캔버스만 읽는다`);
  const selected: readonly ClipSqliteValue[] = row;
  const cell = (name: string): ClipSqliteValue | undefined => selected[names.indexOf(name)];

  const id = readClipInteger(cell("MainId"));
  const rootFolderId = readClipInteger(cell("CanvasRootFolder"));
  // NULL 셀은 CSP처럼 CSP 내부 함수 생성자의 값으로 읽는다(19차 개정, R1: 단위 0 픽셀, 해상도 72 dpi. CSP의 DB 행 읽기는 NULL 칸을 덮지 않는다).
  const unitCell = cell("CanvasUnit");
  const unitCode = unitCell === null ? 0 : readClipInteger(unitCell);
  const widthValue = readClipNumber(cell("CanvasWidth"));
  const heightValue = readClipNumber(cell("CanvasHeight"));
  const resolutionCell = cell("CanvasResolution");
  const resolution = resolutionCell === null ? CSP_DEFAULT_RESOLUTION : readClipNumber(resolutionCell);
  if (resolutionCell === null) {
    ctx.warnings.add("metadata", "clip-canvas-resolution-default", `Canvas.CanvasResolution이 NULL이라 CSP처럼 ${CSP_DEFAULT_RESOLUTION} dpi로 읽었다`);
  }
  if (id === null || id <= 0) throw new ClipDocumentError("Canvas.MainId가 양의 정수가 아니다", "database-invalid");
  if (rootFolderId === null || rootFolderId <= 0) throw new ClipDocumentError("Canvas.CanvasRootFolder가 양의 정수가 아니다", "database-invalid");
  if (unitCode === null) throw new ClipDocumentError("Canvas.CanvasUnit이 정수가 아니다", "database-invalid");
  if (widthValue === null || heightValue === null) throw new ClipDocumentError("Canvas의 폭·높이 값이 올바른 수가 아니다", "database-invalid");
  if (resolution === null) throw new ClipDocumentError("Canvas.CanvasResolution이 올바른 수가 아니다", "database-invalid");
  const size = computeClipCanvasPixels(unitCode, widthValue, heightValue, resolution);
  if (size === null) {
    throw new ClipDocumentError(`캔버스 크기를 픽셀로 바꿀 수 없다 (단위 코드 ${unitCode}, 해상도 ${resolution})`, "database-invalid");
  }
  if (size.width < 1 || size.height < 1) throw new ClipDocumentError(`캔버스 크기 ${size.width}x${size.height}가 올바르지 않다`, "database-invalid");
  if (size.width > ctx.limits.maxCanvasDimension || size.height > ctx.limits.maxCanvasDimension) {
    throw new ClipDocumentError(`캔버스 ${size.width}x${size.height}가 한 변 한도 ${ctx.limits.maxCanvasDimension}를 넘는다`, "limit-exceeded");
  }
  return {
    id,
    unit: size.unit,
    unitCode,
    widthValue,
    heightValue,
    resolution,
    width: size.width,
    height: size.height,
    sizeSource: size.source,
    rootFolderId,
    defaultColorType: readClipInteger(cell("CanvasDefaultColorTypeIndex")),
    channelBytes: readClipInteger(cell("CanvasChannelBytes")),
  };
}

// ---------------------------------------------------------------------------
// 레이어
// ---------------------------------------------------------------------------

const LAYER_REQUIRED = ["MainId", "LayerFirstChildIndex", "LayerNextIndex"] as const;

/**
 * 캔버스의 `Layer` 행을 `MainId` 순으로 읽는다. 행(루트 폴더 포함)이 `maxLayers + 1`개를 넘으면 `limit-exceeded`. `MainId`가 되풀이되면 처음
 * 행만 쓴다. 텍스트 칸을 그 행에서 다시 읽을 수 있게, `Layer`에 `_PW_ID` 열이 있으면 행 ID를 `rowId`로, `CanvasId` 열이 있으면 그 셀을
 * `canvasCell`로 남긴다. 되풀이된 `MainId` 행이 있을 때 `Layer`에 `_PW_ID` 열이 없거나 그 행의 행 ID가 처음 행과 같으면(행 ID가 행 ID 별칭이
 * 아닌 표) 칸을 어느 행에서 읽을지 가려낼 수 없어 `rowId`를 null로 둔다.
 */
export async function readClipLayerRows(ctx: ClipReaderContext, canvasId: number): Promise<Map<number, ClipLayerRow>> {
  const columns = await tableColumns(ctx, "Layer");
  if (columns === null) throw new ClipDocumentError("문서 DB에 Layer 표가 없다", "database-invalid");
  const absent = missing(LAYER_REQUIRED, columns);
  if (absent.length > 0) throw new ClipDocumentError(`Layer 표에 필수 열이 없다: ${absent.join(", ")}`, "database-invalid");
  const hasCanvas = columns.has(CLIP_CANVAS_ID_COLUMN.name);
  const requested = [
    ...CLIP_LAYER_COLUMNS.filter((column) => columns.has(column.name)),
    ...(columns.has(CLIP_ROW_ID_COLUMN.name) ? [CLIP_ROW_ID_COLUMN] : []),
    ...(hasCanvas ? [CLIP_CANVAS_ID_COLUMN] : []),
  ];
  const maxRows = ctx.limits.maxLayers + 1;
  const rows = await selectRows(ctx, {
    table: "Layer",
    columns: requested,
    ...(hasCanvas ? { where: { column: "CanvasId", in: [canvasId] } } : {}),
    orderBy: "MainId",
    limit: maxRows + 1,
  });
  if (rows.length > maxRows) throw new ClipDocumentError(`레이어 행이 ${ctx.limits.maxLayers}개(루트 제외)를 넘는다`, "limit-exceeded");
  const positions = new Map(requested.map((column, index) => [column.name, index] as const));
  const rowIdAt = positions.get(CLIP_ROW_ID_COLUMN.name);
  const canvasAt = positions.get(CLIP_CANVAS_ID_COLUMN.name);
  const byId = new Map<number, ClipLayerRow>();
  let skipped = 0;
  for (const row of rows) {
    const projected = projectClipLayerRow((name) => {
      const at = positions.get(name);
      return at === undefined ? undefined : row[at];
    }, ctx.limits.maxTextCharacters);
    if (projected === null) {
      skipped += 1;
      continue;
    }
    const rowId = rowIdAt === undefined ? undefined : readClipInteger(row[rowIdAt]);
    const kept = byId.get(projected.id);
    if (kept !== undefined) {
      ctx.warnings.add("semantic", "clip-layer-duplicate-id", `Layer.MainId ${projected.id}가 두 번 나온다. 처음 행만 쓴다`);
      if (rowIdAt === undefined || (typeof rowId === "number" && kept.rowId === rowId)) byId.set(projected.id, { ...kept, rowId: null });
      continue;
    }
    byId.set(projected.id, {
      ...projected,
      ...(rowId === undefined ? {} : { rowId }),
      ...(canvasAt === undefined ? {} : { canvasCell: row[canvasAt] ?? null }),
    });
  }
  if (skipped > 0) ctx.warnings.add("semantic", "clip-layer-row-invalid", `MainId가 양의 정수가 아닌 Layer 행 ${skipped}개를 건너뛰었다`);
  reportDefaultedLayerValues(ctx, byId);
  return byId;
}

/** 기본값으로 읽은 `Layer` 값을 열마다 세어 한 번씩 알린다(값이 정수가 아닌 열, 없는 `LayerVisibility`). */
function reportDefaultedLayerValues(ctx: ClipReaderContext, rows: ReadonlyMap<number, ClipLayerRow>): void {
  const invalid = new Map<string, number>();
  let visibilityMissing = 0;
  for (const row of rows.values()) {
    for (const column of row.invalidColumns) invalid.set(column, (invalid.get(column) ?? 0) + 1);
    if (row.visibilityMissing) visibilityMissing += 1;
  }
  if (invalid.size > 0) {
    const counts = [...invalid].map(([column, count]) => `${column} ${count}개`).join(", ");
    ctx.warnings.add("semantic", "clip-layer-value-invalid", `Layer 정수 열의 값이 안전 정수가 아니라 기본값으로 읽었다: ${counts}`);
  }
  if (visibilityMissing > 0) {
    ctx.warnings.add(
      "semantic",
      "clip-layer-visibility-missing",
      `LayerVisibility가 없거나 NULL인 레이어 ${visibilityMissing}개를 보임으로 읽었다(CSP도 NULL이면 레이어의 기본값 1을 두고, 없는 열은 NULL로 더한다)`,
    );
  }
}

/** `VectorObjectList`에 든 레이어 id 집합. 표가 없으면 빈 집합(벡터 레이어를 이 표로 가려내지 못한다). */
export async function readClipVectorLayerIds(ctx: ClipReaderContext): Promise<Set<number>> {
  try {
    const columns = await tableColumns(ctx, "VectorObjectList");
    if (columns === null) return new Set();
    if (!columns.has("LayerId")) {
      ctx.warnings.add("semantic", "clip-vector-list-columns-missing", "VectorObjectList에 LayerId 열이 없어 이 표로 벡터 레이어를 가려내지 못했다");
      return new Set();
    }
    const limit = ctx.limits.maxLayers + 1;
    const rows = await selectRows(ctx, { table: "VectorObjectList", columns: [clipNumberColumn("LayerId")], distinct: true, orderBy: "LayerId", limit });
    if (rows.length >= limit) {
      ctx.warnings.add("semantic", "clip-vector-list-truncated", "벡터 레이어 목록이 한도를 넘어 일부 벡터 레이어를 래스터로 판정할 수 있다");
    }
    const ids = new Set<number>();
    for (const row of rows) {
      const id = readClipInteger(row[0]);
      if (id !== null && id > 0) ids.add(id);
    }
    return ids;
  } catch (error) {
    // 벡터 목록은 종류 판정을 돕는 보조 표다. 읽지 못해도 문서 가져오기를 멈추지 않고 벡터 레이어를 가려내지 못했다고만 알린다.
    if (error instanceof ClipDocumentError && error.code === "reader-failed") {
      ctx.warnings.add("semantic", "clip-vector-list-unreadable", `VectorObjectList를 읽지 못해 벡터 레이어를 가려내지 못했다: ${clipDiagnosticText(error.message, 200)}`);
      return new Set();
    }
    throw error;
  }
}

/**
 * 벡터 목록 데이터 칸(30차 개정). `VectorObjectList.VectorData`와 옛 BLOB 목록 열(`Layer.VectorNormalStroke` 등)을 CSP가 받는 대로 가른다(R1: 두
 * 칸은 같은 함수가 받는다).
 * - `empty`: NULL·빈 값. 목록은 있지만 객체가 없다(CSP는 빈 데이터로 목록을 만든다).
 * - `external`: 40바이트 BLOB이나 글자. 외부 블록의 ID다(BLOB은 latin1로 풀고 끝의 NUL을 뗀다. NUL만이면 `empty`). CSP는 정확히 40바이트인
 *   BLOB을 외부 데이터 처리기에 넘긴다. 글자 칸을 CSP가 어떻게 받는지는 확인하지 않았고 이 판독기는 외부 ID로 읽는다(29차 개정까지와 같다).
 * - `inline`: 그 밖의 BLOB. 칸의 바이트가 그대로 목록 데이터다(R1: CSP는 1 MiB를 넘는 칸도 나눠 읽어 다 받는다).
 * - `deferred`: 인라인 BLOB인데 처음 받은 앞부분이 칸 전체가 아니다(`byteLength`바이트). 따로 읽는다.
 * - `invalid`: 수. 목록 데이터가 아니다.
 */
export type ClipVectorDataCell =
  | { readonly kind: "empty" }
  | { readonly kind: "external"; readonly externalId: string }
  | { readonly kind: "inline"; readonly data: Uint8Array }
  | { readonly kind: "deferred"; readonly byteLength: number }
  | { readonly kind: "invalid" };

/** 외부 블록을 가리키는 BLOB의 길이. CSP는 정확히 이 길이의 BLOB만 외부 데이터 처리기에 넘긴다(R1). */
export const CLIP_VECTOR_EXTERNAL_BYTES = 40;

const EMPTY_VECTOR_CELL: ClipVectorDataCell = Object.freeze({ kind: "empty" });
const INVALID_VECTOR_CELL: ClipVectorDataCell = Object.freeze({ kind: "invalid" });

/**
 * 받은 칸(`value`)과 그 칸의 바이트 길이(`byteLength`, 길이 모드로 물은 값. 모르면 null)로 벡터 목록 데이터 칸을 가른다. BLOB은 앞 `received`
 * 바이트까지만 왔을 수 있다: 받은 바이트 수가 칸의 길이와 같고 `received` 이하일 때만 `inline`이고, 아니면 `deferred`다.
 */
export function clipVectorDataCell(value: ClipSqliteValue | undefined, byteLength: number | null, received: number): ClipVectorDataCell {
  if (value === undefined || value === null) return EMPTY_VECTOR_CELL;
  if (typeof value === "number" || typeof value === "bigint") return INVALID_VECTOR_CELL;
  if (typeof value === "string") {
    const externalId = stripTrailingNuls(value);
    return externalId.length === 0 ? EMPTY_VECTOR_CELL : { kind: "external", externalId };
  }
  const length = byteLength ?? value.byteLength;
  if (length === 0) return EMPTY_VECTOR_CELL;
  if (length === CLIP_VECTOR_EXTERNAL_BYTES && value.byteLength === length) {
    const externalId = stripTrailingNuls(LATIN1.decode(value));
    return externalId.length === 0 ? EMPTY_VECTOR_CELL : { kind: "external", externalId };
  }
  return length <= received && value.byteLength === length ? { kind: "inline", data: value } : { kind: "deferred", byteLength: length };
}

/** 벡터 목록 행의 열쇠: 레이어의 연결 열이 가리키는 `MainId`와 그 레이어의 `MainId`. */
export interface ClipVectorListKey {
  readonly id: number;
  readonly layerId: number;
}

/** `ClipVectorListRows.rows`의 열쇠. */
export function clipVectorListKey(id: number, layerId: number): string {
  return `${id}:${layerId}`;
}

/** 찾은 벡터 목록 행 하나(`VectorObjectList`). */
export interface ClipVectorListRow {
  /** `VectorObjectList.MainId`. */
  readonly id: number;
  readonly layerId: number;
  /** 같은 `MainId`로 온 행 가운데 몇 번째인지(행 ID 순서, 0부터). 큰 인라인 데이터를 따로 읽을 때 같은 행을 다시 집는 데 쓴다. */
  readonly ordinal: number;
  readonly cell: ClipVectorDataCell;
}

export interface ClipVectorListRows {
  /** 열쇠(`clipVectorListKey`)마다 찾은 행. */
  readonly rows: ReadonlyMap<string, ClipVectorListRow>;
  /** 찾지 못했는데 조회가 한도를 채워 행이 없다고 단정할 수 없는 열쇠. */
  readonly incomplete: ReadonlySet<string>;
  /** `VectorObjectList` 표가 없는지(CSP는 목록을 만들지 않는다). */
  readonly tableMissing: boolean;
  /** 열쇠 열이 모자라 행을 찾지 않았는지(`clip-vector-list-columns-missing`으로 이미 알렸다). */
  readonly unreadable: boolean;
}

/** 목록 행 조회에서 `VectorData`를 받는 앞부분의 바이트 수(외부 ID 칸의 상한과 같다). 더 긴 인라인 BLOB은 `readClipVectorListData`로 읽는다. */
export const CLIP_VECTOR_DATA_FIRST_BYTES = 4096;
const vectorDataColumn = (limit: number, textLimit: number): ClipSqliteColumn => ({ name: "VectorData", limit, textLimit });
const VECTOR_DATA_LENGTH: ClipSqliteColumn = Object.freeze({ name: "VectorData", mode: "length" });
const NO_KEYS: ReadonlySet<string> = new Set();

/**
 * 레이어의 연결 열이 가리키는 벡터 목록 행을 CSP처럼 찾는다(30차 개정, R1): `MainId`·`CanvasId`·`LayerId`가 모두 맞는 첫 행(행 ID 순서. CSP는
 * `LIMIT 1`로 묻고 순서를 정하지 않는다. R0에는 열쇠가 되풀이된 행이 없다). 연결 열이 가리키지 않는 행은 읽지 않는다(CSP도 읽지 않는다).
 * `MainId` 묶음으로 묻고 캔버스와 레이어는 정수로 견준다. `VectorData`는 앞 `CLIP_VECTOR_DATA_FIRST_BYTES`바이트와 바이트 길이를 함께 받는다.
 * 표가 없으면 빈 결과(`tableMissing`)다. `MainId`·`CanvasId`·`LayerId` 열이 없으면 `clip-vector-list-columns-missing`을 남기고 빈
 * 결과(`unreadable`)다(CSP의 조회도 실패해 목록이 없다). `VectorData` 열이 없으면 찾은 행은 빈 칸이다(CSP도 빈 목록을 만든다). 행이 요청
 * 한도(`maxRows`, 맞지 않는 행도 센다)만큼 오면 거기서 멈추고, 그 묶음부터 찾지 못한 열쇠를 `incomplete`에 담는다.
 */
export async function readClipVectorListRows(
  ctx: ClipReaderContext,
  keys: readonly ClipVectorListKey[],
  canvasId: number,
  maxRows: number,
): Promise<ClipVectorListRows> {
  const rows = new Map<string, ClipVectorListRow>();
  if (keys.length === 0) return { rows, incomplete: NO_KEYS, tableMissing: false, unreadable: false };
  const columns = await tableColumns(ctx, "VectorObjectList");
  if (columns === null) return { rows, incomplete: NO_KEYS, tableMissing: true, unreadable: false };
  const absent = missing(["MainId", "CanvasId", "LayerId"], columns);
  if (absent.length > 0) {
    ctx.warnings.add(
      "semantic",
      "clip-vector-list-columns-missing",
      `VectorObjectList에 ${absent.join(", ")} 열이 없어 벡터 목록 행을 찾지 않았다(CSP도 목록 없이 읽는다)`,
    );
    return { rows, incomplete: NO_KEYS, tableMissing: false, unreadable: true };
  }
  const withData = columns.has("VectorData");
  if (!withData) {
    ctx.warnings.add("semantic", "clip-vector-list-columns-missing", "VectorObjectList에 VectorData 열이 없어 벡터 목록을 빈 목록으로 읽었다(CSP도 빈 목록을 만든다)");
  }
  const layersById = new Map<number, Set<number>>();
  for (const key of keys) {
    const layers = layersById.get(key.id);
    if (layers === undefined) layersById.set(key.id, new Set([key.layerId]));
    else layers.add(key.layerId);
  }
  const requested = [
    clipNumberColumn("MainId"),
    clipNumberColumn("CanvasId"),
    clipNumberColumn("LayerId"),
    ...(withData ? [vectorDataColumn(CLIP_VECTOR_DATA_FIRST_BYTES, CLIP_VECTOR_DATA_FIRST_BYTES / 4), VECTOR_DATA_LENGTH] : []),
  ];
  const batches = chunkClipIds([...layersById.keys()], CLIP_SQLITE_MAX_IN_VALUES);
  let seen = 0;
  for (const [at, batch] of batches.entries()) {
    const limit = maxRows - seen + 1;
    const found = await selectRows(ctx, { table: "VectorObjectList", columns: requested, where: { column: "MainId", in: batch }, limit });
    seen += found.length;
    const ordinals = new Map<number, number>();
    for (const row of found) {
      const id = readClipInteger(row[0]);
      if (id === null) continue;
      const ordinal = ordinals.get(id) ?? 0;
      ordinals.set(id, ordinal + 1);
      const layerId = readClipInteger(row[2]);
      if (layerId === null || readClipInteger(row[1]) !== canvasId || layersById.get(id)?.has(layerId) !== true) continue;
      const key = clipVectorListKey(id, layerId);
      if (rows.has(key)) continue;
      const cell = withData ? clipVectorDataCell(row[3], readClipInteger(row[4]), CLIP_VECTOR_DATA_FIRST_BYTES) : EMPTY_VECTOR_CELL;
      rows.set(key, { id, layerId, ordinal, cell });
    }
    // 한도만큼 왔으면 이 묶음과 뒤 묶음에는 아직 받지 않은 행이 있을 수 있다(맞지 않는 행이 한도를 채운 경우도 같다).
    if (found.length >= limit) {
      const unread = new Set(batches.slice(at).flat());
      const incomplete = new Set(keys.filter((key) => unread.has(key.id)).map((key) => clipVectorListKey(key.id, key.layerId)).filter((key) => !rows.has(key)));
      return { rows, incomplete, tableMissing: false, unreadable: false };
    }
  }
  return { rows, incomplete: NO_KEYS, tableMissing: false, unreadable: false };
}

/**
 * 처음 받은 앞부분이 칸 전체가 아니던 인라인 `VectorData`(`deferred`, `byteLength`바이트)를 읽는다. 같은 `MainId`의 행을 행 ID 순서로
 * `ordinal`번째까지 묻고, 그 행의 캔버스·레이어·길이가 처음 찾은 행과 같은지 다시 본다. 다르면(그 사이 표가 바뀌었거나 판독기가 약속과 다른
 * 값을 돌려줌) null이다. 앞선 행(같은 `MainId`가 되풀이된 표)의 칸도 `byteLength`바이트까지 함께 오므로 호출자는 `(ordinal + 1) × byteLength`를
 * 보고 부른다.
 */
export async function readClipVectorListData(ctx: ClipReaderContext, row: ClipVectorListRow, canvasId: number, byteLength: number): Promise<Uint8Array | null> {
  const found = await selectRows(ctx, {
    table: "VectorObjectList",
    columns: [clipNumberColumn("CanvasId"), clipNumberColumn("LayerId"), vectorDataColumn(byteLength, 0), VECTOR_DATA_LENGTH],
    where: { column: "MainId", in: [row.id] },
    limit: row.ordinal + 1,
  });
  const match = found[row.ordinal];
  if (match === undefined || readClipInteger(match[0]) !== canvasId || readClipInteger(match[1]) !== row.layerId || readClipInteger(match[3]) !== byteLength) {
    return null;
  }
  const value = match[2];
  return value instanceof Uint8Array && value.byteLength === byteLength ? value : null;
}

// ---------------------------------------------------------------------------
// 래스터 연결
// ---------------------------------------------------------------------------

export type ClipChainFailure = "tables-missing" | "mipmap-missing" | "mipmap-info-missing" | "offscreen-link-missing";

export interface ClipOffscreenRef {
  readonly offscreenId: number;
  /** `MipmapInfo.ThisScale`(100 = 원본 크기). 열이 없으면 null. */
  readonly scale: number | null;
}

/**
 * `Layer.LayerRenderMipmap`(또는 마스크 쪽) id마다 첫 단계 `MipmapInfo`가 가리키는 오프스크린을 찾는다: `Mipmap.MainId →
 * Mipmap.BaseMipmapInfo → MipmapInfo.MainId → MipmapInfo.Offscreen`. 제3자 명세는 첫 단계가 원본 크기(`ThisScale` 100)라고 적었다.
 * 연결이 끊어진 id는 이유 코드를 값으로 돌려준다.
 */
export async function resolveClipMipmapChains(ctx: ClipReaderContext, mipmapIds: readonly number[]): Promise<Map<number, ClipOffscreenRef | ClipChainFailure>> {
  const result = new Map<number, ClipOffscreenRef | ClipChainFailure>();
  const unique = [...new Set(mipmapIds)].sort((left, right) => left - right);
  if (unique.length === 0) return result;
  const mipmapColumns = await tableColumns(ctx, "Mipmap");
  const infoColumns = await tableColumns(ctx, "MipmapInfo");
  if (
    mipmapColumns === null ||
    infoColumns === null ||
    missing(["MainId", "BaseMipmapInfo"], mipmapColumns).length > 0 ||
    missing(["MainId", "Offscreen"], infoColumns).length > 0
  ) {
    ctx.warnings.add("metadata", "clip-raster-tables-missing", "Mipmap·MipmapInfo 표(또는 필요한 열)가 없어 레이어 픽셀을 찾을 수 없다");
    for (const id of unique) result.set(id, "tables-missing");
    return result;
  }

  const baseInfoByMipmap = new Map<number, number>();
  for (const batch of chunkClipIds(unique, CLIP_SQLITE_MAX_IN_VALUES)) {
    const rows = await selectRows(ctx, {
      table: "Mipmap",
      columns: [clipNumberColumn("MainId"), clipNumberColumn("BaseMipmapInfo")],
      where: { column: "MainId", in: batch },
      orderBy: "MainId",
      limit: batch.length,
    });
    for (const row of rows) {
      const id = readClipInteger(row[0]);
      const base = readClipInteger(row[1]);
      if (id !== null && base !== null && base > 0 && !baseInfoByMipmap.has(id)) baseInfoByMipmap.set(id, base);
    }
  }

  const infoIds = [...new Set(baseInfoByMipmap.values())].sort((left, right) => left - right);
  const hasScale = infoColumns.has("ThisScale");
  const infoById = new Map<number, ClipOffscreenRef | null>();
  for (const batch of chunkClipIds(infoIds, CLIP_SQLITE_MAX_IN_VALUES)) {
    const rows = await selectRows(ctx, {
      table: "MipmapInfo",
      columns: [clipNumberColumn("MainId"), clipNumberColumn("Offscreen"), ...(hasScale ? [clipNumberColumn("ThisScale")] : [])],
      where: { column: "MainId", in: batch },
      orderBy: "MainId",
      limit: batch.length,
    });
    for (const row of rows) {
      const id = readClipInteger(row[0]);
      if (id === null || infoById.has(id)) continue;
      const offscreenId = readClipInteger(row[1]);
      infoById.set(id, offscreenId !== null && offscreenId > 0 ? { offscreenId, scale: hasScale ? readClipNumber(row[2]) : null } : null);
    }
  }

  for (const id of unique) {
    const baseInfo = baseInfoByMipmap.get(id);
    if (baseInfo === undefined) {
      result.set(id, "mipmap-missing");
      continue;
    }
    const info = infoById.get(baseInfo);
    result.set(id, info === undefined ? "mipmap-info-missing" : info === null ? "offscreen-link-missing" : info);
  }
  return result;
}

/** `Offscreen.Attribute`에서 받아들이는 최대 바이트. 정상 값은 수백 바이트에 블록 수 x 4바이트를 더한 정도이며(블록 16,384개여도 약 64 KiB) 이를 넘으면 읽지 않는다. */
export const CLIP_ATTRIBUTE_MAX_BYTES = 1_048_576;
/** `Offscreen.BlockData`(외부 ID)에서 읽는 최대 길이. 정상 ID는 40자이고 이보다 긴 값은 어떤 외부 블록과도 맞지 않는다. */
export const CLIP_EXTERNAL_ID_READ_LIMIT = 4096;
/** 외부 ID 셀의 요청. 외부 ID는 ASCII라 TEXT도 같은 바이트 수(`CLIP_EXTERNAL_ID_READ_LIMIT`)까지만 받는다(TEXT는 `textLimit × 4`바이트). */
export const clipExternalIdColumn = (name: string): ClipSqliteColumn => ({ name, limit: CLIP_EXTERNAL_ID_READ_LIMIT, textLimit: CLIP_EXTERNAL_ID_READ_LIMIT / 4 });

/**
 * 외부 ID 칸(`Offscreen.BlockData`·`VectorObjectList.VectorData`)을 글자로 바꾼다. 글자는 그대로, BLOB은 latin1로 풀고 끝의 NUL을 뗀다.
 * NULL·빈 값은 저장된 데이터가 없다는 뜻이라 null이고, 숫자는 외부 ID 자리에 다른 종류의 값이 든 손상이라 `invalid`다.
 */
export function readClipExternalId(value: ClipSqliteValue | undefined): { readonly externalId: string | null; readonly invalid: boolean } {
  let externalId: string | null = null;
  if (typeof value === "string") externalId = value;
  else if (value instanceof Uint8Array) externalId = LATIN1.decode(value);
  if (externalId !== null) externalId = stripTrailingNuls(externalId);
  return { externalId: externalId === null || externalId.length === 0 ? null : externalId, invalid: typeof value === "number" || typeof value === "bigint" };
}

export interface ClipOffscreenRow {
  /** `Offscreen.Attribute` BLOB. 없거나 BLOB가 아니거나 `CLIP_ATTRIBUTE_MAX_BYTES`를 넘으면 null. */
  readonly attribute: Uint8Array | null;
  /** `Attribute`가 `CLIP_ATTRIBUTE_MAX_BYTES`를 넘어 읽지 않았으면 true. */
  readonly attributeOversized: boolean;
  /** `Offscreen.BlockData`가 담은 외부 ID(`CLIP_EXTERNAL_ID_READ_LIMIT`자까지). 없으면 null. */
  readonly externalId: string | null;
  /**
   * `Offscreen.BlockData`가 글자·BLOB가 아닌 숫자(정수·실수)면 true. NULL·빈 값(저장된 데이터 없음)과 달리 외부 ID 자리에 다른 종류의 값이 든
   * 손상이라 "데이터 없음"으로 읽지 않는다.
   */
  readonly externalIdInvalid: boolean;
}

/** 오프스크린 id 목록(`CLIP_SQLITE_MAX_IN_VALUES` 이하)의 행을 읽는다. */
export type ClipOffscreenRowReader = (ids: readonly number[]) => Promise<Map<number, ClipOffscreenRow>>;

/** `Offscreen` 표의 열을 한 번만 확인하고 여러 번 부르는 판독기를 만든다. 표가 없으면 경고를 남기고 null을 돌려준다. */
export async function createClipOffscreenReader(ctx: ClipReaderContext): Promise<ClipOffscreenRowReader | null> {
  const columns = await tableColumns(ctx, "Offscreen");
  if (columns === null || missing(["MainId", "Attribute", "BlockData"], columns).length > 0) {
    ctx.warnings.add("metadata", "clip-raster-tables-missing", "Offscreen 표(또는 Attribute·BlockData 열)가 없어 레이어 픽셀을 찾을 수 없다");
    return null;
  }
  return async (ids) => {
    const rows = await selectRows(ctx, {
      table: "Offscreen",
      columns: [clipNumberColumn("MainId"), { name: "Attribute", limit: CLIP_ATTRIBUTE_MAX_BYTES + 1, textLimit: 0 }, clipExternalIdColumn("BlockData")],
      where: { column: "MainId", in: ids },
      orderBy: "MainId",
      limit: ids.length,
    });
    const byId = new Map<number, ClipOffscreenRow>();
    for (const row of rows) {
      const id = readClipInteger(row[0]);
      if (id === null || byId.has(id)) continue;
      const attribute = row[1];
      const { externalId, invalid } = readClipExternalId(row[2]);
      const oversized = attribute instanceof Uint8Array && attribute.byteLength > CLIP_ATTRIBUTE_MAX_BYTES;
      byId.set(id, {
        attribute: attribute instanceof Uint8Array && !oversized ? attribute : null,
        attributeOversized: oversized,
        externalId,
        externalIdInvalid: invalid,
      });
    }
    return byId;
  };
}

// ---------------------------------------------------------------------------
// 미리보기
// ---------------------------------------------------------------------------

/** `CanvasPreview.ImageData`의 PNG를 복사해 돌려준다. 표·행이 없거나 PNG가 아니거나 한도를 넘으면 null(필요하면 경고를 남긴다). */
export async function readClipPreviewPng(ctx: ClipReaderContext, canvasId: number): Promise<Uint8Array | null> {
  try {
    return await readPreview(ctx, canvasId);
  } catch (error) {
    // 미리보기는 부가 정보다. 읽지 못해도 레이어를 이미 읽은 문서 전체를 버리지 않고 경고만 남긴다.
    if (error instanceof ClipDocumentError && error.code === "reader-failed") {
      ctx.warnings.add("resource", "clip-preview-unreadable", `미리보기를 읽지 못했다: ${clipDiagnosticText(error.message, 200)}`);
      return null;
    }
    throw error;
  }
}

async function readPreview(ctx: ClipReaderContext, canvasId: number): Promise<Uint8Array | null> {
  const columns = await tableColumns(ctx, "CanvasPreview");
  if (columns === null || !columns.has("ImageData")) return null;
  const where = columns.has("CanvasId") ? { where: { column: "CanvasId", in: [canvasId] } } : {};
  const order = columns.has("MainId") ? { orderBy: "MainId" } : {};
  const sizes = await selectRows(ctx, {
    table: "CanvasPreview",
    columns: [{ name: "ImageData", mode: "length" }],
    ...where,
    ...order,
    limit: 1,
  });
  const size = readClipInteger(sizes[0]?.[0]);
  if (size === null || size <= 0) return null;
  if (size > ctx.limits.maxPreviewBytes) {
    ctx.warnings.add("resource", "clip-preview-too-large", `미리보기 PNG ${size}바이트가 한도 ${ctx.limits.maxPreviewBytes}를 넘어 읽지 않았다`);
    return null;
  }
  // 값도 한도까지만 받아 길이 물음과 따로 크기를 막는다. PNG는 BLOB이라 TEXT는 옮기지 않는다(빈 글자가 와서 읽지 못했다고 알린다).
  const rows = await selectRows(ctx, {
    table: "CanvasPreview",
    columns: [{ name: "ImageData", limit: ctx.limits.maxPreviewBytes, textLimit: 0 }],
    ...where,
    ...order,
    limit: 1,
  });
  const data = rows[0]?.[0];
  if (!(data instanceof Uint8Array) || data.byteLength !== size) {
    ctx.warnings.add("resource", "clip-preview-unreadable", "미리보기 ImageData가 BLOB가 아니거나 길이가 앞서 물은 값과 다르다");
    return null;
  }
  if (!PNG_SIGNATURE.every((byte, index) => data[index] === byte)) {
    ctx.warnings.add("resource", "clip-preview-not-png", "미리보기 ImageData가 PNG 서명으로 시작하지 않아 읽지 않았다");
    return null;
  }
  return new Uint8Array(data);
}
