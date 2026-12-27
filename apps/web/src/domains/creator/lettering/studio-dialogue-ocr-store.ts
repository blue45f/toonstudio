/**
 * 대사 OCR 가져오기의 초안 보관함과 화면 상태 — 상태 훅(useStudioDialogueOcrImport.ts)이 쓰는 순수 도우미와 화면 계약.
 *
 * 보관함(StudioDialogueOcrDraftStore)은 초안과 출처 표를 한 번에 바꿔 서로 어긋나지 않게 한다.
 *  · 새 초안 묶음(읽기·붙여넣기)의 id는 이미 쓰인 id — 보관함의 초안·출처, 문서 어느 페이지에든 있는 식자 요소
 *    `ocr:<초안 id>` — 와 겹치지 않게 정한다(uniqueStudioDialogueOcrDraftIds). 반영한 뒤 같은 그림을 다시 읽거나 같은
 *    페이지에 다시 붙여 넣어도 새 초안이 "캔버스에 넣음"으로 보이거나 같은 id로 막히지 않는다.
 *  · 같은 그림을 다시 읽으면(같은 페이지에 다시 붙여 넣으면) 그 그림의 예전 초안을 바꾸되, 원문이 같고(공백 차이는
 *    무시) 글자 자리가 겹치는 새 초안에는 예전 초안의 번역문·검수 판정·원문 고침을 옮긴다(carryOver로 셈을 남긴다).
 *    이미 캔버스에 넣은 초안의 일은 옮기지 않는다(같은 대사를 두 번 넣지 않게).
 *  · AI 번역 결과는 보낼 때와 원문·번역문이 같은 초안에만 채운다(studio-dialogue-ocr-translate.ts).
 *  · 지워졌거나 바뀐 그림 하나가 다른 그림의 반영을 영원히 막지 않게, 그 그림의 초안·출처를 한 번에 버릴 수 있다.
 * 화면 상태 도우미: 읽을 그림 후보(팀 에셋·연결된 3D 원본은 읽을 수 없음으로 표시), 반영 미리 보기(넣을 수·지울 그림·
 * 다른 언어로 번역돼 이번에 넣지 않는 수·거절 이유), 반영을 막는 이유, 권리 확인이 지금 지울 그림을 덮는지.
 */
import type {
  StudioComicOcrBox,
  StudioComicOcrErrorCode,
  StudioComicOcrProgress,
} from "../onnx-comic-ocr/studio-comic-ocr-types";
import type { PageState } from "../project/page-state";

import {
  studioDialogueOcrImageOf,
  studioDialogueOcrRefusalIssue,
  withStudioDialogueOcrPageIndex,
  type StudioDialogueOcrImportIssue,
  type StudioDialogueOcrImportOutcome,
  type StudioDialogueOcrIssue,
  type StudioDialogueOcrScanResult,
  type StudioDialogueOcrScanSummary,
} from "./studio-dialogue-ocr-actions";
import {
  addStudioDialogueOcrKnownSrcs,
  planStudioDialogueOcrAccepted,
  planStudioDialogueOcrErase,
  replaceStudioDialogueOcrSourceEntries,
  type StudioDialogueOcrDraftSource,
  type StudioDialogueOcrDraftSources,
  type StudioDialogueOcrPlanInput,
} from "./studio-dialogue-ocr-commit-plan";
import {
  buildOcrImportDrafts,
  normalizeOcrText,
  ocrElementIdForDraft,
  type OcrImportAcceptedDraft,
  type OcrImportBlocked,
  type OcrImportDraft,
  type OcrPageInput,
} from "./studio-dialogue-ocr-import";
import {
  inspectStudioDialogueOcrSource,
  studioDialogueOcrPageImages,
  type StudioDialogueOcrImageRef,
} from "./studio-dialogue-ocr-source";
import {
  applyStudioDialogueOcrTranslations,
  type StudioDialogueOcrTranslationResult,
} from "./studio-dialogue-ocr-translate";
import { localeLabel } from "./studio-dialogue-translate";

// ── 초안 보관함 ───────────────────────────────────────────────────────────

/** 마지막 초안 묶음(읽기·붙여넣기)이 같은 그림(붙여넣기는 같은 페이지)의 예전 초안에서 일을 이어받은 결과. */
export interface StudioDialogueOcrCarryOver {
  /** 예전 초안의 번역문·검수 판정·원문 고침을 이어받은 새 초안 수(원문이 같고 글자 자리가 겹치는 초안끼리). */
  readonly carried: number;
  /** 일(번역문·검수 판정·원문 고침)이 있었지만 맞는 새 초안이 없어 사라진 예전 초안 수. */
  readonly dropped: number;
}

