/**
 * @file chunked-sqlite-layer-cells.ts
 * @description `CSFCHUNK` 문서 DB의 `Layer`에서 레이어 속성 밖의 칸을 레이어 id 묶음으로 읽는다: 텍스트 칸 넷(설계 문서 3.8절)과 벡터
 *              관리자 열·옛 벡터 목록 열(3.9절). 레이어 행(`readClipLayerRows`)을 알면 그 행을 다시 집어 칸을 읽는다. 읽는 방법과 알리는 경우는
 *              설계 문서 5.2절에 있다.
 */

import { chunkClipIds, selectRows, tableColumns, type ClipReaderContext } from "./chunked-sqlite-document-reader";
import { CLIP_SQLITE_MAX_IN_VALUES, ClipDocumentError, type ClipSqliteColumn, type ClipSqliteSelect, type ClipSqliteValue } from "./chunked-sqlite-document-types";
import { clipDiagnosticText, type ClipIssueList } from "./chunked-sqlite-issues";
import {
  CLIP_CANVAS_ID_COLUMN,
  CLIP_LAYER_VECTOR_COLUMNS,
  CLIP_ROW_ID_COLUMN,
  clipNumberColumn,
  projectClipVectorManager,
  readClipInteger,
  type ClipLayerRow,
  type ClipLayerVectorManager,
} from "./chunked-sqlite-layer-model";

/** 칸 조회의 `MainId`(정수만 쓴다). */
const MAIN_ID_COLUMN: ClipSqliteColumn = clipNumberColumn("MainId");

/** `Layer` 칸 묶음 조회의 사정. */
interface LayerRowQuery {
  /** `ctx.layerRows`. */
  readonly layerRows: ReadonlyMap<number, ClipLayerRow> | undefined;
  /** 칸을 레이어 행의 행 ID로 읽는지(`Layer`에 `_PW_ID` 열이 있고 레이어 행을 알 때). */
  readonly byRowId: boolean;
  /** 돌아온 행의 캔버스를 보는지(`Layer`에 `CanvasId` 열이 있고 레이어 행이나 캔버스를 알 때). */
  readonly checkCanvas: boolean;
  readonly canvasId: number | undefined;
}

