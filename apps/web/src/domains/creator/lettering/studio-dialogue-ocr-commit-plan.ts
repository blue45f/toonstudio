/**
 * 대사 OCR 가져오기의 "원래 글자 지우기 + 번역 식자" 한 번 커밋 계획(순수·결정적, DOM·네트워크 없음).
 *
 * 흐름(설계 §5.7):
 *  1. planStudioDialogueOcrErase — 이번에 실제로 들어갈 초안(승인되고 막히지 않았고 대상 로케일로 번역된 것,
 *     planOcrImportElements)을 **먼저** 정하고, 그 초안의 글자만 지우도록 그림별 지우기 작업을 돌려준다. 그림이
 *     지금도 읽은 그 그림인지(지금 src가 알려진 src인지)와 지금 지울 수 있는 그림인지
 *     (inspectStudioDialogueOcrSource, purpose "erase" — 팀 에셋·연결된 3D 원본 포함)를 여기서 확인한다.
 *     커밋이 검수 잠금 페이지를 바꾸게 되면(반영할 페이지가 잠겼거나, 로케일 전환이 잠긴 다른 페이지의 대사를
 *     바꾸면) 호스트 commitPages가 거절하므로 지우기 전에 reviewLocked로 거절한다.
 *  2. (호출부) 작업마다 기기 안에서 글자를 지운다 — 비동기라 이 모듈 밖에 있다.
 *  3. planStudioDialogueOcrCommit — 최신 pages·초안으로 같은 판정을 다시 하고, 지운 결과가 지금 계획과 같은지
 *     (같은 src에서 같은 초안의 글자를 지웠는지) 확인한 뒤 다음 pages를 만든다:
 *     · 지운 그림은 id를 그대로 두고 src만 바꾼다(sourceRights·aiProvenance 등 다른 필드는 그대로).
 *     · keepBackup이면 그 바로 아래(z-order 뒤쪽)에 숨김·잠금 원본 사본을 넣는다(같은 groupId라 그룹 구간이
 *       끊기지 않는다, Living Ink 영수증만 뺀다). 같은 백업 id가 이미 있으면(앞선 반영의 원본) 하나 더 만들지 않는다.
 *     · 새 식자 요소는 페이지 끝에 붙는다(buildOcrImportElements + createOcrImportBubbleElement).
 *     · 기기 초안은 dialogueI18n에 원문(한국어) 스냅숏과 대상 로케일 번역을 넣고(applyDialogueTranslations)
 *       대상 로케일 검수 상태를 승인으로 남긴다(setDialogueReviewStatus). 붙여넣기 초안은 예전 그대로
 *       번역문 말풍선만 넣는다.
 *  4. (호출부) 기기 초안이 있으면 switchToDialogueLocale(targetLocale, pages), 붙여넣기만 있으면
 *     commitPages(pages)로 한 번에 커밋한다(되돌리기 한 번). 커밋이 성공하면 replacedSources의 src를 그 출처의
 *     knownSrcs에 더한다(addStudioDialogueOcrKnownSrcs) — 되돌린 뒤 다시 반영해도 원래 src가 집합에 남아 있으므로
 *     그대로 된다.
 *
 * 출처 표(StudioDialogueOcrDraftSources)는 훅이 들고 있다: 읽을 때 createStudioDialogueOcrDraftSources로 만들고,
 * 같은 그림을 다시 읽으면 replaceStudioDialogueOcrSourceEntries로 그 그림의 항목만 바꾼다.
 *
 * 모든 거절은 원자적이다: 거절이면 pages를 돌려주지 않는다(부분 반영 없음).
 */
