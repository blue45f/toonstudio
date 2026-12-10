/**
 * `.clip` 브러시 설정(`BrushStyle`)과 효과 그래프(`BrushEffectorGraphData`)의 행을 CSP가 고르는 대로 골라 읽는다(28차 개정에서 읽기 시작했고 29차
 * 개정에서 행을 고르는 규칙과 기본값을 CSP에 맞췄다. 설계 문서 3.13절). 칸의 해석과 효과 식은 `chunked-sqlite-brush.ts`, 수 열의 기본값은
 * `chunked-sqlite-brush-defaults.ts`에 있다.
 *
 * 행을 고르는 규칙(R1: CLIP STUDIO PAINT 5.1.5(macOS)의 캔버스 읽기와 브러시 관리자 읽기 코드를 정적 분석했다. 디컴파일한 코드는 옮기지 않았다):
 * - 브러시 표의 행은 모두 같은 열쇠로 한 행씩 찾는다: `MainId` = 번호, `CanvasId` = 캔버스의 `MainId`. 같은 열쇠의 행이 여럿이어도 CSP는 고르지
 *   않고 SQLite가 먼저 내는 행 하나를 받는다(정렬 없이 한 행만 청한다). 판독기는 rowid 순서로 처음 맞는 행을 쓴다.
 * - 관리자 행의 번호는 `Canvas.BrushStyleManager`다. 그 열이 없거나 칸이 NULL·0이거나 열쇠에 맞는 `BrushStyleManager` 행이 없으면 CSP는 브러시
 *   관리자를 만들지 않는다(그 캔버스의 벡터 레이어 내용도 읽지 않는다).
 * - 사슬: 관리자 행의 `FirstBrushStyle`·`FirstGraphData`에서 시작해 행의 `NextIndex`를 따라간다. 칸이 NULL이거나 열이 없으면 0으로 읽히고 0은
 *   사슬의 끝이다. 가리키는 행이 없어도 거기서 끝난다. 번호는 칸의 아래 32비트(부호 없음)다. 사슬에 없는 행은 CSP가 읽지 않는다.
 * - 둘째 설정: 설정 행의 `DualStyleIndex`가 0이 아니면 그 번호의 행을 사슬과 상관없이 같은 열쇠로 바로 찾아 그 설정에 딸린 설정으로 읽는다.
 *   둘째 설정 행의 `NextIndex`·`DualStyleIndex`는 읽지 않는다.
 *
 * CSP와 다른 점: CSP는 사슬의 행을 모두 읽고(벡터 객체가 쓰지 않는 행도) 사슬이 되돌아오면 끝나지 않는다. 판독기는 벡터 객체가 가리키는 설정과 그
 * 설정이 쓰는 그래프만 읽고, 되돌아오는 사슬은 거기서 멈추며, 행 수에 한도를 둔다(`CLIP_BRUSH_LIMITS`). 또 CSP는 수가 아닌 칸(글자·BLOB)을
 * SQLite의 변환 규칙으로 수로 바꿔 읽지만 판독기는 그런 칸의 내용을 청하지 않으므로 열쇠 칸이면 맞지 않는 행으로, 연결 칸이면 사슬의 끝(관리자
 * 번호면 관리자 없음)으로, 값 칸이면 기본값으로 읽는다. 이렇게 판독기의 규칙으로 읽은 자리는 진단 글에 "CSP처럼"이라고 적지 않는다.
 */

import {
  CLIP_BRUSH_EFFECTOR_COLUMNS,
  CLIP_BRUSH_EFFECTOR_FLAG,
  CLIP_BRUSH_EFFECTOR_READ_BYTES,
  CLIP_BRUSH_EMPTY_EFFECTOR,
  CLIP_BRUSH_GRAPH_READ_BYTES,
  createClipBrushDefaultGraphs,
  decodeClipBrushEffector,
  parseClipBrushGraph,
  resolveClipBrushEffector,
  type ClipBrushDefaultGraphs,
  type ClipBrushRawEffector,
} from "./chunked-sqlite-brush";
import {
  CLIP_BRUSH_INTEGER_COLUMNS,
  CLIP_BRUSH_INTEGER_DEFAULTS,
  CLIP_BRUSH_VALUE_COLUMNS,
  CLIP_BRUSH_VALUE_DEFAULTS,
  clipBrushInt32,
  clipBrushReal,
  isClipBrushUnsignedColumn,
} from "./chunked-sqlite-brush-defaults";
import { selectRows, tableColumns, type ClipReaderContext } from "./chunked-sqlite-document-reader";
import { CLIP_SQLITE_MAX_IN_VALUES, ClipDocumentError, type ClipSqliteColumn, type ClipSqliteValue } from "./chunked-sqlite-document-types";
import { clipDiagnosticText, type ClipIssueList } from "./chunked-sqlite-issues";
import { clipNumberColumn, readClipInteger } from "./chunked-sqlite-layer-model";

