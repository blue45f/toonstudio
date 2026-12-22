/**
 * @file chunked-sqlite-timeline.ts
 * @description `.clip`의 타임라인에서 현재 프레임에 보일 레이어와 키프레임 값을 정한다(31차 개정, 설계 문서 3.14절). 동작 문서의 배치와 값의 계산은
 *              `chunked-sqlite-motion.ts`에 있다.
 *
 * 애니메이션 폴더의 셀은 레이어 표에서 모두 보이는 레이어로 저장된다. 어느 셀이 보이는지는 타임라인만 알므로, 타임라인을 읽지 않으면 모든 셀이 겹쳐
 * 나온다.
 *
 * 근거: 표의 연결은 제3자 명세(S1 08), 규칙은 CLIP STUDIO PAINT 5.1.5(macOS)의 캔버스 읽기와 재생 코드를 정적 분석한 것(R1, 디컴파일한 코드는 옮기지
 * 않았다)이다. CELSYS 공식 샘플(R0)에서 타임라인이 있는 파일 여섯 개의 현재 프레임을 이 규칙으로 정해 CSP가 저장한 미리보기와 견주었다.
 *
 * - `Project.ProjectCutBank` → `AnimationCutBank`. `Enable`이 0이면 CSP는 타임라인을 적용하지 않는다. `FirstTimeLine`에서 `NextTimeLine`으로 이어진
 *   사슬의 `CurrentIndex`번째가 현재 타임라인이다.
 * - `TimeLine.FirstTrack` → `Track`이 `TrackNextIndex`로 이어진다. `LayerUuidWithTrack`(16바이트)이 레이어의 `LayerUuid`다.
 * - `TrackOptionFlag`의 비트 0x100이 켜진 항목(R0의 모든 항목)은 현재 프레임이 구간 안일 때만 보인다. 폴더면 그 안까지 보이지 않는다.
 * - 애니메이션 폴더는 `ImageCelName`의 글자표와 이름이 같은 자식 하나만 보인다. 같은 이름이 여럿이면 가장 아래 것이다. 맞는 자식이 없으면 모두
 *   숨는다. 값의 수(셀의 차례)는 쓰지 않는다.
 * - 동작 문서는 배정도(`TrackActionMixer2`)를 먼저 쓰고, 없으면 단정도(`TrackActionMixer`)를 쓴다. 항목에 저장된 값(`TrackValueMap`)은 저장할 때의
 *   프레임이 현재 프레임과 다를 수 있어 문서가 값을 정하지 않은 이름에만 쓴다.
 */

import {
  clipExternalIdColumn,
  readClipExternalId,
  selectRows,
  tableColumns,
  type ClipReaderContext,
} from "./chunked-sqlite-document-reader";
import { ClipDocumentError, type ClipSqliteColumn, type ClipSqliteValue } from "./chunked-sqlite-document-types";
import { clipDiagnosticText, type ClipIssueList } from "./chunked-sqlite-issues";
import { clipNumberColumn, readClipInteger, readClipNumber, type ClipFlatLayer } from "./chunked-sqlite-layer-model";
import {
  CLIP_MOTION_LIMITS,
  ClipMotionError,
  inflateClipMotionDocument,
  parseClipMotionDocument,
  parseClipMotionValues,
  readClipMotionClips,
  sampleClipMotion,
  snapClipMotionClips,
  type ClipMotionClip,
  type ClipMotionValue,
} from "./chunked-sqlite-motion";

import type { ClipVectorChunkLookup } from "./chunked-sqlite-vector";

/** 항목의 종류(`Track.TrackKind`)의 알려진 값. 2002는 R0에 없고 R1에서 2000과 같은 규칙으로 셀을 고른다. */
export const CLIP_TIMELINE_ITEM_KIND = Object.freeze({
  keyframeFolder: 1000,
  animationFolder: 2000,
  keyframeLayer: 2001,
  animationFolderVariant: 2002,
  paper: 2003,
  camera: 2005,
  audio: 4001,
});