import {
  mapStudioComicOcrDraftBlocks,
  type StudioComicOcrNaturalSize,
} from "../onnx-comic-ocr/studio-comic-ocr-geometry";
import type {
  StudioComicOcrBlock,
  StudioComicOcrBox,
  StudioComicOcrErrorCode,
  StudioComicOcrResult,
} from "../onnx-comic-ocr/studio-comic-ocr-types";
import type { El } from "../studio-element-model";
import { isPageReviewLocked } from "../studio-page-review";
import type { PageState } from "../project/page-state";
import { createOcrImportBubbleElement, type OcrImportBubbleSource } from "./studio-dialogue-ocr-element";
import {
  buildOcrImportElements,
  planOcrImportElements,
  type OcrImportAcceptedDraft,
  type OcrImportBlocked,
  type OcrImportDraft,
  type OcrImportPlanOptions,
} from "./studio-dialogue-ocr-import";
import { inspectStudioDialogueOcrSource, studioDialogueOcrBackupId } from "./studio-dialogue-ocr-source";
import { setDialogueReviewStatus } from "./studio-dialogue-review";
import { isTranslationTargetLocale } from "./studio-dialogue-source-locale";
import {
  applyDialogueTranslations,
  switchDialogueLocale,
  type DialogueTranslationResultItem,
} from "./studio-dialogue-translate";

export { studioDialogueOcrBackupId } from "./studio-dialogue-ocr-source";

type ImageLayer = Extract<El, { type: "image" }>;

// ── 입력 ──────────────────────────────────────────────────────────────────

/** 기기 안에서 읽은 초안 하나의 출처. 훅이 읽기 결과로 초안 id마다 만든다. */
export interface StudioDialogueOcrDraftSource {
  /** 이 초안을 읽은 그림 요소 id(지울 대상). */
  readonly sourceElementId: string;
  /** 그 그림이 있는 페이지 id(초안의 pageId와 같아야 한다). */
  readonly pageId: string;
  /** 처음 읽은 src와 이 출처에서 반영해 만든 src들. 지금 src가 여기 없으면 읽은 뒤 그림이 바뀐 것이다. */
  readonly knownSrcs: ReadonlySet<string>;
  /** 읽은 자연 크기(StudioComicOcrResult.width·height). */
  readonly natural: StudioComicOcrNaturalSize;
  /** 이 초안의 자연 좌표 블록(mapStudioComicOcrDraftBlocks로 찾은 것). */
  readonly block: StudioComicOcrBlock;
}

/** 초안 id → 출처. 여기 없는 초안은 붙여넣기 초안이다(지우지 않고 보이는 말풍선으로 넣는다). */
export type StudioDialogueOcrDraftSources = ReadonlyMap<string, StudioDialogueOcrDraftSource>;

/** 그림 하나를 지운 결과 — planStudioDialogueOcrErase의 작업 하나로 만든다. */
export interface StudioDialogueOcrErasedSource {
  /** 지우기에 쓴 src(작업의 src). 반영할 때 그림의 지금 src와 같아야 한다. */
  readonly fromSrc: string;
  /** 글자를 지운 새 src. */
  readonly src: string;
  /** 글자를 지운 초안 id들(작업의 draftIds). 반영 계획의 초안과 같아야 한다(순서는 상관없다). */
  readonly draftIds: readonly string[];
}

/** 그림 요소 id(sourceElementId) → 지운 결과. */
export type StudioDialogueOcrErasedSources = ReadonlyMap<string, StudioDialogueOcrErasedSource>;

/** 새로 만드는 레이어 이름(사용자 언어 문구). */
export interface StudioDialogueOcrLayerNames {
  /** 원본 백업 레이어 이름(예: "OCR 전 원본"). */
  readonly backup: string;
  /** 식자 요소 이름. ordinal은 drafts 안에서 1부터 세는 순번이다(예: n => "OCR 대사 " + n). */
  line(ordinal: number): string;
}

export interface StudioDialogueOcrPlanInput {
  readonly pages: readonly PageState[];
  readonly drafts: readonly OcrImportDraft[];
  readonly sources: StudioDialogueOcrDraftSources;
  /** 번역 대상 로케일(dialogueI18n 키). 기기 초안이 들어가면 번역 로케일이어야 한다. */
  readonly targetLocale: string;
  /** 지우는 그림의 원본을 바로 아래에 숨김·잠금 레이어로 남길지. */
  readonly keepBackup: boolean;
  /** 마스터 페이지를 편집하는 중인지(그러면 지우지 않는다). */
  readonly masterEditMode: boolean;
}