/** 훅이 드는 초안 보관함 — 초안과 출처 표를 한 번에 바꿔 서로 어긋나지 않게 한다. */
export interface StudioDialogueOcrDraftStore {
  /** 검수 대기 초안. null이면 아직 읽거나 붙여 넣지 않았다(또는 모두 버렸다). */
  readonly drafts: readonly OcrImportDraft[] | null;
  /** 초안 id → 기기 안 출처. 없는 초안은 붙여넣기 초안이다. */
  readonly sources: StudioDialogueOcrDraftSources;
  /** 마지막으로 만든 초안 묶음(읽기 또는 붙여넣기)에서 뺀 빈 덩어리 수. */
  readonly skippedEmpty: number;
  /** 마지막 읽기에서 세로쓰기로 보고 건너뛴 글자 상자 수(붙여넣기는 0). */
  readonly skippedVertical: number;
  /** 지난 반영에서 막힌 초안과 사유. 새 초안 묶음을 만들면 비운다. */
  readonly blocked: readonly OcrImportBlocked[];
  /** 마지막 초안 묶음이 예전 초안에서 이어받은 일. */
  readonly carryOver: StudioDialogueOcrCarryOver;
}

const NO_CARRY_OVER: StudioDialogueOcrCarryOver = Object.freeze({ carried: 0, dropped: 0 });

export const EMPTY_STUDIO_DIALOGUE_OCR_DRAFT_STORE: StudioDialogueOcrDraftStore = Object.freeze({
  drafts: null,
  sources: new Map<string, StudioDialogueOcrDraftSource>(),
  skippedEmpty: 0,
  skippedVertical: 0,
  blocked: [],
  carryOver: NO_CARRY_OVER,
});

/** 요소 id만 보면 되는 문서 페이지(식자 요소 `ocr:<초안 id>`가 있는지 본다). */
export type StudioDialogueOcrPagesLike = readonly {
  readonly id: string;
  readonly elements: readonly { readonly id: string }[];
}[];

/** 바뀐 초안(replaced)과 같은 id를 빼고 새 초안을 더한 뒤 페이지 순번으로 안정 정렬한다(페이지 묶음 표시용). */
function mergeDrafts(
  current: readonly OcrImportDraft[],
  incoming: readonly OcrImportDraft[],
  replaced: ReadonlySet<string>,
): OcrImportDraft[] {
  const incomingIds = new Set(incoming.map((draft) => draft.id));
  const kept = current.filter((draft) => !replaced.has(draft.id) && !incomingIds.has(draft.id));
  return [...kept, ...incoming]
    .map((draft, index) => ({ draft, index }))
    .sort((a, b) => a.draft.pageIndex - b.draft.pageIndex || a.index - b.index)
    .map(({ draft }) => draft);
}

/** 이미 쓰인 초안 id인지 — 보관함의 초안·출처 id이거나, 어느 페이지에든 그 id의 식자 요소(`ocr:<id>`)가 있다. */
function draftIdTaken(store: StudioDialogueOcrDraftStore, pages: StudioDialogueOcrPagesLike): (id: string) => boolean {
  const ids = new Set<string>([...(store.drafts ?? []).map((draft) => draft.id), ...store.sources.keys()]);
  const elementIds = new Set(pages.flatMap((page) => page.elements.map((el) => el.id)));
  return (id) => ids.has(id) || elementIds.has(ocrElementIdForDraft(id));
}

/**
 * 새 초안 묶음의 id를 정한다: 하나도 쓰인 id와 겹치지 않으면 그대로, 겹치면 묶음 전체에 같은 꼬리(`-2`, `-3`, …)를
 * 붙인다 — 겹치지 않는 가장 작은 꼬리다. 묶음 안의 id끼리는 서로 다르게 남고(같은 꼬리), 출처 표도 같은 표로 바꾼다.
 */
export function uniqueStudioDialogueOcrDraftIds(
  ids: readonly string[],
  taken: (id: string) => boolean,
): ReadonlyMap<string, string> {
  const distinct = [...new Set(ids)];
  const free = (suffix: string) => distinct.every((id) => !taken(`${id}${suffix}`));
  let suffix = "";
  // 쓰인 id는 유한하므로 언젠가 비는 꼬리가 나온다(쓰인 id 하나는 꼬리 하나만 막는다).
  for (let round = 2; !free(suffix); round += 1) suffix = `-${round}`;
  return new Map(distinct.map((id) => [id, `${id}${suffix}`]));
}

function renameDrafts(drafts: readonly OcrImportDraft[], rename: ReadonlyMap<string, string>): OcrImportDraft[] {
  return drafts.map((draft) => {
    const id = rename.get(draft.id) ?? draft.id;
    return id === draft.id ? draft : { ...draft, id };
  });
}

function renameSources(
  sources: StudioDialogueOcrDraftSources,
  rename: ReadonlyMap<string, string>,
): Map<string, StudioDialogueOcrDraftSource> {
  return new Map([...sources].map(([id, entry]) => [rename.get(id) ?? id, entry]));
}

// ── 다시 읽을 때 예전 초안의 일 이어받기 ──────────────────────────────────

/** 이보다 덜 겹치면(겹친 넓이 / 작은 상자 넓이) 같은 자리의 글자로 보지 않는다. */
const CARRY_OVER_MIN_OVERLAP = 0.5;

/** 다시 읽은 글자와 예전 초안을 맞춰 보는 열쇠 — 공백·줄바꿈 차이는 같은 글로 본다. */
function matchKey(text: string): string {
  return normalizeOcrText(text).normalize("NFC").replace(/\s+/gu, "");
}