import type { ClipBrushEffector, ClipBrushEffectorColumn, ClipBrushGraph, ClipBrushIntegerColumn, ClipBrushStyle, ClipBrushValueColumn } from "./chunked-sqlite-brush-types";

export interface ClipBrushLimits {
  /**
   * 표마다 열쇠 열(`MainId`·`CanvasId`·`NextIndex`)을 훑는 행의 최대 수(R0 최대 1,579). 넘으면 그 표의 행을 읽지 않는다. CSP에는 이 한도가 없다.
   */
  readonly maxChainRows: number;
  /**
   * 같은 `MainId`를 가진 행(다른 캔버스의 행 포함)의 최대 수. 넘는 번호의 행은 읽지 않는다. 한 번호의 행을 고르려면 그 번호의 행을 모두 받아야 해서
   * 두는 한도다(R0에는 번호가 겹치는 행이 없다). CSP에는 이 한도가 없다.
   */
  readonly maxSameIdRows: number;
}

export const CLIP_BRUSH_LIMITS: ClipBrushLimits = Object.freeze({ maxChainRows: 65_536, maxSameIdRows: 64 });

/** 묶음 조회 한 번이 돌려받는 행 수의 목표. 묶음은 번호의 행 수 합이 이 값을 넘기 전까지 채운다(한 번호의 행은 `maxSameIdRows`개까지다). */
const BATCH_ROWS = 2048;

export interface ClipBrushReadOptions {
  readonly limits?: ClipBrushLimits;
  /** 묶음 조회 앞과 설정 500개를 만들 때마다 부른다(이벤트 루프 양보와 중단 확인, `createClipPacer`). */
  readonly pace?: () => Promise<void>;
}

type BrushTable = "BrushStyle" | "BrushEffectorGraphData";

/** 행의 `CanvasId` 칸이 이 캔버스인가(R1: CSP의 행 찾기 조건 `CanvasId = 캔버스의 MainId`). 수 칸만 견준다. */
function sameCanvas(cell: ClipSqliteValue | undefined, canvasId: number): boolean {
  if (typeof cell === "bigint") return cell === BigInt(canvasId);
  return typeof cell === "number" && cell === canvasId;
}

/**
 * 다른 행을 가리키는 번호 칸(`BrushStyleManager`의 `First…`, `NextIndex`, `DualStyleIndex`, `Canvas.BrushStyleManager`). R1: CSP는 0으로 둔 자리에
 * 칸의 아래 32비트(부호 없음)를 읽고, 열이 없거나 칸이 NULL이면 0이 남는다. 수가 아닌 칸이면 null이다.
 */
function linkValue(cell: ClipSqliteValue | undefined): number | null {
  return cell === null || cell === undefined ? 0 : clipBrushInt32(cell, true);
}

interface ChainLink {
  readonly next: ClipSqliteValue | undefined;
  readonly dual: ClipSqliteValue | undefined;
}

interface ChainTable {
  /** 사슬에 든 `MainId`(사슬 순서). */
  readonly chain: ReadonlySet<number>;
  /** 표에 있는 `MainId`마다 행 수(다른 캔버스의 행 포함). 묶음 조회의 행 한도를 정한다. */
  readonly rows: ReadonlyMap<number, number>;
  /** `MainId`마다 이 캔버스의 처음 행(CSP가 그 번호로 찾는 행)의 연결 칸. */
  readonly links: ReadonlyMap<number, ChainLink>;
  /** 수가 아닌 연결 칸 때문에 사슬을 CSP보다 일찍 끝냈는지(CSP는 SQLite가 수로 바꾼 값으로 더 따라간다). 사슬 밖의 번호를 알리는 글이 달라진다. */
  readonly shortened: boolean;
}

/**
 * 표의 열쇠 열을 rowid 순서로 훑어 `first`에서 시작하는 사슬을 만든다. 표나 `MainId`·`CanvasId` 열이 없거나 행이 한도를 넘으면 진단을 남기고
 * null이다. `NextIndex` 열이 없으면 CSP처럼 사슬은 첫 행에서 끝난다. `headInvalid`는 사슬의 첫 번호 칸이 수가 아니어서 빈 사슬로 시작했다는
 * 표지다(`shortened`에 실린다).
 */
