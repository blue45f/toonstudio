/**
 * `.clip`의 스타일 표(`BrushStyle`, `BrushEffectorGraphData`, `FillStyle`, `BrushPatternStyle`, `BrushPatternImage`)에서 행을 CSP가 고르는 대로 찾는
 * 공용 코드(29차 개정의 브러시 판독기에서 31차 개정에 갈라냈다. 설계 문서 3.13절). 칸의 해석은 부르는 판독기(`chunked-sqlite-brush-reader.ts`,
 * `chunked-sqlite-fill-style.ts`, `chunked-sqlite-brush-tip-reader.ts`)가 한다.
 *
 * 행을 고르는 규칙(R1: CLIP STUDIO PAINT 5.1.5(macOS)의 캔버스 읽기와 브러시 관리자 읽기 코드를 정적 분석했다. 디컴파일한 코드는 옮기지 않았다):
 * - 스타일 표의 행은 모두 같은 열쇠로 한 행씩 찾는다: `MainId` = 번호, `CanvasId` = 캔버스의 `MainId`. 같은 열쇠의 행이 여럿이어도 CSP는 고르지
 *   않고 SQLite가 먼저 내는 행 하나를 받는다(정렬 없이 한 행만 청한다). 판독기는 rowid 순서로 처음 맞는 행을 쓴다.
 * - 관리자 행의 번호는 `Canvas.BrushStyleManager`다. 그 열이 없거나 칸이 NULL·0이거나 열쇠에 맞는 `BrushStyleManager` 행이 없으면 CSP는 브러시
 *   관리자를 만들지 않는다(그 캔버스의 벡터 레이어 내용도 읽지 않는다).
 * - 사슬: 관리자 행의 `First…` 열에서 시작해 행의 `NextIndex`를 따라간다. 칸이 NULL이거나 열이 없으면 0으로 읽히고 0은 사슬의 끝이다. 가리키는 행이
 *   없어도 거기서 끝난다. 번호는 칸의 아래 32비트(부호 없음)다. 사슬에 없는 행은 CSP가 읽지 않는다.
 *
 * CSP와 다른 점: CSP는 사슬의 행을 모두 읽고(벡터 객체가 쓰지 않는 행도) 사슬이 되돌아오면 끝나지 않는다. 판독기는 벡터 객체가 가리키는 행만
 * 읽고, 되돌아오는 사슬은 거기서 멈추며, 행 수에 한도를 둔다(`CLIP_STYLE_CHAIN_LIMITS`). 또 CSP는 수가 아닌 칸(글자·BLOB)을 SQLite의 변환 규칙으로
 * 수로 바꿔 읽지만 판독기는 그런 칸의 내용을 청하지 않으므로 열쇠 칸이면 맞지 않는 행으로, 연결 칸이면 사슬의 끝(관리자 번호면 관리자 없음)으로
 * 읽는다. 이렇게 판독기의 규칙으로 읽은 자리는 진단 글에 "CSP처럼"이라고 적지 않는다.
 */

import { clipBrushInt32 } from "./chunked-sqlite-brush-defaults";
import { selectRows, tableColumns, type ClipReaderContext } from "./chunked-sqlite-document-reader";
import { CLIP_SQLITE_MAX_IN_VALUES, type ClipSqliteColumn, type ClipSqliteValue } from "./chunked-sqlite-document-types";
import { clipNumberColumn, readClipInteger } from "./chunked-sqlite-layer-model";

import type { ClipIssueList } from "./chunked-sqlite-issues";