/** 셀을 고르는 값의 이름. */
const CEL_NAME = "ImageCelName";
/** 비트 0x100이 꺼진 항목이 보이는지를 정하는 값의 이름. */
const VISIBILITY = "Visibility";
/** `TrackOptionFlag`: 구간 안에서만 보인다. */
const OPTION_CLIPPED = 0x100;

/** 현재 타임라인(`TimeLine` 행). 프레임은 0부터 센다. */
export interface ClipTimeline {
  readonly id: number;
  /** 1초의 프레임 수. */
  readonly frameRate: number;
  readonly currentFrame: number;
  readonly startFrame: number | null;
  /** 마지막 프레임의 다음 프레임. */
  readonly endFrame: number | null;
}

/** 현재 타임라인에서 레이어 하나의 상태(`Track` 행을 현재 프레임에서 계산한 것). */
export interface ClipTimelineItem {
  /** `Track.TrackKind`. */
  readonly kind: number;
  /** 현재 프레임에 보이는지. 거짓이면 CSP는 이 레이어와 그 안의 레이어를 그리지 않는다. */
  readonly active: boolean;
  /** 현재 프레임의 값. 이름은 문서의 것 그대로다(`ImageCelName`, `ImagePosition`, `ImageCenter`, `ImageScale`, `ImageRotation`, `Opacity` 등). */
  readonly values: ReadonlyMap<string, ClipMotionValue>;
}

export interface ClipTimelineReading {
  /** 현재 타임라인. 없거나 꺼져 있거나 읽지 못했으면 null이다. */
  readonly timeline: ClipTimeline | null;
  /** 레이어의 차례(`flat`의 번호)마다 그 레이어의 항목. */
  readonly items: ReadonlyMap<number, ClipTimelineItem>;
  /** 현재 프레임에 보이지 않는 레이어의 차례: 구간 밖의 항목과, 애니메이션 폴더에서 고르지 않은 셀. 그 안의 레이어는 넣지 않는다. */
  readonly hidden: ReadonlySet<number>;
}

export interface ClipTimelineLimits {
  /** `TimeLine`·`Track` 표마다 훑는 행의 최대 수(R0 최대 55). 넘으면 타임라인을 적용하지 않는다. */
  readonly maxRows: number;
  /** 푼 동작 문서의 바이트 합의 최대(R0 최대 약 0.2 MiB). 넘은 뒤의 항목은 저장된 값으로 정한다. */
  readonly maxTotalBytes: number;
}

export const CLIP_TIMELINE_LIMITS: ClipTimelineLimits = Object.freeze({ maxRows: 65_536, maxTotalBytes: 67_108_864 });

export interface ClipTimelineReadOptions {
  readonly limits?: ClipTimelineLimits;
  /** 행 묶음마다 부른다(이벤트 루프 양보와 중단 확인, `createClipPacer`). */
  readonly pace?: () => Promise<void>;
}

/** `TrackValueMap`에서 받는 최대 바이트(R0 최대 272). 넘는 칸은 읽지 않는다. */
const VALUES_MAX_BYTES = 16_384;
/** 항목 행을 한 번에 청하는 수. 값 칸의 상한까지 차도 한 번에 1 MiB쯤이다. */
const ITEM_BATCH = 64;
const LAYER_UUID_BYTES = 16;

const NOTHING: ClipTimelineReading = Object.freeze({ timeline: null, items: new Map<number, ClipTimelineItem>(), hidden: new Set<number>() });

const link = (cell: ClipSqliteValue | undefined): number => readClipInteger(cell) ?? 0;

type NumberRow = ReadonlyMap<string, ClipSqliteValue>;