/** 자연 크기로 나눈(0~1) 글자 상자 — 크기를 바꿔 다시 올린 그림도 같은 자리로 비교한다. */
function unitBox(source: StudioDialogueOcrDraftSource): StudioComicOcrBox | null {
  const { width, height } = source.natural;
  if (!(width > 0) || !(height > 0)) return null;
  const box = source.block.textBox;
  return { x1: box.x1 / width, y1: box.y1 / height, x2: box.x2 / width, y2: box.y2 / height };
}

function boxArea(box: StudioComicOcrBox): number {
  return Math.max(0, box.x2 - box.x1) * Math.max(0, box.y2 - box.y1);
}

/** 두 출처의 글자 상자가 겹치는 정도(겹친 넓이 / 작은 상자 넓이, 0~1). 어느 쪽이든 자리를 모르면(붙여넣기) null. */
function overlapRatio(
  a: StudioDialogueOcrDraftSource | undefined,
  b: StudioDialogueOcrDraftSource | undefined,
): number | null {
  const boxA = a ? unitBox(a) : null;
  const boxB = b ? unitBox(b) : null;
  if (!boxA || !boxB) return null;
  const width = Math.min(boxA.x2, boxB.x2) - Math.max(boxA.x1, boxB.x1);
  const height = Math.min(boxA.y2, boxB.y2) - Math.max(boxA.y1, boxB.y1);
  const smaller = Math.min(boxArea(boxA), boxArea(boxB));
  return width > 0 && height > 0 && smaller > 0 ? (width * height) / smaller : 0;
}

/** 인식기가 처음 읽은 원문(정규화). 출처가 없으면(붙여넣기) null. */
function recognizedText(draft: OcrImportDraft, sources: StudioDialogueOcrDraftSources): string | null {
  const source = sources.get(draft.id);
  return source ? normalizeOcrText(source.block.text) : null;
}

/** 사람이 한 일(번역문·검수 판정·원문 고침)이 있는 초안인지. */
function hasReviewWork(draft: OcrImportDraft, sources: StudioDialogueOcrDraftSources): boolean {
  const recognized = recognizedText(draft, sources);
  return draft.translation !== null || draft.status !== null || (recognized !== null && recognized !== draft.sourceText);
}

/** 새 초안의 자리·신뢰도는 그대로 두고, 예전 초안의 원문(고친 것 포함)·번역문·번역 로케일·검수 판정을 옮긴다. */
function carryInto(draft: OcrImportDraft, previous: OcrImportDraft): OcrImportDraft {
  const { translationLocale: _incomingLocale, ...rest } = draft;
  return {
    ...rest,
    sourceText: previous.sourceText,
    translation: previous.translation,
    status: previous.status,
    ...(previous.translationLocale !== undefined ? { translationLocale: previous.translationLocale } : {}),
  };
}

export interface StudioDialogueOcrCarryOverInput {
  /** 바뀔 예전 초안(이미 캔버스에 넣은 초안은 뺀다). */
  readonly previous: readonly OcrImportDraft[];
  readonly previousSources: StudioDialogueOcrDraftSources;
  /** 새로 만든 초안(이미 새 id). */
  readonly incoming: readonly OcrImportDraft[];
  readonly incomingSources: StudioDialogueOcrDraftSources;
}

/**
 * 예전 초안의 일을 새 초안으로 옮긴다. 짝은 원문 열쇠가 같고(예전 초안의 지금 원문이나 처음 읽은 원문), 둘 다 기기
 * 출처가 있으면 글자 상자가 절반 이상 겹치는 초안끼리다(붙여넣기는 원문만 본다). 많이 겹치는 짝부터, 같으면 읽기
 * 순서대로 하나씩만 맺는다. 일이 없던 예전 초안은 셈하지 않는다.
 */
export function carryOverStudioDialogueOcrDrafts(input: StudioDialogueOcrCarryOverInput): {
  readonly drafts: readonly OcrImportDraft[];
  readonly carryOver: StudioDialogueOcrCarryOver;
} {
  const worked = input.previous.filter((draft) => hasReviewWork(draft, input.previousSources));
  if (worked.length === 0) return { drafts: input.incoming, carryOver: NO_CARRY_OVER };
  const pairs: { readonly from: number; readonly to: number; readonly score: number }[] = [];
  worked.forEach((previous, from) => {
    const recognized = recognizedText(previous, input.previousSources);
    const keys = new Set([matchKey(previous.sourceText), ...(recognized === null ? [] : [matchKey(recognized)])]);
    input.incoming.forEach((draft, to) => {
      if (!keys.has(matchKey(draft.sourceText))) return;
      const overlap = overlapRatio(input.previousSources.get(previous.id), input.incomingSources.get(draft.id));
      if (overlap === null || overlap >= CARRY_OVER_MIN_OVERLAP) pairs.push({ from, to, score: overlap ?? 1 });
    });
  });
  pairs.sort((a, b) => b.score - a.score || a.from - b.from || a.to - b.to);
  const matchedFrom = new Set<number>();
  const carriedTo = new Map<number, OcrImportDraft>();
  for (const pair of pairs) {
    const previous = worked[pair.from];
    if (!previous || matchedFrom.has(pair.from) || carriedTo.has(pair.to)) continue;
    matchedFrom.add(pair.from);
    carriedTo.set(pair.to, previous);
  }
  const drafts = input.incoming.map((draft, index) => {
    const previous = carriedTo.get(index);
    return previous ? carryInto(draft, previous) : draft;
  });
  return { drafts, carryOver: { carried: carriedTo.size, dropped: worked.length - carriedTo.size } };
}

