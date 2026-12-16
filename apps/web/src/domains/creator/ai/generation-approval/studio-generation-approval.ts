import type { StudioAiSkillId } from "../../studio-ai-job";

import { STUDIO_AI_QUEUE_SKILL_META } from "../studio-ai-generation-queue-artifacts";

/**
 * 생성 승인 게이트의 순수 모델.
 *
 * 큰 생성 작업은 시작 전에 견적(작업 종류·컷 수·예상 크레딧)을 보여 주고
 * 승인을 받은 뒤에만 시작한다. 작은 작업은 승인 단계 없이 바로 시작한다.
 * 이 모듈은 견적 계산과 상태 전이만 맡는다. 실제 크레딧 차감·환불 경로는
 * 건드리지 않으며, 실패 시 자동 환불은 안내 문구로만 알린다.
 */

/** 크레딧 예정 단가(원). 화면 표기는 "예정 단가 10원/C"로 맞춘다. */
export const STUDIO_CREDIT_KRW = 10;

/** 생성 실패 시 자동 환불 안내. 차감·환불 실행 자체는 이 모듈 밖의 일이다. */
export const GENERATION_REFUND_NOTICE_KO =
  "생성이 실패하면 차감된 크레딧은 자동으로 돌아와요.";

export interface GenerationEstimate {
  readonly kind: StudioAiSkillId;
  readonly labelKo: string;
  readonly cutCount: number;
  readonly creditsPerCut: number;
  readonly totalCredits: number;
  /** 예정 단가 10원/C로 환산한 금액. 실제 청구액이 아니다. */
  readonly totalKrw: number;
  readonly refundNoticeKo: string;
}

function requireCount(value: number, name: string): number {
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`${name} must be a non-negative integer.`);
  }
  return value;
}

/**
 * 생성 작업 견적을 계산한다.
 * 컷당 크레딧을 주지 않으면 작업 종류의 기본값(STUDIO_AI_QUEUE_SKILL_META)을 쓴다.
 */
export function estimateGeneration(input: {
  readonly kind: StudioAiSkillId;
  readonly cutCount?: number;
  readonly creditsPerCut?: number;
}): GenerationEstimate {
  const meta = STUDIO_AI_QUEUE_SKILL_META[input.kind];
  const cutCount = requireCount(input.cutCount ?? 1, "cutCount");
  const creditsPerCut = requireCount(
    input.creditsPerCut ?? meta.defaultCredits,
    "creditsPerCut",
  );
  const totalCredits = cutCount * creditsPerCut;
  return Object.freeze({
    kind: input.kind,
    labelKo: meta.labelKo,
    cutCount,
    creditsPerCut,
    totalCredits,
    totalKrw: totalCredits * STUDIO_CREDIT_KRW,
    refundNoticeKo: GENERATION_REFUND_NOTICE_KO,
  });
}

export interface GenerationApprovalPolicy {
  /** 이 크레딧까지는 승인 없이 바로 시작한다. */
  readonly maxCreditsWithoutApproval: number;
  /** 이 컷 수까지는 승인 없이 바로 시작한다. */
  readonly maxCutsWithoutApproval: number;
}

/**
 * 기본 임계값. 예상 20크레딧(약 200원) 또는 8컷을 넘으면 승인을 받는다.
 * 호출 쪽 사정에 맞게 정책 값을 넘겨 조정할 수 있다.
 */
export const DEFAULT_GENERATION_APPROVAL_POLICY: GenerationApprovalPolicy =
  Object.freeze({
    maxCreditsWithoutApproval: 20,
    maxCutsWithoutApproval: 8,
  });

export type GenerationApprovalDecision = "run-now" | "needs-approval";
export type GenerationApprovalReason = "credits-over-threshold" | "cuts-over-threshold";

export interface GenerationApprovalJudgement {
  readonly decision: GenerationApprovalDecision;
  readonly reasons: readonly GenerationApprovalReason[];
}