async function readChain(
  ctx: ClipReaderContext,
  unsupported: ClipIssueList,
  table: BrushTable,
  first: number,
  headInvalid: boolean,
  canvasId: number,
  limits: ClipBrushLimits,
): Promise<ChainTable | null> {
  const columns = await tableColumns(ctx, table);
  if (columns === null || !columns.has("MainId") || !columns.has("CanvasId")) {
    // CSP의 행 찾기 조건이 이 두 열을 쓴다. 열이 없는 표에서 CSP가 어떻게 하는지는 따라가지 않았다.
    ctx.warnings.add("semantic", "clip-brush-table-missing", `${table} 표나 그 MainId·CanvasId 열이 없어 이 표의 행을 읽지 않았다`);
    return null;
  }
  const withNext = columns.has("NextIndex");
  const withDual = table === "BrushStyle" && columns.has("DualStyleIndex");
  const request = [clipNumberColumn("MainId"), clipNumberColumn("CanvasId"), ...(withNext ? [clipNumberColumn("NextIndex")] : []), ...(withDual ? [clipNumberColumn("DualStyleIndex")] : [])];
  const limit = limits.maxChainRows + 1;
  const found = await selectRows(ctx, { table, columns: request, limit });
  if (found.length >= limit) {
    unsupported.add("resource", "clip-brush-chain-too-long", `${table} 행이 한도 ${limits.maxChainRows}개를 넘어 이 표의 행을 읽지 않았다`);
    return null;
  }
  const rows = new Map<number, number>();
  const links = new Map<number, ChainLink>();
  const repeated = new Set<number>();
  for (const row of found) {
    const id = readClipInteger(row[0]);
    if (id === null) continue;
    rows.set(id, (rows.get(id) ?? 0) + 1);
    if (!sameCanvas(row[1], canvasId)) continue;
    if (links.has(id)) repeated.add(id);
    else links.set(id, { next: withNext ? row[2] : undefined, dual: withDual ? row[withNext ? 3 : 2] : undefined });
  }
  if (repeated.size > 0) {
    ctx.warnings.add("semantic", "clip-brush-chain-invalid", `${table}에서 이 캔버스의 MainId가 겹치는 행이 ${repeated.size}종 있어 CSP처럼 MainId마다 처음 행을 따랐다`);
  }
  const chain = new Set<number>();
  let shortened = headInvalid;
  let current = first;
  while (current !== 0) {
    if (chain.has(current)) {
      // CSP에는 이 검사가 없다(R1): 되돌아오는 사슬을 끝없이 따라간다.
      ctx.warnings.add("semantic", "clip-brush-chain-invalid", `${table} 사슬이 MainId ${current}로 돌아와 거기서 멈췄다`);
      break;
    }
    const link = links.get(current);
    if (link === undefined) {
      // CSP도 행이 없으면 사슬을 거기서 끝낸다.
      ctx.warnings.add("semantic", "clip-brush-chain-invalid", `${table} 사슬이 가리키는 MainId ${current} 행이 이 캔버스에 없어 거기서 끝났다`);
      break;
    }
    chain.add(current);
    const following = linkValue(link.next);
    if (following === null) {
      ctx.warnings.add("semantic", "clip-brush-chain-invalid", `${table} MainId ${current}의 NextIndex가 수가 아니라 사슬을 거기서 끝냈다(판독기의 규칙이다. CSP는 SQLite가 수로 바꾼 값으로 더 따라간다)`);
      shortened = true;
      break;
    }
    current = following;
  }
  return { chain, rows, links, shortened };
}

/** 사슬의 첫 번호. `invalid`는 칸이 수가 아니어서 판독기가 빈 사슬(0)로 읽었다는 표지다. */
interface ChainHead {
  readonly first: number;
  readonly invalid: boolean;
}

interface Manager {
  readonly styles: ChainHead;
  readonly graphs: ChainHead;
}

/** 사슬의 첫 번호 칸. 수가 아니면 알리고 빈 사슬이다(판독기의 규칙이다. CSP는 SQLite가 수로 바꾼 값에서 시작한다). */
function chainStart(ctx: ClipReaderContext, column: string, cell: ClipSqliteValue | undefined): ChainHead {
  const value = linkValue(cell);
  if (value !== null) return { first: value, invalid: false };
  ctx.warnings.add("semantic", "clip-brush-chain-invalid", `BrushStyleManager.${column}가 수가 아니라 그 사슬을 비웠다(판독기의 규칙이다. CSP는 SQLite가 수로 바꾼 값에서 시작한다)`);
  return { first: 0, invalid: true };
}