// ── 보관함 갱신 ───────────────────────────────────────────────────────────

/**
 * 읽기 결과를 넣는다(pages = 지금 문서). 새 초안 id는 쓰인 id와 겹치지 않게 바꾸고(출처 표도 함께), 같은 그림을
 * 다시 읽었으면 그 그림의 예전 초안·출처만 바꾸되 맞는 새 초안에 예전 일을 옮긴다(다른 초안은 그대로).
 */
export function storeStudioDialogueOcrScan(
  store: StudioDialogueOcrDraftStore,
  scan: StudioDialogueOcrScanResult,
  pages: StudioDialogueOcrPagesLike,
): StudioDialogueOcrDraftStore {
  const replaced = new Set<string>();
  for (const [draftId, entry] of store.sources) {
    if (entry.sourceElementId === scan.sourceElementId) replaced.add(draftId);
  }
  const rename = uniqueStudioDialogueOcrDraftIds(scan.drafts.map((draft) => draft.id), draftIdTaken(store, pages));
  const incomingSources = renameSources(scan.sources, rename);
  const imported = studioDialogueOcrImportedDraftIds(pages, store.drafts);
  const carried = carryOverStudioDialogueOcrDrafts({
    previous: (store.drafts ?? []).filter((draft) => replaced.has(draft.id) && !imported.has(draft.id)),
    previousSources: store.sources,
    incoming: renameDrafts(scan.drafts, rename),
    incomingSources,
  });
  return {
    ...store,
    drafts: mergeDrafts(store.drafts ?? [], carried.drafts, replaced),
    sources: replaceStudioDialogueOcrSourceEntries(store.sources, scan.sourceElementId, incomingSources),
    skippedEmpty: scan.summary.skippedEmpty,
    skippedVertical: scan.summary.skippedVertical,
    blocked: [],
    carryOver: carried.carryOver,
  };
}

/**
 * 붙여넣은 OCR 결과로 초안을 만든다(코어 buildOcrImportDrafts, pageIndex는 문서 페이지 순번, id는 쓰인 id와 겹치지
 * 않게). 같은 페이지의 예전 붙여넣기 초안만 바꾸되 원문이 같은 새 초안에 예전 일을 옮기고, 기기에서 읽은 초안과
 * 다른 페이지의 초안은 그대로 둔다.
 */
export function storeStudioDialogueOcrPaste(
  store: StudioDialogueOcrDraftStore,
  pages: StudioDialogueOcrPagesLike,
  pageInput: OcrPageInput,
): StudioDialogueOcrDraftStore {
  const built = buildOcrImportDrafts([pageInput]);
  const pageIndex = pages.findIndex((page) => page.id === pageInput.pageId);
  const placed = pageIndex >= 0 ? withStudioDialogueOcrPageIndex(built.drafts, pageIndex) : built.drafts;
  const rename = uniqueStudioDialogueOcrDraftIds(placed.map((draft) => draft.id), draftIdTaken(store, pages));
  const current = store.drafts ?? [];
  const replaced = new Set(
    current.filter((draft) => draft.pageId === pageInput.pageId && !store.sources.has(draft.id)).map((draft) => draft.id),
  );
  const imported = studioDialogueOcrImportedDraftIds(pages, current);
  const carried = carryOverStudioDialogueOcrDrafts({
    previous: current.filter((draft) => replaced.has(draft.id) && !imported.has(draft.id)),
    previousSources: store.sources,
    incoming: renameDrafts(placed, rename),
    incomingSources: new Map(),
  });
  return {
    ...store,
    drafts: mergeDrafts(current, carried.drafts, replaced),
    skippedEmpty: built.skippedEmpty,
    skippedVertical: 0,
    blocked: [],
    carryOver: carried.carryOver,
  };
}

/** 초안 편집(번역문·원문·검수)을 적용한다. 바뀐 것이 없으면 같은 보관함을 돌려준다. */
export function storeStudioDialogueOcrDraftEdit(
  store: StudioDialogueOcrDraftStore,
  edit: (drafts: readonly OcrImportDraft[]) => readonly OcrImportDraft[],
): StudioDialogueOcrDraftStore {
  if (store.drafts === null) return store;
  const drafts = edit(store.drafts);
  return drafts === store.drafts ? store : { ...store, drafts };
}

/**
 * AI 번역 결과를 채운다(번역 로케일 = locale). 보낼 때와 원문·번역문이 같은 초안에만 채운다 — 번역하는 동안 원문을
 * 고쳤거나 번역문을 직접 쓴 초안은 그대로 둔다.
 */
export function storeStudioDialogueOcrTranslations(
  store: StudioDialogueOcrDraftStore,
  results: ReadonlyMap<string, StudioDialogueOcrTranslationResult>,
  locale: string,
): StudioDialogueOcrDraftStore {
  return storeStudioDialogueOcrDraftEdit(store, (drafts) => applyStudioDialogueOcrTranslations(drafts, results, locale));
}

