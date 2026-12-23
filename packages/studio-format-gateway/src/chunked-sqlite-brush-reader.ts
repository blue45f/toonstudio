/**
 * `.clip` 브러시 설정(`BrushStyle`)과 효과 그래프(`BrushEffectorGraphData`)의 행을 CSP가 고르는 대로 골라 읽는다(28차 개정에서 읽기 시작했고 29차
 * 개정에서 행을 고르는 규칙과 기본값을 CSP에 맞췄다. 설계 문서 3.13절). 행을 고르는 규칙과 관리자 사슬은 `chunked-sqlite-style-chain.ts`(31차 개정에
 * 갈라냈다), 칸의 해석과 효과 식은 `chunked-sqlite-brush.ts`, 수 열의 기본값은 `chunked-sqlite-brush-defaults.ts`에 있다.
 *
 * 브러시 설정에만 있는 규칙(R1: CLIP STUDIO PAINT 5.1.5(macOS)의 브러시 관리자 읽기 코드를 정적 분석했다. 디컴파일한 코드는 옮기지 않았다):
 * - 둘째 설정: 설정 행의 `DualStyleIndex`가 0이 아니면 그 번호의 행을 사슬과 상관없이 같은 열쇠로 바로 찾아 그 설정에 딸린 설정으로 읽는다.
 *   둘째 설정 행의 `NextIndex`·`DualStyleIndex`는 읽지 않는다.
 *
 * CSP와 다른 점: CSP는 사슬의 행을 모두 읽는다. 판독기는 벡터 객체가 가리키는 설정과 그 설정이 쓰는 그래프만 읽는다. 또 CSP는 수가 아닌 칸(글자·
 * BLOB)을 SQLite의 변환 규칙으로 수로 바꿔 읽지만 판독기는 그런 칸의 내용을 청하지 않으므로 값 칸이면 기본값으로 읽는다. 이렇게 판독기의 규칙으로
 * 읽은 자리는 진단 글에 "CSP처럼"이라고 적지 않는다.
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
import { tableColumns, type ClipReaderContext } from "./chunked-sqlite-document-reader";
import { CLIP_SQLITE_MAX_IN_VALUES, ClipDocumentError, type ClipSqliteColumn, type ClipSqliteValue } from "./chunked-sqlite-document-types";
import { clipDiagnosticText, type ClipIssueList } from "./chunked-sqlite-issues";
import { clipNumberColumn } from "./chunked-sqlite-layer-model";
import {
  CLIP_STYLE_CHAIN_LIMITS,
  clipStyleLink,
  listedClipStyleIds,
  readClipStyleChain,
  readClipStyleManager,
  readClipStyleRows,
  type ClipStyleChainHead,
  type ClipStyleReadOptions,
  type ClipStyleReadScope,
} from "./chunked-sqlite-style-chain";

import type { ClipBrushEffector, ClipBrushEffectorColumn, ClipBrushGraph, ClipBrushIntegerColumn, ClipBrushStyle, ClipBrushValueColumn } from "./chunked-sqlite-brush-types";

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
  /** 수가 아닌 연결 칸 때문에 그래프 사슬을 CSP보다 일찍 끝냈는지(`ClipStyleChain.shortened`). */
  readonly shortened: boolean;
}

/**
 * 효과가 가리키는 그래프를 그래프 사슬에서 읽는다(R1: CSP는 번호를 사슬에서 읽어 둔 그래프 가운데서만 찾고, 없으면 그 효과의 기본 곡선을 쓴다).
 * `ControlNumber`·`ControlDataSize` 열이 없으면 CSP처럼 NULL 칸과 같이 읽는다(점이 없는 그래프).
 */
