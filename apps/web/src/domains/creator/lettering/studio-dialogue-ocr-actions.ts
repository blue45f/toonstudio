/**
 * 대사 OCR 가져오기의 기기 안 동작 — 그림에서 글자 읽기와 "원래 글자 지우기 + 번역 식자" 한 번 반영(비동기, 의존성 주입).
 *
 * 상태 훅(useStudioDialogueOcrImport.ts)이 부르고, 이 모듈은 상태를 들지 않는다. 판정과 계획은 순수 모듈의 몫이다:
 *  · 대상 검사(팀 에셋·연결된 3D 원본 포함)·그림 가리키기 — studio-dialogue-ocr-source.ts
 *  · 좌표 변환 — onnx-comic-ocr/studio-comic-ocr-geometry.ts
 *  · 초안 만들기·검수 게이트 — studio-dialogue-ocr-import.ts
 *  · 지우기 계획·한 번 커밋 계획·출처 표 — studio-dialogue-ocr-commit-plan.ts
 *  · 초안 보관함·화면 상태 도우미 — studio-dialogue-ocr-store.ts
 * 기기 안 런타임(ONNX Runtime·모델·캔버스)은 import()로만 불러오므로 스튜디오 진입 그래프와 이 모듈의 청크에
 * 들어가지 않는다. 런타임에는 작업 대기열이 없어 읽기·지우기를 한 번에 하나만 돌려야 한다(앞 작업은 훅이 끊는다).
 *
 * 취소는 표준 AbortError로 끝난다(오류가 아니다). 읽기 실패는 StudioComicOcrError(문구 키
 * studio.dialogueOcr.error.<code>)로 던지고, 반영 실패는 결과의 issue로 돌려준다(문서는 그대로).
 */
import {
  buildStudioComicOcrPageInput,
  inspectStudioComicOcrSourceError,
  type StudioComicOcrNaturalSize,
} from "../onnx-comic-ocr/studio-comic-ocr-geometry";
import type {
  StudioComicOcrErasedImage,
  StudioComicOcrEraseOptions,
  StudioComicOcrReadOptions,
} from "../onnx-comic-ocr/studio-comic-ocr-runtime";
import {
  isStudioComicOcrError,
  STUDIO_COMIC_OCR_LIMITS,
  StudioComicOcrError,
  type StudioComicOcrBlock,
  type StudioComicOcrErrorCode,
  type StudioComicOcrProgress,
  type StudioComicOcrResult,
} from "../onnx-comic-ocr/studio-comic-ocr-types";
import type { El } from "../studio-element-model";
import type { PageState } from "../project/page-state";

import {
  createStudioDialogueOcrDraftSources,
  planStudioDialogueOcrCommit,
  planStudioDialogueOcrErase,
  studioDialogueOcrBackupId,
  type StudioDialogueOcrCommitRefusal,
  type StudioDialogueOcrDraftSources,
  type StudioDialogueOcrErasedSource,
  type StudioDialogueOcrEraseJob,
  type StudioDialogueOcrLayerNames,
  type StudioDialogueOcrPlanInput,
  type StudioDialogueOcrReplacedSource,
} from "./studio-dialogue-ocr-commit-plan";
import { buildOcrImportDrafts, type OcrImportBlocked, type OcrImportDraft } from "./studio-dialogue-ocr-import";
import {
  describeStudioDialogueOcrImage,
  studioDialogueOcrSourceRestrictionError,
  type StudioDialogueOcrImageRef,
} from "./studio-dialogue-ocr-source";

// ── 런타임 연결 ───────────────────────────────────────────────────────────

/** 기기 안 런타임(onnx-comic-ocr/studio-comic-ocr-runtime.ts)에서 쓰는 두 호출. 시험은 가짜를 넘긴다. */
export interface StudioDialogueOcrRuntimeCalls {
  readonly readImage: (src: string, options: StudioComicOcrReadOptions) => Promise<StudioComicOcrResult>;
  readonly eraseBlocks: (
    src: string,
    blocks: readonly StudioComicOcrBlock[],
    options: StudioComicOcrEraseOptions,
  ) => Promise<StudioComicOcrErasedImage>;
}

export interface StudioDialogueOcrActionDeps {
  /** 런타임 불러오기. 기본값은 loadStudioDialogueOcrRuntime(브라우저 런타임을 import()로 불러온다). */
  readonly loadRuntime?: () => Promise<StudioDialogueOcrRuntimeCalls>;
}