/** 반영 결과를 넣는다: 막힌 초안을 남기고, 성공했으면 지운 src를 그 출처의 알려진 src에 더한다. */
export function storeStudioDialogueOcrImport(
  store: StudioDialogueOcrDraftStore,
  outcome: StudioDialogueOcrImportOutcome,
): StudioDialogueOcrDraftStore {
  const sources = outcome.ok ? addStudioDialogueOcrKnownSrcs(store.sources, outcome.replacedSources) : store.sources;
  return { ...store, sources, blocked: outcome.blocked };
}

/**
 * 그림 하나에서 읽은 초안과 출처를 모두 버린다(그 그림이 지워졌거나 바뀌어 반영을 막을 때). 그 초안의 막힘 사유도
 * 지운다. 남은 초안이 없으면 drafts는 null(아직 읽지 않은 화면). 버릴 것이 없으면 같은 보관함을 돌려준다.
 */
export function discardStudioDialogueOcrSource(
  store: StudioDialogueOcrDraftStore,
  sourceElementId: string,
): StudioDialogueOcrDraftStore {
  const ids = new Set<string>();
  for (const [draftId, entry] of store.sources) {
    if (entry.sourceElementId === sourceElementId) ids.add(draftId);
  }
  if (ids.size === 0) return store;
  const drafts = (store.drafts ?? []).filter((draft) => !ids.has(draft.id));
  return {
    ...store,
    drafts: drafts.length > 0 ? drafts : null,
    sources: new Map([...store.sources].filter(([draftId]) => !ids.has(draftId))),
    blocked: store.blocked.filter((entry) => !ids.has(entry.draftId)),
  };
}

/** 이미 캔버스에 들어간 초안 id(그 페이지에 `ocr:<초안 id>` 요소가 있음) — "캔버스에 넣음" 표시용. */
export function studioDialogueOcrImportedDraftIds(
  pages: StudioDialogueOcrPagesLike,
  drafts: readonly OcrImportDraft[] | null,
): ReadonlySet<string> {
  const imported = new Set<string>();
  if (!drafts || drafts.length === 0) return imported;
  const elementIdsByPage = new Map(pages.map((page) => [page.id, new Set(page.elements.map((el) => el.id))]));
  for (const draft of drafts) {
    if (elementIdsByPage.get(draft.pageId)?.has(ocrElementIdForDraft(draft.id))) imported.add(draft.id);
  }
  return imported;
}

// ── 화면 상태 ─────────────────────────────────────────────────────────────

/** 읽을 그림 후보 하나(지금 페이지의 그림 요소). */
export interface StudioDialogueOcrCandidate {
  readonly elementId: string;
  readonly pageId: string;
  /** 이 페이지 그림 가운데 몇 번째인지(1부터, 아래 레이어부터). 이름이 없을 때 "그림 {n}"처럼 쓴다. */
  readonly ordinal: number;
  /** 레이어 이름. 없거나 비었으면 null. */
  readonly name: string | null;
  /** 읽을 수 없는 이유(문구 키 studio.dialogueOcr.error.<code>, teamAsset·linked3d 포함). null이면 읽을 수 있다. */
  readonly reason: StudioComicOcrErrorCode | null;
}

/**
 * 페이지의 그림 요소를 읽을 그림 후보로 나열한다(아래 레이어부터). 각 후보에는 purpose "read" 대상 검사의 거절
 * 사유가 붙는다(팀 에셋·연결된 3D 원본 포함, 자연 크기는 읽기 전이라 모르므로 크기 상한은 읽을 때 따로 검사한다).
 * 이전 반영이 남긴 원본 백업 레이어(`${id}-ocr-original`)는 뺀다.
 */
export function listStudioDialogueOcrCandidates(page: PageState, masterEditMode: boolean): StudioDialogueOcrCandidate[] {
  const groups = page.groups ?? [];
  return studioDialogueOcrPageImages(page).map((el, index) => ({
    elementId: el.id,
    pageId: page.id,
    ordinal: index + 1,
    name: el.name?.trim() ? el.name.trim() : null,
    reason: inspectStudioDialogueOcrSource(el, { purpose: "read", keepBackup: false, masterEditMode, groups }),
  }));
}

/** 문서 전체 페이지의 읽을 그림 후보(페이지 순 → 아래 레이어부터). */
export interface StudioDialogueOcrPageCandidate extends StudioDialogueOcrCandidate {
  readonly pageIndex: number;
}

/** 단일 페이지 후보 수집 함수를 모든 페이지에 펼쳐 pageIndex를 함께 돌려준다. */
export function listAllPagesStudioDialogueOcrCandidates(
  pages: readonly PageState[],
  masterEditMode: boolean,
): StudioDialogueOcrPageCandidate[] {
  return pages.flatMap((page, pageIndex) =>
    listStudioDialogueOcrCandidates(page, masterEditMode).map((candidate) => ({
      ...candidate,
      pageIndex,
    })),
  );
}