/** 표의 수 열을 rowid 순서로 읽어 `MainId`마다 처음 행을 남긴다. 표나 `MainId` 열이 없거나 행이 한도를 넘으면 알리고 null이다. */
async function readRowsById(ctx: ClipReaderContext, unsupported: ClipIssueList, table: string, names: readonly string[], maxRows: number): Promise<Map<number, NumberRow> | null> {
  const columns = await tableColumns(ctx, table);
  if (columns === null || !columns.has("MainId")) {
    ctx.warnings.add("semantic", "clip-timeline-table-missing", `${table} 표나 그 MainId 열이 없어 타임라인을 적용하지 않았다`);
    return null;
  }
  const present = ["MainId", ...names.filter((name) => columns.has(name))];
  const rows = await selectRows(ctx, { table, columns: present.map(clipNumberColumn), limit: maxRows + 1 });
  if (rows.length > maxRows) {
    unsupported.add("resource", "clip-timeline-too-long", `${table} 행이 한도 ${maxRows}개를 넘어 타임라인을 적용하지 않았다`);
    return null;
  }
  const byId = new Map<number, NumberRow>();
  for (const row of rows) {
    const id = readClipInteger(row[0]);
    if (id !== null && !byId.has(id)) byId.set(id, new Map(present.map((name, at) => [name, row[at] ?? null])));
  }
  return byId;
}

/** `first`에서 `next` 열로 이어진 사슬의 번호를 차례대로 돌려준다. 없는 행이나 되돌아오는 연결에서 끝내고 알린다. */
function followChain(ctx: ClipReaderContext, table: string, rows: ReadonlyMap<number, NumberRow>, first: number, next: string): number[] {
  const chain = new Set<number>();
  let current = first;
  while (current !== 0) {
    const row = rows.get(current);
    if (row === undefined || chain.has(current)) {
      const why = row === undefined ? "행이 없어" : "행으로 되돌아와";
      ctx.warnings.add("semantic", "clip-timeline-chain-invalid", `${table} 사슬이 가리키는 MainId ${current}의 ${why} 거기서 끝냈다`);
      break;
    }
    chain.add(current);
    current = link(row.get(next));
  }
  return [...chain];
}

/** 현재 타임라인의 행. 타임라인이 없거나 꺼져 있으면 알리지 않고 null이다(R0의 26개 가운데 20개가 그렇다). */
async function readCurrentTimeline(ctx: ClipReaderContext, unsupported: ClipIssueList, maxRows: number): Promise<{ readonly timeline: ClipTimeline; readonly firstItem: number } | null> {
  const bankColumns = await tableColumns(ctx, "AnimationCutBank");
  if (bankColumns === null || !["MainId", "FirstTimeLine", "CurrentIndex", "Enable"].every((name) => bankColumns.has(name))) return null;
  const projectColumns = await tableColumns(ctx, "Project");
  const [project] = projectColumns?.has("ProjectCutBank") === true ? await selectRows(ctx, { table: "Project", columns: [clipNumberColumn("ProjectCutBank")], limit: 1 }) : [];
  const bankId = link(project?.[0]);
  if (bankId === 0) return null;
  const [bank] = await selectRows(ctx, {
    table: "AnimationCutBank",
    columns: ["FirstTimeLine", "CurrentIndex", "Enable"].map(clipNumberColumn),
    where: { column: "MainId", in: [bankId] },
    limit: 1,
  });
  if (link(bank?.[0]) === 0 || link(bank?.[2]) === 0) return null;

  const names = ["NextTimeLine", "FirstTrack", "CurrentFrame", "StartFrame", "EndFrame", "FrameRate"];
  const rows = await readRowsById(ctx, unsupported, "TimeLine", names, maxRows);
  if (rows === null) return null;
  const position = link(bank?.[1]);
  const id = followChain(ctx, "TimeLine", rows, link(bank?.[0]), "NextTimeLine")[position];
  const row = id === undefined ? undefined : rows.get(id);
  if (id === undefined || row === undefined) {
    ctx.warnings.add("semantic", "clip-timeline-chain-invalid", `현재 타임라인(${position}번째)이 사슬에 없어 타임라인을 적용하지 않았다`);
    return null;
  }
  const frameRate = readClipNumber(row.get("FrameRate"));
  const currentFrame = readClipNumber(row.get("CurrentFrame"));
  if (frameRate === null || frameRate <= 0 || currentFrame === null) {
    ctx.warnings.add("semantic", "clip-timeline-value-invalid", `타임라인 ${id}의 프레임 속도나 현재 프레임이 올바른 수가 아니라 타임라인을 적용하지 않았다`);
    return null;
  }
  const timeline = { id, frameRate, currentFrame, startFrame: readClipNumber(row.get("StartFrame")), endFrame: readClipNumber(row.get("EndFrame")) };
  return { timeline, firstItem: link(row.get("FirstTrack")) };
}

