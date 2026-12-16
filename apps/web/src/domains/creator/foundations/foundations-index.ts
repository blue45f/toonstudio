/**
 * 여정 밖·고비용 후속 기반 모델 색인.
 *
 * 전부 골격이다: 실행, 결제, 외부 호출, 자격 증명 보관은 포함하지 않는다.
 * 각 모델의 연결 조건은 docs/features/high-cost-foundations.md에 적는다.
 */
export { CHARACTER_TRAINING_MIN_IMAGES, CHARACTER_TRAINING_MAX_IMAGES, checkCharacterTrainingEligibility, CHARACTER_TRAINING_NOTICES, hasAcknowledgedAllNotices, estimateCharacterTrainingCost, canTransitionCharacterTraining, characterTrainingReadyGate } from "./character-model-training";
export type { CharacterTrainingJobState, CharacterTrainingDataset, CharacterTrainingBlocker, CharacterTrainingEligibility, CharacterTrainingNotice, CharacterTrainingCostEstimate } from "./character-model-training";
export { validateExternalPublishDraft, canTransitionExternalPublish, createDryRunOnlyAdapter } from "./external-publish";
export type { ExternalPublishTargetKind, ExternalPublishTarget, ExternalPublishDraft, ExternalPublishBlocker, ExternalPublishJobState, ExternalPublishAdapter } from "./external-publish";
export { frameAnimationDurationSeconds, validateFrameAnimationTimeline, onionSkinFrameIds, formatShotDuration } from "./frame-animation";
export type { FrameCameraMove, AnimationFrame, FrameAnimationTimeline, FrameAnimationValidation } from "./frame-animation";
export { POSE_SCAN_LIMITS, POSE_SCAN_MIN_CONFIDENCE, POSE_SCAN_CORE_JOINTS, validatePoseScanDraft, canTransitionPoseScan, poseScanConfirmGate } from "./pose-scanner";
export type { PoseScanState, PoseScanLimit, PoseLandmark, PoseScanDraft, PoseScanValidation } from "./pose-scanner";
export { PRINT_SPECS, requiredPrintPixels, checkPrintPage, buildPrintSubmissionPackage } from "./print-intake";
export type { PrintSpec, PrintPageCheck, PrintIssueKind, PrintIssue, PrintSubmissionPackage } from "./print-intake";
export { SERIAL_MAX_GENRES, SERIAL_MIN_SYNOPSIS_LENGTH, serialWorkPublishBlockers, serialEpisodePublishGate, canTransitionSerialEpisode, sortScheduledEpisodes } from "./serial-platform";
export type { SerialWorkState, SerialEpisodeState, SerialAgeRating, SerialWork, SerialEpisode, SerialPublishBlocker } from "./serial-platform";
export { SHORTFORM_TARGET_SECONDS, SHORTFORM_BASE_CUT_SECONDS, SHORTFORM_DIALOGUE_CUT_SECONDS, planShortformConversion, SHORTFORM_CAPTION_SAFE_BOTTOM_RATIO, SHORTFORM_CAPTION_SAFE_TOP_RATIO, shortformCaptionBand } from "./shortform-conversion";
export type { ShortformSourceCut, ShortformPlanItem, ShortformPlan } from "./shortform-conversion";
export { SUBSCRIPTION_PLAN_TIERS, SUBSCRIPTION_MONTHLY_DOWNLOAD_LIMIT, decideMaterialAccess, licenseCoversUse } from "./subscription-material-market";
export type { SubscriptionPlanTierId, MaterialLicenseScope, SubscriptionMaterial, MaterialEntitlement, MaterialAccessDecision } from "./subscription-material-market";

export const HIGH_COST_FOUNDATION_MODULES = [
  { id: "character-model-training", label: "캐릭터 모델 학습", gate: "자격·비용·권리 정책 확정" },
  { id: "pose-scanner", label: "포즈 스캐너", gate: "추정 실행과 서버 전송 정책 확정" },
  { id: "subscription-material-market", label: "구독 소재 마켓", gate: "과금 결정과 사업자등록" },
  { id: "serial-platform", label: "연재 플랫폼", gate: "공개 정책과 독자 지표 범위 확정" },
  { id: "print-intake", label: "인쇄 입고", gate: "인쇄소 규격·제출 방식 확정" },
  { id: "frame-animation", label: "프레임 애니메이션", gate: "재생·렌더링 범위 확정" },
  { id: "shortform-conversion", label: "숏폼 변환", gate: "영상 렌더링 비용 확정" },
  { id: "external-publish", label: "외부 게시 연동", gate: "자격 증명 보관 방식 확정" },
] as const;
