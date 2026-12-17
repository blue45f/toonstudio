/**
 * 대사·지문 제안 모드 — 순수 데이터 모델.
 *
 * 제안은 원문을 덮지 않는다. 원문(originalText)은 제안이 만들어진 시점 그대로
 * 보존되고, 채택/거절/부분 채택 결정과 그 이력만 쌓인다. 실제로 원고에 반영할
 * 텍스트는 effectiveText()가 결정 상태에 따라 돌려주며, 반영 자체(저장)는
 * 호출자 몫이다.
 *
 * 이 모델은 제안을 생성하지 않는다 — AI 실행, 말투 분석 같은 생성 행위는 없고,
 * 말투 카드는 참조(id)만 들고 있는다. 카드 내용이나 캐릭터 말투를 여기서
 * 지어내지 않는다.
 */
import type { BilingualLabel } from "../production-labels";

/** dialogue=대사 · narration=지문(나레이션·묘사) */
export type DialogueSuggestionKind = "dialogue" | "narration";

/** pending=결정 대기 · accepted=채택 · rejected=거절 · partially-accepted=부분 채택 */
export type DialogueSuggestionStatus =
  | "pending"
  | "accepted"
  | "rejected"
  | "partially-accepted";

export const DIALOGUE_SUGGESTION_KIND_LABELS: Readonly<
  Record<DialogueSuggestionKind, BilingualLabel>
> = Object.freeze({
  dialogue: { ko: "대사", en: "Dialogue" },
  narration: { ko: "지문", en: "Narration" },
});

export const DIALOGUE_SUGGESTION_STATUS_LABELS: Readonly<
  Record<DialogueSuggestionStatus, BilingualLabel>
> = Object.freeze({
  pending: { ko: "결정 대기", en: "Pending" },
  accepted: { ko: "채택", en: "Accepted" },
  rejected: { ko: "거절", en: "Rejected" },
  "partially-accepted": { ko: "부분 채택", en: "Partially accepted" },
});

/**
 * 말투 카드 참조. 카드 본문은 카드 저장소가 소유하고, 여기서는 어떤 카드를
 * 보고 만든 제안인지만 남긴다. label·version은 표시용 스냅샷이며 없어도 된다.
 */
export interface VoiceCardReference {
  readonly voiceCardId: string;
  readonly label?: string;
  readonly version?: number;
}

export type DialogueSuggestionEventType =
  | "created"
  | "accepted"
  | "rejected"
  | "partially-accepted"
  | "reopened";

export interface DialogueSuggestionEvent {
  readonly type: DialogueSuggestionEventType;
  readonly actorId: string;
  readonly at: string;
  readonly note?: string;
  /** 결정 시점에 확정된 반영 텍스트 스냅샷. created·reopened에는 없다. */
  readonly appliedText?: string;
}

export interface DialogueSuggestion {
  readonly id: string;
  /** 제안이 붙은 컷. 컷 밖(회차 지문 등)이면 undefined. */
  readonly cutId?: string;
  /** 말하는 캐릭터. 지문이면 없을 수 있다. */
  readonly speakerId?: string;
  readonly kind: DialogueSuggestionKind;
  /** 원문 — 어떤 결정에서도 바뀌지 않는다. */
  readonly originalText: string;
  readonly suggestedText: string;
  readonly voiceCardRef?: VoiceCardReference;
  /** 제안 이유. 제안한 쪽이 남긴 글만 받는다. */
  readonly rationale?: string;
  readonly status: DialogueSuggestionStatus;
  /** 부분 채택 때 사람이 다듬어 확정한 텍스트. status가 partially-accepted일 때만 있다. */
  readonly partialText?: string;
  readonly createdBy: string;
  readonly createdAt: string;
  readonly history: readonly DialogueSuggestionEvent[];
}