/**
 * 이 캔버스의 브러시 관리자 행(사슬의 첫 번호 둘)을 CSP처럼 찾는다(R1): `Canvas.BrushStyleManager`의 값이 `MainId`이고 `CanvasId`가 이 캔버스인
 * `BrushStyleManager` 행이다. 없으면 경고하고 null이다(CSP는 그때 관리자를 만들지 않고 이 캔버스의 벡터 레이어 내용도 읽지 않는다). 번호 칸이
 * 수가 아니거나 `BrushStyleManager` 표에 열쇠 열이 없을 때 읽지 않는 것은 판독기의 규칙이고, 진단 글에 그렇게 적는다.
 */
async function readManager(ctx: ClipReaderContext, unsupported: ClipIssueList, canvasId: number, limits: ClipBrushLimits): Promise<Manager | null> {
  const none = (why: string): null => {
    ctx.warnings.add("semantic", "clip-brush-manager-missing", `${why} 브러시 설정을 찾지 못했다(CSP는 이때 이 캔버스의 벡터 레이어 내용도 읽지 않는다)`);
    return null;
  };
  // CSP와 같다고 말할 수 없는 자리: 판독기가 스스로 읽지 않기로 한 경우다.
  const skipped = (why: string, csp: string): null => {
    ctx.warnings.add("semantic", "clip-brush-manager-missing", `${why} 브러시 설정을 읽지 않았다(판독기의 규칙이다. ${csp})`);
    return null;
  };
  const canvasColumns = await tableColumns(ctx, "Canvas");
  if (canvasColumns === null || !canvasColumns.has("BrushStyleManager")) return none("Canvas 표에 BrushStyleManager 열이 없어");
  const [canvasRow] = await selectRows(ctx, { table: "Canvas", columns: [clipNumberColumn("BrushStyleManager")], where: { column: "MainId", in: [canvasId] }, limit: 1 });
  const managerId = linkValue(canvasRow?.[0]);
  if (managerId === null) return skipped("Canvas.BrushStyleManager가 수가 아니라", "CSP는 SQLite가 수로 바꾼 값으로 관리자 행을 찾는다");
  if (managerId === 0) return none("Canvas.BrushStyleManager가 NULL이거나 0이라");
  const columns = await tableColumns(ctx, "BrushStyleManager");
  if (columns === null) return none("BrushStyleManager 표가 없어");
  if (!columns.has("MainId") || !columns.has("CanvasId")) {
    return skipped("BrushStyleManager 표에 MainId·CanvasId 열이 없어", "CSP가 이때 어떻게 읽는지는 확인하지 못했다");
  }
  const heads = ["FirstBrushStyle", "FirstGraphData"].filter((name) => columns.has(name));
  const limit = limits.maxSameIdRows + 1;
  const found = await selectRows(ctx, {
    table: "BrushStyleManager",
    columns: [clipNumberColumn("CanvasId"), ...heads.map(clipNumberColumn)],
    where: { column: "MainId", in: [managerId] },
    limit,
  });
  const matches = found.filter((row) => sameCanvas(row[0], canvasId));
  const row = matches[0];
  if (row === undefined) {
    if (found.length >= limit) {
      unsupported.add("resource", "clip-brush-chain-too-long", `MainId가 ${managerId}인 BrushStyleManager 행이 한도 ${limits.maxSameIdRows}개를 넘어 관리자 행을 찾지 않았다`);
      return null;
    }
    return none(`MainId가 ${managerId}이고 이 캔버스(${canvasId})에 딸린 BrushStyleManager 행이 없어`);
  }
  if (matches.length > 1) {
    ctx.warnings.add("semantic", "clip-brush-manager-ambiguous", `MainId가 ${managerId}이고 이 캔버스에 딸린 BrushStyleManager 행이 둘 이상이라 CSP처럼 처음 행을 따랐다`);
  }
  const cell = (name: string): ClipSqliteValue | undefined => (heads.includes(name) ? row[1 + heads.indexOf(name)] : undefined);
  return { styles: chainStart(ctx, "FirstBrushStyle", cell("FirstBrushStyle")), graphs: chainStart(ctx, "FirstGraphData", cell("FirstGraphData")) };
}

