/**
 * `.clip` 채움 설정(`FillStyle`)의 행을 CSP가 고르는 대로 골라 읽는다(31차 개정, 설계 문서 3.13절). 채움 객체와 말풍선의 안쪽을 칠하는 방식이다.
 * 행을 고르는 규칙(관리자 행, 사슬, 열쇠)은 브러시 설정과 같고 `chunked-sqlite-style-chain.ts`에 있다. 사슬은 관리자 행의 `FirstFillStyle`에서
 * 시작한다.
 *
 * 사실의 출처: CLIP STUDIO PAINT 5.1.5(macOS)의 채움 설정 읽기 코드와 채우기 코드를 정적 분석해(R1) 열의 폭·부호·기본값과 값의 쓰임을 알아냈고,
 * CELSYS 공식 샘플(R0)의 채움 설정 23행(15개 파일)과 맞춰 보았다. 디컴파일한 코드는 옮기지 않았다.
 *
 * - CSP는 설정을 먼저 기본값으로 만들고 행에서 읽은 칸만 덮어쓴다. 표에 없는 열과 NULL 칸은 기본값이 남는다.
 * - `FillStyle` 표가 없으면 채움 설정이 하나도 없는 것과 같다(그 번호를 가리키는 객체는 채우지 않는다).
 * - 저장하지 않는 값: 브러시 질감(그림·크기·회전 등). CSP는 이 값을 표에 쓰지 않아 다시 읽은 채움에는 질감이 없다. `TextureDensity`는 읽지만 그
 *   질감에만 쓰여 채움의 모습을 바꾸지 않는다.
 */

import { clipBrushInt32, clipBrushReal } from "./chunked-sqlite-brush-defaults";
import { tableColumns, type ClipReaderContext } from "./chunked-sqlite-document-reader";
import { ClipDocumentError, type ClipSqliteValue } from "./chunked-sqlite-document-types";
import { clipDiagnosticText, type ClipIssueList } from "./chunked-sqlite-issues";
import { clipNumberColumn } from "./chunked-sqlite-layer-model";
import {
  CLIP_STYLE_CHAIN_LIMITS,
  listedClipStyleIds,
  readClipStyleChain,
  readClipStyleManager,
  readClipStyleRows,
  type ClipStyleReadOptions,
  type ClipStyleReadScope,
} from "./chunked-sqlite-style-chain";

/** 채움 설정 하나(`FillStyle` 행). 없는 열과 NULL 칸은 CSP의 기본값이다. */
export interface ClipFillStyle {
  /** `FillStyle.MainId`. 채움·말풍선 객체의 `fillStyleId`가 가리킨다. */
  readonly id: number;
  /** `StyleFlag`(u32, 기본 0). R1: 채우기는 비트 0만 합성기에 뒤집어 넘기고 나머지 비트는 보지 않는다(비트 0의 뜻은 확인하지 못했다). R0는 모두 0이다. */
  readonly styleFlags: number;
  /** `AntiAlias`(i32, 기본 2). R1: 0이면 화소를 채우거나 비우고(2값), 아니면 가장자리를 부드럽게 한다(0이 아닌 값끼리는 같다). R0는 모두 0이다. */
  readonly antiAlias: number;
  /**
   * `CompositeMode`(i32, 기본 0). 레이어의 합성 번호(`LayerComposite`)와 같은 표의 번호다. 0(표준)은 말풍선에서 31로 바뀐다(R1: 객체 플래그에 말풍선
   * 비트가 있을 때). 31은 도구에만 있는 "알파 바꾸기"로, 겹친 자리를 섞지 않고 나중 색과 불투명도로 바꾼다. R0는 0과 31이다.
   */
  readonly compositeMode: number;
  /** `TextureDensity`(f64, 기본 1). 채움에는 질감이 저장되지 않아 모습을 바꾸지 않는다(R1). R0는 모두 1이다. */
  readonly textureDensity: number;
}

/** 정수 열과 CSP의 기본값·부호(R1). 열의 차례는 CSP가 행에서 읽는 차례다. */
const INTEGER_COLUMNS = [
  { column: "StyleFlag", unsigned: true, fallback: 0 },
  { column: "AntiAlias", unsigned: false, fallback: 2 },
  { column: "CompositeMode", unsigned: false, fallback: 0 },
] as const;
const DENSITY_COLUMN = "TextureDensity";
const DENSITY_DEFAULT = 1;

