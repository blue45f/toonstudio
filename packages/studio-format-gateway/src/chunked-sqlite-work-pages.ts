/**
 * @file chunked-sqlite-work-pages.ts
 * @description 여러 쪽짜리 작품 파일(`.cmc`)에서 쪽의 차례와 쪽 파일의 자리를 읽는다. 설계 문서 3.26절.
 *
 * `.cmc`는 CSFCHUNK로 감싸지 않은 SQLite 파일이다. 그림은 들어 있지 않고, 쪽마다 있는 `.clip`을 `CanvasNode` 표가 가리킨다.
 *
 * 근거: 제3자 명세 S1 07장. R1: CLIP STUDIO PAINT 5.1.5(macOS)가 작품을 읽는 코드와 쪽 번호를 매기는 코드를 정적 분석했다. 디컴파일한 코드는
 * 옮기지 않았고 규칙만 자체 표현으로 적었다. R0: 공식 샘플의 `.cmc` 세 개(쪽 여섯)와 맞춰 보았다. 표지와 펼침면이 있는 작품은 R0에 없다.
 *
 * - 뿌리는 `Project.ProjectRootCanvasNode`다. 노드의 `Type`이 0이면 묶음이고(`FirstChildIndex`가 첫 자식), 1이면 이 파일 안의 캔버스, 2면 다른
 *   파일이다(`LinkPath`). 형제는 `NextIndex`로 이어지고 0이 끝이다. 쪽의 차례는 이 순서이며 `MainId`나 파일 이름의 번호와 관계없다.
 * - `LinkPath`는 이름들을 `:`로 이은 것이다. 첫 이름이 `.`이나 `..`이면 `.cmc`가 든 폴더에서 시작한다(`..`은 위 폴더).
 * - `PageFlag`의 비트 0이 펼침면이다. 펼침면은 두 자리를 차지한다.
 * - 쪽 번호는 자리(0부터) + 1이다. 표지가 있으면 네 자리가 표지고, 그 자리는 묶는 쪽(`ComicBindPosition`, 1이 오른쪽)과 시작하는 쪽
 *   (`ComicStartPage`, 1이 오른쪽)에 따라 다르다.
 */

import { parseClipContainer } from "./chunked-sqlite-container";
import { selectRows, tableColumns, throwIfClipAborted, type ClipReaderContext } from "./chunked-sqlite-document-reader";
import { CLIP_DOCUMENT_LIMITS, ClipDocumentError, type ClipSqliteDatabase, type ClipSqliteOpener, type ClipSqliteValue } from "./chunked-sqlite-document-types";
import { clipDiagnosticText, ClipIssueList } from "./chunked-sqlite-issues";
import { clipNumberColumn, readClipInteger } from "./chunked-sqlite-layer-model";

import type { FormatIssue } from "./format-common";

/** 표지는 앞표지부터 뒤표지까지 1~4, 본문은 1부터다. */
export interface ClipWorkPageNumber {
  readonly kind: "cover" | "body";
  readonly number: number;
}

export interface ClipWorkPage {
  /** 쪽 파일의 자리: `.cmc`가 든 폴더에서 따라가는 이름들. 마지막이 파일 이름이다. 위 폴더는 `..`으로 남는다. */
  readonly path: readonly string[];
  /** 두 쪽을 이은 펼침면인지. */
  readonly isDoublePage: boolean;
  /** 차지하는 자리의 번호. 펼침면은 둘이다. */
  readonly numbers: readonly ClipWorkPageNumber[];
}

export interface ClipWork {
  /** 읽는 차례대로 늘어놓은 쪽. */
  readonly pages: readonly ClipWorkPage[];
  /** 오른쪽에서 묶는 책인지. */
  readonly isBoundOnRight: boolean;
  /** 세로로 이어 읽는 작품(웹툰)인지. */
  readonly isVertical: boolean;
  /** 읽지 못한 쪽. */
  readonly warnings: readonly FormatIssue[];
}

export interface ClipWorkReadOptions {
  readonly openSqlite: ClipSqliteOpener;
  readonly signal?: AbortSignal;
}

/** 읽는 노드의 최대 수(R0 최대 3, S1 최대 47). CSP에는 이 한도가 없다. */
export const CLIP_WORK_MAX_NODES = 10_000;
/** 진단 목록의 길이. */
const MAX_ISSUES = 100;
/** 경로에서 읽는 글자 수. */
const MAX_PATH_CHARACTERS = 1024;