/**
 * `ids`의 행을 `MainId`로 묶어 청하고, 번호마다 이 캔버스의 처음 행(rowid 순서)을 `take`에 넘긴다. 같은 번호의 행이 `maxSameIdRows`개를 넘으면 그
 * 번호는 읽지 않고 알린다. 묶음은 번호 `CLIP_SQLITE_MAX_IN_VALUES`개, 행 `BATCH_ROWS`개쯤에서 끊는다.
 */
async function readKeyedRows(
  ctx: ClipReaderContext,
  unsupported: ClipIssueList,
  table: BrushTable,
  columns: readonly ClipSqliteColumn[],
  ids: readonly number[],
  canvasId: number,
  counts: ReadonlyMap<number, number>,
  limits: ClipBrushLimits,
  pace: (() => Promise<void>) | undefined,
  take: (id: number, row: readonly ClipSqliteValue[]) => void,
): Promise<void> {
  const request = [clipNumberColumn("MainId"), clipNumberColumn("CanvasId"), ...columns];
  const seen = new Set<number>();
  let batch: number[] = [];
  let expected = 0;
  const flush = async (): Promise<void> => {
    if (batch.length === 0) return;
    await pace?.();
    const found = await selectRows(ctx, { table, columns: request, where: { column: "MainId", in: batch }, limit: expected });
    const asked = new Set(batch);
    for (const row of found) {
      const id = readClipInteger(row[0]);
      if (id === null || !asked.has(id) || seen.has(id) || !sameCanvas(row[1], canvasId)) continue;
      seen.add(id);
      take(id, row.slice(2));
    }
    batch = [];
    expected = 0;
  };
  for (const id of ids) {
    const count = counts.get(id) ?? 0;
    if (count === 0) continue;
    if (count > limits.maxSameIdRows) {
      unsupported.add("resource", "clip-brush-chain-too-long", `${table}에 MainId가 ${id}인 행이 ${count}개라 한도 ${limits.maxSameIdRows}개를 넘어 그 번호의 행을 읽지 않았다`);
      continue;
    }
    if (batch.length >= CLIP_SQLITE_MAX_IN_VALUES || (batch.length > 0 && expected + count > BATCH_ROWS)) await flush();
    batch.push(id);
    expected += count;
  }
  await flush();
}

const effectorColumn = (name: string): ClipSqliteColumn => ({ name, limit: CLIP_BRUSH_EFFECTOR_READ_BYTES, textLimit: 0 });

/** 설정 행 하나에서 읽은 칸(그래프를 아직 찾지 않았다). */
interface RawStyle {
  readonly effectors: ReadonlyMap<ClipBrushEffectorColumn, ClipBrushRawEffector | string>;
  readonly values: Readonly<Record<ClipBrushValueColumn, number>>;
  readonly integers: Readonly<Record<ClipBrushIntegerColumn, number>>;
  /** 수가 아니거나 유한하지 않아 기본값을 실은 열. */
  readonly invalid: readonly string[];
}

/** `BrushStyle` 표에 있는 열 가운데 판독기가 읽는 열. 없는 열은 청하지 않고 CSP처럼 기본값을 둔다. */
interface StyleColumns {
  readonly effectors: readonly ClipBrushEffectorColumn[];
  readonly values: readonly ClipBrushValueColumn[];
  readonly integers: readonly ClipBrushIntegerColumn[];
  readonly request: readonly ClipSqliteColumn[];
}

function styleColumns(present: ReadonlySet<string>): StyleColumns {
  const effectors = CLIP_BRUSH_EFFECTOR_COLUMNS.filter((name) => present.has(name));
  const values = CLIP_BRUSH_VALUE_COLUMNS.filter((name) => present.has(name));
  const integers = CLIP_BRUSH_INTEGER_COLUMNS.filter((name) => present.has(name));
  return { effectors, values, integers, request: [...effectors.map(effectorColumn), ...values.map(clipNumberColumn), ...integers.map(clipNumberColumn)] };
}

/**
 * 설정 행의 칸을 푼다(R1): 수 열은 기본값 위에 NULL이 아닌 칸만 덮어쓴다. 정수는 칸의 아래 32비트다. 효과 칸은 NULL·빈 BLOB이면 효과가 없는
 * 기본값이고, BLOB이 아니거나 칸이 BLOB 밖으로 나가면 이유를 남긴다.
 */
