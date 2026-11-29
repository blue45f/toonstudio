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
import { CLIP_LAYER_COLUMNS, projectClipLayerRow, readClipInteger, readClipNumber, type ClipLayerRow } from "./chunked-sqlite-layer-model";
import { stripTrailingNuls } from "./format-common";

export interface ClipReaderContext {
  readonly db: ClipSqliteDatabase;
  readonly limits: ClipDocumentLimits;
  readonly warnings: ClipIssueList;
  readonly signal: AbortSignal | undefined;
  /**
   * 가져오는 캔버스의 `Canvas.MainId`. 레이어 칸을 행 ID로 읽지 못해 `MainId`로 묶음 조회할 때(`layerRows`가 없거나 `Layer`에 `_PW_ID` 열이
   * 없을 때) `CanvasId`가 다른 행을 그 레이어의 행으로 받지 않는 데 쓴다(`readClipLayerRows`가 그 캔버스의 행만 레이어로 읽기 때문이다).
   */
  readonly canvasId?: number;
  /**
   * `readClipLayerRows`가 레이어로 쓴 행. 있고 `Layer`에 `_PW_ID` 열이 있으면 텍스트 칸·벡터 연결 열을 각 행의 행 ID(`rowId`)로 읽어, 레이어
   * 속성을 읽은 바로 그 행에서 가져온다.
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

async function tableColumns(ctx: ClipReaderContext, table: string): Promise<ReadonlySet<string> | null> {
  const columns = await query(ctx, () => ctx.db.tableColumns(table));
  if (columns === null) return null;
  if (!Array.isArray(columns)) throw new ClipDocumentError(`${table} 열 목록이 배열이 아니다`, "reader-failed");
  return new Set(columns.filter((name): name is string => typeof name === "string"));
}

/** `select`를 부르고 판독기 약속(행 수 ≤ limit, 행마다 열 수 일치)을 확인한다. */
async function selectRows(ctx: ClipReaderContext, request: ClipSqliteSelect): Promise<readonly (readonly ClipSqliteValue[])[]> {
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
  }
  return rows;
}

const plain = (name: string): ClipSqliteColumn => ({ name });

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
  [5, "pt"],
]);
/** 1인치가 몇 단위인지. */
const UNITS_PER_INCH: Readonly<Record<Exclude<ClipCanvasUnit, "px">, number>> = { cm: 2.54, mm: 25.4, inch: 1, pt: 72 };

/** 가장 가까운 정수로 반올림하되 정확히 .5면 짝수 쪽으로 간다. */
export function roundClipHalfEven(value: number): number {
  const floor = Math.floor(value);
  const fraction = value - floor;
  if (fraction < 0.5) return floor;
  if (fraction > 0.5) return floor + 1;
  return floor % 2 === 0 ? floor : floor + 1;
}

export interface ClipCanvasPixelSize {
  readonly unit: ClipCanvasUnit;
  readonly width: number;
  readonly height: number;
  readonly source: ClipCanvasInfo["sizeSource"];
}

/**
 * 캔버스 크기를 픽셀로 환산한다. 단위 코드는 S1의 표(0 px, 1 cm, 2 mm, 3 inch, 5 pt)를 따른다. 픽셀이 아닌 단위는 `값 / (단위/인치) * dpi`를
 * 가장 가까운 정수(정확히 .5면 짝수)로 반올림한다 — S1이 "偶数丸め"라고만 적어 규칙이 모호하므로 가정이다(예: 297 mm, 600 dpi → 7016).
 * 단위를 모르거나 값이 유한하지 않으면 null. 픽셀 단위는 해상도를 쓰지 않으므로 해상도가 없어도(null) 된다.
 */
export function computeClipCanvasPixels(unitCode: number, widthValue: number, heightValue: number, resolution: number | null): ClipCanvasPixelSize | null {
  const unit = UNITS.get(unitCode);
  if (unit === undefined || !Number.isFinite(widthValue) || !Number.isFinite(heightValue)) return null;
  if (unit === "px") return { unit, width: roundClipHalfEven(widthValue), height: roundClipHalfEven(heightValue), source: "pixel-unit" };
  if (resolution === null || !Number.isFinite(resolution) || resolution <= 0) return null;
  const perInch = UNITS_PER_INCH[unit];
  return {
    unit,
    width: roundClipHalfEven((widthValue / perInch) * resolution),
    height: roundClipHalfEven((heightValue / perInch) * resolution),
    source: "unit-conversion",
  };
}