function withCause(error: StudioComicOcrError, cause: unknown): StudioComicOcrError {
  Object.defineProperty(error, "cause", { configurable: true, value: cause });
  return error;
}

/** 브라우저 런타임 청크를 지연 로드한다. 청크를 받지 못하면 원인을 붙인 StudioComicOcrError("modelLoad"). */
export async function loadStudioDialogueOcrRuntime(): Promise<StudioDialogueOcrRuntimeCalls> {
  try {
    const runtime = await import("../onnx-comic-ocr/studio-comic-ocr-runtime");
    return { readImage: runtime.readStudioComicOcrImage, eraseBlocks: runtime.eraseStudioComicOcrBlocks };
  } catch (cause) {
    throw withCause(new StudioComicOcrError("modelLoad"), cause);
  }
}

/** 취소(AbortError)인지 — 모듈이 두 번 실리거나 다른 realm의 DOMException이어도 이름으로 판정한다. */
export function isStudioDialogueOcrCancel(error: unknown): boolean {
  return typeof error === "object" && error !== null && Reflect.get(error, "name") === "AbortError";
}

/** 문구 틀 값을 함께 담은 글자 인식 오류(문구 키 studio.dialogueOcr.error.<code>, 값은 detail). */
export interface StudioDialogueOcrIssue {
  readonly code: StudioComicOcrErrorCode;
  readonly detail: Readonly<Record<string, number>>;
}

/** 실패를 화면용 오류로 바꾼다. 글자 인식 오류는 그대로, 그 밖의 예기치 않은 오류는 inference다. */
export function studioDialogueOcrIssueOf(error: unknown): StudioDialogueOcrIssue {
  return isStudioComicOcrError(error) ? { code: error.code, detail: error.detail } : { code: "inference", detail: {} };
}

// ── 읽기 ──────────────────────────────────────────────────────────────────

/** 읽기 한 번의 요약(문구 result.summary·skippedVertical·skippedEmpty의 값). */
export interface StudioDialogueOcrScanSummary {
  readonly sourceElementId: string;
  /** 찾은 말풍선 수. */
  readonly bubbles: number;
  /** 초안이 된 글자 덩어리 수. */
  readonly blocks: number;
  /** 세로쓰기로 보고 건너뛴 글자 상자 수. */
  readonly skippedVertical: number;
  /** 읽을 글자가 없어 뺀 덩어리 수. */
  readonly skippedEmpty: number;
  /** 걸린 시간(ms, 모델 준비 포함). */
  readonly totalMs: number;
}

export interface StudioDialogueOcrScanInput {
  readonly pages: readonly PageState[];
  /** 읽을 그림 요소 id(문서 페이지 어디에 있어도 된다). */
  readonly sourceElementId: string;
  readonly masterEditMode: boolean;
  readonly signal?: AbortSignal;
  /** 진행: loading → detect k/n(조각) → read k/n(줄 조각). */
  readonly onProgress?: (progress: StudioComicOcrProgress) => void;
}

export interface StudioDialogueOcrScanResult {
  readonly sourceElementId: string;
  readonly pageId: string;
  /**
   * 이 그림에서 만든 검수 대기 초안(id `${요소 id}-ocr-${n}`, pageIndex는 문서 페이지 순번). 보관함에 넣을 때
   * storeStudioDialogueOcrScan이 이미 쓰인 id와 겹치지 않게 바꾼다(출처 표도 함께).
   */
  readonly drafts: readonly OcrImportDraft[];
  /** 초안 id → 출처(알려진 src = 읽은 src). */
  readonly sources: StudioDialogueOcrDraftSources;
  readonly summary: StudioDialogueOcrScanSummary;
}

/** 초안의 pageIndex를 문서 페이지 순번으로 바꾼다 — 코어는 입력 배열 순서를 넣으므로 그대로 두면 틀린다. */
export function withStudioDialogueOcrPageIndex(drafts: readonly OcrImportDraft[], pageIndex: number): OcrImportDraft[] {
  return drafts.map((draft) => (draft.pageIndex === pageIndex ? draft : { ...draft, pageIndex }));
}