export interface StudioDialogueOcrCommitInput extends StudioDialogueOcrPlanInput {
  readonly erased: StudioDialogueOcrErasedSources;
  readonly names: StudioDialogueOcrLayerNames;
}

// ── 결과 ──────────────────────────────────────────────────────────────────

/**
 * 반영 거절 사유. 거절이면 문서를 하나도 바꾸지 않는다.
 * - stale: 읽은 뒤 그림이 바뀌었거나 사라졌다(지금 src가 알려진 src가 아님 등) — 다시 읽어야 한다(import.stale).
 * - replan: 지운 결과가 지금 계획과 다르다(지우는 동안 그림이나 초안이 바뀜, 결과 없음) — 지우기 계획부터 다시 한다.
 * - source: 지금은 이 그림을 지울 수 없다(문구 키 studio.dialogueOcr.error.<code>).
 * - locale: 대상 로케일이 번역 로케일이 아니다(비었거나 원문 예약어).
 * - reviewLocked: 커밋이 검수 잠금 페이지를 바꾼다 — cause "import"는 반영할 페이지 자체가 잠겼고, "locale"은 로케일
 *   전환이 잠긴 다른 페이지의 대사를 바꾼다. 호스트가 커밋을 거절하므로 지우기 전에 거절한다.
 */
export type StudioDialogueOcrCommitRefusal =
  | { readonly reason: "stale"; readonly sourceElementId: string }
  | { readonly reason: "replan"; readonly sourceElementId: string }
  | { readonly reason: "source"; readonly sourceElementId: string; readonly code: StudioComicOcrErrorCode }
  | { readonly reason: "locale"; readonly locale: string }
  | { readonly reason: "reviewLocked"; readonly pageId: string; readonly cause: "import" | "locale" };

export interface StudioDialogueOcrPlanRefused {
  readonly ok: false;
  readonly refusal: StudioDialogueOcrCommitRefusal;
  readonly blocked: readonly OcrImportBlocked[];
}

/** 그림 하나의 지우기 작업. */
export interface StudioDialogueOcrEraseJob {
  readonly sourceElementId: string;
  readonly pageId: string;
  /** 지금 그림 src — 지우기 입력이고, 결과의 fromSrc로 그대로 돌려준다. */
  readonly src: string;
  readonly natural: StudioComicOcrNaturalSize;
  /** 이 그림에서 글자를 지울 초안 id(drafts 순서). */
  readonly draftIds: readonly string[];
  /** draftIds와 같은 순서의 자연 좌표 블록. */
  readonly blocks: readonly StudioComicOcrBlock[];
}

export type StudioDialogueOcrErasePlan =
  | {
      readonly ok: true;
      readonly jobs: readonly StudioDialogueOcrEraseJob[];
      /** 이번에 들어갈 초안 수(기기 + 붙여넣기). */
      readonly imported: number;
      /** 그중 기기 안에서 읽은 초안 수. */
      readonly deviceImported: number;
      readonly blocked: readonly OcrImportBlocked[];
    }
  | StudioDialogueOcrPlanRefused;

/** 반영으로 src가 바뀐 그림 — 커밋이 성공하면 호출부가 src를 그 출처의 knownSrcs에 더한다. */
export interface StudioDialogueOcrReplacedSource {
  readonly sourceElementId: string;
  readonly pageId: string;
  readonly src: string;
}

export type StudioDialogueOcrCommitPlan =
  | {
      readonly ok: true;
      /** 커밋할 다음 pages. 들어갈 초안이 없으면 입력 pages 그대로(참조 동일). */
      readonly pages: readonly PageState[];
      readonly imported: number;
      readonly deviceImported: number;
      readonly blocked: readonly OcrImportBlocked[];
      readonly replacedSources: readonly StudioDialogueOcrReplacedSource[];
    }
  | StudioDialogueOcrPlanRefused;