/** 견적이 임계값을 넘는지 판정한다. 경계값 자체는 바로 시작 쪽이다. */
export function decideGenerationApproval(
  estimate: Pick<GenerationEstimate, "cutCount" | "totalCredits">,
  policy: GenerationApprovalPolicy = DEFAULT_GENERATION_APPROVAL_POLICY,
): GenerationApprovalJudgement {
  requireCount(policy.maxCreditsWithoutApproval, "maxCreditsWithoutApproval");
  requireCount(policy.maxCutsWithoutApproval, "maxCutsWithoutApproval");
  const reasons: GenerationApprovalReason[] = [];
  if (estimate.totalCredits > policy.maxCreditsWithoutApproval) {
    reasons.push("credits-over-threshold");
  }
  if (estimate.cutCount > policy.maxCutsWithoutApproval) {
    reasons.push("cuts-over-threshold");
  }
  return Object.freeze({
    decision: reasons.length > 0 ? "needs-approval" : "run-now",
    reasons: Object.freeze(reasons),
  });
}

export interface GenerationCutPlanItem {
  readonly id: string;
  readonly summary: string;
  readonly included: boolean;
}

export type GenerationCutPlanStatus =
  | "proposed"
  | "approved"
  | "generating"
  | "done"
  | "failed"
  | "rejected";

export interface GenerationCutPlan {
  readonly id: string;
  readonly kind: StudioAiSkillId;
  readonly creditsPerCut: number;
  readonly items: readonly GenerationCutPlanItem[];
  readonly status: GenerationCutPlanStatus;
  /** 승인 시점의 견적 총액. 승인 뒤 계획이 바뀌어도 승인한 금액을 남긴다. */
  readonly approvedTotalCredits?: number;
  readonly failureMessage?: string;
}

export type GenerationCutPlanEvent =
  | { readonly type: "toggle-cut"; readonly cutId: string; readonly included: boolean }
  | { readonly type: "edit-cut"; readonly cutId: string; readonly summary: string }
  | { readonly type: "approve" }
  | { readonly type: "reject" }
  | { readonly type: "start"; readonly policy?: GenerationApprovalPolicy }
  | { readonly type: "complete" }
  | { readonly type: "fail"; readonly message: string }
  | { readonly type: "reopen" };

function requireId(value: string, name: string): string {
  if (value.trim().length === 0 || value.trim() !== value) {
    throw new Error(`${name} must be a non-empty trimmed id.`);
  }
  return value;
}

/** 컷 계획을 제시 상태로 만든다. 모든 컷은 처음에 포함 상태다. */
export function createGenerationCutPlan(input: {
  readonly id: string;
  readonly kind: StudioAiSkillId;
  readonly items: readonly { readonly id: string; readonly summary: string }[];
  readonly creditsPerCut?: number;
}): GenerationCutPlan {
  requireId(input.id, "plan id");
  if (input.items.length === 0) {
    throw new Error("A generation cut plan needs at least one cut.");
  }
  const seen = new Set<string>();
  const items = input.items.map((item) => {
    requireId(item.id, "cut id");
    if (seen.has(item.id)) throw new Error(`Duplicate cut id: ${item.id}`);
    seen.add(item.id);
    const summary = item.summary.trim();
    if (summary.length === 0) throw new Error("Cut summaries must not be empty.");
    return Object.freeze({ id: item.id, summary, included: true });
  });
  return Object.freeze({
    id: input.id,
    kind: input.kind,
    creditsPerCut: requireCount(
      input.creditsPerCut ?? STUDIO_AI_QUEUE_SKILL_META[input.kind].defaultCredits,
      "creditsPerCut",
    ),
    items: Object.freeze(items),
    status: "proposed",
  });
}

/** 포함된 컷만으로 현재 견적을 다시 계산한다. */
export function generationCutPlanEstimate(plan: GenerationCutPlan): GenerationEstimate {
  return estimateGeneration({
    kind: plan.kind,
    cutCount: plan.items.filter((item) => item.included).length,
    creditsPerCut: plan.creditsPerCut,
  });
}