/**
 * 그림 하나를 기기 안에서 읽어 검수 대기 초안과 출처 표를 만든다(문서는 바꾸지 않는다). 읽기 전에 대상 검사
 * (purpose "read", 팀 에셋·연결된 3D 원본 포함)를 하고, 읽을 수 없으면 런타임을 불러오기 전에 그 사유의
 * StudioComicOcrError를 던진다(work-asset:// 같은 src를 런타임에 넘기지 않는다). 런타임 오류(unreadable,
 * tooLargeRead, tooLong, noText, modelLoad, modelIntegrity, inference 등)도 그대로 던지고, 취소는 AbortError다.
 * 초안 위치는 읽기를 시작할 때의 그림 위치로 정하지만, 반영할 때는 그때의 위치로 다시 계산한다.
 */
export async function scanStudioDialogueOcrSource(
  input: StudioDialogueOcrScanInput,
  deps: StudioDialogueOcrActionDeps = {},
): Promise<StudioDialogueOcrScanResult> {
  const { signal, sourceElementId } = input;
  signal?.throwIfAborted();
  const pageIndex = input.pages.findIndex((page) => page.elements.some((el) => el.id === sourceElementId));
  const page = input.pages[pageIndex];
  const element = page?.elements.find((el) => el.id === sourceElementId);
  const refusal =
    inspectStudioComicOcrSourceError(element, {
      purpose: "read",
      keepBackup: false,
      masterEditMode: input.masterEditMode,
      groups: page?.groups ?? [],
    }) ?? studioDialogueOcrSourceRestrictionError(element);
  if (refusal) throw refusal;
  if (!page || !element || element.type !== "image") throw new StudioComicOcrError("notImage");
  try {
    const runtime = await (deps.loadRuntime ?? loadStudioDialogueOcrRuntime)();
    signal?.throwIfAborted();
    const result = await runtime.readImage(element.src, { signal, onProgress: input.onProgress });
    signal?.throwIfAborted();
    const natural = { width: result.width, height: result.height };
    const built = buildOcrImportDrafts([
      buildStudioComicOcrPageInput({ pageId: page.id, element, natural, blocks: result.blocks }),
    ]);
    const drafts = withStudioDialogueOcrPageIndex(built.drafts, pageIndex);
    return {
      sourceElementId,
      pageId: page.id,
      drafts,
      sources: createStudioDialogueOcrDraftSources({
        sourceElementId,
        pageId: page.id,
        knownSrcs: new Set([element.src]),
        result,
      }),
      summary: {
        sourceElementId,
        bubbles: result.bubbles,
        blocks: drafts.length,
        skippedVertical: result.skippedVertical,
        skippedEmpty: result.skippedEmpty + built.skippedEmpty,
        totalMs: result.stats.totalMs,
      },
    };
  } catch (cause) {
    // 취소와 글자 인식 오류는 그대로, 그 밖의 예기치 않은 오류는 원인을 붙인 inference다.
    if (isStudioDialogueOcrCancel(cause) || isStudioComicOcrError(cause)) throw cause;
    throw withCause(new StudioComicOcrError("inference"), cause);
  }
}

// ── 반영(지우기 + 식자, 한 번 커밋) ───────────────────────────────────────

/**
 * 반영을 막거나 반영이 실패한 이유. 문구 키(studio.dialogueOcr.*)는 항목 주석에 적었다.
 * - busy: 읽기·반영 중(버튼만 끈다) · nothing: 들어갈 승인 초안이 없음(버튼만 끈다)
 * - locked: 협업 잠금 · rights: 지울 그림이 있는데 그 그림들의 권리 확인 전(rights.required)
 * - stale: 읽은 뒤 그림이 바뀌었거나(image.present) 지워짐(!image.present) — 다시 읽거나 그 그림의 초안을 버린다
 *   (onDiscardSource). image는 지금 페이지에 없는 그림도 가리킨다.
 * - locale: 대상 로케일이 번역 로케일이 아님
 * - reviewLocked: 커밋이 검수 잠금 페이지(pageIndex)를 바꿔 호스트가 거절한다 — cause "import"는 반영할 페이지가
 *   잠겼고, "locale"은 문서를 대상 로케일로 바꾸면 잠긴 그 페이지의 대사가 바뀐다. 지우기 전에 알린다.
 * - error: 그 그림을 지금 지울 수 없거나 지우기가 실패함(error.<code>, 값은 detail, image는 그 그림 — 모르면 null)
 * - refused: 문서 커밋이 거절됨(저장 중 등, import.refused)
 */
