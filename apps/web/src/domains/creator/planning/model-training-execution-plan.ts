/**
 * 커스텀 화풍·캐릭터 모델 학습 실행 골격.
 * 계획과 승인 뒤에 실행 단계가 오는 모양만 세운다. 학습 자체는 서버
 * 처리가 필요하고, 비용·권리·삭제 정책이 확정되기 전에는 실행하지
 * 않는다. 단가가 없으면 견적을 지어내지 않는다.
 */

export type ModelTrainingTarget = "style" | "character";

export const MODEL_TRAINING_TARGET_LABELS: Readonly<Record<ModelTrainingTarget, string>> = {
  style: "화풍 모델",
  character: "캐릭터 모델",
};

export type ModelTrainingStage =
  | "plan" | "approval" | "queued" | "training" | "evaluation" | "ready" | "deleted";

export const MODEL_TRAINING_STAGE_LABELS: Readonly<Record<ModelTrainingStage, string>> = {
  plan: "계획",
  approval: "승인",
  queued: "대기",
  training: "학습",
  evaluation: "평가",
  ready: "사용 가능",
  deleted: "삭제됨",
};

export interface ModelTrainingDeletionPolicy {
  /** 학습 데이터 보관 일수. 정책 확정 전이면 null. */
  readonly trainingDataRetentionDays: number | null;
  readonly deleteModelOnRequest: boolean;
  readonly deleteTrainingDataOnRequest: boolean;
  readonly summaryKo: string;
}

export function buildModelTrainingDeletionPolicy(input: {
  readonly trainingDataRetentionDays?: number | null;
  readonly deleteModelOnRequest?: boolean;
  readonly deleteTrainingDataOnRequest?: boolean;
}): ModelTrainingDeletionPolicy {
  const days = input.trainingDataRetentionDays != null
    && Number.isSafeInteger(input.trainingDataRetentionDays)
    && input.trainingDataRetentionDays >= 0
    ? input.trainingDataRetentionDays
    : null;
  return {
    trainingDataRetentionDays: days,
    deleteModelOnRequest: input.deleteModelOnRequest === true,
    deleteTrainingDataOnRequest: input.deleteTrainingDataOnRequest === true,
    summaryKo: days === null
      ? "학습 데이터 보관 기간이 아직 정해지지 않았어요."
      : `학습 데이터는 ${days}일 보관해요.`,
  };
}

export interface ModelTrainingExecutionPlan {
  readonly target: ModelTrainingTarget;
  readonly referenceCount: number;
  readonly estimatedCredits: number | null;
  readonly stage: ModelTrainingStage;
  readonly blockersKo: readonly string[];
  readonly requiresApproval: true;
  readonly summaryKo: string;
}

export function buildModelTrainingExecutionPlan(input: {
  readonly target: ModelTrainingTarget;
  readonly referenceCount: number;
  /** 참조 자료 권리 확인(본인 작품이거나 사용 허락을 받았는지). */
  readonly rightsConfirmed: boolean;
  readonly deletionPolicy: ModelTrainingDeletionPolicy;
  readonly unitCreditPerReference?: number | null;
  readonly approved?: boolean;
}): ModelTrainingExecutionPlan {
  const referenceCount = Number.isSafeInteger(input.referenceCount)
    ? Math.max(0, input.referenceCount)
    : 0;
  const unit = input.unitCreditPerReference != null
    && Number.isFinite(input.unitCreditPerReference)
    && input.unitCreditPerReference > 0
    ? input.unitCreditPerReference
    : null;
  const blockersKo: string[] = [];
  if (referenceCount === 0) blockersKo.push("참조 자료");
  if (!input.rightsConfirmed) blockersKo.push("참조 자료 권리 확인");
  if (input.deletionPolicy.trainingDataRetentionDays === null) {
    blockersKo.push("학습 데이터 보관·삭제 정책");
  }
  if (unit === null) blockersKo.push("학습 비용 단가");
  if (input.approved !== true) blockersKo.push("실행 승인");
  return {
    target: input.target,
    referenceCount,
    estimatedCredits: unit === null ? null : Math.ceil(unit * referenceCount),
    stage: blockersKo.length === 0 ? "queued" : "plan",
    blockersKo,
    requiresApproval: true,
    summaryKo: blockersKo.length === 0
      ? `${MODEL_TRAINING_TARGET_LABELS[input.target]} 학습 대기 단계예요. 서버 실행은 승인 게이트 뒤에서 해요.`
      : `${MODEL_TRAINING_TARGET_LABELS[input.target]} 학습은 아직 실행할 수 없어요. 남은 것: ${blockersKo.join(", ")}`,
  };
}