// ---------------------------------------------------------------------------
// 항목
// ---------------------------------------------------------------------------

interface ItemScope {
  readonly ctx: ClipReaderContext;
  readonly unsupported: ClipIssueList;
  readonly external: ClipVectorChunkLookup;
  readonly timeline: ClipTimeline;
  readonly budget: { left: number };
}

/**
 * 항목의 구간들. 배정도 문서를 먼저 읽고, 없거나 읽지 못하면 단정도 문서를 읽는다. 둘 다 읽지 못하면 알리고 null이다(문서 칸이 둘 다 비면 구간이
 * 없는 항목이 아니라 읽지 못한 항목으로 본다: 그런 항목을 CSP가 어떻게 다루는지 확인하지 못했고 R0에 없다).
 */
function readItemClips(scope: ItemScope, id: number, cells: { readonly double: ClipSqliteValue | undefined; readonly single: ClipSqliteValue | undefined }): ClipMotionClip[] | null {
  const reasons: string[] = [];
  for (const [precision, cell] of [["배정도", cells.double], ["단정도", cells.single]] as const) {
    const { externalId } = readClipExternalId(cell);
    if (externalId === null) continue;
    const block = scope.external(externalId);
    if (block.kind !== "found") {
      reasons.push(`${precision} 문서의 외부 블록이 없다`);
      continue;
    }
    try {
      const maxDocumentBytes = Math.min(CLIP_MOTION_LIMITS.maxDocumentBytes, scope.budget.left);
      const document = inflateClipMotionDocument(block.data, { ...CLIP_MOTION_LIMITS, maxDocumentBytes });
      scope.budget.left -= document.byteLength;
      const clips = readClipMotionClips(parseClipMotionDocument(document));
      return precision === "단정도" ? snapClipMotionClips(clips, scope.timeline.frameRate) : clips;
    } catch (error) {
      if (!(error instanceof ClipMotionError)) throw error;
      reasons.push(`${precision}: ${error.message}`);
    }
  }
  const why = reasons.length === 0 ? "동작 문서가 없다" : clipDiagnosticText(reasons.join(", "), 200);
  scope.unsupported.add("semantic", "clip-timeline-motion-unreadable", `타임라인 항목 ${id}의 동작을 읽지 못해 항목에 저장된 값으로 정했다(${why})`);
  return null;
}

function readStoredValues(scope: ItemScope, id: number, cell: ClipSqliteValue | undefined): Map<string, ClipMotionValue> {
  if (!(cell instanceof Uint8Array)) return new Map();
  try {
    if (cell.byteLength > VALUES_MAX_BYTES) throw new ClipMotionError(`저장된 값이 한도 ${VALUES_MAX_BYTES}바이트를 넘는다`, "limit");
    return parseClipMotionValues(cell);
  } catch (error) {
    if (!(error instanceof ClipMotionError)) throw error;
    scope.ctx.warnings.add("semantic", "clip-timeline-value-invalid", `타임라인 항목 ${id}의 저장된 값을 읽지 못했다(${error.message})`);
    return new Map();
  }
}

const hexUuid = (bytes: Uint8Array): string => Array.from(bytes, (value) => value.toString(16).padStart(2, "0")).join("");

/** 레이어의 `LayerUuid`(하이픈이 있는 글자)를 항목의 16바이트와 견줄 수 있는 꼴로 바꾼다. */
const plainUuid = (uuid: string): string => uuid.replaceAll("-", "").toLowerCase();