export type StudioDialogueOcrImportIssue =
  | { readonly reason: "busy" }
  | { readonly reason: "nothing" }
  | { readonly reason: "locked" }
  | { readonly reason: "rights" }
  | { readonly reason: "stale"; readonly sourceElementId: string; readonly image: StudioDialogueOcrImageRef }
  | { readonly reason: "locale"; readonly locale: string }
  | {
      readonly reason: "reviewLocked";
      readonly pageId: string;
      /** 그 페이지의 0 기준 문서 순번(페이지가 없으면 -1). */
      readonly pageIndex: number;
      readonly cause: "import" | "locale";
    }
  | ({
      readonly reason: "error";
      readonly sourceElementId: string | null;
      readonly image: StudioDialogueOcrImageRef | null;
    } & StudioDialogueOcrIssue)
  | { readonly reason: "refused" };

/** 반영이 지금 계획대로 다시 읽을 문서 상태(지우는 동안 바뀔 수 있어 단계마다 다시 읽는다). */
export interface StudioDialogueOcrImportSnapshot {
  readonly pages: readonly PageState[];
  readonly drafts: readonly OcrImportDraft[];
  readonly sources: StudioDialogueOcrDraftSources;
  readonly masterEditMode: boolean;
}

export interface StudioDialogueOcrImportInput {
  /** 최신 문서 상태를 돌려준다(지우기 전과 커밋 직전에 부른다). */
  readonly getSnapshot: () => StudioDialogueOcrImportSnapshot;
  /** 번역문을 넣을 로케일(dialogueI18n 키). 다른 로케일로 번역된 초안은 넣지 않는다(other-locale). */
  readonly targetLocale: string;
  /** 지우는 그림의 원본을 바로 아래 숨김·잠금 레이어로 남길지. */
  readonly keepBackup: boolean;
  readonly names: StudioDialogueOcrLayerNames;
  /** 붙여넣기 초안만 들어갈 때의 커밋. false면 거절(문서 그대로). */
  readonly commitPages: (nextPages: PageState[]) => boolean;
  /** 기기 초안이 들어갈 때: base를 대상 로케일로 바꿔 한 번에 커밋한다. false면 거절(문서 그대로). */
  readonly switchToDialogueLocale: (locale: string, base: readonly PageState[]) => boolean;
  readonly signal?: AbortSignal;
}

export type StudioDialogueOcrImportOutcome =
  | {
      readonly ok: true;
      /** 들어간 초안 수(기기 + 붙여넣기). */
      readonly imported: number;
      /** 그중 원래 글자를 지우고 넣은 기기 초안 수. */
      readonly deviceImported: number;
      readonly blocked: readonly OcrImportBlocked[];
      /** src가 바뀐 그림 — 호출부가 출처 표의 알려진 src에 더한다(addStudioDialogueOcrKnownSrcs). */
      readonly replacedSources: readonly StudioDialogueOcrReplacedSource[];
    }
  | { readonly ok: false; readonly issue: StudioDialogueOcrImportIssue; readonly blocked: readonly OcrImportBlocked[] };

function naturalOf(sources: StudioDialogueOcrDraftSources, sourceElementId: string): StudioComicOcrNaturalSize | null {
  for (const entry of sources.values()) {
    if (entry.sourceElementId === sourceElementId) return entry.natural;
  }
  return null;
}

function readPageIdOf(sources: StudioDialogueOcrDraftSources, sourceElementId: string): string | null {
  for (const entry of sources.values()) {
    if (entry.sourceElementId === sourceElementId) return entry.pageId;
  }
  return null;
}

/** 그림 id로 화면이 가리킬 값을 만든다(지워진 그림은 읽을 때의 페이지로). */
export function studioDialogueOcrImageOf(
  context: Pick<StudioDialogueOcrImportSnapshot, "pages" | "sources">,
  sourceElementId: string,
): StudioDialogueOcrImageRef {
  return describeStudioDialogueOcrImage(context.pages, sourceElementId, readPageIdOf(context.sources, sourceElementId));
}