/**
 * 그림 하나를 읽은 결과로 초안 id → 출처 표를 만든다. 초안 id와 블록 짝은 buildStudioComicOcrPageInput과
 * 같은 규칙(mapStudioComicOcrDraftBlocks)이다. 같은 그림을 다시 읽으면 그 그림의 항목만 이 결과로 바꾼다.
 */
export function createStudioDialogueOcrDraftSources(input: {
  readonly sourceElementId: string;
  readonly pageId: string;
  readonly knownSrcs: ReadonlySet<string>;
  readonly result: Pick<StudioComicOcrResult, "width" | "height" | "blocks">;
}): Map<string, StudioDialogueOcrDraftSource> {
  const natural = { width: input.result.width, height: input.result.height };
  const sources = new Map<string, StudioDialogueOcrDraftSource>();
  for (const [draftId, block] of mapStudioComicOcrDraftBlocks(input.sourceElementId, input.result.blocks)) {
    sources.set(draftId, {
      sourceElementId: input.sourceElementId,
      pageId: input.pageId,
      knownSrcs: input.knownSrcs,
      natural,
      block,
    });
  }
  return sources;
}

/** 같은 그림을 다시 읽었을 때: 그 그림의 예전 항목을 모두 빼고 새 항목으로 바꾼다(다른 그림의 항목은 그대로). */
export function replaceStudioDialogueOcrSourceEntries(
  current: StudioDialogueOcrDraftSources,
  sourceElementId: string,
  next: StudioDialogueOcrDraftSources
): Map<string, StudioDialogueOcrDraftSource> {
  const merged = new Map<string, StudioDialogueOcrDraftSource>();
  for (const [draftId, entry] of current) {
    if (entry.sourceElementId !== sourceElementId) merged.set(draftId, entry);
  }
  for (const [draftId, entry] of next) merged.set(draftId, entry);
  return merged;
}

/**
 * 커밋이 성공한 뒤: 반영한 그림 항목들의 알려진 src에 새 src를 더한다. 처음 읽은 src도 남으므로 되돌린 뒤 다시
 * 반영해도 된다. 더할 것이 없으면 입력 표를 그대로 돌려준다.
 */
export function addStudioDialogueOcrKnownSrcs(
  current: StudioDialogueOcrDraftSources,
  replaced: readonly StudioDialogueOcrReplacedSource[]
): StudioDialogueOcrDraftSources {
  const srcsBySource = new Map<string, string[]>();
  for (const entry of replaced) {
    srcsBySource.set(entry.sourceElementId, [...(srcsBySource.get(entry.sourceElementId) ?? []), entry.src]);
  }
  let changed = false;
  const next = new Map<string, StudioDialogueOcrDraftSource>();
  for (const [draftId, entry] of current) {
    const srcs = srcsBySource.get(entry.sourceElementId);
    if (!srcs || srcs.every((src) => entry.knownSrcs.has(src))) {
      next.set(draftId, entry);
      continue;
    }
    changed = true;
    next.set(draftId, { ...entry, knownSrcs: new Set([...entry.knownSrcs, ...srcs]) });
  }
  return changed ? next : current;
}

// ── 판정(지우기 계획과 커밋 계획이 함께 쓴다) ─────────────────────────────

interface AcceptedDeviceDraft extends OcrImportAcceptedDraft {
  readonly block: StudioComicOcrBlock;
}

interface SourceGroup {
  readonly sourceElementId: string;
  readonly pageId: string;
  readonly natural: StudioComicOcrNaturalSize;
  readonly knownSrcs: ReadonlySet<string>[];
  readonly drafts: AcceptedDeviceDraft[];
}

interface CheckedSource {
  readonly sourceElementId: string;
  readonly pageId: string;
  readonly natural: StudioComicOcrNaturalSize;
  /** 반영 시점의 그림 요소. */
  readonly element: ImageLayer;
  readonly drafts: readonly AcceptedDeviceDraft[];
}

type Selection =
  | {
      readonly ok: true;
      readonly accepted: readonly OcrImportAcceptedDraft[];
      readonly sources: readonly CheckedSource[];
      readonly blocked: readonly OcrImportBlocked[];
    }
  | StudioDialogueOcrPlanRefused;

