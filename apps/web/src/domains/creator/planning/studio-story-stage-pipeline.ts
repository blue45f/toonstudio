/**
 * 단계 생성 파이프라인 — 키워드 → 로그라인 → 시놉시스 → 트리트먼트 → 시나리오.
 *
 * 기존 자산과의 경계:
 * - 작품 시놉시스 필드(로그라인·시놉시스·기획 의도)는
 *   studio-work-synopsis.ts가 정본이다. 여기는 그 앞뒤 단계와
 *   단계별 상태·승인·다시 쓰기 흐름만 더한다.
 * - 작가실 단계(premise → … → dialogue-sfx)는 회차 원고 구조다.
 *   이 파이프라인은 작품 기획 단계라 축이 다르다. 시나리오 단계의
 *   산출물이 작가실 premise/synopsis로 넘어가는 연결은
 *   toWorkSynopsisSeed가 모양만 맞춘다.
 * - 생성 자체(AI 호출)는 하지 않는다. 초안 텍스트는 호출자가 넣고,
 *   이 모델은 상태 전이와 승인 게이트만 판정한다.
 *
 * 상태 규칙:
 * - 단계 상태: empty(비어 있음) → draft(초안) → in-review(검토 중)
 *   → approved(승인) 또는 changes-requested(수정 요청).
 * - 승인된 단계만 다음 단계 작성을 연다. 앞 단계가 승인 전이면
 *   뒤 단계 초안을 넣을 수 없다 (순서를 건너뛰지 않는다).
 * - 승인된 단계를 다시 쓰면 그 단계는 draft로 돌아가고, 뒤 단계는
 *   본문을 지우지 않은 채 stale 표시만 붙는다. 승인 기록은 남는다.
 * - 수정 요청에는 사유가 필요하다. 사유 없는 반려를 만들지 않는다.
 */
import {
  createWorkSynopsis,
  type StudioWorkSynopsis,
} from "./studio-work-synopsis";

export const STORY_STAGE_IDS = [
  "keywords",
  "logline",
  "synopsis",
  "treatment",
  "scenario",
] as const;

export type StoryStageId = (typeof STORY_STAGE_IDS)[number];

export const STORY_STAGE_LABELS: Readonly<Record<StoryStageId, string>> =
  Object.freeze({
    keywords: "키워드",
    logline: "로그라인",
    synopsis: "시놉시스",
    treatment: "트리트먼트",
    scenario: "시나리오",
  });

/** 단계별 본문 길이 상한. 로그라인·시놉시스는 작품 시놉시스 상한과 맞춘다. */
export const STORY_STAGE_MAX_LENGTH: Readonly<Record<StoryStageId, number>> =
  Object.freeze({
    keywords: 500,
    logline: 200,
    synopsis: 2000,
    treatment: 8000,
    scenario: 12000,
  });

export type StoryStageStatus =
  | "empty"
  | "draft"
  | "in-review"
  | "approved"
  | "changes-requested";

export const STORY_STAGE_STATUS_LABELS: Readonly<
  Record<StoryStageStatus, string>
> = Object.freeze({
  empty: "비어 있음",
  draft: "초안",
  "in-review": "검토 중",
  approved: "승인",
  "changes-requested": "수정 요청",
});

export interface StoryStageDecision {
  readonly kind: "approved" | "changes-requested";
  readonly decidedBy: string;
  readonly decidedAt: number;
  /** 수정 요청이면 사유, 승인이면 빈 문자열일 수 있다. */
  readonly note: string;
}

export interface StoryStageState {
  readonly stageId: StoryStageId;
  readonly status: StoryStageStatus;
  readonly text: string;
  /** 다시 쓴 횟수. 첫 초안은 0이다. */
  readonly revision: number;
  /** 앞 단계가 다시 쓰여 근거가 낡았으면 true. 본문은 그대로 둔다. */
  readonly stale: boolean;
  readonly updatedAt: number;
  readonly decisions: readonly StoryStageDecision[];
}

export interface StoryStagePipeline {
  readonly workId: string;
  readonly stages: Readonly<Record<StoryStageId, StoryStageState>>;
}

export type StoryStageResult =
  | { readonly ok: true; readonly pipeline: StoryStagePipeline }
  | {
      readonly ok: false;
      readonly reason:
        | "empty_work_id"
        | "empty_text"
        | "previous_not_approved"
        | "not_draft"
        | "not_in_review"
        | "missing_note"
        | "missing_decider";
      readonly stageId: StoryStageId;
    };