/**
 * 벡터 객체가 가리키는 채움 설정을 읽는다(`styleIds`, 0은 "설정 없음"이라 건너뛴다. 사슬의 번호는 0이 될 수 없어 CSP도 0을 찾지 못한다). CSP처럼
 * 관리자 사슬에 든 설정만 읽고, 사슬에 없는 번호는 `clip-fill-style-unresolved`로 알린다. 판독기가 실패하면 `clip-fill-unreadable`을 남기고 그때까지
 * 읽은 설정만 돌려준다(중단 신호는 그대로 던진다). 결과는 번호가 작은 설정부터 싣는다.
 */
export async function readClipFillStyles(
  ctx: ClipReaderContext,
  unsupported: ClipIssueList,
  canvasId: number,
  styleIds: Iterable<number>,
  options: ClipStyleReadOptions = {},
): Promise<Map<number, ClipFillStyle>> {
  const limits = options.limits ?? CLIP_STYLE_CHAIN_LIMITS;
  const scope: ClipStyleReadScope = { ctx, unsupported, canvasId, limits, pace: options.pace, code: "clip-fill", subject: "채움 설정", pointedBy: "벡터 객체가" };
  const styles = new Map<number, ClipFillStyle>();
  const wanted = [...new Set(styleIds)].filter((id) => id !== 0).sort((left, right) => left - right);
  if (wanted.length === 0) return styles;
  try {
    const heads = await readClipStyleManager(scope, ["FirstFillStyle"]);
    if (heads === null) return styles;
    const table = await readClipStyleChain(scope, "FillStyle", heads[0]);
    if (table === null) return styles;
    const listed = listedClipStyleIds(scope, "FillStyle", table, wanted);
    if (listed.length === 0) return styles;

    const present = (await tableColumns(ctx, "FillStyle")) ?? new Set<string>();
    const names = [...INTEGER_COLUMNS.map((entry) => entry.column), DENSITY_COLUMN].filter((name) => present.has(name));
    const rows = new Map<number, ClipFillStyle>();
    await readClipStyleRows(scope, "FillStyle", names.map(clipNumberColumn), listed, table.rows, (id, row) => rows.set(id, decodeRow(ctx, id, names, row)));
    for (const id of listed) {
      const style = rows.get(id);
      if (style !== undefined) {
        styles.set(id, style);
        continue;
      }
      // 한도를 넘어 건너뛴 번호는 `readClipStyleRows`가 이미 알렸다.
      if ((table.rows.get(id) ?? 0) <= limits.maxSameIdRows) {
        ctx.warnings.add("semantic", "clip-fill-unreadable", `사슬에 든 채움 설정 ${id}의 행을 다시 찾지 못해 싣지 않았다`);
      }
    }
  } catch (error) {
    if (error instanceof ClipDocumentError && error.code === "reader-failed") {
      ctx.warnings.add("semantic", "clip-fill-unreadable", `채움 설정을 끝까지 읽지 못했다: ${clipDiagnosticText(error.message, 200)}`);
      return styles;
    }
    throw error;
  }
  return styles;
}

/** 설정 행의 칸을 푼다(R1): 기본값 위에 NULL이 아닌 칸만 덮어쓴다. 정수는 칸의 아래 32비트다. 수가 아닌 칸은 알리고 기본값을 둔다(판독기의 규칙이다). */
function decodeRow(ctx: ClipReaderContext, id: number, names: readonly string[], row: readonly ClipSqliteValue[]): ClipFillStyle {
  const invalid: string[] = [];
  const read = (name: string, fallback: number, convert: (cell: ClipSqliteValue) => number | null): number => {
    const cell = names.includes(name) ? row[names.indexOf(name)] : undefined;
    if (cell === null || cell === undefined) return fallback;
    const value = convert(cell);
    if (value !== null) return value;
    invalid.push(name);
    return fallback;
  };
  const [styleFlags, antiAlias, compositeMode] = INTEGER_COLUMNS.map((entry) => read(entry.column, entry.fallback, (cell) => clipBrushInt32(cell, entry.unsigned))) as [number, number, number];
  const textureDensity = read(DENSITY_COLUMN, DENSITY_DEFAULT, clipBrushReal);
  if (invalid.length > 0) {
    ctx.warnings.add(
      "semantic",
      "clip-fill-value-invalid",
      `채움 설정 ${id}의 ${invalid.join(", ")} 칸이 수가 아니거나 유한하지 않아 판독기가 CSP의 기본값으로 바꿨다(CSP는 SQLite가 바꾼 값을 그대로 쓴다)`,
    );
  }
  return { id, styleFlags, antiAlias, compositeMode, textureDensity };
}