export interface CreateDialogueSuggestionInput {
  readonly id: string;
  readonly cutId?: string;
  readonly speakerId?: string;
  readonly kind: DialogueSuggestionKind;
  readonly originalText: string;
  readonly suggestedText: string;
  readonly voiceCardRef?: VoiceCardReference;
  readonly rationale?: string;
  readonly createdBy: string;
  readonly createdAt: string;
}

export type DialogueSuggestionErrorCode =
  | "empty-suggestion"
  | "same-as-original"
  | "already-decided"
  | "empty-partial-text"
  | "not-decided";

export type DialogueSuggestionResult =
  | { readonly ok: true; readonly suggestion: DialogueSuggestion }
  | {
      readonly ok: false;
      readonly code: DialogueSuggestionErrorCode;
      readonly message: BilingualLabel;
    };

function fail(code: DialogueSuggestionErrorCode, ko: string, en: string): DialogueSuggestionResult {
  return { ok: false, code, message: { ko, en } };
}

/**
 * 제안을 만든다. 제안문이 비어 있거나 원문과 똑같으면 제안으로 성립하지 않는다.
 * 원문은 비어 있을 수 있다(빈 말풍선에 새 대사를 제안하는 경우).
 */
export function createDialogueSuggestion(
  input: CreateDialogueSuggestionInput,
): DialogueSuggestionResult {
  if (input.suggestedText.trim().length === 0) {
    return fail("empty-suggestion", "제안문이 비어 있어요.", "The suggested text is empty.");
  }
  if (input.suggestedText === input.originalText) {
    return fail(
      "same-as-original",
      "제안문이 원문과 똑같아요.",
      "The suggested text is identical to the original.",
    );
  }
  return {
    ok: true,
    suggestion: {
      id: input.id,
      ...(input.cutId !== undefined ? { cutId: input.cutId } : {}),
      ...(input.speakerId !== undefined ? { speakerId: input.speakerId } : {}),
      kind: input.kind,
      originalText: input.originalText,
      suggestedText: input.suggestedText,
      ...(input.voiceCardRef !== undefined ? { voiceCardRef: input.voiceCardRef } : {}),
      ...(input.rationale !== undefined ? { rationale: input.rationale } : {}),
      status: "pending",
      createdBy: input.createdBy,
      createdAt: input.createdAt,
      history: [{ type: "created", actorId: input.createdBy, at: input.createdAt }],
    },
  };
}

export interface DialogueSuggestionDecision {
  readonly actorId: string;
  readonly at: string;
  readonly note?: string;
}

function decide(
  suggestion: DialogueSuggestion,
  status: Exclude<DialogueSuggestionStatus, "pending">,
  appliedText: string,
  decision: DialogueSuggestionDecision,
  partialText?: string,
): DialogueSuggestionResult {
  if (suggestion.status !== "pending") {
    return fail(
      "already-decided",
      "이미 결정된 제안이에요. 다시 결정하려면 먼저 되돌려 주세요.",
      "This suggestion is already decided. Reopen it before deciding again.",
    );
  }
  const { partialText: _dropped, ...rest } = suggestion;
  return {
    ok: true,
    suggestion: {
      ...rest,
      status,
      ...(partialText !== undefined ? { partialText } : {}),
      history: [
        ...suggestion.history,
        {
          type: status,
          actorId: decision.actorId,
          at: decision.at,
          ...(decision.note !== undefined ? { note: decision.note } : {}),
          appliedText,
        },
      ],
    },
  };
}

/** 제안을 그대로 채택한다. 원문은 보존되고 반영 텍스트는 제안문이 된다. */
export function acceptDialogueSuggestion(
  suggestion: DialogueSuggestion,
  decision: DialogueSuggestionDecision,
): DialogueSuggestionResult {
  return decide(suggestion, "accepted", suggestion.suggestedText, decision);
}