function emptyStage(stageId: StoryStageId, now: number): StoryStageState {
  return Object.freeze({
    stageId,
    status: "empty",
    text: "",
    revision: 0,
    stale: false,
    updatedAt: now,
    decisions: Object.freeze([]),
  });
}

export function createStoryStagePipeline(input: {
  readonly workId: string;
  readonly now?: number;
}): StoryStageResult {
  const now = input.now ?? Date.now();
  if (!input.workId.trim()) {
    return { ok: false, reason: "empty_work_id", stageId: "keywords" };
  }
  const stages = Object.fromEntries(
    STORY_STAGE_IDS.map((stageId) => [stageId, emptyStage(stageId, now)]),
  ) as Record<StoryStageId, StoryStageState>;
  return {
    ok: true,
    pipeline: Object.freeze({
      workId: input.workId,
      stages: Object.freeze(stages),
    }),
  };
}

function replaceStage(
  pipeline: StoryStagePipeline,
  next: StoryStageState,
): StoryStagePipeline {
  return Object.freeze({
    ...pipeline,
    stages: Object.freeze({ ...pipeline.stages, [next.stageId]: next }),
  });
}

function stageIndex(stageId: StoryStageId): number {
  return STORY_STAGE_IDS.indexOf(stageId);
}

/** 이 단계를 지금 쓸 수 있는가 — 첫 단계거나 앞 단계가 승인됐을 때만. */
export function canWriteStoryStage(
  pipeline: StoryStagePipeline,
  stageId: StoryStageId,
): boolean {
  const index = stageIndex(stageId);
  if (index <= 0) return true;
  const previous = STORY_STAGE_IDS[index - 1] as StoryStageId;
  return pipeline.stages[previous].status === "approved";
}

/**
 * 초안을 넣는다. 승인된 단계를 다시 쓰면 revision이 오르고 뒤 단계에
 * stale이 붙는다. 검토 중인 단계는 결정을 먼저 받아야 고칠 수 있다.
 */
export function writeStoryStageDraft(
  pipeline: StoryStagePipeline,
  stageId: StoryStageId,
  text: string,
  now: number = Date.now(),
): StoryStageResult {
  const trimmed = text.trim().slice(0, STORY_STAGE_MAX_LENGTH[stageId]);
  if (!trimmed) return { ok: false, reason: "empty_text", stageId };
  if (!canWriteStoryStage(pipeline, stageId)) {
    return { ok: false, reason: "previous_not_approved", stageId };
  }
  const current = pipeline.stages[stageId];
  if (current.status === "in-review") {
    return { ok: false, reason: "not_draft", stageId };
  }
  const rewritingApproved = current.status === "approved";
  let next = replaceStage(
    pipeline,
    Object.freeze({
      ...current,
      status: "draft" as const,
      text: trimmed,
      revision: rewritingApproved ? current.revision + 1 : current.revision,
      stale: false,
      updatedAt: now,
    }),
  );
  if (rewritingApproved) {
    for (const laterId of STORY_STAGE_IDS.slice(stageIndex(stageId) + 1)) {
      const later = next.stages[laterId];
      if (later.status === "empty" || later.stale) continue;
      next = replaceStage(next, Object.freeze({ ...later, stale: true }));
    }
  }
  return { ok: true, pipeline: next };
}

/** 초안·수정 요청 상태에서 검토로 올린다. */
export function submitStoryStageForReview(
  pipeline: StoryStagePipeline,
  stageId: StoryStageId,
  now: number = Date.now(),
): StoryStageResult {
  const current = pipeline.stages[stageId];
  if (current.status !== "draft" && current.status !== "changes-requested") {
    return { ok: false, reason: "not_draft", stageId };
  }
  return {
    ok: true,
    pipeline: replaceStage(
      pipeline,
      Object.freeze({ ...current, status: "in-review" as const, updatedAt: now }),
    ),
  };
}