/** `CanvasNode.Type`의 묶음과, 다른 파일을 가리키는 쪽. */
const GROUP_NODE = 0;
const LINKED_NODE = 2;
/** `CanvasNode.PageFlag`의 펼침면 비트. */
const DOUBLE_PAGE_BIT = 1;

const NODE_REQUIRED = ["MainId", "Type", "NextIndex", "FirstChildIndex"] as const;
const PROJECT_COLUMNS = ["ProjectRootCanvasNode", "ComicBindPosition", "ComicStartPage", "ComicCoverExist", "ComicShowStyle"] as const;

interface ClipWorkNode {
  readonly type: number;
  readonly next: number;
  readonly firstChild: number;
  readonly isDoublePage: boolean;
  readonly link: string;
}

/** 저장된 경로를 `.cmc`가 든 폴더에서 따라가는 이름들로 바꾼다. */
export function clipWorkLinkPath(link: string): readonly string[] {
  const path: string[] = [];
  for (const name of link.split(":")) {
    if (name === "" || name === ".") continue;
    if (name === ".." && path.length > 0 && path.at(-1) !== "..") path.pop();
    else path.push(name);
  }
  return path;
}

/**
 * 자리마다 번호를 매긴다. 표지가 있는 작품은 앞에서 둘과 뒤에서 둘(앞표지, 앞표지 안쪽 … 뒤표지 안쪽, 뒤표지), 또는 앞에서 셋과 뒤에서 하나(뒤표지와
 * 앞표지를 이은 펼침면, 앞표지 안쪽 … 뒤표지 안쪽)가 표지다. 앞의 배치는 책을 묶는 쪽과 시작하는 쪽이 다를 때 쓴다.
 */
export function clipWorkPageNumber(position: number, total: number, { hasCover, isBoundOnRight, startsOnRight }: { readonly hasCover: boolean; readonly isBoundOnRight: boolean; readonly startsOnRight: boolean }): ClipWorkPageNumber {
  const body = (number: number): ClipWorkPageNumber => ({ kind: "body", number });
  if (!hasCover) return body(position + 1);
  const front = isBoundOnRight === startsOnRight ? [4, 1, 2] : [1, 2];
  const back = isBoundOnRight === startsOnRight ? [3] : [3, 4];
  // 뒤쪽 표지의 자리는 자리 수를 짝수로 올려 센다.
  const fromEnd = position - (total + (total % 2) - back.length);
  const cover = front[position] ?? back[fromEnd];
  return cover === undefined ? body(position + 1 - front.length) : { kind: "cover", number: cover };
}

async function readNodes(ctx: ClipReaderContext): Promise<ReadonlyMap<number, ClipWorkNode>> {
  const columns = await tableColumns(ctx, "CanvasNode");
  const absent = NODE_REQUIRED.filter((name) => columns?.has(name) !== true);
  if (columns === null || absent.length > 0) throw new ClipDocumentError(`작품 파일에 쪽 목록이 없다(CanvasNode: ${absent.join(", ")})`, "database-invalid");
  const [withFlag, withLink] = [columns.has("PageFlag"), columns.has("LinkPath")];
  const rows = await selectRows(ctx, {
    table: "CanvasNode",
    columns: [
      ...NODE_REQUIRED.map((name) => clipNumberColumn(name)),
      ...(withFlag ? [clipNumberColumn("PageFlag")] : []),
      ...(withLink ? [{ name: "LinkPath", limit: MAX_PATH_CHARACTERS }] : []),
    ],
    limit: CLIP_WORK_MAX_NODES + 1,
  });
  if (rows.length > CLIP_WORK_MAX_NODES) throw new ClipDocumentError(`작품의 쪽이 한도 ${CLIP_WORK_MAX_NODES}개를 넘는다`, "limit-exceeded");
  const nodes = new Map<number, ClipWorkNode>();
  for (const row of rows) {
    const id = readClipInteger(row[0]);
    // 번호가 같은 행은 처음 것을 쓴다.
    if (id === null || nodes.has(id)) continue;
    const value = (cell: ClipSqliteValue | undefined): number => readClipInteger(cell) ?? 0;
    const link = withLink ? row.at(-1) : null;
    nodes.set(id, {
      type: value(row[1]),
      next: value(row[2]),
      firstChild: value(row[3]),
      isDoublePage: withFlag && (value(row[4]) & DOUBLE_PAGE_BIT) !== 0,
      link: typeof link === "string" ? link : "",
    });
  }
  return nodes;
}