/** 읽기 진행 상태(진행 문구 studio.dialogueOcr.progress.<phase>, 값 {done}/{total}). */
export interface StudioDialogueOcrScanState {
  /** idle이면 읽지 않는 중. loading(모델 준비) → detect(말풍선 찾기, 조각 단위) → read(글자 읽기, 줄 조각 단위). */
  readonly phase: "idle" | StudioComicOcrProgress["phase"];
  /** detect·read에서 끝낸 수. 그 밖에는 0. */
  readonly done: number;
  /** detect: 조각 수, read: 줄 조각 수(긴 줄을 나눈 조각도 센다). 그 밖에는 0. */
  readonly total: number;
  /** 읽는 중이거나 마지막으로 읽은 그림 id. */
  readonly sourceElementId: string | null;
  /**
   * 마지막 읽기의 오류(error.<code>, 값은 detail — tooLong은 {slices, limit} 또는 {lines, limit}, noText는 {bubbles,
   * skippedVertical, skippedEmpty}, tooLargeRead는 {pixels, limit}, modelLoad는 HTTP 오류면 {status}). 취소는 오류가 아니다.
   */
  readonly error: StudioDialogueOcrIssue | null;
  /** 마지막으로 성공한 읽기의 요약(result.summary: {bubbles}·{blocks}·{seconds} = totalMs / 1000). */
  readonly summary: StudioDialogueOcrScanSummary | null;
}

export const IDLE_STUDIO_DIALOGUE_OCR_SCAN: StudioDialogueOcrScanState = Object.freeze({
  phase: "idle",
  done: 0,
  total: 0,
  sourceElementId: null,
  error: null,
  summary: null,
});

/** 런타임 진행 알림을 읽기 상태에 반영한다(loading은 0/0). */
export function studioDialogueOcrScanProgress(
  state: StudioDialogueOcrScanState,
  progress: StudioComicOcrProgress,
): StudioDialogueOcrScanState {
  if (progress.phase === "loading") return { ...state, phase: "loading", done: 0, total: 0 };
  return { ...state, phase: progress.phase, done: progress.done, total: progress.total };
}

/** 지난 반영 결과: done(import.done {count} = imported) 또는 반영을 막은 이유. */
export type StudioDialogueOcrImportNotice =
  | { readonly reason: "done"; readonly imported: number; readonly deviceImported: number }
  | StudioDialogueOcrImportIssue;

/** 번역 컨트롤 상태 — 진행·오류는 기존 번역 실행부 상태(캔버스 번역과 같은 상태)를 그대로 쓴다. */
export interface StudioDialogueOcrTranslateState {
  /** 번역할(미번역) 초안 수. 다른 언어로 번역된 초안은 다시 보내지 않는다(반영에서 other-locale로 막힌다). */
  readonly pending: number;
  /** 패널의 대상 로케일과 표시 이름(translate.run {locale}). */
  readonly targetLocale: string;
  readonly localeLabel: string;
  readonly busy: boolean;
  readonly progress: { readonly done: number; readonly total: number } | null;
  /** 실행부가 만든 사용자 문구(로그인 필요 등). 뒤 청크가 실패해도 앞 청크의 번역은 이미 초안에 들어가 있다. */
  readonly error: string | null;
  /** 번역할 초안이 있고, 번역 중이 아니며, 협업 잠금이 아니다. */
  readonly canRun: boolean;
}

/** 로케일별 초안 수(표시 이름 포함). */
export interface StudioDialogueOcrLocaleCount {
  readonly locale: string;
  readonly localeLabel: string;
  readonly count: number;
}

/** 반영 컨트롤 상태. */
export interface StudioDialogueOcrImporterState {
  readonly busy: boolean;
  /** 이번에 들어갈 승인 초안 수(기기 + 붙여넣기, 대상 로케일로 번역된 것만). */
  readonly approvedCount: number;
  /** 그중 원래 글자를 지울 기기 초안 수. 0보다 크면 버튼 문구는 import.erase {count}, 아니면 action.import {count}. */
  readonly eraseCount: number;
  /** 번역문을 넣을 로케일 — 패널의 대상 로케일. 다른 로케일로 번역된 초안은 넣지 않는다(otherLocales). */
  readonly locale: string;
  readonly localeLabel: string;
  /** 이번에 원래 글자를 지울 그림(권리 확인이 덮어야 하는 그림 — 지금 페이지 밖의 그림일 수 있다). */
  readonly eraseImages: readonly StudioDialogueOcrImageRef[];
  /** 승인됐지만 대상 로케일과 다른 언어로 번역돼 이번에 넣지 않는 초안 수(로케일별, 막힘 사유 other-locale). */
  readonly otherLocales: readonly StudioDialogueOcrLocaleCount[];
  /** 지금 반영할 수 없는 이유. null이면 반영이 실행된다. */
  readonly blocker: StudioDialogueOcrImportIssue | null;
  readonly notice: StudioDialogueOcrImportNotice | null;
}

/** 사용자가 목록에서 고른 그림 — 그때의 캔버스 선택을 함께 기억해, 캔버스 선택이 바뀌면 그쪽을 따른다. */
export interface StudioDialogueOcrSourcePick {
  readonly elementId: string;
  readonly canvasSelectionId: string | null;
}

/**
 * 지금 읽을 그림 id. 고른 그림이 후보에 있고 그 뒤 캔버스 선택이 그대로면 고른 그림, 아니면 캔버스에서 선택한 그림,
 * 아니면 읽을 수 있는 첫 후보, 아니면 첫 후보(거절 사유를 보여 주려고), 후보가 없으면 null.
 */