async function readGraphs(scope: ClipStyleReadScope, head: ClipStyleChainHead, ids: readonly number[]): Promise<Graphs> {
  const { ctx, unsupported } = scope;
  const loaded = new Map<number, ClipBrushGraph>();
  if (ids.length === 0) return { loaded, unlisted: new Set(), shortened: false };
  if (head.first === 0) return { loaded, unlisted: new Set(ids), shortened: head.invalid };
  const table = await readClipStyleChain(scope, "BrushEffectorGraphData", head);
  if (table === null) return { loaded, unlisted: new Set(), shortened: false };
  const listed = ids.filter((id) => table.chain.has(id));
  const unlisted = new Set(ids.filter((id) => !table.chain.has(id)));
  if (listed.length === 0) return { loaded, unlisted, shortened: table.shortened };
  const columns = (await tableColumns(ctx, "BrushEffectorGraphData")) ?? new Set<string>();
  const names = ["ControlNumber", "ControlDataSize", "ControlPoints"].filter((name) => columns.has(name));
  // 점 칸은 한도보다 1바이트 더 청해, 한도를 넘는 셀(잘렸을 수 있다)과 한도 안에서 모자란 셀(온전히 받았다)을 가른다.
  const request = names.map((name): ClipSqliteColumn => (name === "ControlPoints" ? { name, limit: CLIP_BRUSH_GRAPH_READ_BYTES + 1, textLimit: 0 } : clipNumberColumn(name)));
  await readClipStyleRows(scope, "BrushEffectorGraphData", request, listed, table.rows, (id, row) => {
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
  options: ClipStyleReadOptions = {},
): Promise<Map<number, ClipBrushStyle>> {
  const limits = options.limits ?? CLIP_STYLE_CHAIN_LIMITS;
  const pace = options.pace;
  const scope: ClipStyleReadScope = { ctx, unsupported, canvasId, limits, pace, code: "clip-brush", subject: "브러시 설정", pointedBy: "벡터 객체가" };
  const styles = new Map<number, ClipBrushStyle>();
  const wanted = [...new Set(styleIds)].filter((id) => id !== 0).sort((left, right) => left - right);
  if (wanted.length === 0) return styles;
  try {
    const heads = await readClipStyleManager(scope, ["FirstBrushStyle", "FirstGraphData"]);
    if (heads === null) return styles;
    const [styleHead, graphHead] = heads;
    const table = await readClipStyleChain(scope, "BrushStyle", styleHead);
    if (table === null) return styles;
    const listed = listedClipStyleIds(scope, "BrushStyle", table, wanted);
    if (listed.length === 0) return styles;

    const columns = styleColumns((await tableColumns(ctx, "BrushStyle")) ?? new Set<string>());
    const raw = new Map<number, RawStyle>();
    await readClipStyleRows(scope, "BrushStyle", columns.request, listed, table.rows, (id, row) => raw.set(id, decodeStyleRow(columns, row)));

    // 둘째 설정(R1): 사슬에 없어도 되는 행이라 번호로 바로 찾는다. 그 행의 연결 열은 읽지 않는다.
    const dualIds = new Map<number, number>();
    for (const id of raw.keys()) {
      const dual = clipStyleLink(table.links.get(id)?.dual);
      if (dual === null) ctx.warnings.add("semantic", "clip-brush-chain-invalid", `브러시 설정 ${id}의 DualStyleIndex가 수가 아니라 둘째 설정 없이 읽었다`);
      else if (dual !== 0) dualIds.set(id, dual);
    }
    const duals = new Map<number, RawStyle>();
    const dualWanted = [...new Set(dualIds.values())].sort((left, right) => left - right);
    await readClipStyleRows(scope, "BrushStyle", columns.request, dualWanted, table.rows, (id, row) => duals.set(id, decodeStyleRow(columns, row)));

    const graphIds = new Set<number>();
    for (const style of raw.values()) collectGraphIds(style, graphIds);
    for (const style of duals.values()) collectGraphIds(style, graphIds);
    const graphs = await readGraphs(scope, graphHead, [...graphIds].sort((left, right) => left - right));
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