/** 검토 중인 단계를 승인한다. 결정자와 시각을 기록에 남긴다. */
export function approveStoryStage(
  pipeline: StoryStagePipeline,
  stageId: StoryStageId,
  input: { readonly decidedBy: string; readonly note?: string; readonly now?: number },
): StoryStageResult {
  const current = pipeline.stages[stageId];
  if (current.status !== "in-review") {
    return { ok: false, reason: "not_in_review", stageId };
  }
  if (!input.decidedBy.trim()) {
    return { ok: false, reason: "missing_decider", stageId };
  }
  const now = input.now ?? Date.now();
  const decision: StoryStageDecision = Object.freeze({
    kind: "approved",
    decidedBy: input.decidedBy.trim(),
    decidedAt: now,
    note: (input.note ?? "").trim(),
  });
  return {
    ok: true,
    pipeline: replaceStage(
      pipeline,
      Object.freeze({
        ...current,
        status: "approved" as const,
        stale: false,
        updatedAt: now,
        decisions: Object.freeze([...current.decisions, decision]),
      }),
    ),
  };
}

/** 검토 중인 단계에 수정을 요청한다. 사유가 없으면 반려하지 않는다. */
export function requestStoryStageChanges(
  pipeline: StoryStagePipeline,
  stageId: StoryStageId,
  input: { readonly decidedBy: string; readonly note: string; readonly now?: number },
): StoryStageResult {
  const current = pipeline.stages[stageId];
  if (current.status !== "in-review") {
    return { ok: false, reason: "not_in_review", stageId };
  }
  if (!input.decidedBy.trim()) {
    return { ok: false, reason: "missing_decider", stageId };
  }
  if (!input.note.trim()) {
    return { ok: false, reason: "missing_note", stageId };
  }
  const now = input.now ?? Date.now();
  const decision: StoryStageDecision = Object.freeze({
    kind: "changes-requested",
    decidedBy: input.decidedBy.trim(),
    decidedAt: now,
    note: input.note.trim(),
  });
  return {
    ok: true,
    pipeline: replaceStage(
      pipeline,
      Object.freeze({
        ...current,
        status: "changes-requested" as const,
        updatedAt: now,
        decisions: Object.freeze([...current.decisions, decision]),
      }),
    ),
  };
}

export interface StoryStagePipelineProgress {
  readonly approvedCount: number;
  readonly totalStages: number;
  /** 0~1. 승인된 단계 비율. */
  readonly ratio: number;
  /** 지금 쓸 수 있는 첫 미승인 단계. 전부 승인됐으면 null. */
  readonly currentStageId: StoryStageId | null;
  readonly staleStageIds: readonly StoryStageId[];
}

export function storyStagePipelineProgress(
  pipeline: StoryStagePipeline,
): StoryStagePipelineProgress {
  const states = STORY_STAGE_IDS.map((stageId) => pipeline.stages[stageId]);
  const approvedCount = states.filter((s) => s.status === "approved").length;
  const current =
    STORY_STAGE_IDS.find(
      (stageId) =>
        pipeline.stages[stageId].status !== "approved" &&
        canWriteStoryStage(pipeline, stageId),
    ) ?? null;
  return Object.freeze({
    approvedCount,
    totalStages: STORY_STAGE_IDS.length,
    ratio: approvedCount / STORY_STAGE_IDS.length,
    currentStageId: current,
    staleStageIds: Object.freeze(
      states.filter((s) => s.stale).map((s) => s.stageId),
    ),
  });
}

/**
 * 승인된 로그라인·시놉시스를 작품 시놉시스 모양으로 넘긴다.
 * 승인 전 단계는 빈 문자열로 둔다 — 초안을 정본처럼 넘기지 않는다.
 */
export function toWorkSynopsisSeed(
  pipeline: StoryStagePipeline,
  now: number = Date.now(),
): StudioWorkSynopsis | null {
  const approvedText = (stageId: StoryStageId): string =>
    pipeline.stages[stageId].status === "approved"
      ? pipeline.stages[stageId].text
      : "";
  const result = createWorkSynopsis({
    workId: pipeline.workId,
    logline: approvedText("logline"),
    synopsis: approvedText("synopsis"),
    intent: "",
    now,
  });
  return result.ok ? result.synopsis : null;
}

/** 키워드 본문을 목록으로 읽는다. 쉼표·줄바꿈 구분, 중복 제거, 빈 항목 제외. */
export function parseStoryKeywords(text: string): readonly string[] {
  const seen = new Set<string>();
  const keywords: string[] = [];
  for (const part of text.split(/[,\n]/u)) {
    const keyword = part.trim().replace(/^#\s*/u, "");
    if (!keyword || seen.has(keyword)) continue;
    seen.add(keyword);
    keywords.push(keyword);
  }
  return Object.freeze(keywords);
}