export interface ClipStyleChainLimits {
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

export const CLIP_STYLE_CHAIN_LIMITS: ClipStyleChainLimits = Object.freeze({ maxChainRows: 65_536, maxSameIdRows: 64 });

/** 묶음 조회 한 번이 돌려받는 행 수의 목표. 묶음은 번호의 행 수 합이 이 값을 넘기 전까지 채운다(한 번호의 행은 `maxSameIdRows`개까지다). */
const BATCH_ROWS = 2048;

export type ClipStyleTable = "BrushStyle" | "BrushEffectorGraphData" | "FillStyle" | "BrushPatternStyle" | "BrushPatternImage";

/** 관리자 행에서 사슬의 첫 번호를 담은 열. */
export type ClipStyleHeadColumn = "FirstBrushStyle" | "FirstGraphData" | "FirstFillStyle" | "FirstPattern" | "FirstPatternImage";

/** 스타일 판독기 하나가 표를 읽는 동안 함께 쓰는 값. */
export interface ClipStyleReadScope {
  readonly ctx: ClipReaderContext;
  readonly unsupported: ClipIssueList;
  /** 읽는 캔버스의 `Canvas.MainId`(행 찾기의 열쇠). */
  readonly canvasId: number;
  readonly limits: ClipStyleChainLimits;
  /** 묶음 조회 앞에 부른다(이벤트 루프 양보와 중단 확인, `createClipPacer`). */
  readonly pace: (() => Promise<void>) | undefined;
  /** 진단 코드의 앞부분. 뒤에 `-chain-invalid` 등이 붙는다. */
  readonly code: "clip-brush" | "clip-fill" | "clip-tip";
  /** 진단 글에서 읽는 것을 부르는 이름. */
  readonly subject: "브러시 설정" | "채움 설정" | "끝 모양 묶음";
  /** 진단 글에서 읽는 것을 가리키는 쪽(조사까지). */
  readonly pointedBy: "벡터 객체가" | "브러시 설정이";
}

/** 스타일 판독기의 선택. */
export interface ClipStyleReadOptions {
  readonly limits?: ClipStyleChainLimits;
  /** 묶음 조회 앞과 설정 500개를 만들 때마다 부른다(이벤트 루프 양보와 중단 확인, `createClipPacer`). */
  readonly pace?: () => Promise<void>;
}

/** 행의 `CanvasId` 칸이 이 캔버스인가(R1: CSP의 행 찾기 조건 `CanvasId = 캔버스의 MainId`). 수 칸만 견준다. */
function sameCanvas(cell: ClipSqliteValue | undefined, canvasId: number): boolean {
  if (typeof cell === "bigint") return cell === BigInt(canvasId);
  return typeof cell === "number" && cell === canvasId;
}

/**
 * 다른 행을 가리키는 번호 칸(`BrushStyleManager`의 `First…`, `NextIndex`, `DualStyleIndex`, `Canvas.BrushStyleManager`). R1: CSP는 0으로 둔 자리에
 * 칸의 아래 32비트(부호 없음)를 읽고, 열이 없거나 칸이 NULL이면 0이 남는다. 수가 아닌 칸이면 null이다.
 */
export function clipStyleLink(cell: ClipSqliteValue | undefined): number | null {
  return cell === null || cell === undefined ? 0 : clipBrushInt32(cell, true);
}

/** 사슬의 첫 번호. `invalid`는 칸이 수가 아니어서 판독기가 빈 사슬(0)로 읽었다는 표지다. */
export interface ClipStyleChainHead {
  readonly first: number;
  readonly invalid: boolean;
}

export interface ClipStyleChainLink {
  readonly next: ClipSqliteValue | undefined;
  readonly dual: ClipSqliteValue | undefined;
}

export interface ClipStyleChain {
  /** 사슬에 든 `MainId`(사슬 순서). */
  readonly chain: ReadonlySet<number>;
  /** 표에 있는 `MainId`마다 행 수(다른 캔버스의 행 포함). 묶음 조회의 행 한도를 정한다. */
  readonly rows: ReadonlyMap<number, number>;
  /** `MainId`마다 이 캔버스의 처음 행(CSP가 그 번호로 찾는 행)의 연결 칸. */
  readonly links: ReadonlyMap<number, ClipStyleChainLink>;
  /** 수가 아닌 연결 칸 때문에 사슬을 CSP보다 일찍 끝냈는지(CSP는 SQLite가 수로 바꾼 값으로 더 따라간다). 사슬 밖의 번호를 알리는 글이 달라진다. */
  readonly shortened: boolean;
}

/**
 * 표의 열쇠 열을 rowid 순서로 훑어 `head`에서 시작하는 사슬을 만든다. 표나 `MainId`·`CanvasId` 열이 없거나 행이 한도를 넘으면 진단을 남기고
 * null이다. `NextIndex` 열이 없으면 CSP처럼 사슬은 첫 행에서 끝난다. `head.invalid`는 `shortened`에 실린다.
 */
export async function readClipStyleChain(scope: ClipStyleReadScope, table: ClipStyleTable, head: ClipStyleChainHead): Promise<ClipStyleChain | null> {
  const { ctx, unsupported, canvasId, limits, code } = scope;
  const columns = await tableColumns(ctx, table);
  if (columns === null || !columns.has("MainId") || !columns.has("CanvasId")) {
    // CSP의 행 찾기 조건이 이 두 열을 쓴다. 열이 없는 표에서 CSP가 어떻게 하는지는 따라가지 않았다.
    ctx.warnings.add("semantic", `${code}-table-missing`, `${table} 표나 그 MainId·CanvasId 열이 없어 이 표의 행을 읽지 않았다`);
    return null;
  }
  const withNext = columns.has("NextIndex");
  const withDual = table === "BrushStyle" && columns.has("DualStyleIndex");
  const request = [clipNumberColumn("MainId"), clipNumberColumn("CanvasId"), ...(withNext ? [clipNumberColumn("NextIndex")] : []), ...(withDual ? [clipNumberColumn("DualStyleIndex")] : [])];
  const limit = limits.maxChainRows + 1;
  const found = await selectRows(ctx, { table, columns: request, limit });
  if (found.length >= limit) {
    unsupported.add("resource", `${code}-chain-too-long`, `${table} 행이 한도 ${limits.maxChainRows}개를 넘어 이 표의 행을 읽지 않았다`);
    return null;
  }
  const rows = new Map<number, number>();
  const links = new Map<number, ClipStyleChainLink>();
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
    ctx.warnings.add("semantic", `${code}-chain-invalid`, `${table}에서 이 캔버스의 MainId가 겹치는 행이 ${repeated.size}종 있어 CSP처럼 MainId마다 처음 행을 따랐다`);
  }
  const chain = new Set<number>();
  let shortened = head.invalid;
  let current = head.first;
  while (current !== 0) {
    if (chain.has(current)) {
      // CSP에는 이 검사가 없다(R1): 되돌아오는 사슬을 끝없이 따라간다.
      ctx.warnings.add("semantic", `${code}-chain-invalid`, `${table} 사슬이 MainId ${current}로 돌아와 거기서 멈췄다`);
      break;
    }
    const link = links.get(current);
    if (link === undefined) {
      // CSP도 행이 없으면 사슬을 거기서 끝낸다.
      ctx.warnings.add("semantic", `${code}-chain-invalid`, `${table} 사슬이 가리키는 MainId ${current} 행이 이 캔버스에 없어 거기서 끝났다`);
      break;
    }
    chain.add(current);
    const following = clipStyleLink(link.next);
    if (following === null) {
      ctx.warnings.add("semantic", `${code}-chain-invalid`, `${table} MainId ${current}의 NextIndex가 수가 아니라 사슬을 거기서 끝냈다(판독기의 규칙이다. CSP는 SQLite가 수로 바꾼 값으로 더 따라간다)`);
      shortened = true;
      break;
    }
    current = following;
  }
  return { chain, rows, links, shortened };
}