function decodeStyleRow(columns: StyleColumns, row: readonly ClipSqliteValue[]): RawStyle {
  const effectors = new Map<ClipBrushEffectorColumn, ClipBrushRawEffector | string>();
  columns.effectors.forEach((name, at) => {
    const cell = row[at];
    effectors.set(name, cell === null || cell === undefined ? CLIP_BRUSH_EMPTY_EFFECTOR : cell instanceof Uint8Array ? decodeClipBrushEffector(cell) : "BLOB이 아니다");
  });
  const invalid: string[] = [];
  const values = { ...CLIP_BRUSH_VALUE_DEFAULTS };
  columns.values.forEach((name, at) => {
    const cell = row[columns.effectors.length + at];
    if (cell === null || cell === undefined) return;
    const value = clipBrushReal(cell);
    if (value === null) invalid.push(name);
    else values[name] = value;
  });
  const integers = { ...CLIP_BRUSH_INTEGER_DEFAULTS };
  columns.integers.forEach((name, at) => {
    const cell = row[columns.effectors.length + columns.values.length + at];
    if (cell === null || cell === undefined) return;
    const value = clipBrushInt32(cell, isClipBrushUnsignedColumn(name));
    if (value === null) invalid.push(name);
    else integers[name] = value;
  });
  return { effectors, values, integers, invalid };
}

/** 효과 칸이 가리키는 그래프 번호를 모은다(비트가 있는 효과의 번호만). */
function collectGraphIds(style: RawStyle, into: Set<number>): void {
  for (const effector of style.effectors.values()) {
    if (typeof effector === "string") continue;
    if ((effector.flags & CLIP_BRUSH_EFFECTOR_FLAG.pressure) !== 0 && effector.pressureGraphId !== null) into.add(effector.pressureGraphId);
    if ((effector.flags & CLIP_BRUSH_EFFECTOR_FLAG.tilt) !== 0 && effector.tiltGraphId !== null) into.add(effector.tiltGraphId);
    if ((effector.flags & CLIP_BRUSH_EFFECTOR_FLAG.velocity) !== 0 && effector.velocityGraphId !== null) into.add(effector.velocityGraphId);
  }
}

interface Graphs {
  /** 읽은 그래프. */
  readonly loaded: ReadonlyMap<number, ClipBrushGraph>;
  /** 그래프 사슬에 없는 번호. `loaded`에도 여기에도 없으면 사슬에 있지만 풀지 못한 그래프다. 셋 모두 효과는 기본 곡선을 쓴다. */
  readonly unlisted: ReadonlySet<number>;
  /** 수가 아닌 연결 칸 때문에 그래프 사슬을 CSP보다 일찍 끝냈는지(`ChainTable.shortened`). */
  readonly shortened: boolean;
}

/**
 * 효과가 가리키는 그래프를 그래프 사슬에서 읽는다(R1: CSP는 번호를 사슬에서 읽어 둔 그래프 가운데서만 찾고, 없으면 그 효과의 기본 곡선을 쓴다).
 * `ControlNumber`·`ControlDataSize` 열이 없으면 CSP처럼 NULL 칸과 같이 읽는다(점이 없는 그래프).
 */
async function readGraphs(
  ctx: ClipReaderContext,
  unsupported: ClipIssueList,
  head: ChainHead,
  ids: readonly number[],
  canvasId: number,
  limits: ClipBrushLimits,
  pace: (() => Promise<void>) | undefined,
): Promise<Graphs> {
  const loaded = new Map<number, ClipBrushGraph>();
  if (ids.length === 0) return { loaded, unlisted: new Set(), shortened: false };
  if (head.first === 0) return { loaded, unlisted: new Set(ids), shortened: head.invalid };
  const table = await readChain(ctx, unsupported, "BrushEffectorGraphData", head.first, head.invalid, canvasId, limits);
  if (table === null) return { loaded, unlisted: new Set(), shortened: false };
  const listed = ids.filter((id) => table.chain.has(id));
  const unlisted = new Set(ids.filter((id) => !table.chain.has(id)));
  if (listed.length === 0) return { loaded, unlisted, shortened: table.shortened };
  const columns = (await tableColumns(ctx, "BrushEffectorGraphData")) ?? new Set<string>();
  const names = ["ControlNumber", "ControlDataSize", "ControlPoints"].filter((name) => columns.has(name));
  // 점 칸은 한도보다 1바이트 더 청해, 한도를 넘는 셀(잘렸을 수 있다)과 한도 안에서 모자란 셀(온전히 받았다)을 가른다.
  const request = names.map((name): ClipSqliteColumn => (name === "ControlPoints" ? { name, limit: CLIP_BRUSH_GRAPH_READ_BYTES + 1, textLimit: 0 } : clipNumberColumn(name)));
  await readKeyedRows(ctx, unsupported, "BrushEffectorGraphData", request, listed, canvasId, table.rows, limits, pace, (id, row) => {
    const cell = (name: string): ClipSqliteValue | undefined => (names.includes(name) ? row[names.indexOf(name)] : undefined);
    const parsed = parseClipBrushGraph(id, cell("ControlNumber"), cell("ControlDataSize"), cell("ControlPoints"), CLIP_BRUSH_GRAPH_READ_BYTES);
    if (typeof parsed === "string") {
      ctx.warnings.add("semantic", "clip-brush-graph-invalid", `그래프 ${id}를 읽지 못해 이 그래프를 가리키는 효과는 기본 곡선을 썼다: ${parsed}`);
    } else if ("tooLarge" in parsed) {
      unsupported.add("resource", "clip-brush-graph-too-large", `그래프 ${id}의 점이 ${CLIP_BRUSH_GRAPH_READ_BYTES}바이트 밖까지 있어 읽지 않고 기본 곡선을 썼다`);
    } else {
      loaded.set(id, parsed);
    }
  });
  return { loaded, unlisted, shortened: table.shortened };
}