/** 지우기·커밋 계획의 거절을 화면용 이유로 바꾼다(그림을 가리키고, 크기 사유는 { pixels, limit }를 채운다). */
export function studioDialogueOcrRefusalIssue(
  refusal: StudioDialogueOcrCommitRefusal,
  context: Pick<StudioDialogueOcrImportSnapshot, "pages" | "sources">,
): StudioDialogueOcrImportIssue {
  switch (refusal.reason) {
    case "stale":
    case "replan":
      return {
        reason: "stale",
        sourceElementId: refusal.sourceElementId,
        image: studioDialogueOcrImageOf(context, refusal.sourceElementId),
      };
    case "locale":
      return { reason: "locale", locale: refusal.locale };
    case "reviewLocked":
      return {
        reason: "reviewLocked",
        pageId: refusal.pageId,
        pageIndex: context.pages.findIndex((page) => page.id === refusal.pageId),
        cause: refusal.cause,
      };
    case "source": {
      const natural = naturalOf(context.sources, refusal.sourceElementId);
      const detail: Readonly<Record<string, number>> =
        refusal.code === "tooLargeErase" && natural
          ? { pixels: natural.width * natural.height, limit: STUDIO_COMIC_OCR_LIMITS.eraseMaxPixels }
          : {};
      return {
        reason: "error",
        sourceElementId: refusal.sourceElementId,
        image: studioDialogueOcrImageOf(context, refusal.sourceElementId),
        code: refusal.code,
        detail,
      };
    }
  }
}

function eraseJobKey(job: StudioDialogueOcrEraseJob): string {
  return JSON.stringify([job.sourceElementId, job.src, [...job.draftIds].sort()]);
}

/**
 * 지울 픽셀이 하나도 없던 그림(런타임이 원래 src를 그대로 돌려준 그림)은 건드리지 않는다: 커밋 계획이 넣은 새
 * 원본 백업을 빼고, 요소는 최신 문서의 원래 객체로 되돌린다. 식자 요소와 번역 기록은 그대로 들어간다.
 */
export function keepStudioDialogueOcrUnerasedSources(
  planned: readonly PageState[],
  latest: readonly PageState[],
  unerased: ReadonlySet<string>,
): readonly PageState[] {
  if (unerased.size === 0) return planned;
  const backupIds = new Set([...unerased].map(studioDialogueOcrBackupId));
  return planned.map((page) => {
    const before = latest.find((candidate) => candidate.id === page.id);
    if (!before || !page.elements.some((el) => unerased.has(el.id))) return page;
    const originals = new Map(before.elements.map((el) => [el.id, el]));
    const elements = page.elements.flatMap((el): El[] => {
      if (unerased.has(el.id)) return [originals.get(el.id) ?? el];
      return backupIds.has(el.id) && !originals.has(el.id) ? [] : [el];
    });
    return { ...page, elements };
  });
}

type ImportAttempt =
  | StudioDialogueOcrImportOutcome
  | { readonly ok: "replan"; readonly sourceElementId: string; readonly blocked: readonly OcrImportBlocked[] };

async function attemptImport(
  input: StudioDialogueOcrImportInput,
  loadRuntime: () => Promise<StudioDialogueOcrRuntimeCalls>,
  erasedByJob: Map<string, StudioComicOcrErasedImage>,
): Promise<ImportAttempt> {
  const { signal } = input;
  const planInput = (snapshot: StudioDialogueOcrImportSnapshot): StudioDialogueOcrPlanInput => ({
    ...snapshot,
    targetLocale: input.targetLocale,
    keepBackup: input.keepBackup,
  });
  const start = input.getSnapshot();
  const plan = planStudioDialogueOcrErase(planInput(start));
  if (!plan.ok) return { ok: false, issue: studioDialogueOcrRefusalIssue(plan.refusal, start), blocked: plan.blocked };
  if (plan.imported === 0) return { ok: false, issue: { reason: "nothing" }, blocked: plan.blocked };

  const erased = new Map<string, StudioDialogueOcrErasedSource>();
  const unerased = new Set<string>();
  for (const job of plan.jobs) {
    signal?.throwIfAborted();
    const key = eraseJobKey(job);
    let out = erasedByJob.get(key);
    if (!out) {
      try {
        const runtime = await loadRuntime();
        signal?.throwIfAborted();
        out = await runtime.eraseBlocks(job.src, job.blocks, { signal });
      } catch (cause) {
        if (isStudioDialogueOcrCancel(cause)) throw cause;
        const issue = studioDialogueOcrIssueOf(cause);
        const image = studioDialogueOcrImageOf(start, job.sourceElementId);
        return { ok: false, issue: { reason: "error", sourceElementId: job.sourceElementId, image, ...issue }, blocked: plan.blocked };
      }
      erasedByJob.set(key, out);
    }
    // 같은 src가 읽을 때와 다른 크기로 디코드되면(바뀐 원격 그림 등) 읽은 좌표가 맞지 않는다.
    if (out.width !== job.natural.width || out.height !== job.natural.height) {
      const image = studioDialogueOcrImageOf(start, job.sourceElementId);
      return { ok: false, issue: { reason: "stale", sourceElementId: job.sourceElementId, image }, blocked: plan.blocked };
    }
    erased.set(job.sourceElementId, { fromSrc: job.src, src: out.src, draftIds: job.draftIds });
    if (out.src === job.src) unerased.add(job.sourceElementId);
  }
  signal?.throwIfAborted();

  const latest = input.getSnapshot();
  const commit = planStudioDialogueOcrCommit({ ...planInput(latest), erased, names: input.names });
  if (!commit.ok) {
    if (commit.refusal.reason === "replan") {
      return { ok: "replan", sourceElementId: commit.refusal.sourceElementId, blocked: commit.blocked };
    }
    return { ok: false, issue: studioDialogueOcrRefusalIssue(commit.refusal, latest), blocked: commit.blocked };
  }
  if (commit.imported === 0) return { ok: false, issue: { reason: "nothing" }, blocked: commit.blocked };
  const pages = keepStudioDialogueOcrUnerasedSources(commit.pages, latest.pages, unerased);
  const committed =
    commit.deviceImported > 0
      ? input.switchToDialogueLocale(input.targetLocale, pages)
      : input.commitPages([...pages]);
  if (!committed) return { ok: false, issue: { reason: "refused" }, blocked: commit.blocked };
  return {
    ok: true,
    imported: commit.imported,
    deviceImported: commit.deviceImported,
    blocked: commit.blocked,
    replacedSources: commit.replacedSources.filter((entry) => !unerased.has(entry.sourceElementId)),
  };
}