/** 사슬의 첫 번호 칸. 수가 아니면 알리고 빈 사슬이다(판독기의 규칙이다. CSP는 SQLite가 수로 바꾼 값에서 시작한다). */
function chainHead(scope: ClipStyleReadScope, column: ClipStyleHeadColumn, cell: ClipSqliteValue | undefined): ClipStyleChainHead {
  const value = clipStyleLink(cell);
  if (value !== null) return { first: value, invalid: false };
  scope.ctx.warnings.add("semantic", `${scope.code}-chain-invalid`, `BrushStyleManager.${column}가 수가 아니라 그 사슬을 비웠다(판독기의 규칙이다. CSP는 SQLite가 수로 바꾼 값에서 시작한다)`);
  return { first: 0, invalid: true };
}

/**
 * 이 캔버스의 브러시 관리자 행을 CSP처럼 찾아(R1) `columns`의 사슬 첫 번호를 같은 순서로 돌려준다: `Canvas.BrushStyleManager`의 값이 `MainId`이고
 * `CanvasId`가 이 캔버스인 `BrushStyleManager` 행이다. 없으면 경고하고 null이다(CSP는 그때 관리자를 만들지 않고 이 캔버스의 벡터 레이어 내용도 읽지
 * 않는다). 번호 칸이 수가 아니거나 `BrushStyleManager` 표에 열쇠 열이 없을 때 읽지 않는 것은 판독기의 규칙이고, 진단 글에 그렇게 적는다.
 */