/** `Project`의 첫 행. 없는 열과 수가 아닌 칸은 null이다. */
async function readProject(ctx: ClipReaderContext): Promise<ReadonlyMap<(typeof PROJECT_COLUMNS)[number], number | null>> {
  const present = await tableColumns(ctx, "Project");
  const names = PROJECT_COLUMNS.filter((name) => present?.has(name) === true);
  const [row] = names.length === 0 ? [] : await selectRows(ctx, { table: "Project", columns: names.map((name) => clipNumberColumn(name)), limit: 1 });
  return new Map(names.map((name, at) => [name, readClipInteger(row?.[at])]));
}

async function readWork(ctx: ClipReaderContext): Promise<ClipWork> {
  const project = await readProject(ctx);
  const nodes = await readNodes(ctx);
  const rootId = project.get("ProjectRootCanvasNode") ?? 0;
  const root = nodes.get(rootId);
  if (root === undefined) throw new ClipDocumentError("작품 파일에서 쪽 목록의 시작을 찾을 수 없다", "database-invalid");

  const found: Pick<ClipWorkPage, "path" | "isDoublePage">[] = [];
  const seen = new Set([rootId]);
  // 자식을 먼저, 그다음 형제를 따라간다. 되돌아오는 목록은 거기서 멈춘다(CSP는 멈추지 않는다).
  const pending = [root.firstChild];
  for (let id = pending.pop(); id !== undefined; id = pending.pop()) {
    if (id === 0) continue;
    const node = nodes.get(id);
    if (node === undefined || seen.has(id)) {
      ctx.warnings.add("semantic", node === undefined ? "clip-work-node-missing" : "clip-work-node-repeated", `쪽 목록이 ${node === undefined ? "없는" : "이미 읽은"} 노드 ${id}를 가리켜 거기서 끝냈다`);
      continue;
    }
    seen.add(id);
    pending.push(node.next);
    if (node.type === GROUP_NODE) {
      pending.push(node.firstChild);
      continue;
    }
    const path = clipWorkLinkPath(node.link);
    if (node.type === LINKED_NODE && path.length > 0) found.push({ path, isDoublePage: node.isDoublePage });
    else ctx.warnings.add("semantic", "clip-work-page-unlinked", `노드 ${id}(종류 ${node.type})는 쪽 파일을 가리키지 않아 뺐다`);
  }

  const total = found.reduce((sum, { isDoublePage }) => sum + (isDoublePage ? 2 : 1), 0);
  const layout = {
    hasCover: (project.get("ComicCoverExist") ?? 0) !== 0,
    // 칸이 없으면 CSP의 처음 값(오른쪽에서 묶고 왼쪽에서 시작)으로 본다.
    isBoundOnRight: (project.get("ComicBindPosition") ?? 1) === 1,
    startsOnRight: project.get("ComicStartPage") === 1,
  };
  let position = 0;
  const pages = found.map((page): ClipWorkPage => {
    const numbers = Array.from({ length: page.isDoublePage ? 2 : 1 }, (_value, at) => clipWorkPageNumber(position + at, total, layout));
    position += numbers.length;
    return { ...page, numbers };
  });
  return { pages, isBoundOnRight: layout.isBoundOnRight, isVertical: project.get("ComicShowStyle") === 1, warnings: ctx.warnings.toArray() };
}

/** `.cmc` 작품 파일에서 쪽의 차례를 읽는다. */
export async function readClipWork(source: Uint8Array, { openSqlite, signal }: ClipWorkReadOptions): Promise<ClipWork> {
  throwIfClipAborted(signal);
  if (parseClipContainer(source).kind !== "lip-sqlite3") throw new ClipDocumentError("작품 파일(`.cmc`)이 아니다", "container-invalid");
  let db: ClipSqliteDatabase;
  try {
    db = await openSqlite(source, signal === undefined ? {} : { signal });
  } catch (error) {
    throwIfClipAborted(signal);
    throw new ClipDocumentError(`작품 파일을 열지 못했다: ${clipDiagnosticText(error instanceof Error ? error.message : String(error), 200)}`, "reader-failed", { cause: error });
  }
  try {
    return await readWork({ db, limits: CLIP_DOCUMENT_LIMITS, warnings: new ClipIssueList(MAX_ISSUES), signal });
  } finally {
    try {
      await db.close();
    } catch {
      // 닫기 실패는 결과에 영향이 없다.
    }
  }
}
