/**
 * 캐릭터 모델 학습 기반 모델 (골격).
 *
 * 실제 학습 실행, 외부 API 호출, 비용 차감은 이 파일에 없다.
 * 자격 확인, 권리 고지 동의, 비용 견적(추정치 표기), 작업 상태 전이만 다룬다.
 * 실행 연결은 자격·비용·권리 정책이 확정된 뒤 별도 작업으로 한다.
 */

export type CharacterTrainingJobState =
  | "draft"
  | "eligibility-check"
  | "awaiting-consent"
  | "ready"
  | "queued"
  | "training"
  | "review"
  | "completed"
  | "failed"
  | "cancelled";

export interface CharacterTrainingDataset {
  readonly characterId: string;
  /** 정체성 앵커(고정 특징) 참조. 없으면 학습 대상이 아니다. */
  readonly identityAnchorId: string | null;
  readonly imageCount: number;
  /** 사용자가 권리를 가진 이미지인지 선언했는지. */
  readonly rightsDeclared: boolean;
  /** 실존 인물 이미지 포함 여부. 포함이면 별도 동의가 필요하다. */
  readonly includesRealPerson: boolean;
  readonly realPersonConsent: boolean;
}

export const CHARACTER_TRAINING_MIN_IMAGES = 12;
export const CHARACTER_TRAINING_MAX_IMAGES = 200;

export type CharacterTrainingBlocker =
  | "missing-identity-anchor"
  | "too-few-images"
  | "too-many-images"
  | "rights-not-declared"
  | "real-person-consent-missing";

export interface CharacterTrainingEligibility {
  readonly eligible: boolean;
  readonly blockers: readonly CharacterTrainingBlocker[];
}

export function checkCharacterTrainingEligibility(
  dataset: CharacterTrainingDataset,
): CharacterTrainingEligibility {
  const blockers: CharacterTrainingBlocker[] = [];
  if (!dataset.identityAnchorId) blockers.push("missing-identity-anchor");
  if (!Number.isFinite(dataset.imageCount) || dataset.imageCount < CHARACTER_TRAINING_MIN_IMAGES) {
    blockers.push("too-few-images");
  }
  if (dataset.imageCount > CHARACTER_TRAINING_MAX_IMAGES) blockers.push("too-many-images");
  if (!dataset.rightsDeclared) blockers.push("rights-not-declared");
  if (dataset.includesRealPerson && !dataset.realPersonConsent) {
    blockers.push("real-person-consent-missing");
  }
  return { eligible: blockers.length === 0, blockers };
}

/** 권리 고지 항목. 전부 확인해야 ready로 넘어간다. */
export const CHARACTER_TRAINING_NOTICES = [
  "own-rights-only",
  "no-third-party-style-copy",
  "training-data-not-shared",
  "deletion-on-request",
  "output-rights-stay-with-creator",
] as const;
export type CharacterTrainingNotice = (typeof CHARACTER_TRAINING_NOTICES)[number];

export function hasAcknowledgedAllNotices(
  acknowledged: readonly CharacterTrainingNotice[],
): boolean {
  const set = new Set(acknowledged);
  return CHARACTER_TRAINING_NOTICES.every((notice) => set.has(notice));
}

export interface CharacterTrainingCostEstimate {
  /** 추정치임을 화면에 그대로 표기한다. 확정 비용이 아니다. */
  readonly kind: "estimate";
  readonly credits: number;
  readonly imageCount: number;
  readonly steps: number;
}

/** 이미지 수와 단계 수로 견적을 낸다. 실제 단가는 정책 확정 후 교체한다. */
export function estimateCharacterTrainingCost(input: {
  readonly imageCount: number;
  readonly steps?: number;
}): CharacterTrainingCostEstimate {
  const imageCount = Math.max(0, Math.trunc(input.imageCount) || 0);
  const steps = Math.min(4000, Math.max(100, Math.trunc(input.steps ?? 1000) || 1000));
  const credits = Math.ceil((imageCount * steps) / 500);
  return { kind: "estimate", credits, imageCount, steps };
}

const TRANSITIONS: Readonly<Record<CharacterTrainingJobState, readonly CharacterTrainingJobState[]>> = {
  draft: ["eligibility-check", "cancelled"],
  "eligibility-check": ["awaiting-consent", "draft", "cancelled"],
  "awaiting-consent": ["ready", "draft", "cancelled"],
  ready: ["queued", "cancelled"],
  queued: ["training", "cancelled", "failed"],
  training: ["review", "failed", "cancelled"],
  review: ["completed", "draft"],
  completed: [],
  failed: ["draft"],
  cancelled: ["draft"],
};

export function canTransitionCharacterTraining(
  from: CharacterTrainingJobState,
  to: CharacterTrainingJobState,
): boolean {
  return TRANSITIONS[from].includes(to);
}

/** ready 진입 조건: 자격 통과 + 고지 전부 확인. 하나라도 빠지면 막힌 이유를 돌려준다. */
export function characterTrainingReadyGate(input: {
  readonly dataset: CharacterTrainingDataset;
  readonly acknowledged: readonly CharacterTrainingNotice[];
}): { readonly ready: boolean; readonly blockers: readonly (CharacterTrainingBlocker | "notices-not-acknowledged")[] } {
  const eligibility = checkCharacterTrainingEligibility(input.dataset);
  const blockers: (CharacterTrainingBlocker | "notices-not-acknowledged")[] = [...eligibility.blockers];
  if (!hasAcknowledgedAllNotices(input.acknowledged)) blockers.push("notices-not-acknowledged");
  return { ready: blockers.length === 0, blockers };
}
