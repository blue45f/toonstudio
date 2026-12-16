import type { StudioAiJobStatus, StudioAiPrivacyClass } from "../studio-ai-job";

/**
 * 생성 후보 비교·채택, 생성 상태, 안전·신뢰 안내의 표시 규칙을 한곳에서 정한다.
 * 패널마다 문구와 버튼 조건을 따로 만들지 않도록 순수 모델로 두고 화면은 이 결과만 그린다.
 */

/** 크레딧 단가 정본. 금액을 함께 보일 때만 쓴다. */
export const STUDIO_CREDIT_KRW = 10;

export function formatStudioCredits(credits: number): string {
  const safe = Number.isFinite(credits) ? Math.max(0, credits) : 0;
  const won = Math.round(safe * STUDIO_CREDIT_KRW).toLocaleString("ko-KR");
  return `${safe.toLocaleString("ko-KR")} C · ₩${won}`;
}

/* 후보 비교·채택 */

export type StudioCandidateDecision = "adopt" | "hold" | "regenerate";
export type StudioCandidateDecisionMap = Readonly<Record<string, StudioCandidateDecision>>;

export interface StudioGenerationCandidateOption {
  readonly id: string;
  readonly label: string;
  readonly detail?: string;
}

export interface StudioCandidateComparisonRow {
  readonly candidate: StudioGenerationCandidateOption;
  readonly index: number;
  readonly decision: StudioCandidateDecision | null;
}

export type StudioCandidateNextAction = "approve-adopted" | "regenerate" | "decide";

export interface StudioCandidateComparison {
  readonly rows: readonly StudioCandidateComparisonRow[];
  readonly adoptedId: string | null;
  readonly counts: Readonly<Record<StudioCandidateDecision | "undecided", number>>;
  /** 채택안이 있으면 승인 흐름으로 넘길 수 있다. */
  readonly approvalReady: boolean;
  readonly nextAction: StudioCandidateNextAction;
  readonly summaryKo: string;
}

const DECISION_LABEL_KO: Record<StudioCandidateDecision, string> = {
  adopt: "채택",
  hold: "보류",
  regenerate: "재생성",
};

export function studioCandidateDecisionLabelKo(decision: StudioCandidateDecision): string {
  return DECISION_LABEL_KO[decision];
}

/**
 * 결정 하나를 적용한 새 맵을 돌려준다.
 * 채택은 후보 중 하나만 남고, 같은 결정을 다시 누르면 해제된다.
 */
export function applyStudioCandidateDecision(
  decisions: StudioCandidateDecisionMap,
  candidateId: string,
  decision: StudioCandidateDecision,
): StudioCandidateDecisionMap {
  const next: Record<string, StudioCandidateDecision> = { ...decisions };
  if (next[candidateId] === decision) {
    delete next[candidateId];
    return Object.freeze(next);
  }
  if (decision === "adopt") {
    for (const [id, value] of Object.entries(next)) {
      if (value === "adopt") delete next[id];
    }
  }
  next[candidateId] = decision;
  return Object.freeze(next);
}

export function buildStudioCandidateComparison(
  candidates: readonly StudioGenerationCandidateOption[],
  decisions: StudioCandidateDecisionMap,
): StudioCandidateComparison {
  const seen = new Set<string>();
  const rows: StudioCandidateComparisonRow[] = [];
  for (const candidate of candidates) {
    if (seen.has(candidate.id)) continue;
    seen.add(candidate.id);
    rows.push({ candidate, index: rows.length, decision: decisions[candidate.id] ?? null });
  }
  const counts = { adopt: 0, hold: 0, regenerate: 0, undecided: 0 };
  let adoptedId: string | null = null;
  for (const row of rows) {
    if (row.decision === null) counts.undecided += 1;
    else counts[row.decision] += 1;
    if (row.decision === "adopt") adoptedId = row.candidate.id;
  }
  const approvalReady = adoptedId !== null;
  const nextAction: StudioCandidateNextAction = approvalReady
    ? "approve-adopted"
    : counts.regenerate > 0 && counts.undecided === 0
      ? "regenerate"
      : "decide";
  const summaryKo = approvalReady
    ? "채택안 1건 · 승인하면 원고에 반영할 수 있어요"
    : `채택 ${counts.adopt} · 보류 ${counts.hold} · 재생성 ${counts.regenerate} · 미결정 ${counts.undecided}`;
  return { rows, adoptedId, counts, approvalReady, nextAction, summaryKo };
}

/* 생성 상태 */

export type StudioGenerationPhase =
  | "waiting"
  | "running"
  | "review"
  | "done"
  | "failed"
  | "cancelled";

export interface StudioGenerationStatusInput {
  readonly status: StudioAiJobStatus;
  readonly progress: number;
  readonly error?: { readonly code: string; readonly message: string } | null;
  readonly estimatedCredits?: number;
  /** 실제로 차감된 크레딧. 모르면 비워 둔다. 예상값으로 환불액을 단정하지 않는다. */
  readonly chargedCredits?: number | null;
}