/** 읽은 칸에 그래프를 붙여 설정을 만든다. 풀지 못한 효과 칸, 기본값으로 바꾼 수 칸, 사슬에 없는 그래프를 알린다. */
function buildStyle(ctx: ClipReaderContext, label: string, id: number, raw: RawStyle, graphs: Graphs, defaults: ClipBrushDefaultGraphs, dualStyleId: number, dualStyle: ClipBrushStyle | null): ClipBrushStyle {
  const effectors = {} as Record<ClipBrushEffectorColumn, ClipBrushEffector | null>;
  for (const name of CLIP_BRUSH_EFFECTOR_COLUMNS) {
    const decoded = raw.effectors.get(name) ?? CLIP_BRUSH_EMPTY_EFFECTOR;
    if (typeof decoded === "string") {
      ctx.warnings.add("semantic", "clip-brush-effector-invalid", `${label}의 ${name}를 읽지 못해 null로 두었다: ${decoded}`);
      effectors[name] = null;
      continue;
    }
    effectors[name] = resolveClipBrushEffector(decoded, graphs.loaded, defaults);
    for (const [bit, graphId] of [
      [CLIP_BRUSH_EFFECTOR_FLAG.pressure, decoded.pressureGraphId],
      [CLIP_BRUSH_EFFECTOR_FLAG.tilt, decoded.tiltGraphId],
      [CLIP_BRUSH_EFFECTOR_FLAG.velocity, decoded.velocityGraphId],
    ] as const) {
      if ((decoded.flags & bit) !== 0 && graphId !== null && graphs.unlisted.has(graphId)) {
        const how = graphs.shortened ? "판독기가 수가 아닌 연결 칸에서 끊은 그래프 사슬에 없어 기본 곡선을 썼다(CSP는 사슬을 더 따라간다)" : "그래프 사슬에 없어 CSP처럼 기본 곡선을 썼다";
        ctx.warnings.add("semantic", "clip-brush-graph-missing", `${label}의 ${name}가 가리키는 그래프 ${graphId}가 ${how}`);
      }
    }
  }
  if (raw.invalid.length > 0) {
    ctx.warnings.add(
      "semantic",
      "clip-brush-value-invalid",
      `${label}의 ${raw.invalid.join(", ")} 칸이 수가 아니거나 유한하지 않아 판독기가 CSP의 생성자 기본값으로 바꿨다(CSP는 SQLite가 바꾼 값을 그대로 쓴다)`,
    );
  }
  return { id, effectors, values: raw.values, integers: raw.integers, dualStyleId, dualStyle };
}