export async function readClipStyleManager<const Columns extends readonly ClipStyleHeadColumn[]>(
  scope: ClipStyleReadScope,
  columns: Columns,
): Promise<{ readonly [Index in keyof Columns]: ClipStyleChainHead } | null> {
  const { ctx, unsupported, canvasId, limits, code, subject } = scope;
  const none = (why: string): null => {
    ctx.warnings.add("semantic", `${code}-manager-missing`, `${why} ${subject}을 찾지 못했다(CSP는 이때 이 캔버스의 벡터 레이어 내용도 읽지 않는다)`);
    return null;
  };
  // CSP와 같다고 말할 수 없는 자리: 판독기가 스스로 읽지 않기로 한 경우다.
  const skipped = (why: string, csp: string): null => {
    ctx.warnings.add("semantic", `${code}-manager-missing`, `${why} ${subject}을 읽지 않았다(판독기의 규칙이다. ${csp})`);
    return null;
  };
  const canvasColumns = await tableColumns(ctx, "Canvas");
  if (canvasColumns === null || !canvasColumns.has("BrushStyleManager")) return none("Canvas 표에 BrushStyleManager 열이 없어");
  const [canvasRow] = await selectRows(ctx, { table: "Canvas", columns: [clipNumberColumn("BrushStyleManager")], where: { column: "MainId", in: [canvasId] }, limit: 1 });
  const managerId = clipStyleLink(canvasRow?.[0]);
  if (managerId === null) return skipped("Canvas.BrushStyleManager가 수가 아니라", "CSP는 SQLite가 수로 바꾼 값으로 관리자 행을 찾는다");
  if (managerId === 0) return none("Canvas.BrushStyleManager가 NULL이거나 0이라");
  const present = await tableColumns(ctx, "BrushStyleManager");
  if (present === null) return none("BrushStyleManager 표가 없어");
  if (!present.has("MainId") || !present.has("CanvasId")) {
    return skipped("BrushStyleManager 표에 MainId·CanvasId 열이 없어", "CSP가 이때 어떻게 읽는지는 확인하지 못했다");
  }
  const heads = columns.filter((name) => present.has(name));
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
      unsupported.add("resource", `${code}-chain-too-long`, `MainId가 ${managerId}인 BrushStyleManager 행이 한도 ${limits.maxSameIdRows}개를 넘어 관리자 행을 찾지 않았다`);
      return null;
    }
    return none(`MainId가 ${managerId}이고 이 캔버스(${canvasId})에 딸린 BrushStyleManager 행이 없어`);
  }
  if (matches.length > 1) {
    ctx.warnings.add("semantic", `${code}-manager-ambiguous`, `MainId가 ${managerId}이고 이 캔버스에 딸린 BrushStyleManager 행이 둘 이상이라 CSP처럼 처음 행을 따랐다`);
  }
  const starts = columns.map((name) => chainHead(scope, name, heads.includes(name) ? row[1 + heads.indexOf(name)] : undefined));
  return starts as { readonly [Index in keyof Columns]: ClipStyleChainHead };
}

/**
 * 벡터 객체나 브러시 설정이 가리키는 번호(`wanted`)를 사슬에 든 것과 아닌 것으로 가른다. 사슬에 없는 번호는 `…-style-unresolved`로 알린다(CSP는
 * 사슬에서 읽어 둔 설정 가운데서만 번호를 찾는다, R1).
 */
export function listedClipStyleIds(scope: ClipStyleReadScope, table: ClipStyleTable, found: ClipStyleChain, wanted: readonly number[]): number[] {
  for (const id of wanted) {
    if (found.chain.has(id)) continue;
    let how = `이 캔버스의 ${table} 행이 없어 CSP처럼 읽지 않았다`;
    if (found.links.has(id)) {
      how = found.shortened
        ? `${table} 표에는 있지만 판독기가 수가 아닌 연결 칸에서 끊은 관리자 사슬 밖이라 읽지 않았다(CSP는 사슬을 더 따라간다)`
        : `${table} 표에는 있지만 관리자 사슬 밖이라 CSP처럼 읽지 않았다`;
    }
    scope.ctx.warnings.add("semantic", `${scope.code}-style-unresolved`, `${scope.pointedBy} 가리키는 ${scope.subject} ${id}가 ${how}`);
  }
  return wanted.filter((id) => found.chain.has(id));
}

/**
 * `ids`의 행을 `MainId`로 묶어 청하고, 번호마다 이 캔버스의 처음 행(rowid 순서)을 `take`에 넘긴다. 같은 번호의 행이 `maxSameIdRows`개를 넘으면 그
 * 번호는 읽지 않고 알린다. 묶음은 번호 `CLIP_SQLITE_MAX_IN_VALUES`개, 행 `BATCH_ROWS`개쯤에서 끊는다.
 */
export async function readClipStyleRows(
  scope: ClipStyleReadScope,
  table: ClipStyleTable,
  columns: readonly ClipSqliteColumn[],
  ids: readonly number[],
  counts: ReadonlyMap<number, number>,
  take: (id: number, row: readonly ClipSqliteValue[]) => void,
): Promise<void> {
  const { ctx, unsupported, canvasId, limits, pace, code } = scope;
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
      unsupported.add("resource", `${code}-chain-too-long`, `${table}에 MainId가 ${id}인 행이 ${count}개라 한도 ${limits.maxSameIdRows}개를 넘어 그 번호의 행을 읽지 않았다`);
      continue;
    }
    if (batch.length >= CLIP_SQLITE_MAX_IN_VALUES || (batch.length > 0 && expected + count > BATCH_ROWS)) await flush();
    batch.push(id);
    expected += count;
  }
  await flush();
}