function isFiniteBox(box: StudioComicOcrBox | undefined): boolean {
  return box === undefined || [box.x1, box.y1, box.x2, box.y2].every(Number.isFinite);
}

function sameNatural(a: StudioComicOcrNaturalSize, b: StudioComicOcrNaturalSize): boolean {
  return a.width === b.width && a.height === b.height;
}

/** 들어갈 기기 초안을 그림별로 묶는다. 출처 표가 서로 어긋나면(페이지·자연 크기·좌표) stale 그림 id. */
function groupDeviceDrafts(
  sources: StudioDialogueOcrDraftSources,
  accepted: readonly OcrImportAcceptedDraft[]
): { readonly groups: readonly SourceGroup[] } | { readonly staleSourceId: string } {
  const groups = new Map<string, SourceGroup>();
  for (const entry of accepted) {
    const source = sources.get(entry.draft.id);
    if (!source) continue;
    const group = groups.get(source.sourceElementId);
    const consistent =
      source.pageId === entry.draft.pageId &&
      isFiniteBox(source.block.textBox) &&
      isFiniteBox(source.block.container) &&
      (!group || (group.pageId === source.pageId && sameNatural(group.natural, source.natural)));
    if (!consistent) return { staleSourceId: source.sourceElementId };
    const target: SourceGroup = group ?? {
      sourceElementId: source.sourceElementId,
      pageId: source.pageId,
      natural: source.natural,
      knownSrcs: [],
      drafts: [],
    };
    if (!group) groups.set(source.sourceElementId, target);
    target.knownSrcs.push(source.knownSrcs);
    target.drafts.push({ ...entry, block: source.block });
  }
  return { groups: [...groups.values()] };
}

/** 그림이 지금도 있고, 읽은 그 그림이며, 지금 지울 수 있는지 확인한다. */
function checkSource(
  input: StudioDialogueOcrPlanInput,
  group: SourceGroup
): { readonly source: CheckedSource } | { readonly refusal: StudioDialogueOcrCommitRefusal } {
  const sourceElementId = group.sourceElementId;
  const page = input.pages.find((candidate) => candidate.id === group.pageId);
  const element = page?.elements.find((candidate) => candidate.id === sourceElementId);
  if (!page || !element) return { refusal: { reason: "stale", sourceElementId } };
  const code = inspectStudioDialogueOcrSource(element, {
    purpose: "erase",
    keepBackup: input.keepBackup,
    masterEditMode: input.masterEditMode,
    groups: page.groups ?? [],
    natural: group.natural,
  });
  if (code !== null) return { refusal: { reason: "source", sourceElementId, code } };
  if (element.type !== "image") return { refusal: { reason: "source", sourceElementId, code: "notImage" } };
  if (!group.knownSrcs.every((known) => known.has(element.src))) {
    return { refusal: { reason: "stale", sourceElementId } };
  }
  return {
    source: { sourceElementId, pageId: group.pageId, natural: group.natural, element, drafts: group.drafts },
  };
}

/**
 * 반영 판정의 로케일 선택 사항 — 대상이 번역 로케일이면 다른 언어로 번역된 초안을 막는다. 번역 로케일이 아니면
 * 로케일을 보지 않는다(기기 초안이 있으면 selection이 locale로 거절하고, 붙여넣기만 있으면 예전처럼 넣는다).
 */
export function studioDialogueOcrImportGate(targetLocale: string): OcrImportPlanOptions {
  return isTranslationTargetLocale(targetLocale) ? { targetLocale } : {};
}

/** 이번 반영에 들어갈 초안과 막힌 초안(지우기·커밋 계획과 같은 판정, 미리 보기의 수 세기용). */
export function planStudioDialogueOcrAccepted(
  input: Pick<StudioDialogueOcrPlanInput, "pages" | "drafts" | "targetLocale">
): { accepted: OcrImportAcceptedDraft[]; blocked: OcrImportBlocked[] } {
  return planOcrImportElements(input.pages, input.drafts, studioDialogueOcrImportGate(input.targetLocale));
}