/**
 * 승인된 초안을 한 번의 문서 커밋으로 넣는다(설계 §5.7).
 *  1. 지우기 계획(planStudioDialogueOcrErase): 이번에 실제로 들어갈 기기 초안만 고르고(대상 로케일로 번역된 것만),
 *     그림이 지금도 읽은 그 그림인지(알려진 src)와 지울 수 있는지(purpose "erase", keepBackup, 팀 에셋·연결된 3D),
 *     커밋이 검수 잠금 페이지를 바꾸지 않는지를 확인한다 — 여기서 거절되면 아무것도 지우지 않는다.
 *  2. 그림마다 그 초안의 글자만 기기 안에서 지운다(eraseBlocks, 차례로 하나씩).
 *  3. 최신 문서·초안으로 커밋 계획(planStudioDialogueOcrCommit)을 다시 세운다. 지우는 동안 그림·초안이 바뀌어
 *     replan이면 1단계부터 한 번 더 한다(같은 작업의 지운 결과는 다시 쓴다). 두 번째도 어긋나면 stale.
 *  4. 기기 초안이 있으면 switchToDialogueLocale(대상 로케일, pages), 붙여넣기만 있으면 commitPages(pages) —
 *     되돌리기 한 번으로 모두 돌아간다. false면 refused이고 문서는 그대로다.
 * 거절·실패는 모두 원자적이다(문서를 바꾸지 않는다). 취소는 커밋 전까지만 듣고 AbortError로 던진다.
 */
export async function importStudioDialogueOcrApproved(
  input: StudioDialogueOcrImportInput,
  deps: StudioDialogueOcrActionDeps = {},
): Promise<StudioDialogueOcrImportOutcome> {
  let runtime: Promise<StudioDialogueOcrRuntimeCalls> | null = null;
  const loadRuntime = () => (runtime ??= (deps.loadRuntime ?? loadStudioDialogueOcrRuntime)());
  const erasedByJob = new Map<string, StudioComicOcrErasedImage>();
  try {
    const first = await attemptImport(input, loadRuntime, erasedByJob);
    if (first.ok !== "replan") return first;
    const second = await attemptImport(input, loadRuntime, erasedByJob);
    if (second.ok !== "replan") return second;
    const image = studioDialogueOcrImageOf(input.getSnapshot(), second.sourceElementId);
    return { ok: false, issue: { reason: "stale", sourceElementId: second.sourceElementId, image }, blocked: second.blocked };
  } catch (cause) {
    if (isStudioDialogueOcrCancel(cause)) throw cause;
    return {
      ok: false,
      issue: { reason: "error", sourceElementId: null, image: null, ...studioDialogueOcrIssueOf(cause) },
      blocked: [],
    };
  }
}