/**
 * `Layer` 칸을 레이어 id마다 한 행씩 돌려준다(행의 첫 칸이 `MainId`, 그다음이 `columns`다). 돌아온 행의 캔버스는 `sameCanvas`로 본다. 칸을
 * 받지 못한 레이어 가운데 행을 집어 오지 못한 것은 `clip-layer-rows-crowded`로 알리고 행 없이 둔다.
 * - 행 ID로(`query.byRowId`): `readClipLayerRows`가 레이어로 쓴 행의 행 ID(`_PW_ID`)로 묻고, 돌아온 행의 `MainId`·행 ID·캔버스가 그 행과
 *   같은지 본다. 행 ID가 행 ID 별칭인 표(S1 목록의 모든 `.clip`)에서는 칸이 레이어 속성을 읽은 바로 그 행에서 오고 다른 행은 이 조회에 들지
 *   않는다. 행 ID가 안전 정수가 아니거나 가려낼 수 없는(null) 레이어는 알린다. 행 ID가 되풀이된 표에서 같은 행 ID의 다른 행이 한도를 채우면
 *   받지 못한 레이어만 `MainId`로 한 번 더 묻는다(같은 조건의 행만 받는다).
 * - `MainId`로(그 밖): `MainId IN ids`로 한 번 묻고(한도는 id 수) 다른 캔버스의 행은 받지 않는다. 한도에 닿았을 때 경계와 그 뒤의 id, 캔버스가
 *   다른 행만 온 id를 알린다. 같은 캔버스에 `MainId`가 되풀이되어 레이어 행을 가려낼 수 없는(`rowId` null) 레이어는 묻지 않고 알린다(어느 행의
 *   칸인지 정할 수 없다).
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
    query.byRowId && query.layerRows !== undefined
      ? await selectCellsByRowId(ctx, columns, unique, query, query.layerRows, found)
      : await selectCellsByMainId(ctx, columns, unique, query, found);
  if (crowded > 0) {
    ctx.warnings.add(
      "semantic",
      "clip-layer-rows-crowded",
      `${what}: 레이어로 읽은 Layer 행을 다시 집어 오지 못해(가려낼 수 없는 행 ID, 조회 한도를 채운 되풀이된 행, 캔버스가 다른 행) 레이어 ${crowded}개의 칸을 읽지 못했다`,
    );
  }
  return found;
}

/** 행 ID로 칸을 읽는다(`selectLayerCells`). 알릴 레이어 수를 돌려준다. */
async function selectCellsByRowId(
  ctx: ClipReaderContext,
  columns: readonly ClipSqliteColumn[],
  ids: readonly number[],
  query: LayerRowQuery,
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
  const requested = [MAIN_ID_COLUMN, ...columns, CLIP_ROW_ID_COLUMN, ...(query.checkCanvas ? [CLIP_CANVAS_ID_COLUMN] : [])];
  const rowIdAt = columns.length + 1;
  const accept = (row: readonly ClipSqliteValue[]): number | null => {
    const id = readClipInteger(row[0]);
    if (id === null || found.has(id) || wanted.get(id) !== readClipInteger(row[rowIdAt])) return null;
    return !query.checkCanvas || sameCanvas(query, id, row[rowIdAt + 1]) ? id : null;
  };
  const rowIds = [...new Set(wanted.values())];
  const full = await collectLayerRows(ctx, { table: "Layer", columns: requested, where: { column: CLIP_ROW_ID_COLUMN.name, in: rowIds }, limit: wanted.size }, accept, found);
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
  query: LayerRowQuery,
  found: Map<number, readonly ClipSqliteValue[]>,
): Promise<number> {
  const ambiguous = ids.filter((id) => query.layerRows?.get(id)?.rowId === null).length;
  const readable = ambiguous === 0 ? ids : ids.filter((id) => query.layerRows?.get(id)?.rowId !== null);
  if (readable.length === 0) return ambiguous;
  const requested = [MAIN_ID_COLUMN, ...columns, ...(query.checkCanvas ? [CLIP_CANVAS_ID_COLUMN] : [])];
  const asked = new Set(readable);
  const otherCanvas = new Set<number>();
  const rows = await selectRows(ctx, { table: "Layer", columns: requested, where: { column: "MainId", in: readable }, orderBy: "MainId", limit: readable.length });
  let last: number | null = null;
  for (const row of rows) {
    const id = readClipInteger(row[0]);
    if (id === null) continue;
    last = id;
    if (found.has(id) || !asked.has(id)) continue;
    if (query.checkCanvas && !sameCanvas(query, id, row[requested.length - 1])) otherCanvas.add(id);
    else found.set(id, row);
  }
  // 행은 `MainId` 순서로 오므로 한도에 닿았을 때 경계보다 작은 id는 행을 다 본 것이다(행이 없으면 이 캔버스의 행이 없다).
  const full = rows.length >= readable.length;
  return ambiguous + readable.filter((id) => !found.has(id) && (otherCanvas.has(id) || (full && (last === null || id >= last)))).length;
}

/**
 * 돌아온 행의 `CanvasId` 셀이 레이어 `id`의 캔버스인지. 레이어 행이 그 셀을 갖고 있으면 그대로 견준다(`readClipLayerRows`의 SQL 비교로 그
 * 캔버스였던 값이므로 TEXT 친화도의 '1.0' 같은 값도 맞는다). 모르면 정수로 읽어 `canvasId`와 견준다.
 */
function sameCanvas(query: LayerRowQuery, id: number, cell: ClipSqliteValue | undefined): boolean {
  const expected = query.layerRows?.get(id)?.canvasCell;
  if (expected !== undefined) return sameClipCell(cell, expected);
  return query.canvasId === undefined || readClipInteger(cell) === query.canvasId;
}