const CANVAS_REQUIRED = ["MainId", "CanvasUnit", "CanvasWidth", "CanvasHeight", "CanvasResolution", "CanvasRootFolder"] as const;
const CANVAS_OPTIONAL = ["CanvasDefaultColorTypeIndex", "CanvasChannelBytes"] as const;

export async function readClipCanvas(ctx: ClipReaderContext): Promise<ClipCanvasInfo> {
  const columns = await tableColumns(ctx, "Canvas");
  if (columns === null) throw new ClipDocumentError("문서 DB에 Canvas 표가 없다", "database-invalid");
  const absent = missing(CANVAS_REQUIRED, columns);
  if (absent.length > 0) throw new ClipDocumentError(`Canvas 표에 필수 열이 없다: ${absent.join(", ")}`, "database-invalid");
  const names: string[] = [...CANVAS_REQUIRED, ...CANVAS_OPTIONAL.filter((name) => columns.has(name))];
  const rows = await selectRows(ctx, { table: "Canvas", columns: names.map(plain), orderBy: "MainId", limit: 2 });
  const row = rows[0];
  if (row === undefined) throw new ClipDocumentError("Canvas 표에 행이 없다", "database-invalid");
  if (rows.length > 1) {
    ctx.warnings.add("metadata", "clip-canvas-multiple", "Canvas 행이 둘 이상이다. MainId가 가장 작은 캔버스만 읽는다");
  }
  const cell = (name: string): ClipSqliteValue | undefined => row[names.indexOf(name)];

  const id = readClipInteger(cell("MainId"));
  const rootFolderId = readClipInteger(cell("CanvasRootFolder"));
  // 단위 셀이 NULL이면 픽셀(0)로 본다. 해상도 셀이 NULL이면 해상도 없음이며 픽셀 단위일 때만 허용된다(그 밖의 단위는 환산할 수 없다).
  const unitCell = cell("CanvasUnit");
  const unitCode = unitCell === null ? 0 : readClipInteger(unitCell);
  const widthValue = readClipNumber(cell("CanvasWidth"));
  const heightValue = readClipNumber(cell("CanvasHeight"));
  const resolutionCell = cell("CanvasResolution");
  const resolution = resolutionCell === null ? null : readClipNumber(resolutionCell);
  if (id === null || id <= 0) throw new ClipDocumentError("Canvas.MainId가 양의 정수가 아니다", "database-invalid");
  if (rootFolderId === null || rootFolderId <= 0) throw new ClipDocumentError("Canvas.CanvasRootFolder가 양의 정수가 아니다", "database-invalid");
  if (unitCode === null) throw new ClipDocumentError("Canvas.CanvasUnit이 정수가 아니다", "database-invalid");
  if (widthValue === null || heightValue === null) throw new ClipDocumentError("Canvas의 폭·높이 값이 올바른 수가 아니다", "database-invalid");
  if (resolutionCell !== null && resolution === null) throw new ClipDocumentError("Canvas.CanvasResolution이 올바른 수가 아니다", "database-invalid");
  const size = computeClipCanvasPixels(unitCode, widthValue, heightValue, resolution);
  if (size === null) {
    throw new ClipDocumentError(`캔버스 크기를 픽셀로 바꿀 수 없다 (단위 코드 ${unitCode}, 해상도 ${resolution ?? "없음"})`, "database-invalid");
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
/** 행 ID 열(`_PW_ID`, S1 02: SQLite 행 ID). 정수만 쓰므로 잘못 든 글자·BLOB은 판독기가 16바이트에서 자르게 한다. */
const ROW_ID_COLUMN: ClipSqliteColumn = { name: "_PW_ID", limit: 16 };

/**
 * 캔버스의 `Layer` 행을 `MainId` 순으로 읽는다. 행(루트 폴더 포함)이 `maxLayers + 1`개를 넘으면 `limit-exceeded`. `MainId`가 되풀이되면 처음
 * 행만 쓴다. `Layer`에 `_PW_ID` 열이 있으면 쓴 행마다 행 ID를 `rowId`로 남긴다(텍스트 칸·벡터 연결 열을 그 행에서 읽으려는 것이다).
 */
export async function readClipLayerRows(ctx: ClipReaderContext, canvasId: number): Promise<Map<number, ClipLayerRow>> {
  const columns = await tableColumns(ctx, "Layer");
  if (columns === null) throw new ClipDocumentError("문서 DB에 Layer 표가 없다", "database-invalid");
  const absent = missing(LAYER_REQUIRED, columns);
  if (absent.length > 0) throw new ClipDocumentError(`Layer 표에 필수 열이 없다: ${absent.join(", ")}`, "database-invalid");
  const requested = [...CLIP_LAYER_COLUMNS.filter((column) => columns.has(column.name)), ...(columns.has(ROW_ID_COLUMN.name) ? [ROW_ID_COLUMN] : [])];
  const maxRows = ctx.limits.maxLayers + 1;
  const rows = await selectRows(ctx, {
    table: "Layer",
    columns: requested,
    ...(columns.has("CanvasId") ? { where: { column: "CanvasId", in: [canvasId] } } : {}),
    orderBy: "MainId",
    limit: maxRows + 1,
  });
  if (rows.length > maxRows) throw new ClipDocumentError(`레이어 행이 ${ctx.limits.maxLayers}개(루트 제외)를 넘는다`, "limit-exceeded");
  const positions = new Map(requested.map((column, index) => [column.name, index] as const));
  const rowIdAt = positions.get(ROW_ID_COLUMN.name);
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
    if (byId.has(projected.id)) {
      ctx.warnings.add("semantic", "clip-layer-duplicate-id", `Layer.MainId ${projected.id}가 두 번 나온다. 처음 행만 쓴다`);
      continue;
    }
    byId.set(projected.id, rowIdAt === undefined ? projected : { ...projected, rowId: readClipInteger(row[rowIdAt]) });
  }
  if (skipped > 0) ctx.warnings.add("semantic", "clip-layer-row-invalid", `MainId가 양의 정수가 아닌 Layer 행 ${skipped}개를 건너뛰었다`);
  return byId;
}

/** `VectorObjectList`에 든 레이어 id 집합. 표가 없으면 빈 집합(벡터 레이어를 이 표로 가려내지 못한다). */
export async function readClipVectorLayerIds(ctx: ClipReaderContext): Promise<Set<number>> {
  try {
    const columns = await tableColumns(ctx, "VectorObjectList");
    if (columns === null) return new Set();
    if (!columns.has("LayerId")) {
      ctx.warnings.add("semantic", "clip-vector-list-columns-missing", "VectorObjectList에 LayerId 열이 없어 벡터 레이어를 가려내지 못했다(vector는 null)");
      return new Set();
    }
    const limit = ctx.limits.maxLayers + 1;
    const rows = await selectRows(ctx, { table: "VectorObjectList", columns: [plain("LayerId")], distinct: true, orderBy: "LayerId", limit });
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

/** `MainId`로 칸을 읽을 때 거를 캔버스 열. 정수만 쓰므로 잘못 든 글자·BLOB은 판독기가 16바이트에서 자르게 한다. */
const CANVAS_ID_COLUMN: ClipSqliteColumn = { name: "CanvasId", limit: 16 };

/** `Layer` 칸 묶음 조회의 사정: 행 ID로 읽을 레이어 행, 또는 `MainId`로 읽을 때 거를 캔버스. */
interface LayerRowQuery {
  /** `Layer`에 `_PW_ID` 열이 있고 `ctx.layerRows`가 있으면 그 행들이다. 칸을 각 행의 행 ID로 읽는다. */
  readonly rows: ReadonlyMap<number, ClipLayerRow> | undefined;
  readonly canvasId: number | undefined;
}

/**
 * `Layer` 칸을 레이어 id마다 한 행씩 돌려준다(행의 첫 칸이 `MainId`, 그다음이 `columns`다). 칸을 받지 못한 레이어 가운데 행을 집어 오지 못한
 * 것은 `clip-layer-rows-crowded`로 알리고 행 없이 둔다.
 * - 행 ID로(`query.rows`가 있을 때): `readClipLayerRows`가 레이어로 쓴 행의 행 ID(`_PW_ID`)로 묻고, 돌아온 행의 `MainId`·행 ID가 그 행과
 *   같은지 본다. 그래서 칸은 레이어 속성을 읽은 바로 그 행에서 온다(같은 `MainId`의 행을 판독기가 어느 순서로 주는지에 기대지 않는다). 되풀이된
 *   `MainId`나 다른 캔버스의 행은 이 조회에 들지 않는다. 행 ID가 안전 정수가 아닌 레이어는 알린다. 행 ID가 되풀이된 표(`_PW_ID`가 행 ID 별칭이
 *   아닌, S1 목록 밖의 표)에서 같은 행 ID의 다른 행이 한도를 채우면 받지 못한 레이어만 `MainId`로 한 번 더 묻는다(행 ID가 같은 행만 받는다).
 * - `MainId`로(그 밖): `MainId IN ids`로 한 번 묻고(한도는 id 수) `canvasId`가 다른 행은 받지 않는다. 한도에 닿았을 때 경계와 그 뒤의 id, 이
 *   캔버스의 행으로 보지 않은 행만 온 id(`CanvasId`가 정수가 아니어서 `readClipLayerRows`의 SQL 비교와 판정이 갈린 행 등)를 알린다.
 */
async function selectLayerCells(
  ctx: ClipReaderContext,
  what: string,
  columns: readonly ClipSqliteColumn[],
  ids: readonly number[],
  query: LayerRowQuery,
): Promise<Map<number, readonly ClipSqliteValue[]>> {
  const unique = [...new Set(ids)];
  const found = new Map<number, readonly ClipSqliteValue[]>();
  if (unique.length === 0) return found;
  const crowded =
    query.rows === undefined ? await selectCellsByMainId(ctx, columns, unique, query.canvasId, found) : await selectCellsByRowId(ctx, columns, unique, query.rows, found);
  if (crowded > 0) {
    ctx.warnings.add(
      "semantic",
      "clip-layer-rows-crowded",
      `${what}: 레이어로 읽은 Layer 행을 다시 집어 오지 못해(안전 정수가 아닌 행 ID, 조회 한도를 채운 되풀이된 행, 정수가 아닌 CanvasId) 레이어 ${crowded}개의 칸을 읽지 못했다`,
    );
  }
  return found;
}

/** 행 ID로 칸을 읽는다(`selectLayerCells`). 알릴 레이어 수를 돌려준다. */
async function selectCellsByRowId(
  ctx: ClipReaderContext,
  columns: readonly ClipSqliteColumn[],
  ids: readonly number[],
  layerRows: ReadonlyMap<number, ClipLayerRow>,
  found: Map<number, readonly ClipSqliteValue[]>,
): Promise<number> {
  const wanted = new Map<number, number>();
  let unreadable = 0;
  for (const id of ids) {
    const row = layerRows.get(id);
    // 이 캔버스의 레이어 행이 아니면 칸도 없다.
    if (row === undefined) continue;
    if (typeof row.rowId === "number") wanted.set(id, row.rowId);
    else unreadable += 1;
  }
  if (wanted.size === 0) return unreadable;
  const requested = [plain("MainId"), ...columns, ROW_ID_COLUMN];
  const rowIdAt = requested.length - 1;
  const accept = (row: readonly ClipSqliteValue[]): number | null => {
    const id = readClipInteger(row[0]);
    return id !== null && !found.has(id) && wanted.get(id) === readClipInteger(row[rowIdAt]) ? id : null;
  };
  const rowIds = [...new Set(wanted.values())];
  const full = await collectLayerRows(ctx, { table: "Layer", columns: requested, where: { column: ROW_ID_COLUMN.name, in: rowIds }, limit: wanted.size }, accept, found);
  let missed = [...wanted.keys()].filter((id) => !found.has(id));
  if (full && missed.length > 0) {
    await collectLayerRows(ctx, { table: "Layer", columns: requested, where: { column: "MainId", in: missed }, limit: missed.length }, accept, found);
    missed = missed.filter((id) => !found.has(id));
  }
  return unreadable + missed.length;
}

/** 칸 조회를 하나 묻고 받을 행을 `found`에 넣는다. 한도만큼 왔으면 true. 받지 않은 행은 이 함수가 끝나면 놓는다(다음 조회 동안 쥐지 않는다). */
async function collectLayerRows(
  ctx: ClipReaderContext,
  request: ClipSqliteSelect,
  accept: (row: readonly ClipSqliteValue[]) => number | null,
  found: Map<number, readonly ClipSqliteValue[]>,
): Promise<boolean> {
  const rows = await selectRows(ctx, request);
  for (const row of rows) {
    const id = accept(row);
    if (id !== null) found.set(id, row);
  }
  return rows.length >= request.limit;
}

/** `MainId`로 칸을 읽는다(`selectLayerCells`). 알릴 레이어 수를 돌려준다. */
async function selectCellsByMainId(
  ctx: ClipReaderContext,
  columns: readonly ClipSqliteColumn[],
  ids: readonly number[],
  canvasId: number | undefined,
  found: Map<number, readonly ClipSqliteValue[]>,
): Promise<number> {
  const requested = [plain("MainId"), ...columns, ...(canvasId === undefined ? [] : [CANVAS_ID_COLUMN])];
  const asked = new Set(ids);
  const otherCanvas = new Set<number>();
  const rows = await selectRows(ctx, { table: "Layer", columns: requested, where: { column: "MainId", in: ids }, orderBy: "MainId", limit: ids.length });
  let last: number | null = null;
  for (const row of rows) {
    const id = readClipInteger(row[0]);
    if (id === null) continue;
    last = id;
    if (found.has(id) || !asked.has(id)) continue;
    if (canvasId !== undefined && readClipInteger(row[requested.length - 1]) !== canvasId) otherCanvas.add(id);
    else found.set(id, row);
  }
  // 행은 `MainId` 순서로 오므로 한도에 닿았을 때 경계보다 작은 id는 행을 다 본 것이다(행이 없으면 이 캔버스의 행이 없다).
  const full = rows.length >= ids.length;
  return ids.filter((id) => !found.has(id) && (otherCanvas.has(id) || (full && (last === null || id >= last)))).length;
}

/** `Layer` 열 목록으로 묶음 조회의 사정을 정한다. 캔버스는 `CanvasId` 열이 있고 캔버스를 알 때만 거른다(없는 열은 거를 수 없다). */
function layerRowQuery(ctx: ClipReaderContext, columns: ReadonlySet<string> | null): LayerRowQuery {
  return {
    rows: columns?.has(ROW_ID_COLUMN.name) === true ? ctx.layerRows : undefined,
    canvasId: ctx.canvasId !== undefined && columns?.has("CanvasId") === true ? ctx.canvasId : undefined,
  };
}

/** 텍스트 칸을 한 번에 묻는 레이어 수(칸을 읽는 조회 하나도 이 행 수를 넘지 않는다). 배열 칸 하나가 1 MiB까지 올 수 있어 작게 잡는다. */
const TEXT_CELL_BATCH = 16;
export const CLIP_TEXT_COLUMNS = ["TextLayerString", "TextLayerAttributes", "TextLayerStringArray", "TextLayerAttributesArray"] as const;
export type ClipTextColumn = (typeof CLIP_TEXT_COLUMNS)[number];

/**
 * 레이어의 텍스트 칸 넷을 `TEXT_CELL_BATCH`행씩 읽어 id마다 한 행(`selectLayerCells`)을 `ids`의 순서대로 `onRow`에 넘긴다. 큰 칸이
 * 한꺼번에 메모리에 올라오지 않게 하려는 것이다. 칸마다 `cellLimits`의 바이트 수 + 1까지만 요청하므로 넘친 칸은 받는 쪽이 길이로 알아챈다.
 * `Layer`에 없는 열의 칸은 null이다. 텍스트 열이 하나도 없으면 `onRow`를 부르지 않는다. `onRow`가 거짓을 돌려주면 남은 행을 읽지 않는다(그
 * 뒤 id는 `onRow`에 오지 않는다).
 */
export async function readClipTextCells(
  ctx: ClipReaderContext,
  ids: readonly number[],
  cellLimits: Readonly<Record<ClipTextColumn, number>>,
  onRow: (id: number, cells: Readonly<Record<ClipTextColumn, ClipSqliteValue>>) => boolean,
): Promise<void> {
  if (ids.length === 0) return;
  const columns = await tableColumns(ctx, "Layer");
  const present = CLIP_TEXT_COLUMNS.filter((name) => columns?.has(name) === true);
  if (present.length === 0) return;
  // 첫 본문 칸만 TEXT로도 읽는다. 서식·배열 칸은 BLOB만 뜻이 있으므로 TEXT 내용은 옮기지 않는다(형식만 알 수 있게 빈 글자가 온다).
  const requested = present.map((name): ClipSqliteColumn => ({ name, limit: cellLimits[name] + 1, ...(name === "TextLayerString" ? {} : { textLimit: 0 }) }));
  const query = layerRowQuery(ctx, columns);
  for (const batch of chunkClipIds(ids, TEXT_CELL_BATCH)) {
    if (!deliverTextRows(batch, await selectLayerCells(ctx, "텍스트 칸", requested, batch, query), present, onRow)) return;
  }
}

/**
 * 묶음의 행을 `batch` 순서로 `onRow`에 넘기고 행을 버린다. `onRow`가 거짓을 돌려주면 거짓이다. 다음 묶음을 묻는 동안 이 묶음의 큰 칸이 남지
 * 않도록 비동기 함수 밖(동기 함수)에서 행을 다룬다(멈춘 비동기 함수의 변수가 마지막 행을 쥐고 있을 수 있다).
 */
function deliverTextRows(
  batch: readonly number[],
  rows: Map<number, readonly ClipSqliteValue[]>,
  present: readonly ClipTextColumn[],
  onRow: (id: number, cells: Readonly<Record<ClipTextColumn, ClipSqliteValue>>) => boolean,
): boolean {
  try {
    for (const id of batch) {
      const row = rows.get(id);
      if (row === undefined) continue;
      const cell = (name: ClipTextColumn): ClipSqliteValue => {
        const at = present.indexOf(name);
        return at < 0 ? null : (row[at + 1] ?? null);
      };
      const proceed = onRow(id, {
        TextLayerString: cell("TextLayerString"),
        TextLayerAttributes: cell("TextLayerAttributes"),
        TextLayerStringArray: cell("TextLayerStringArray"),
        TextLayerAttributesArray: cell("TextLayerAttributesArray"),
      });
      if (!proceed) return false;
    }
    return true;
  } finally {
    rows.clear();
  }
}

/** `Layer.VectorNormal*Index`: 획·채움·말풍선 목록의 `VectorObjectList.MainId`(S1 05). 열이 없거나 정수가 아니면 null. */
export interface ClipLayerVectorLinks {
  readonly stroke: number | null;
  readonly fill: number | null;
  readonly balloon: number | null;
}

const VECTOR_LINK_COLUMNS = ["VectorNormalStrokeIndex", "VectorNormalFillIndex", "VectorNormalBalloonIndex"] as const;

/**
 * 대상 레이어의 벡터 목록 연결 열 셋을 id마다 한 행(`selectLayerCells`)에서 읽는다. 정수만 연결로 보고, 잘못 든 글자·BLOB는 판독기가
 * 16바이트에서 잘라 큰 셀이 올라오지 않게 한 뒤 null로 읽는다. 없는 열은 null이다.
 */
export async function readClipVectorLinks(ctx: ClipReaderContext, layerIds: readonly number[]): Promise<Map<number, ClipLayerVectorLinks>> {
  const links = new Map<number, ClipLayerVectorLinks>();
  if (layerIds.length === 0) return links;
  const columns = await tableColumns(ctx, "Layer");
  const present = VECTOR_LINK_COLUMNS.filter((name) => columns?.has(name) === true);
  if (present.length === 0) return links;
  const requested = present.map((name): ClipSqliteColumn => ({ name, limit: 16 }));
  const query = layerRowQuery(ctx, columns);
  for (const batch of chunkClipIds([...new Set(layerIds)], CLIP_SQLITE_MAX_IN_VALUES)) {
    for (const [id, row] of await selectLayerCells(ctx, "벡터 연결 열", requested, batch, query)) {
      const value = (name: (typeof VECTOR_LINK_COLUMNS)[number]): number | null => {
        const at = present.indexOf(name);
        return at < 0 ? null : readClipInteger(row[at + 1]);
      };
      links.set(id, { stroke: value("VectorNormalStrokeIndex"), fill: value("VectorNormalFillIndex"), balloon: value("VectorNormalBalloonIndex") });
    }
  }
  return links;
}

/** 벡터 목록 행 하나(`VectorObjectList`). */
export interface ClipVectorListRow {
  /** `VectorObjectList.MainId`(레이어의 `VectorNormal*Index`가 가리키는 값). */
  readonly id: number;
  readonly layerId: number;
  /** `VectorData`가 담은 외부 ID. NULL·빈 값(저장된 데이터 없음)이면 null. */
  readonly externalId: string | null;
  /** `VectorData`가 숫자라서 외부 ID가 아니면 true. */
  readonly externalIdInvalid: boolean;
}

export interface ClipVectorListRows {
  readonly rows: readonly ClipVectorListRow[];
  /**
   * 목록 행을 다 읽었는지 알 수 없는 레이어 id(행이 `maxRows`를 넘었거나, id가 정수가 아닌 행이 한도를 채운 묶음과 그 뒤 묶음의 레이어).
   * 비었으면 모든 행을 읽었다.
   */
  readonly incompleteLayerIds: readonly number[];
}

/**
 * 대상 레이어의 벡터 목록 행을 레이어 묶음마다 `MainId` 순서로 읽는다. 표가 없으면 빈 목록이다. 표는 있는데 열(`MainId`·`LayerId`·
 * `VectorData`)이 모자라면 `clip-vector-list-columns-missing`을 남기고 빈 목록이다. 행이 요청 한도만큼 오면 거기서 멈추고, 그 묶음부터의
 * 레이어를 `incompleteLayerIds`에 담는다.
 */
export async function readClipVectorListRows(ctx: ClipReaderContext, layerIds: readonly number[], maxRows: number): Promise<ClipVectorListRows> {
  const rows: ClipVectorListRow[] = [];
  if (layerIds.length === 0) return { rows, incompleteLayerIds: [] };
  const columns = await tableColumns(ctx, "VectorObjectList");
  if (columns === null) return { rows, incompleteLayerIds: [] };
  const absent = missing(["MainId", "LayerId", "VectorData"], columns);
  if (absent.length > 0) {
    ctx.warnings.add("semantic", "clip-vector-list-columns-missing", `VectorObjectList에 ${absent.join(", ")} 열이 없어 벡터 객체를 읽지 않았다(vector는 null)`);
    return { rows, incompleteLayerIds: [] };
  }
  const batches = chunkClipIds([...new Set(layerIds)], CLIP_SQLITE_MAX_IN_VALUES);
  for (const [at, batch] of batches.entries()) {
    const limit = maxRows - rows.length + 1;
    const found = await selectRows(ctx, {
      table: "VectorObjectList",
      columns: [plain("MainId"), plain("LayerId"), { name: "VectorData", limit: CLIP_EXTERNAL_ID_READ_LIMIT }],
      where: { column: "LayerId", in: batch },
      orderBy: "MainId",
      limit,
    });
    for (const row of found) {
      if (rows.length >= maxRows) break;
      const id = readClipInteger(row[0]);
      const layerId = readClipInteger(row[1]);
      if (id === null || layerId === null) continue;
      const { externalId, invalid } = externalIdFromCell(row[2]);
      rows.push({ id, layerId, externalId, externalIdInvalid: invalid });
    }
    // 한도만큼 왔으면 뒤에 행이 더 있을 수 있다(건너뛴 행이 한도를 채운 경우도 같다).
    if (found.length >= limit) return { rows, incompleteLayerIds: batches.slice(at).flat() };
  }
  return { rows, incompleteLayerIds: [] };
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
      columns: [plain("MainId"), plain("BaseMipmapInfo")],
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
      columns: [plain("MainId"), plain("Offscreen"), ...(hasScale ? [plain("ThisScale")] : [])],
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

/**
 * 외부 ID 칸(`Offscreen.BlockData`·`VectorObjectList.VectorData`)을 글자로 바꾼다. 글자는 그대로, BLOB은 latin1로 풀고 끝의 NUL을 뗀다.
 * NULL·빈 값은 저장된 데이터가 없다는 뜻이라 null이고, 숫자는 외부 ID 자리에 다른 종류의 값이 든 손상이라 `invalid`다.
 */
function externalIdFromCell(value: ClipSqliteValue | undefined): { readonly externalId: string | null; readonly invalid: boolean } {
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
      columns: [plain("MainId"), { name: "Attribute", limit: CLIP_ATTRIBUTE_MAX_BYTES + 1 }, { name: "BlockData", limit: CLIP_EXTERNAL_ID_READ_LIMIT }],
      where: { column: "MainId", in: ids },
      orderBy: "MainId",
      limit: ids.length,
    });
    const byId = new Map<number, ClipOffscreenRow>();
    for (const row of rows) {
      const id = readClipInteger(row[0]);
      if (id === null || byId.has(id)) continue;
      const attribute = row[1];
      const { externalId, invalid } = externalIdFromCell(row[2]);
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
  const rows = await selectRows(ctx, {
    table: "CanvasPreview",
    columns: [plain("ImageData")],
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