/**
 * 커밋이 바꾸게 될 검수 잠금 페이지. 반영할 페이지(들어갈 초안의 페이지)가 잠겼으면 cause "import", 기기 초안이 있어
 * 문서 전체를 대상 로케일로 바꿀 때 잠긴 다른 페이지의 대사가 바뀌면 cause "locale"이다(호스트 switchToDialogueLocale →
 * commitPages의 findChangedLockedPageId와 같은 판정 — 바뀌지 않은 페이지는 같은 객체로 남는다).
 */
function findReviewLockedTarget(
  pages: readonly PageState[],
  accepted: readonly OcrImportAcceptedDraft[],
  switchLocale: string | null
): Extract<StudioDialogueOcrCommitRefusal, { reason: "reviewLocked" }> | null {
  // 잠긴 페이지가 없으면 로케일 전환을 흉내 낼 필요가 없다(미리 보기는 그릴 때마다 돈다).
  if (!pages.some((page) => isPageReviewLocked(page.review))) return null;
  const targets = new Set(accepted.map((entry) => entry.draft.pageId));
  const importLocked = pages.find((page) => targets.has(page.id) && isPageReviewLocked(page.review));
  if (importLocked) return { reason: "reviewLocked", pageId: importLocked.id, cause: "import" };
  if (switchLocale === null) return null;
  const switched = switchDialogueLocale(pages, switchLocale);
  if (switched === pages) return null;
  const localeLocked = pages.find((page, index) => switched[index] !== page && isPageReviewLocked(page.review));
  return localeLocked ? { reason: "reviewLocked", pageId: localeLocked.id, cause: "locale" } : null;
}

function selectStudioDialogueOcrImport(input: StudioDialogueOcrPlanInput): Selection {
  const { accepted, blocked } = planStudioDialogueOcrAccepted(input);
  const grouped = groupDeviceDrafts(input.sources, accepted);
  if ("staleSourceId" in grouped) {
    return { ok: false, refusal: { reason: "stale", sourceElementId: grouped.staleSourceId }, blocked };
  }
  if (grouped.groups.length > 0 && !isTranslationTargetLocale(input.targetLocale)) {
    return { ok: false, refusal: { reason: "locale", locale: input.targetLocale }, blocked };
  }
  const sources: CheckedSource[] = [];
  for (const group of grouped.groups) {
    const checked = checkSource(input, group);
    if ("refusal" in checked) return { ok: false, refusal: checked.refusal, blocked };
    sources.push(checked.source);
  }
  const locked = findReviewLockedTarget(input.pages, accepted, sources.length > 0 ? input.targetLocale : null);
  if (locked) return { ok: false, refusal: locked, blocked };
  return { ok: true, accepted, sources, blocked };
}

function deviceDraftCount(sources: readonly CheckedSource[]): number {
  return sources.reduce((sum, source) => sum + source.drafts.length, 0);
}

// ── 지우기 계획 ───────────────────────────────────────────────────────────

/**
 * 이번 반영에 실제로 들어갈 기기 초안만 지우도록 그림별 작업을 만든다. 막힌 초안(미번역·미검수·수정 필요·
 * 배치 없음·중복)의 글자는 지우지 않는다. 그림이 바뀌었거나 지금 지울 수 없으면 거절한다.
 */
export function planStudioDialogueOcrErase(input: StudioDialogueOcrPlanInput): StudioDialogueOcrErasePlan {
  const selection = selectStudioDialogueOcrImport(input);
  if (!selection.ok) return selection;
  const jobs = selection.sources.map((source): StudioDialogueOcrEraseJob => ({
    sourceElementId: source.sourceElementId,
    pageId: source.pageId,
    src: source.element.src,
    natural: source.natural,
    draftIds: source.drafts.map((entry) => entry.draft.id),
    blocks: source.drafts.map((entry) => entry.block),
  }));
  return {
    ok: true,
    jobs,
    imported: selection.accepted.length,
    deviceImported: deviceDraftCount(selection.sources),
    blocked: selection.blocked,
  };
}