/** 현재 타임라인의 항목들을 레이어 UUID마다 현재 프레임에서 계산한다. 같은 레이어의 항목이 여럿이면 사슬의 뒤쪽 것이 남는다. */
async function readItems(scope: ItemScope, first: number, maxRows: number, pace: (() => Promise<void>) | undefined): Promise<Map<string, ClipTimelineItem>> {
  const { ctx, unsupported, timeline } = scope;
  const items = new Map<string, ClipTimelineItem>();
  const rows = await readRowsById(ctx, unsupported, "Track", ["TrackNextIndex"], maxRows);
  if (rows === null) return items;
  const chain = followChain(ctx, "Track", rows, first, "TrackNextIndex");
  const present = (await tableColumns(ctx, "Track")) ?? new Set<string>();
  const wanted: readonly ClipSqliteColumn[] = [
    clipNumberColumn("TrackKind"),
    clipNumberColumn("TrackOptionFlag"),
    { name: "LayerUuidWithTrack", limit: LAYER_UUID_BYTES + 1, textLimit: 0 },
    clipExternalIdColumn("TrackActionMixer2"),
    clipExternalIdColumn("TrackActionMixer"),
    { name: "TrackValueMap", limit: VALUES_MAX_BYTES + 1, textLimit: 0 },
  ];
  const columns = wanted.filter(({ name }) => present.has(name));
  const positions = new Map(columns.map(({ name }, at) => [name, at + 1]));
  const time = (timeline.currentFrame * 60) / timeline.frameRate;

  for (let start = 0; start < chain.length; start += ITEM_BATCH) {
    await pace?.();
    const batch = chain.slice(start, start + ITEM_BATCH);
    // 번호가 겹치는 행은 처음 것만 쓰므로 번호 수만큼만 청한다. 겹치는 행이 있으면 뒤 번호의 행이 밀려날 수 있고, 그 항목은 아래에서 알린다.
    const found = await selectRows(ctx, { table: "Track", columns: [clipNumberColumn("MainId"), ...columns], where: { column: "MainId", in: batch }, limit: batch.length });
    const byId = new Map<number, readonly ClipSqliteValue[]>();
    for (const row of found) {
      const id = readClipInteger(row[0]);
      if (id !== null && !byId.has(id)) byId.set(id, row);
    }
    for (const id of batch) {
      const row = byId.get(id);
      const cell = (name: string): ClipSqliteValue | undefined => {
        const at = positions.get(name);
        return at === undefined ? undefined : row?.[at];
      };
      const uuid = cell("LayerUuidWithTrack");
      if (!(uuid instanceof Uint8Array) || uuid.byteLength !== LAYER_UUID_BYTES) {
        ctx.warnings.add("semantic", "clip-timeline-chain-invalid", `타임라인 항목 ${id}가 가리키는 레이어를 알 수 없어 이 항목을 적용하지 않았다`);
        continue;
      }
      const stored = readStoredValues(scope, id, cell("TrackValueMap"));
      const clips = readItemClips(scope, id, { double: cell("TrackActionMixer2"), single: cell("TrackActionMixer") });
      const sample = clips === null ? { active: true, values: stored } : sampleClipMotion(clips, time, stored);
      const clipped = (link(cell("TrackOptionFlag")) & OPTION_CLIPPED) !== 0;
      const active = clipped ? sample.active : (sample.values.get(VISIBILITY)?.numbers[0] ?? 1) !== 0;
      items.set(hexUuid(uuid), { kind: link(cell("TrackKind")), active, values: sample.values });
    }
  }
  return items;
}

/**
 * 애니메이션 폴더가 현재 프레임에 보이는 셀의 이름. 보일 셀이 없으면 null이다. 애니메이션 폴더가 아니거나 셀을 고르는 값이 아예 없는 항목은
 * undefined이고, CSP는 그때 셀의 표시를 바꾸지 않는다(R1).
 */