/**
 * 벡터 객체가 가리키는 브러시 설정을 읽는다(`styleIds`, 0은 "설정 없음"이라 건너뛴다). CSP처럼 `Canvas.BrushStyleManager`가 가리키는 관리자 행에서
 * 시작하는 사슬에 든 설정만 읽고, 사슬에 없는 번호는 `clip-brush-style-unresolved`로 알린다. 설정의 수 열은 늘 다 채운다(없는 열과 NULL 칸은 CSP의
 * 기본값). `DualStyleIndex`가 가리키는 둘째 설정은 사슬과 상관없이 찾아 `dualStyle`에 싣는다. 효과 칸의 그래프는 그래프 사슬에서 찾는다. 판독기가
 * 실패하면 `clip-brush-unreadable`을 남기고 그때까지 만든 설정만 돌려준다(중단 신호는 그대로 던진다).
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
    const manager = await readManager(ctx, unsupported, canvasId, limits);
    if (manager === null) return styles;
    const table = await readChain(ctx, unsupported, "BrushStyle", manager.styles.first, manager.styles.invalid, canvasId, limits);
    if (table === null) return styles;
    const listed = wanted.filter((id) => table.chain.has(id));
    for (const id of wanted) {
      if (table.chain.has(id)) continue;
      let how = "이 캔버스의 BrushStyle 행이 없어 CSP처럼 읽지 않았다";
      if (table.links.has(id)) {
        how = table.shortened
          ? "BrushStyle 표에는 있지만 판독기가 수가 아닌 연결 칸에서 끊은 관리자 사슬 밖이라 읽지 않았다(CSP는 사슬을 더 따라간다)"
          : "BrushStyle 표에는 있지만 관리자 사슬 밖이라 CSP처럼 읽지 않았다";
      }
      ctx.warnings.add("semantic", "clip-brush-style-unresolved", `벡터 객체가 가리키는 브러시 설정 ${id}가 ${how}`);
    }
    if (listed.length === 0) return styles;

    const columns = styleColumns((await tableColumns(ctx, "BrushStyle")) ?? new Set<string>());
    const raw = new Map<number, RawStyle>();
    await readKeyedRows(ctx, unsupported, "BrushStyle", columns.request, listed, canvasId, table.rows, limits, pace, (id, row) => raw.set(id, decodeStyleRow(columns, row)));

    // 둘째 설정(R1): 사슬에 없어도 되는 행이라 번호로 바로 찾는다. 그 행의 연결 열은 읽지 않는다.
    const dualIds = new Map<number, number>();
    for (const id of raw.keys()) {
      const dual = linkValue(table.links.get(id)?.dual);
      if (dual === null) ctx.warnings.add("semantic", "clip-brush-chain-invalid", `브러시 설정 ${id}의 DualStyleIndex가 수가 아니라 둘째 설정 없이 읽었다`);
      else if (dual !== 0) dualIds.set(id, dual);
    }
    const duals = new Map<number, RawStyle>();
    const dualWanted = [...new Set(dualIds.values())].sort((left, right) => left - right);
    await readKeyedRows(ctx, unsupported, "BrushStyle", columns.request, dualWanted, canvasId, table.rows, limits, pace, (id, row) => duals.set(id, decodeStyleRow(columns, row)));

    const graphIds = new Set<number>();
    for (const style of raw.values()) collectGraphIds(style, graphIds);
    for (const style of duals.values()) collectGraphIds(style, graphIds);
    const graphs = await readGraphs(ctx, unsupported, manager.graphs, [...graphIds].sort((left, right) => left - right), canvasId, limits, pace);
    const defaults = createClipBrushDefaultGraphs();
    // 결과는 번호가 작은 설정부터 싣는다(행이 놓인 차례와 상관없다).
    for (const id of listed) {
      const style = raw.get(id);
      if (style === undefined) {
        // 한도를 넘어 건너뛴 번호는 위에서 이미 알렸다.
        if ((table.rows.get(id) ?? 0) <= limits.maxSameIdRows) {
          ctx.warnings.add("semantic", "clip-brush-unreadable", `사슬에 든 브러시 설정 ${id}의 행을 다시 찾지 못해 싣지 않았다`);
        }
        continue;
      }
      if (styles.size % CLIP_SQLITE_MAX_IN_VALUES === 0) await pace?.();
      const dualId = dualIds.get(id) ?? 0;
      const dualRaw = dualId === 0 ? undefined : duals.get(dualId);
      if (dualId !== 0 && dualRaw === undefined) {
        ctx.warnings.add("semantic", "clip-brush-style-unresolved", `브러시 설정 ${id}의 둘째 설정 ${dualId}의 행을 읽지 못해 둘째 설정 없이 읽었다(행이 없으면 CSP도 그렇게 읽는다)`);
      }
      const dualStyle = dualRaw === undefined ? null : buildStyle(ctx, `브러시 설정 ${id}의 둘째 설정 ${dualId}`, dualId, dualRaw, graphs, defaults, 0, null);
      styles.set(id, buildStyle(ctx, `브러시 설정 ${id}`, id, style, graphs, defaults, dualId, dualStyle));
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