export function resolveStudioDialogueOcrSourceId(
  candidates: readonly StudioDialogueOcrCandidate[],
  canvasSelectionId: string | null,
  pick: StudioDialogueOcrSourcePick | null,
): string | null {
  const has = (id: string | null): id is string => id !== null && candidates.some((c) => c.elementId === id);
  if (pick && pick.canvasSelectionId === canvasSelectionId && has(pick.elementId)) return pick.elementId;
  if (has(canvasSelectionId)) return canvasSelectionId;
  return (candidates.find((c) => c.reason === null) ?? candidates[0])?.elementId ?? null;
}

/** 지울 그림 하나 — 권리 확인은 이 짝(요소 id + 그때의 src)마다 기억한다. 그림이 없으면 src는 "". */
export interface StudioDialogueOcrEraseSource {
  readonly sourceElementId: string;
  readonly src: string;
}

/** 반영 버튼이 보여 줄 수와 지금 계획의 거절 이유(반영 전에 미리 계산한다). */
export interface StudioDialogueOcrImportPreview {
  /** 이번에 들어갈 승인 초안 수(기기 + 붙여넣기). */
  readonly approvedCount: number;
  /** 그중 원래 글자를 지울 기기 초안 수. */
  readonly eraseCount: number;
  /** 그 기기 초안을 읽은 그림(읽은 순서). 계획이 거절돼도 채운다(권리 확인 표시가 흔들리지 않게). */
  readonly eraseSources: readonly StudioDialogueOcrEraseSource[];
  readonly eraseImages: readonly StudioDialogueOcrImageRef[];
  /** 대상 로케일과 다른 언어로 번역돼 이번에 넣지 않는 승인 초안 수(로케일별). */
  readonly otherLocales: readonly StudioDialogueOcrLocaleCount[];
  /** 지금 계획이 거절되는 이유(nothing·stale·locale·reviewLocked·error). null이면 계획은 통과한다. */
  readonly issue: StudioDialogueOcrImportIssue | null;
}

function eraseSourcesOf(
  input: StudioDialogueOcrPlanInput,
  device: readonly OcrImportAcceptedDraft[],
): StudioDialogueOcrEraseSource[] {
  const bySource = new Map<string, StudioDialogueOcrEraseSource>();
  for (const { draft } of device) {
    const entry = input.sources.get(draft.id);
    if (!entry || bySource.has(entry.sourceElementId)) continue;
    const element = input.pages.flatMap((page) => page.elements).find((el) => el.id === entry.sourceElementId);
    bySource.set(entry.sourceElementId, {
      sourceElementId: entry.sourceElementId,
      src: element?.type === "image" ? element.src : "",
    });
  }
  return [...bySource.values()];
}

function otherLocaleCounts(
  drafts: readonly OcrImportDraft[],
  blocked: readonly OcrImportBlocked[],
): StudioDialogueOcrLocaleCount[] {
  const held = new Set(blocked.filter((entry) => entry.reason === "other-locale").map((entry) => entry.draftId));
  const counts = new Map<string, number>();
  for (const draft of drafts) {
    if (!held.has(draft.id) || draft.translationLocale === undefined) continue;
    counts.set(draft.translationLocale, (counts.get(draft.translationLocale) ?? 0) + 1);
  }
  return [...counts].map(([locale, count]) => ({ locale, localeLabel: localeLabel(locale), count }));
}

/** 지금 문서·초안으로 반영을 미리 계획해 본다(순수, 지우기는 하지 않는다). */
export function previewStudioDialogueOcrImport(input: StudioDialogueOcrPlanInput): StudioDialogueOcrImportPreview {
  const { accepted, blocked } = planStudioDialogueOcrAccepted(input);
  const device = accepted.filter((entry) => input.sources.has(entry.draft.id));
  const eraseSources = eraseSourcesOf(input, device);
  const base = {
    approvedCount: accepted.length,
    eraseCount: device.length,
    eraseSources,
    eraseImages: eraseSources.map((entry) => studioDialogueOcrImageOf(input, entry.sourceElementId)),
    otherLocales: otherLocaleCounts(input.drafts, blocked),
  };
  if (accepted.length === 0) return { ...base, issue: { reason: "nothing" } };
  const plan = planStudioDialogueOcrErase(input);
  return { ...base, issue: plan.ok ? null : studioDialogueOcrRefusalIssue(plan.refusal, input) };
}

/**
 * 권리 확인이 지금 지울 그림을 모두 덮는지 — 확인할 때 기억한 그림(요소 id + src) 밖의 그림이 끼거나 src가 바뀌면
 * (지우고 다시 읽은 그림 등) 다시 확인해야 한다. 지울 그림이 없으면 false(확인할 것이 없다).
 */
export function studioDialogueOcrRightsCovered(
  confirmed: readonly StudioDialogueOcrEraseSource[] | null,
  current: readonly StudioDialogueOcrEraseSource[],
): boolean {
  if (confirmed === null || current.length === 0) return false;
  return current.every((entry) =>
    confirmed.some((item) => item.sourceElementId === entry.sourceElementId && item.src === entry.src),
  );
}