export function clipTimelineCelName(item: ClipTimelineItem): string | null | undefined {
  if (item.kind !== CLIP_TIMELINE_ITEM_KIND.animationFolder && item.kind !== CLIP_TIMELINE_ITEM_KIND.animationFolderVariant) return undefined;
  const value = item.values.get(CEL_NAME);
  if (value === undefined) return undefined;
  return value.tag === null || value.tag.length === 0 ? null : value.tag;
}

/** 현재 프레임에 보이지 않는 레이어의 차례. `flat`은 같은 폴더 안에서 위쪽 레이어가 먼저이므로 CSP가 먼저 보는 아래쪽 셀은 뒤에 있다. */
function hiddenLayers(flat: readonly ClipFlatLayer[], items: ReadonlyMap<number, ClipTimelineItem>): Set<number> {
  const hidden = new Set<number>();
  const cels = new Map<number, { readonly name: string | null; shown: number | null }>();
  for (const [index, item] of items) {
    if (!item.active) hidden.add(index);
    const name = clipTimelineCelName(item);
    if (name !== undefined) cels.set(index, { name, shown: null });
  }
  if (cels.size === 0) return hidden;
  flat.forEach(({ parentIndex, row }, index) => {
    const folder = parentIndex === null ? undefined : cels.get(parentIndex);
    if (folder === undefined) return;
    if (row.name !== folder.name) {
      hidden.add(index);
      return;
    }
    if (folder.shown !== null) hidden.add(folder.shown);
    folder.shown = index;
  });
  return hidden;
}

/**
 * 문서의 현재 타임라인을 현재 프레임에서 계산한다. 타임라인이 없는 문서는 아무것도 숨기지 않는다. 표의 연결이 깨졌거나 판독기가 실패하면 알리고
 * 타임라인 없이 가져온다(중단 신호는 그대로 던진다).
 */
export async function readClipTimeline(
  ctx: ClipReaderContext,
  unsupported: ClipIssueList,
  flat: readonly ClipFlatLayer[],
  external: ClipVectorChunkLookup,
  options: ClipTimelineReadOptions = {},
): Promise<ClipTimelineReading> {
  const limits = options.limits ?? CLIP_TIMELINE_LIMITS;
  try {
    const current = await readCurrentTimeline(ctx, unsupported, limits.maxRows);
    if (current === null) return NOTHING;
    const { timeline, firstItem } = current;
    const scope: ItemScope = { ctx, unsupported, external, timeline, budget: { left: limits.maxTotalBytes } };
    const byUuid = await readItems(scope, firstItem, limits.maxRows, options.pace);
    const items = new Map<number, ClipTimelineItem>();
    flat.forEach(({ row }, index) => {
      const item = row.uuid === null ? undefined : byUuid.get(plainUuid(row.uuid));
      if (item !== undefined) items.set(index, item);
    });
    return { timeline, items, hidden: hiddenLayers(flat, items) };
  } catch (error) {
    if (!(error instanceof ClipDocumentError) || error.code !== "reader-failed") throw error;
    ctx.warnings.add("semantic", "clip-timeline-unreadable", `타임라인을 끝까지 읽지 못해 적용하지 않았다: ${clipDiagnosticText(error.message, 200)}`);
    return NOTHING;
  }
}

/** 보이지 않는 레이어와 그 안의 레이어의 `effectiveVisible`을 끈 목록. `flat`은 부모가 자식보다 앞선다. */
export function hideClipLayers(flat: readonly ClipFlatLayer[], hidden: ReadonlySet<number>): ClipFlatLayer[] {
  const result: ClipFlatLayer[] = [];
  flat.forEach((entry, index) => {
    const parent = entry.parentIndex === null ? undefined : result[entry.parentIndex];
    const shown = !hidden.has(index) && parent?.effectiveVisible !== false;
    result.push(entry.effectiveVisible && !shown ? { ...entry, effectiveVisible: false } : entry);
  });
  return result;
}
