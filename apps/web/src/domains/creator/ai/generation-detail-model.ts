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
  /** 해석을 마친 미리보기 이미지 URL. 없으면 카드가 대체 표시를 그린다. */
  readonly previewUrl?: string | null;
}

/**
 * 후보 참조를 미리보기 이미지 URL로 해석한다.
 *
 * 우선순위는 호출부가 따로 준 미리보기 URL, 그다음 참조 자체가 이미지
 * URL인 경우다. `asset-out-1`·`draft-…` 같은 불투명 참조는 URL이 아니므로
 * null을 돌려주고, 카드는 이미지를 지어내지 않고 대체 표시를 그린다.
 * 큐 산출물의 실제 이미지(dataUrl)는 생산자가 후보별 미리보기 URL로 채우고,
 * 텍스트 초안처럼 이미지가 없는 후보는 대체 표시를 그린다.
 *
 * 허용 범위: 래스터 data URL, blob URL, https URL, 같은 출처 경로.
 * SVG data URL(활성 문서), http 외부 주소, 그 밖의 스킴은 막는다.
 */
const SAFE_PREVIEW_DATA_MIME_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
  "image/avif",
]);

export function resolveStudioCandidatePreviewUrl(
  ref: string,
  previewUrl?: string | null,
  currentOrigin: string | null =
    typeof window === "undefined" ? null : window.location.origin,
): string | null {
  for (const value of [previewUrl, ref]) {
    const resolved = admitStudioCandidatePreviewUrl(value, currentOrigin);
    if (resolved) return resolved;
  }
  return null;
}

function admitStudioCandidatePreviewUrl(
  value: string | null | undefined,
  currentOrigin: string | null,
): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed !== value) return null;
  if (trimmed.startsWith("data:")) {
    const commaIndex = trimmed.indexOf(",");
    if (commaIndex <= "data:".length || commaIndex > 256) return null;
    const headerParts = trimmed
      .slice("data:".length, commaIndex)
      .split(";")
      .map((part) => part.trim().toLowerCase());
    return SAFE_PREVIEW_DATA_MIME_TYPES.has(headerParts[0] ?? "")
      && headerParts.slice(1).includes("base64")
      && commaIndex < trimmed.length - 1
      ? trimmed
      : null;
  }
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) return trimmed;
  try {
    const url = new URL(trimmed);
    if (url.protocol === "https:") return url.href;
    if (
      (url.protocol === "blob:" || url.protocol === "http:")
      && currentOrigin !== null
      && url.origin === currentOrigin
    ) {
      return url.href;
    }
  } catch {
    // URL이 아닌 불투명 참조는 미리보기 없음으로 둔다.
  }
  return null;
}

/**
 * 작업 미리보기의 결과 참조 목록을 후보 카드 입력으로 바꾼다.
 * `previewUrlByRef`는 자산 보관함처럼 참조를 따로 해석하는 호출부용이다.
 */