/** 같은 열 요청으로 받은 두 셀이 같은 값인지. 정수는 number·bigint를 가리지 않고, BLOB은 바이트로 견준다. */
function sameClipCell(a: ClipSqliteValue | undefined, b: ClipSqliteValue | undefined): boolean {
  if (a instanceof Uint8Array || b instanceof Uint8Array) {
    return a instanceof Uint8Array && b instanceof Uint8Array && a.byteLength === b.byteLength && a.every((byte, index) => byte === b[index]);
  }
  if (typeof a === typeof b) return a === b;
  const left = readClipInteger(a);
  return left !== null && left === readClipInteger(b);
}

/** `Layer` 열 목록으로 묶음 조회의 사정을 정한다. 없는 열로는 거를 수 없다. */
function layerRowQuery(ctx: ClipReaderContext, columns: ReadonlySet<string> | null): LayerRowQuery {
  return {
    layerRows: ctx.layerRows,
    byRowId: ctx.layerRows !== undefined && columns?.has(CLIP_ROW_ID_COLUMN.name) === true,
    checkCanvas: columns?.has(CLIP_CANVAS_ID_COLUMN.name) === true && (ctx.layerRows !== undefined || ctx.canvasId !== undefined),
    canvasId: ctx.canvasId,
  };
}

/**
 * 레이어마다 한 행(`selectLayerCells`)에서 칸 하나를 `batchSize`개씩 읽어 `ids`의 순서대로 `onCell`에 넘긴다. 큰 칸이 한꺼번에 메모리에
 * 올라오지 않게 묶음의 행은 다음 묶음을 묻기 전에 버린다. 행을 다시 집어 오지 못한 레이어는 `onCell`에 오지 않는다(`selectLayerCells`가
 * 알린다). `Layer`에 그 열이 없으면 묻지 않고 false를 돌려준다.
 */
export async function readClipLayerCell(
  ctx: ClipReaderContext,
  what: string,
  column: ClipSqliteColumn,
  ids: readonly number[],
  batchSize: number,
  onCell: (id: number, cell: ClipSqliteValue) => void,
): Promise<boolean> {
  const columns = await tableColumns(ctx, "Layer");
  if (columns?.has(column.name) !== true) return false;
  const query = layerRowQuery(ctx, columns);
  for (const batch of chunkClipIds([...new Set(ids)], batchSize)) deliverCells(batch, await selectLayerCells(ctx, what, [column], batch, query), onCell);
  return true;
}

/** 묶음의 칸을 `batch` 순서로 넘기고 행을 버린다(`deliverTextRows`와 같은 까닭으로 동기 함수에서 다룬다). */
function deliverCells(batch: readonly number[], rows: Map<number, readonly ClipSqliteValue[]>, onCell: (id: number, cell: ClipSqliteValue) => void): void {
  try {
    for (const id of batch) {
      const row = rows.get(id);
      if (row !== undefined) onCell(id, row[1] ?? null);
    }
  } finally {
    rows.clear();
  }
}

/** 설정 칸을 읽을 레이어: 결과 배열의 위치, `Layer.MainId`, 진단에 붙일 경로. */
export interface ClipLayerSettingTarget {
  readonly index: number;
  readonly id: number;
  readonly path: string;
}

/** 설정 칸 하나를 푼 결과. `issue`는 알릴 것이 있을 때만 있다(`resource`면 한도 진단이다). */
export interface ClipLayerSettingParse<Setting> {
  readonly setting: Setting | null;
  readonly issue: { readonly code: string; readonly message: string; readonly resource: boolean } | null;
}

export interface ClipLayerSettingSource<Setting> {
  /** 진단에 쓸 이름. */
  readonly what: string;
  readonly column: string;
  /** 칸 하나의 상한. 판독기에는 1바이트를 더 요청하므로 `parse`가 길이로 넘친 칸을 알아챈다. */
  readonly maxBytes: number;
  /** 열이 없는 표에서는 null로 부른다. */
  readonly parse: (cell: ClipSqliteValue) => ClipLayerSettingParse<Setting>;
  /** 판독기가 끝까지 읽지 못했을 때의 진단. */
  readonly unreadable: { readonly code: string; readonly message: string };
}

/** 설정 칸을 한 번에 묻는 레이어 수. */
const SETTING_CELL_BATCH = 16;