/** 제안을 거절한다. 반영 텍스트는 원문 그대로다. */
export function rejectDialogueSuggestion(
  suggestion: DialogueSuggestion,
  decision: DialogueSuggestionDecision,
): DialogueSuggestionResult {
  return decide(suggestion, "rejected", suggestion.originalText, decision);
}

/**
 * 제안을 부분 채택한다. 사람이 다듬은 partialText가 반영 텍스트가 된다.
 * partialText가 원문·제안문 중 하나와 똑같으면 그 결정(거절/채택)으로 기록하는
 * 편이 이력이 정확하므로, 여기서는 막지 않고 그대로 받되 상태는 부분 채택으로
 * 남긴다 — 판단은 결정한 사람 몫이다. 단, 빈 텍스트는 받을 수 없다.
 */
export function partiallyAcceptDialogueSuggestion(
  suggestion: DialogueSuggestion,
  partialText: string,
  decision: DialogueSuggestionDecision,
): DialogueSuggestionResult {
  if (partialText.trim().length === 0) {
    return fail(
      "empty-partial-text",
      "부분 채택 텍스트가 비어 있어요.",
      "The partially accepted text is empty.",
    );
  }
  return decide(suggestion, "partially-accepted", partialText, decision, partialText);
}

/** 결정을 되돌려 대기 상태로 만든다. 이력은 지우지 않고 reopened를 덧붙인다. */
export function reopenDialogueSuggestion(
  suggestion: DialogueSuggestion,
  decision: DialogueSuggestionDecision,
): DialogueSuggestionResult {
  if (suggestion.status === "pending") {
    return fail("not-decided", "아직 결정되지 않은 제안이에요.", "This suggestion has not been decided yet.");
  }
  const { partialText: _dropped, ...rest } = suggestion;
  return {
    ok: true,
    suggestion: {
      ...rest,
      status: "pending",
      history: [
        ...suggestion.history,
        {
          type: "reopened",
          actorId: decision.actorId,
          at: decision.at,
          ...(decision.note !== undefined ? { note: decision.note } : {}),
        },
      ],
    },
  };
}

/**
 * 지금 원고에 반영할 텍스트. 대기·거절이면 원문, 채택이면 제안문, 부분 채택이면
 * 다듬은 텍스트다. 부분 채택인데 partialText가 없는 깨진 데이터면 원문으로
 * 떨어진다(지어낸 텍스트를 반영하지 않는다).
 */
export function effectiveDialogueText(suggestion: DialogueSuggestion): string {
  switch (suggestion.status) {
    case "accepted":
      return suggestion.suggestedText;
    case "partially-accepted":
      return suggestion.partialText ?? suggestion.originalText;
    case "pending":
    case "rejected":
      return suggestion.originalText;
  }
}

export interface DialogueSuggestionSummary {
  readonly total: number;
  readonly byKind: Readonly<Record<DialogueSuggestionKind, number>>;
  readonly byStatus: Readonly<Record<DialogueSuggestionStatus, number>>;
  readonly pendingCount: number;
  /** 말투 카드 참조가 붙은 제안 수. */
  readonly withVoiceCardCount: number;
}

/** 종류·상태별 집계. */
export function summarizeDialogueSuggestions(
  suggestions: readonly DialogueSuggestion[],
): DialogueSuggestionSummary {
  const byKind: Record<DialogueSuggestionKind, number> = { dialogue: 0, narration: 0 };
  const byStatus: Record<DialogueSuggestionStatus, number> = {
    pending: 0,
    accepted: 0,
    rejected: 0,
    "partially-accepted": 0,
  };
  let withVoiceCardCount = 0;
  for (const suggestion of suggestions) {
    byKind[suggestion.kind] += 1;
    byStatus[suggestion.status] += 1;
    if (suggestion.voiceCardRef) withVoiceCardCount += 1;
  }
  return {
    total: suggestions.length,
    byKind,
    byStatus,
    pendingCount: byStatus.pending,
    withVoiceCardCount,
  };
}