export function studioCandidateOptionsFromOutputRefs(
  outputRefs: readonly string[],
  options: {
    readonly outputPreviewUrls?: readonly (string | null | undefined)[];
    readonly previewUrlByRef?: Readonly<Record<string, string | null | undefined>>;
  } = {},
): readonly StudioGenerationCandidateOption[] {
  return outputRefs.map((ref, index) => ({
    id: ref,
    label: `후보 ${index + 1}`,
    previewUrl: resolveStudioCandidatePreviewUrl(
      ref,
      options.previewUrlByRef?.[ref] ?? options.outputPreviewUrls?.[index],
    ),
  }));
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

/**
 * 정산 데이터. 서버 정산·환불 결과에서 온 값만 넣는다.
 * 서버 텍스트 완료는 정산 영수증을 내려주고 생산자가 이 값으로 채운다.
 * 값이 없으면 금액 숫자를 표시하지 않는다. 예상 크레딧으로 대신하지 않는다.
 */
/**
 * 서버 정산 영수증을 화면 정산 데이터로 바꾼다.
 * released는 예약액을 돌려준 것이고, unknown은 금액을 만들지 않는다.
 */
export function studioSettlementFromBillingReceipt(receipt: {
  readonly status: "not_charged" | "captured" | "released" | "unknown";
  readonly reservedCredits: number;
  readonly chargedCredits: number | null;
} | null | undefined): StudioGenerationSettlement | undefined {
  if (!receipt) return undefined;
  switch (receipt.status) {
    case "captured":
      return { chargedCredits: receipt.chargedCredits, refundedCredits: 0 };
    case "released":
      return { chargedCredits: 0, refundedCredits: receipt.reservedCredits };
    case "not_charged":
      return { chargedCredits: 0, refundedCredits: 0 };
    case "unknown":
      return { chargedCredits: null, refundedCredits: null };
  }
}

export interface StudioGenerationSettlement {
  /** 실제로 차감된 크레딧. 모르면 비워 둔다. */
  readonly chargedCredits?: number | null;
  /** 실제로 돌려준 크레딧. 환불이 끝나기 전에는 비워 둔다. */
  readonly refundedCredits?: number | null;
}

export interface StudioGenerationStatusInput extends StudioGenerationSettlement {
  readonly status: StudioAiJobStatus;
  readonly progress: number;
  readonly error?: { readonly code: string; readonly message: string } | null;
  readonly estimatedCredits?: number;
}

/** 숫자로 보일 수 있는 환불 금액. 정산 데이터가 없으면 만들지 않는다. */
export interface StudioGenerationRefundAmount {
  readonly credits: number;
  readonly krw: number;
  /** refunded는 돌려준 금액, pending은 차감액 기준 환불 예정 금액이다. */
  readonly state: "refunded" | "pending";
  readonly labelKo: string;
  readonly amountKo: string;
}

export interface StudioGenerationStatusView {
  readonly phase: StudioGenerationPhase;
  readonly labelKo: string;
  readonly tone: "accent" | "warn" | "bad" | "good" | "muted";
  /** 진행률을 숫자로 보일 수 있을 때만 채운다. 대기 중에는 null이다. */
  readonly progressPercent: number | null;
  readonly failureReasonKo: string | null;
  /** 실패·취소 시 자동 환불 안내. 해당 없으면 null이다. */
  readonly refundNoticeKo: string | null;
  /** 정산 데이터가 있을 때만 채우는 환불 금액 숫자. 없으면 null이다. */
  readonly refund: StudioGenerationRefundAmount | null;
  readonly canRetry: boolean;
  readonly canCancel: boolean;
  readonly hintKo: string;
}

function clampPercent(progress: number): number {
  if (!Number.isFinite(progress)) return 0;
  return Math.round(Math.max(0, Math.min(1, progress)) * 100);
}

function positiveCredits(value: number | null | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;
}

function refundAmount(input: StudioGenerationStatusInput): StudioGenerationRefundAmount | null {
  const refunded = positiveCredits(input.refundedCredits);
  if (refunded !== null) {
    return {
      credits: refunded,
      krw: Math.round(refunded * STUDIO_CREDIT_KRW),
      state: "refunded",
      labelKo: "환불",
      amountKo: formatStudioCredits(refunded),
    };
  }
  const charged = positiveCredits(input.chargedCredits);
  if (charged !== null) {
    return {
      credits: charged,
      krw: Math.round(charged * STUDIO_CREDIT_KRW),
      state: "pending",
      labelKo: "환불 예정",
      amountKo: formatStudioCredits(charged),
    };
  }
  return null;
}

function refundNotice(input: StudioGenerationStatusInput): string {
  const refund = refundAmount(input);
  if (refund?.state === "refunded") return `${refund.amountKo}을 돌려줬어요.`;
  if (refund?.state === "pending") {
    return `차감된 ${refund.amountKo}은 자동 환불돼요.`;
  }
  if (input.chargedCredits === 0 || input.refundedCredits === 0) {
    return "차감된 크레딧이 없어요.";
  }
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
    refund: null,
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
        refund: refundAmount(input),
        canRetry: true,
        canCancel: true,
        hintKo: "결과는 원고에 적용되지 않았어요. 다시 생성하면 새 작업으로 시작해요.",
      };
    case "cancelled": {
      // 취소는 환불 대상이 아닐 수 있다. 실제로 돌려준 금액이 있을 때만 보인다.
      const refunded = positiveCredits(input.refundedCredits);
      return {
        ...base,
        phase: "cancelled",
        labelKo: "취소됨",
        tone: "muted",
        progressPercent: null,
        refundNoticeKo: refunded === null ? null : refundNotice(input),
        refund: refunded === null ? null : refundAmount(input),
        hintKo: "취소한 작업은 원고에 적용되지 않았어요.",
      };
    }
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