/**
 * 대상 레이어의 설정 칸(BLOB) 하나를 `SETTING_CELL_BATCH`개씩 레이어 행에서 다시 읽어 푼다. 결과는 대상의 `index`로 찾고, 칸을 읽지 못했거나 풀지
 * 못한 레이어는 결과에 없다. 판독기가 실패해도 가져오기를 멈추지 않고 알린다(중단 신호는 그대로 던진다).
 */
export async function readClipLayerSettings<Setting>(
  ctx: ClipReaderContext,
  unsupported: ClipIssueList,
  targets: readonly ClipLayerSettingTarget[],
  source: ClipLayerSettingSource<Setting>,
): Promise<Map<number, Setting>> {
  const settings = new Map<number, Setting>();
  if (targets.length === 0) return settings;
  const byId = new Map<number, ClipLayerSettingTarget[]>();
  for (const target of targets) byId.set(target.id, [...(byId.get(target.id) ?? []), target]);
  const settle = (id: number, cell: ClipSqliteValue): void => {
    const { setting, issue } = source.parse(cell);
    for (const target of byId.get(id) ?? []) {
      if (issue !== null) {
        if (issue.resource) unsupported.add("resource", issue.code, issue.message, target.path);
        else ctx.warnings.add("semantic", issue.code, issue.message, target.path);
      }
      if (setting !== null) settings.set(target.index, setting);
    }
  };
  try {
    const column = { name: source.column, limit: source.maxBytes + 1, textLimit: 0 };
    const present = await readClipLayerCell(ctx, source.what, column, [...byId.keys()], SETTING_CELL_BATCH, settle);
    if (!present) for (const id of byId.keys()) settle(id, null);
  } catch (error) {
    if (!(error instanceof ClipDocumentError && error.code === "reader-failed")) throw error;
    ctx.warnings.add("semantic", source.unreadable.code, `${source.unreadable.message}: ${clipDiagnosticText(error.message, 200)}`);
  }
  return settings;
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

/**
 * 대상 레이어의 벡터 관리자(30차 개정, `ClipLayerRow.vectorManager`). 레이어 행을 알면(`ctx.layerRows`) 레이어 속성과 같은 행에서 함께 읽은 값을
 * 쓰고 조회하지 않는다. 모르면 id마다 한 행(`selectLayerCells`)에서 관리자 열(`CLIP_LAYER_VECTOR_COLUMNS`)을 읽는다. 정수 열은 수만, 옛 BLOB
 * 목록 열은 길이만 받으므로 큰 셀이 올라오지 않는다. 없는 열은 NULL로 본다. CSP가 벡터를 읽지 않는 레이어는 결과에 없다.
 */
export async function readClipVectorManagers(ctx: ClipReaderContext, layerIds: readonly number[]): Promise<Map<number, ClipLayerVectorManager>> {
  const managers = new Map<number, ClipLayerVectorManager>();
  if (layerIds.length === 0) return managers;
  if (ctx.layerRows !== undefined) {
    for (const id of layerIds) {
      const manager = ctx.layerRows.get(id)?.vectorManager;
      if (manager !== undefined && manager !== null) managers.set(id, manager);
    }
    return managers;
  }
  const columns = await tableColumns(ctx, "Layer");
  const present = CLIP_LAYER_VECTOR_COLUMNS.filter((column) => columns?.has(column.name) === true);
  // 관리자 표지가 없으면 CSP는 어느 레이어의 벡터도 읽지 않는다.
  if (!present.some((column) => column.name === "VectorNormalType")) return managers;
  const query = layerRowQuery(ctx, columns);
  for (const batch of chunkClipIds([...new Set(layerIds)], CLIP_SQLITE_MAX_IN_VALUES)) {
    for (const [id, row] of await selectLayerCells(ctx, "벡터 관리자 열", present, batch, query)) {
      const manager = projectClipVectorManager((name) => {
        const at = present.findIndex((column) => column.name === name);
        return at < 0 ? undefined : (row[at + 1] ?? null);
      });
      if (manager !== null) managers.set(id, manager);
    }
  }
  return managers;
}