/** 반영 버튼을 끌 이유. 순서: 진행 중 → 넣을 것 없음 → 협업 잠금 → 계획 거절 → 권리 확인. null이면 누를 수 있다. */
export function resolveStudioDialogueOcrImportBlocker(input: {
  readonly preview: StudioDialogueOcrImportPreview;
  readonly busy: boolean;
  readonly locked: boolean;
  readonly rightsConfirmed: boolean;
}): StudioDialogueOcrImportIssue | null {
  if (input.busy) return { reason: "busy" };
  const { issue, eraseCount } = input.preview;
  if (issue?.reason === "nothing") return issue;
  if (input.locked) return { reason: "locked" };
  if (issue) return issue;
  return eraseCount > 0 && !input.rightsConfirmed ? { reason: "rights" } : null;
}

/**
 * 기기 안 읽기·번역·반영 컨트롤의 화면 계약(패널 ocrDevice prop → OCR 섹션의 device prop). 문구는 화면이 키로
 * 고른다(studio.dialogueOcr.*, 이유별 키는 StudioDialogueOcrImportIssue 주석). on* 함수는 막혀 있으면(canScan·
 * translate.canRun이 false이거나 importer.blocker가 있으면) 아무것도 하지 않는다.
 */
export interface StudioDialogueOcrDeviceState {
  /** 지금 페이지의 그림 후보(아래 레이어부터, 원본 백업 레이어 제외)와 각 거절 사유. 비었으면 scan.none. */
  readonly candidates: readonly StudioDialogueOcrCandidate[];
  /** 읽을 그림 id(고른 그림 → 캔버스에서 선택한 그림 → 읽을 수 있는 첫 그림 → 첫 그림). 후보가 없으면 null. */
  readonly sourceElementId: string | null;
  /** 그 그림을 읽을 수 없는 이유(error.<code>). null이면 읽을 수 있다. */
  readonly sourceReason: StudioComicOcrErrorCode | null;
  /** 목록에서 그림을 고른다(캔버스 선택이 바뀌면 다시 캔버스 선택을 따른다). */
  onSourceChange(elementId: string): void;
  readonly scan: StudioDialogueOcrScanState;
  /** 읽을 그림이 있고 읽을 수 있으며, 읽기·반영 중이 아니고, OCR 화면이 열려 있고 협업 잠금이 아니다. */
  readonly canScan: boolean;
  /**
   * 글자 읽기(scan.run). 같은 그림을 다시 읽으면 그 그림의 초안만 바뀌고, 원문이 같고 자리가 겹치는 초안은 예전
   * 번역문·검수·원문 고침을 이어받는다(carryOver). OCR 화면을 떠나면(다른 화면·패널 닫기·협업 잠금) 읽기는 끊긴다.
   */
  onScan(): void;
  /** 읽기 취소(scan.cancel). 조각·줄 사이와 모델 내려받기 대기 중에 듣는다. */
  onCancelScan(): void;
  readonly translate: StudioDialogueOcrTranslateState;
  /**
   * 미번역 초안만 무료 텍스트 AI로 번역한다(읽은 글자만 보내고 그림은 보내지 않는다). 결과는 패널의 대상 로케일로
   * 기억되고, 번역하는 동안 원문이나 번역문을 고친 초안에는 들어가지 않는다.
   */
  onTranslate(): void;
  /**
   * 권리 확인(rights.label) — 이번에 지울 그림(importer.eraseImages)을 모두 확인했는지. 확인한 뒤 지울 그림이 늘거나
   * 그 src가 바뀌면 꺼지고, 반영에 성공해도 꺼진다. 세션에만 두고 문서에 저장하지 않는다.
   */
  readonly rightsConfirmed: boolean;
  /** true면 지금 지울 그림(importer.eraseImages) 모두를 확인한 것으로 기억한다. false면 지운다. */
  onRightsConfirmedChange(next: boolean): void;
  /** 원본 그림을 바로 아래 숨김·잠금 레이어로 남길지(backup.label, 기본 켬). */
  readonly keepBackup: boolean;
  onKeepBackupChange(next: boolean): void;
  readonly importer: StudioDialogueOcrImporterState;
  /** 승인된 초안을 한 번의 커밋으로 넣는다(지울 그림이 있으면 지우고 넣는다). 패널 onOcrImportApproved와 같다. */
  onImport(): void;
  /** OCR 원문 고치기(source.save) — 그 초안의 번역·검수가 초기화된다. */
  onSourceTextChange(draftId: string, text: string): void;
  /** 이미 캔버스에 들어간 초안 id(status.imported "캔버스에 넣음"). */
  readonly importedDraftIds: ReadonlySet<string>;
  /** 마지막 초안 묶음(읽기·붙여넣기)이 예전 초안에서 이어받은 일과 맞는 초안이 없어 사라진 일의 수. */
  readonly carryOver: StudioDialogueOcrCarryOver;
  /**
   * 그 그림에서 읽은 초안과 출처를 모두 버린다 — 그림이 지워졌거나 바뀌어(stale) 다른 그림의 반영까지 막을 때 쓴다.
   * 반영 중에는 아무것도 하지 않는다.
   */
  onDiscardSource(sourceElementId: string): void;
}