export function generationCutPlanJudgement(
  plan: GenerationCutPlan,
  policy: GenerationApprovalPolicy = DEFAULT_GENERATION_APPROVAL_POLICY,
): GenerationApprovalJudgement {
  return decideGenerationApproval(generationCutPlanEstimate(plan), policy);
}

function assertStatus(
  plan: GenerationCutPlan,
  allowed: readonly GenerationCutPlanStatus[],
  event: string,
): void {
  if (!allowed.includes(plan.status)) {
    throw new Error(`Generation plan event ${event} is not allowed from ${plan.status}.`);
  }
}

function mapCut(
  plan: GenerationCutPlan,
  cutId: string,
  update: (item: GenerationCutPlanItem) => GenerationCutPlanItem,
): GenerationCutPlan {
  if (!plan.items.some((item) => item.id === cutId)) {
    throw new Error(`Unknown cut id: ${cutId}`);
  }
  return Object.freeze({
    ...plan,
    items: Object.freeze(
      plan.items.map((item) => (item.id === cutId ? Object.freeze(update(item)) : item)),
    ),
  });
}

/**
 * 컷 계획 상태 전이: 제시(proposed) → 수정·제외 → 승인(approved) → 생성(generating).
 * 작은 작업은 제시 상태에서 바로 생성으로 갈 수 있고, 큰 작업은 승인을 거쳐야 한다.
 */
export function transitionGenerationCutPlan(
  plan: GenerationCutPlan,
  event: GenerationCutPlanEvent,
): GenerationCutPlan {
  switch (event.type) {
    case "toggle-cut": {
      assertStatus(plan, ["proposed"], event.type);
      return mapCut(plan, event.cutId, (item) => ({ ...item, included: event.included }));
    }
    case "edit-cut": {
      assertStatus(plan, ["proposed"], event.type);
      const summary = event.summary.trim();
      if (summary.length === 0) throw new Error("Cut summaries must not be empty.");
      return mapCut(plan, event.cutId, (item) => ({ ...item, summary }));
    }
    case "approve": {
      assertStatus(plan, ["proposed"], event.type);
      const estimate = generationCutPlanEstimate(plan);
      if (estimate.cutCount === 0) {
        throw new Error("A generation cut plan with no included cuts cannot be approved.");
      }
      return Object.freeze({
        ...plan,
        status: "approved",
        approvedTotalCredits: estimate.totalCredits,
        failureMessage: undefined,
      });
    }
    case "reject": {
      assertStatus(plan, ["proposed", "approved"], event.type);
      return Object.freeze({ ...plan, status: "rejected" });
    }
    case "start": {
      if (plan.status === "proposed") {
        const judgement = generationCutPlanJudgement(plan, event.policy);
        if (judgement.decision === "needs-approval") {
          throw new Error("This generation plan needs approval before it can start.");
        }
        if (generationCutPlanEstimate(plan).cutCount === 0) {
          throw new Error("A generation cut plan with no included cuts cannot start.");
        }
      } else {
        assertStatus(plan, ["approved"], event.type);
      }
      return Object.freeze({ ...plan, status: "generating", failureMessage: undefined });
    }
    case "complete": {
      assertStatus(plan, ["generating"], event.type);
      return Object.freeze({ ...plan, status: "done" });
    }
    case "fail": {
      assertStatus(plan, ["generating"], event.type);
      const message = event.message.trim();
      if (message.length === 0) throw new Error("Generation failures require a message.");
      return Object.freeze({ ...plan, status: "failed", failureMessage: message });
    }
    case "reopen": {
      assertStatus(plan, ["approved", "failed", "rejected"], event.type);
      return Object.freeze({
        ...plan,
        status: "proposed",
        approvedTotalCredits: undefined,
        failureMessage: undefined,
      });
    }
  }
}

export function generationCutPlanStatusLabelKo(status: GenerationCutPlanStatus): string {
  switch (status) {
    case "proposed":
      return "계획 확인";
    case "approved":
      return "승인됨";
    case "generating":
      return "생성 중";
    case "done":
      return "생성 완료";
    case "failed":
      return "생성 실패";
    case "rejected":
      return "거절됨";
  }
}