// ── 커밋 계획 ─────────────────────────────────────────────────────────────

/** 같은 src에서, 지금 들어갈 초안과 같은 초안의 글자를 지운 결과인지. */
function matchesPlannedErase(erased: StudioDialogueOcrErasedSource, source: CheckedSource): boolean {
  if (erased.fromSrc !== source.element.src || erased.src.trim() === "") return false;
  const planned = new Set(source.drafts.map((entry) => entry.draft.id));
  const done = new Set(erased.draftIds);
  return planned.size === done.size && [...planned].every((id) => done.has(id));
}

/** 초안 id → drafts 안의 1부터 세는 순번(같은 id는 처음 자리). */
function draftOrdinals(drafts: readonly OcrImportDraft[]): Map<string, number> {
  const ordinals = new Map<string, number>();
  drafts.forEach((draft, index) => {
    if (!ordinals.has(draft.id)) ordinals.set(draft.id, index + 1);
  });
  return ordinals;
}

/**
 * 원본 백업 사본. 원본의 모든 필드를 그대로 옮기되(같은 groupId·권리 기록·AI 출처), Living Ink 영수증은 빼낸다 —
 * 페이지의 정본 Living Ink 그림은 영수증으로 하나만 찾으므로(elements.find), 숨긴 사본에 영수증이 있으면 z-order에서
 * 먼저 나오는 사본이 정본으로 잡힌다.
 */
function backupCopy(original: ImageLayer, backupName: string): ImageLayer {
  const { livingInkReceipt: _livingInkReceipt, autoColorLayerPair: _autoColorLayerPair, ...rest } = original;
  return { ...rest, id: studioDialogueOcrBackupId(original.id), name: backupName, hidden: true, locked: true };
}

/** 지운 그림의 src를 바꾸고(id·다른 필드 그대로), keepBackup이면 바로 아래에 숨김·잠금 원본을 넣는다. */
function replaceSourceImages(
  pages: readonly PageState[],
  sources: readonly CheckedSource[],
  erased: StudioDialogueOcrErasedSources,
  keepBackup: boolean,
  backupName: string
): { readonly pages: readonly PageState[]; readonly replacedSources: StudioDialogueOcrReplacedSource[] } {
  const srcByPage = new Map<string, Map<string, string>>();
  const replacedSources: StudioDialogueOcrReplacedSource[] = [];
  for (const source of sources) {
    const result = erased.get(source.sourceElementId);
    if (!result) continue;
    const srcById = srcByPage.get(source.pageId) ?? new Map<string, string>();
    srcById.set(source.sourceElementId, result.src);
    srcByPage.set(source.pageId, srcById);
    replacedSources.push({ sourceElementId: source.sourceElementId, pageId: source.pageId, src: result.src });
  }
  if (srcByPage.size === 0) return { pages, replacedSources };

  const next = pages.map((page): PageState => {
    const srcById = srcByPage.get(page.id);
    if (!srcById) return page;
    const existingIds = new Set(page.elements.map((el) => el.id));
    const elements: El[] = [];
    for (const el of page.elements) {
      const src = srcById.get(el.id);
      if (src === undefined || el.type !== "image") {
        elements.push(el);
        continue;
      }
      if (keepBackup && !existingIds.has(studioDialogueOcrBackupId(el.id))) elements.push(backupCopy(el, backupName));
      elements.push({ ...el, src });
    }
    return { ...page, elements };
  });
  return { pages: next, replacedSources };
}

function omitEntries<V>(map: Record<string, V> | undefined, ids: ReadonlySet<string>): Record<string, V> | undefined {
  if (!map || ![...ids].some((id) => Object.hasOwn(map, id))) return map;
  const next: Record<string, V> = {};
  for (const [key, value] of Object.entries(map)) {
    if (!ids.has(key)) next[key] = value;
  }
  return Object.keys(next).length > 0 ? next : undefined;
}