export interface StudioGenerationStatusView {
  readonly phase: StudioGenerationPhase;
  readonly labelKo: string;
  readonly tone: "accent" | "warn" | "bad" | "good" | "muted";
  /** 진행률을 숫자로 보일 수 있을 때만 채운다. 대기 중에는 null이다. */
  readonly progressPercent: number | null;
  readonly failureReasonKo: string | null;
  /** 실패 시 자동 환불 안내. 실패가 아니면 null이다. */
  readonly refundNoticeKo: string | null;
  readonly canRetry: boolean;
  readonly canCancel: boolean;
  readonly hintKo: string;
}

function clampPercent(progress: number): number {
  if (!Number.isFinite(progress)) return 0;
  return Math.round(Math.max(0, Math.min(1, progress)) * 100);
}

function refundNotice(input: StudioGenerationStatusInput): string {
  const charged = input.chargedCredits;
  if (typeof charged === "number" && charged > 0) {
    return `차감된 ${formatStudioCredits(charged)}은 자동 환불돼요.`;
  }
  if (charged === 0) return "차감된 크레딧이 없어요.";
  if ((input.estimatedCredits ?? 0) > 0) {
    return "차감된 크레딧이 있으면 자동 환불돼요.";
  }
  return "차감된 크레딧이 없어요.";
}

export function buildStudioGenerationStatusView(
  input: StudioGenerationStatusInput,
): StudioGenerationStatusView {
  const base = {
    failureReasonKo: null,
    refundNoticeKo: null,
    canRetry: false,
    canCancel: false,
  } as const;
  switch (input.status) {
    case "draft":
      return { ...base, phase: "waiting", labelKo: "요청 준비", tone: "muted", progressPercent: null, canCancel: true, hintKo: "아직 시작하지 않았어요." };
    case "awaiting-confirmation":
      return { ...base, phase: "waiting", labelKo: "확인 필요", tone: "warn", progressPercent: null, canCancel: true, hintKo: "확인하면 생성을 시작해요." };
    case "queued":
      return { ...base, phase: "waiting", labelKo: "처리 대기", tone: "accent", progressPercent: null, canCancel: true, hintKo: "순서가 오면 자동으로 시작해요." };
    case "running":
      return { ...base, phase: "running", labelKo: "생성 중", tone: "accent", progressPercent: clampPercent(input.progress), canCancel: true, hintKo: "끝나면 후보를 나란히 보여줘요." };
    case "preview-ready":
      return { ...base, phase: "review", labelKo: "후보 확인", tone: "warn", progressPercent: 100, canRetry: true, canCancel: true, hintKo: "후보를 비교해 채택안을 고르세요." };
    case "approved":
      return { ...base, phase: "review", labelKo: "적용 준비", tone: "good", progressPercent: 100, canRetry: true, canCancel: true, hintKo: "승인한 결과를 원고에 반영할 수 있어요." };
    case "applied":
      return { ...base, phase: "done", labelKo: "적용됨", tone: "good", progressPercent: 100, hintKo: "원고에 반영했어요." };
    case "failed":
      return {
        phase: "failed",
        labelKo: "생성 실패",
        tone: "bad",
        progressPercent: null,
        failureReasonKo: input.error ? `${input.error.message} (${input.error.code})` : "이유를 확인하지 못했어요.",
        refundNoticeKo: refundNotice(input),
        canRetry: true,
        canCancel: true,
        hintKo: "결과는 원고에 적용되지 않았어요. 다시 생성하면 새 작업으로 시작해요.",
      };
    case "cancelled":
      return { ...base, phase: "cancelled", labelKo: "취소됨", tone: "muted", progressPercent: null, hintKo: "취소한 작업은 원고에 적용되지 않았어요." };
  }
}

/* 안전·신뢰 표면 */

export interface StudioGenerationTrustItem {
  readonly id: "prompt-safety" | "training" | "provenance";
  readonly labelKo: string;
  readonly detailKo: string;
  readonly state: "ok" | "notice";
}

export function buildStudioGenerationTrustSurface(input: {
  readonly privacy: StudioAiPrivacyClass;
}): readonly StudioGenerationTrustItem[] {
  const external = input.privacy !== "local";
  return [
    {
      id: "prompt-safety",
      labelKo: "프롬프트 안전 점검",
      detailKo: "생성 전에 점검해요. 걸리면 만들지 않고 이유를 알려줘요.",
      state: "ok",
    },
    {
      id: "training",
      labelKo: "학습 미사용",
      detailKo: external
        ? "전송한 입력은 모델 학습에 쓰지 않아요."
        : "기기 안에서 처리해요. 입력은 학습에 쓰지 않아요.",
      state: external ? "notice" : "ok",
    },
    {
      id: "provenance",
      labelKo: "AI 출처 표시",
      detailKo: "채택한 결과에 출처 표시가 남아요. 내보낼 때도 유지돼요.",
      state: "ok",
    },
  ];
}