/** 새 요소 id에 남아 있던 번역·검수 기록(지워진 예전 요소의 흔적)을 걷어 낸다 — 새 요소는 새 기록으로 시작한다. */
function withoutDialogueEntries(page: PageState, ids: ReadonlySet<string> | undefined): PageState {
  if (!ids || ids.size === 0) return page;
  const dialogueI18n = omitEntries(page.dialogueI18n, ids);
  const dialogueReview = omitEntries(page.dialogueReview, ids);
  if (dialogueI18n === page.dialogueI18n && dialogueReview === page.dialogueReview) return page;
  const { dialogueI18n: _staleI18n, dialogueReview: _staleReview, ...rest } = page;
  return {
    ...rest,
    ...(dialogueI18n ? { dialogueI18n } : {}),
    ...(dialogueReview ? { dialogueReview } : {}),
  };
}

/** 기기 초안: 원문(요소 text = 한국어) 스냅숏과 대상 번역을 dialogueI18n에 넣고 대상 로케일을 승인으로 남긴다. */
function writeDeviceDialogue(
  pages: readonly PageState[],
  results: readonly DialogueTranslationResultItem[],
  locale: string
): readonly PageState[] {
  if (results.length === 0) return pages;
  const idsByPage = new Map<string, Set<string>>();
  for (const result of results) {
    const ids = idsByPage.get(result.pageId) ?? new Set<string>();
    ids.add(result.id);
    idsByPage.set(result.pageId, ids);
  }
  let next = applyDialogueTranslations(
    pages.map((page) => withoutDialogueEntries(page, idsByPage.get(page.id))),
    results,
    locale
  );
  for (const result of results) {
    next = setDialogueReviewStatus(next, { pageId: result.pageId, elId: result.id, locale, status: "approved" });
  }
  return next;
}

/**
 * 지운 결과와 승인된 초안으로 한 번에 커밋할 다음 pages를 만든다(모듈 머리말의 3단계). 지우기 계획과 같은
 * 판정을 최신 입력으로 다시 하므로, 지우는 동안 그림·초안이 바뀌었으면 replan(또는 stale)으로 거절한다.
 */
export function planStudioDialogueOcrCommit(input: StudioDialogueOcrCommitInput): StudioDialogueOcrCommitPlan {
  const selection = selectStudioDialogueOcrImport(input);
  if (!selection.ok) return selection;
  const { accepted, sources, blocked } = selection;
  for (const source of sources) {
    const erased = input.erased.get(source.sourceElementId);
    if (!erased || !matchesPlannedErase(erased, source)) {
      return { ok: false, refusal: { reason: "replan", sourceElementId: source.sourceElementId }, blocked };
    }
  }
  if (accepted.length === 0) {
    return { ok: true, pages: input.pages, imported: 0, deviceImported: 0, blocked, replacedSources: [] };
  }

  const deviceSources = new Map<string, OcrImportBubbleSource>();
  for (const source of sources) {
    for (const entry of source.drafts) {
      deviceSources.set(entry.draft.id, { block: entry.block, element: source.element, natural: source.natural });
    }
  }
  const ordinals = draftOrdinals(input.drafts);
  const built = buildOcrImportElements(input.pages, input.drafts, {
    ...studioDialogueOcrImportGate(input.targetLocale),
    createElement: (draft, elementId) =>
      createOcrImportBubbleElement({
        id: elementId,
        draft,
        name: input.names.line(ordinals.get(draft.id) ?? ordinals.size + 1),
        source: deviceSources.get(draft.id),
      }),
  });
  const replaced = replaceSourceImages(built.pages, sources, input.erased, input.keepBackup, input.names.backup);
  const deviceResults = accepted
    .filter((entry) => deviceSources.has(entry.draft.id))
    .map((entry): DialogueTranslationResultItem => ({
      id: entry.elementId,
      pageId: entry.draft.pageId,
      text: entry.draft.translation,
    }));
  return {
    ok: true,
    pages: writeDeviceDialogue(replaced.pages, deviceResults, input.targetLocale),
    imported: built.imported,
    deviceImported: deviceResults.length,
    blocked,
    replacedSources: replaced.replacedSources,
  };
}
