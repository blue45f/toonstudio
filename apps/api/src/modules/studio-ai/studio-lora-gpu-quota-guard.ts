import { createHash } from "node:crypto";

import { Inject, Injectable, Optional } from "@nestjs/common";

/**
 * 6중 Fail-Closed Multi-LoRA GPU 과금 방어 및 비동기 작업 승인 가드.
 *
 * 1계층: 배포 단계 게이트(기본 `verification_only`) + 검증 허용 목록
 * 2계층: 인증 멤버십(`pro_verified`/`studio_team`/`enterprise_ip`) + 승격 24시간 쿨다운 + 저사양 표준 큐(<=5/일)
 * 3계층: 사용자별 한도(7일당 학습 1회, 동시 학습 1건, 검증 단계 일일 추론 50회)
 * 4계층: 전역 일간/월간 USD·KRW 하드 예산 서킷 브레이커(초과 직전 Fail-Closed 503 + 로컬 LUT 폴백)
 * 5계층: 전역 동시성 상한(검증 단계 <=2) + 단일 멱등성 키 재전송 영수증 캐시
 * 6계층: 비동기 202 Accepted 작업 + 상업 베이스 모델·권리 BOM·AES-256-GCM·ZDR VRAM 삭제 증적
 */

export type LoraDeploymentStage = "disabled" | "verification_only" | "limited_beta" | "production_open";
export type LoraGuardWorkloadKind = "lora_training" | "lora_inference" | "standard_gpu_queue";
export type LoraAccountTier = "guest" | "free" | "pro_verified" | "studio_team" | "enterprise_ip";
export type LoraFallbackLane = "lane_0_local_lut_free" | "lane_1_cloud_gpu_standard_queue";

export const COMMERCIAL_CLEARED_LORA_BASE_MODELS: ReadonlySet<string> = new Set([
  "flux-1-schnell-apache2",
  "sdxl-base-1.0-creativeml",
  "sd-1.5-creativeml",
  "qwen-image-apache2",
]);

const VERIFIED_LORA_TIERS: ReadonlySet<LoraAccountTier> = new Set([
  "pro_verified", "studio_team", "enterprise_ip",
]);
const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9_.:-]{8,128}$/u;
const SHA256_HEX_PATTERN = /^[a-f0-9]{64}$/u;
const KMS_KEY_ID_PATTERN = /^[a-z0-9][a-z0-9_:/-]{5,95}$/u;

export const POST_UPGRADE_COOLDOWN_MS = 24 * 60 * 60 * 1_000;
export const TRAINING_ROLLING_WINDOW_MS = 7 * 24 * 60 * 60 * 1_000;

export interface LoraRightsBomAttestation {
  readonly artistOwnsTrainingSamples: boolean;
  readonly thirdPartyUnauthorizedMaterialExcluded: boolean;
  readonly licenseId: string;
  readonly sampleCount: number;
  readonly manifestSha256: string;
}

export interface LoraEnvelopeEncryptionMetadata {
  readonly algorithm: "AES-256-GCM" | string;
  readonly kmsKeyId: string;
  readonly wrappedDekPresent: boolean;
  readonly perArtistIsolatedKey: boolean;
}

export interface LoraZdrAttestation {
  readonly zeroDataRetentionConfirmed: boolean;
  readonly gpuVramWipeOnExit: boolean;
  readonly ephemeralDiskPurgeOnExit: boolean;
  readonly providerTrainingOptOut: boolean;
}

export interface LoraGpuAdmissionRequest {
  readonly userId: string;
  readonly accountTier: LoraAccountTier;
  readonly upgradedAtMs?: number | null;
  readonly workloadKind: LoraGuardWorkloadKind;
  readonly idempotencyKey: string;
  readonly baseModelId?: string;
  readonly estimatedCostUsdCents: number;
  readonly estimatedCostKrw: number;
  readonly creditQuote?: number;
  readonly userConfirmedCreditQuote?: boolean;
  readonly lowSpecStandaloneDevice?: boolean;
  readonly rightsBom?: LoraRightsBomAttestation;
  readonly encryption?: LoraEnvelopeEncryptionMetadata;
  readonly zdrPolicy?: LoraZdrAttestation;
}

export interface LoraGpuGuardConfig {
  readonly stage: LoraDeploymentStage;
  readonly loraEnabledForStage: boolean;
  readonly verificationAllowlist: readonly string[];
  readonly maxFreeStandardQueuePerDay: number;
  readonly maxUserTrainingPer7Days: number;
  readonly maxUserConcurrentTraining: number;
  readonly maxUserLoraInferencePerDay: number;
  readonly maxGlobalConcurrentLoraJobs: number;
  readonly globalDailyHardCapUsdCents: number;
  readonly globalDailyHardCapKrw: number;
  readonly globalMonthlyHardCapUsdCents: number;
  readonly globalMonthlyHardCapKrw: number;
  readonly postUpgradeCooldownMs: number;
}

export const DEFAULT_LORA_GPU_GUARD_CONFIG: LoraGpuGuardConfig = Object.freeze({
  stage: "verification_only", loraEnabledForStage: false, verificationAllowlist: Object.freeze([]),
  maxFreeStandardQueuePerDay: 5, maxUserTrainingPer7Days: 1, maxUserConcurrentTraining: 1,
  maxUserLoraInferencePerDay: 50, maxGlobalConcurrentLoraJobs: 2,
  globalDailyHardCapUsdCents: 500, globalDailyHardCapKrw: 7_000,
  globalMonthlyHardCapUsdCents: 5_000, globalMonthlyHardCapKrw: 70_000,
  postUpgradeCooldownMs: POST_UPGRADE_COOLDOWN_MS,
});

export interface AcceptedLoraJobReceipt {
  readonly accepted: true;
  readonly httpStatus: 202;
  readonly jobId: string;
  readonly pollUrl: string;
  readonly workloadKind: LoraGuardWorkloadKind;
  readonly queueLane: "lane_1_cloud_gpu_standard_queue" | "lane_2_cloud_gpu_priority_lora";
  readonly idempotencyKey: string;
  readonly replayedFromIdempotencyCache: boolean;
  readonly estimatedCostUsdCents: number;
  readonly estimatedCostKrw: number;
  readonly estimatedWaitSeconds: number;
  readonly baseModelId: string | null;
  readonly zdrVramWipeEnforced: boolean;
  readonly envelopeEncryptionAlgorithm: "AES-256-GCM" | null;
  readonly remainingFreeStandardQueueToday: number | null;
  readonly createdAtIso: string;
}

export type LoraRejectionCode =
  | "INVALID_REQUEST_INPUT" | "IDEMPOTENCY_KEY_INVALID" | "IDEMPOTENCY_KEY_PAYLOAD_CONFLICT"
  | "LORA_STAGE_DISABLED" | "LORA_VERIFICATION_ALLOWLIST_REQUIRED" | "LORA_VERIFIED_TIER_REQUIRED"
  | "LORA_POST_UPGRADE_COOLDOWN_ACTIVE" | "LORA_QUOTE_CONFIRMATION_REQUIRED"
  | "LORA_BASE_MODEL_NOT_COMMERCIALLY_CLEARED" | "LORA_RIGHTS_BOM_ATTESTATION_REQUIRED"
  | "LORA_ENVELOPE_ENCRYPTION_REQUIRED" | "LORA_ZDR_ATTESTATION_REQUIRED"
  | "STANDARD_QUEUE_DAILY_FREE_CAP_REACHED" | "LORA_USER_WEEKLY_TRAINING_LIMIT"
  | "LORA_USER_CONCURRENT_TRAINING_LIMIT" | "LORA_USER_DAILY_INFERENCE_LIMIT"
  | "LORA_GLOBAL_BUDGET_CIRCUIT_OPEN" | "LORA_GLOBAL_CONCURRENCY_CAP_REACHED";

export interface RejectedLoraJobDecision {
  readonly accepted: false;
  readonly httpStatus: 400 | 403 | 409 | 429 | 503;
  readonly code: LoraRejectionCode;
  readonly circuitBreakerTripped: boolean;
  readonly fallbackLane: LoraFallbackLane;
  readonly retryAfterSeconds: number | null;
  readonly messageKo: string;
}

export type LoraAdmissionResult = AcceptedLoraJobReceipt | RejectedLoraJobDecision;

export interface GlobalBudgetSnapshot {
  readonly utcDay: string;
  readonly utcMonth: string;
  readonly dailySpentUsdCents: number;
  readonly dailySpentKrw: number;
  readonly monthlySpentUsdCents: number;
  readonly monthlySpentKrw: number;
  readonly activeGlobalLoraJobs: number;
  readonly circuitBreakerOpen: boolean;
}

interface ActiveJobRecord {
  readonly jobId: string;
  readonly userId: string;
  readonly workloadKind: LoraGuardWorkloadKind;
  readonly estimatedCostUsdCents: number;
  readonly estimatedCostKrw: number;
  readonly utcDay: string;
  readonly utcMonth: string;
}

const utcDayKey = (nowMs: number): string => new Date(nowMs).toISOString().slice(0, 10);
const utcMonthKey = (nowMs: number): string => new Date(nowMs).toISOString().slice(0, 7);
const isNonNegativeSafeInt = (v: number): boolean => Number.isSafeInteger(v) && v >= 0;

function secondsUntilNextUtcMidnight(nowMs: number): number {
  const d = new Date(nowMs);
  return Math.max(1, Math.ceil((Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1) - nowMs) / 1_000));
}

function computePayloadFingerprint(req: LoraGpuAdmissionRequest): string {
  return createHash("sha256").update(JSON.stringify({
    userId: req.userId, workloadKind: req.workloadKind, baseModelId: req.baseModelId ?? null,
    usd: req.estimatedCostUsdCents, krw: req.estimatedCostKrw,
    samples: req.rightsBom?.sampleCount ?? null, sha: req.rightsBom?.manifestSha256 ?? null,
  })).digest("hex");
}

function reject(
  httpStatus: RejectedLoraJobDecision["httpStatus"],
  code: LoraRejectionCode,
  messageKo: string,
  opts: { readonly circuitBreakerTripped?: boolean; readonly fallbackLane?: LoraFallbackLane; readonly retryAfterSeconds?: number | null } = {},
): RejectedLoraJobDecision {
  return Object.freeze({
    accepted: false, httpStatus, code, messageKo,
    circuitBreakerTripped: opts.circuitBreakerTripped ?? false,
    fallbackLane: opts.fallbackLane ?? "lane_0_local_lut_free",
    retryAfterSeconds: opts.retryAfterSeconds ?? null,
  });
}

export const STUDIO_LORA_GPU_GUARD_CONFIG = Symbol("STUDIO_LORA_GPU_GUARD_CONFIG");

export interface LoraGpuQuotaStatusReport {
  readonly policyId: "six-layer-fail-closed-zero-overage";
  readonly zeroOverageGuarded: true;
  readonly loraTrainingGuarded: true;
  readonly deploymentStage: LoraDeploymentStage;
  readonly loraEnabledForStage: boolean;
  readonly allowlistEnforced: boolean;
  readonly verificationAllowlistCount: number;
  readonly fallbackLane: LoraFallbackLane;
  readonly commerciallyClearedBaseModels: readonly string[];
  readonly limits: {
    readonly maxFreeStandardQueuePerDay: number;
    readonly maxUserTrainingPer7Days: number;
    readonly maxUserConcurrentTraining: number;
    readonly maxUserLoraInferencePerDay: number;
    readonly maxGlobalConcurrentLoraJobs: number;
    readonly globalDailyHardCapUsdCents: number;
    readonly globalDailyHardCapKrw: number;
    readonly globalMonthlyHardCapUsdCents: number;
    readonly globalMonthlyHardCapKrw: number;
    readonly postUpgradeCooldownHours: number;
  };
  readonly budget: GlobalBudgetSnapshot;
  readonly noticeKo: string;
}

const VALID_DEPLOYMENT_STAGES: ReadonlySet<LoraDeploymentStage> = new Set([
  "disabled",
  "verification_only",
  "limited_beta",
  "production_open",
]);

function parsePositiveIntEnv(raw: string | undefined, maxAllowed: number): number | undefined {
  if (!raw?.trim()) return undefined;
  const parsed = Number.parseInt(raw.trim(), 10);
  if (!Number.isSafeInteger(parsed) || parsed <= 0 || parsed > maxAllowed) return undefined;
  return parsed;
}

/**
 * 환경변수에서 LoRA GPU 과금 방어 설정을 Fail-Closed 방식으로 읽는다.
 * 누락·오입력·음수·비정상 상한은 모두 안전한 기본 하드 캡(`DEFAULT_LORA_GPU_GUARD_CONFIG`)으로 잠긴다.
 */
export function resolveLoraGpuGuardConfigFromEnv(
  env: Readonly<Record<string, string | undefined>> = process.env,
): Partial<LoraGpuGuardConfig> {
  const rawStage = env.STUDIO_LORA_DEPLOYMENT_STAGE?.trim() as LoraDeploymentStage | undefined;
  const stage: LoraDeploymentStage =
    rawStage && VALID_DEPLOYMENT_STAGES.has(rawStage)
      ? rawStage
      : DEFAULT_LORA_GPU_GUARD_CONFIG.stage;
  const loraEnabledForStage =
    stage !== "disabled" && env.STUDIO_LORA_GPU_ENABLED?.trim().toLowerCase() === "true";
  const verificationAllowlist = (env.STUDIO_LORA_VERIFICATION_ALLOWLIST ?? "")
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
  const dailyUsdCents = parsePositiveIntEnv(env.STUDIO_LORA_DAILY_HARD_CAP_USD_CENTS, 100_000);
  const dailyKrw = parsePositiveIntEnv(env.STUDIO_LORA_DAILY_HARD_CAP_KRW, 1_500_000);
  const monthlyUsdCents = parsePositiveIntEnv(env.STUDIO_LORA_MONTHLY_HARD_CAP_USD_CENTS, 1_000_000);
  const monthlyKrw = parsePositiveIntEnv(env.STUDIO_LORA_MONTHLY_HARD_CAP_KRW, 15_000_000);
  const maxGlobalConcurrentLoraJobs = parsePositiveIntEnv(env.STUDIO_LORA_MAX_GLOBAL_CONCURRENT_JOBS, 16);

  return Object.freeze({
    stage,
    loraEnabledForStage,
    verificationAllowlist: Object.freeze(verificationAllowlist),
    ...(dailyUsdCents !== undefined ? { globalDailyHardCapUsdCents: dailyUsdCents } : {}),
    ...(dailyKrw !== undefined ? { globalDailyHardCapKrw: dailyKrw } : {}),
    ...(monthlyUsdCents !== undefined ? { globalMonthlyHardCapUsdCents: monthlyUsdCents } : {}),
    ...(monthlyKrw !== undefined ? { globalMonthlyHardCapKrw: monthlyKrw } : {}),
    ...(maxGlobalConcurrentLoraJobs !== undefined ? { maxGlobalConcurrentLoraJobs } : {}),
  });
}

@Injectable()
export class StudioLoraGpuQuotaGuard {
  private readonly config: LoraGpuGuardConfig;
  private readonly allowlist: ReadonlySet<string>;
  private readonly dailySpendUsdCents = new Map<string, number>();
  private readonly dailySpendKrw = new Map<string, number>();
  private readonly monthlySpendUsdCents = new Map<string, number>();
  private readonly monthlySpendKrw = new Map<string, number>();
  private readonly userTrainingTimestamps = new Map<string, number[]>();
  private readonly userDailyInferenceCounts = new Map<string, number>();
  private readonly userDailyStandardQueueCounts = new Map<string, number>();
  private readonly activeJobs = new Map<string, ActiveJobRecord>();
  private readonly idempotencyCache = new Map<string, { readonly fingerprint: string; readonly receipt: AcceptedLoraJobReceipt }>();
  private sequenceCounter = 0;

  constructor(overrides: Partial<LoraGpuGuardConfig> = {}) {
    this.config = Object.freeze({
      ...DEFAULT_LORA_GPU_GUARD_CONFIG,
      ...overrides,
      verificationAllowlist: Object.freeze([...(overrides.verificationAllowlist ?? DEFAULT_LORA_GPU_GUARD_CONFIG.verificationAllowlist)]),
    });
    this.allowlist = new Set(this.config.verificationAllowlist);
  }

  private countActiveLoraJobs(): number {
    let count = 0;
    for (const job of this.activeJobs.values()) if (job.workloadKind !== "standard_gpu_queue") count += 1;
    return count;
  }

  /** 전역 일간/월간 지출 및 동시성 스냅샷을 조회한다. */
  getGlobalBudgetSnapshot(nowMs = Date.now()): GlobalBudgetSnapshot {
    const day = utcDayKey(nowMs);
    const month = utcMonthKey(nowMs);
    const dailyUsd = this.dailySpendUsdCents.get(day) ?? 0;
    const dailyKrw = this.dailySpendKrw.get(day) ?? 0;
    const monthlyUsd = this.monthlySpendUsdCents.get(month) ?? 0;
    const monthlyKrw = this.monthlySpendKrw.get(month) ?? 0;
    return Object.freeze({
      utcDay: day, utcMonth: month, dailySpentUsdCents: dailyUsd, dailySpentKrw: dailyKrw,
      monthlySpentUsdCents: monthlyUsd, monthlySpentKrw: monthlyKrw,
      activeGlobalLoraJobs: this.countActiveLoraJobs(),
      circuitBreakerOpen:
        dailyUsd >= this.config.globalDailyHardCapUsdCents || dailyKrw >= this.config.globalDailyHardCapKrw ||
        monthlyUsd >= this.config.globalMonthlyHardCapUsdCents || monthlyKrw >= this.config.globalMonthlyHardCapKrw,
    });
  }

  /** 읽기 전용 6중 초과과금 방어 상태·일간/월간 하드 한도·학습 잠금 여부를 반환한다(허용 목록 ID 미노출). */
  getQuotaStatusSummary(nowMs = Date.now()): LoraGpuQuotaStatusReport {
    const budget = this.getGlobalBudgetSnapshot(nowMs);
    const loraOpen = this.config.stage !== "disabled" && this.config.loraEnabledForStage && !budget.circuitBreakerOpen;
    const noticeKo = budget.circuitBreakerOpen
      ? "전역 일간 또는 월간 GPU 안전 예산 한도에 도달해 추가 과금을 차단하고 로컬 무료 LUT 모드로 전환했어요."
      : loraOpen
        ? "6중 초과과금 방어 가드가 활성화된 상태에서 제한된 화풍 LoRA GPU 경로를 점검 중이에요."
        : "현재 환경에서는 화풍 LoRA 전용 GPU 과금 경로가 Fail-Closed로 잠겨 있으며, 로컬 무료 LUT 및 표준 큐 한도만 허용해요.";
    return Object.freeze({
      policyId: "six-layer-fail-closed-zero-overage",
      zeroOverageGuarded: true,
      loraTrainingGuarded: true,
      deploymentStage: this.config.stage,
      loraEnabledForStage: this.config.loraEnabledForStage,
      allowlistEnforced: this.config.stage === "verification_only",
      verificationAllowlistCount: this.allowlist.size,
      fallbackLane: "lane_0_local_lut_free",
      commerciallyClearedBaseModels: Object.freeze([...COMMERCIAL_CLEARED_LORA_BASE_MODELS].sort()),
      limits: Object.freeze({
        maxFreeStandardQueuePerDay: this.config.maxFreeStandardQueuePerDay,
        maxUserTrainingPer7Days: this.config.maxUserTrainingPer7Days,
        maxUserConcurrentTraining: this.config.maxUserConcurrentTraining,
        maxUserLoraInferencePerDay: this.config.maxUserLoraInferencePerDay,
        maxGlobalConcurrentLoraJobs: this.config.maxGlobalConcurrentLoraJobs,
        globalDailyHardCapUsdCents: this.config.globalDailyHardCapUsdCents,
        globalDailyHardCapKrw: this.config.globalDailyHardCapKrw,
        globalMonthlyHardCapUsdCents: this.config.globalMonthlyHardCapUsdCents,
        globalMonthlyHardCapKrw: this.config.globalMonthlyHardCapKrw,
        postUpgradeCooldownHours: Math.round(this.config.postUpgradeCooldownMs / (60 * 60 * 1_000)),
      }),
      budget,
      noticeKo,
    });
  }

  /** 6중 Fail-Closed 검증을 통과한 경우에만 비동기 202 Accepted 작업을 승인한다. */
  admitGpuJob(request: LoraGpuAdmissionRequest, nowMs = Date.now()): LoraAdmissionResult {
    const userId = request.userId.trim();
    if (!userId || !Number.isFinite(nowMs) || nowMs <= 0) {
      return reject(400, "INVALID_REQUEST_INPUT", "요청 사용자 식별자 또는 시각 값이 올바르지 않아요.");
    }
    if (!IDEMPOTENCY_KEY_PATTERN.test(request.idempotencyKey)) {
      return reject(400, "IDEMPOTENCY_KEY_INVALID", "중복 과금 방지를 위해 8~128자의 안전한 멱등성 키가 필요해요.");
    }
    if (!isNonNegativeSafeInt(request.estimatedCostUsdCents) || !isNonNegativeSafeInt(request.estimatedCostKrw)) {
      return reject(400, "INVALID_REQUEST_INPUT", "예상 GPU 비용 단가가 유효한 정수가 아니에요.");
    }

    const idempotencyScopeKey = `${userId}::${request.idempotencyKey}`;
    const fingerprint = computePayloadFingerprint(request);
    const cached = this.idempotencyCache.get(idempotencyScopeKey);
    if (cached) {
      return cached.fingerprint !== fingerprint
        ? reject(409, "IDEMPOTENCY_KEY_PAYLOAD_CONFLICT", "이미 사용한 멱등성 키에 다른 작업 내용이 전달되어 요청을 중단했어요.")
        : Object.freeze({ ...cached.receipt, replayedFromIdempotencyCache: true });
    }

    const day = utcDayKey(nowMs);
    const month = utcMonthKey(nowMs);
    const isLora = request.workloadKind !== "standard_gpu_queue";
    const layerErr = isLora
      ? this.validateLoraLayers(request, userId, day, nowMs)
      : this.validateStandardQueue(request, userId, day, nowMs);
    if (layerErr) return layerErr;

    const budgetErr = this.checkGlobalHardBudget(day, month, request.estimatedCostUsdCents, request.estimatedCostKrw, nowMs);
    if (budgetErr) return budgetErr;
    if (isLora && this.countActiveLoraJobs() >= this.config.maxGlobalConcurrentLoraJobs) {
      return reject(503, "LORA_GLOBAL_CONCURRENCY_CAP_REACHED", "현재 전용 화풍 GPU 동시 작업 한도에 도달했어요. 잠시 후 다시 시도하거나 로컬 무료 LUT 미리보기를 이용해 보세요.", { retryAfterSeconds: 60 });
    }

    this.addSpend(day, month, request.estimatedCostUsdCents, request.estimatedCostKrw);
    const remainingFreeStandardQueueToday = this.recordUserQuota(request, userId, day, nowMs);
    this.sequenceCounter += 1;
    const jobId = `gpu-job-${day.replaceAll("-", "")}-${String(this.sequenceCounter).padStart(6, "0")}`;
    this.activeJobs.set(jobId, {
      jobId, userId, workloadKind: request.workloadKind,
      estimatedCostUsdCents: request.estimatedCostUsdCents, estimatedCostKrw: request.estimatedCostKrw,
      utcDay: day, utcMonth: month,
    });
    const receipt: AcceptedLoraJobReceipt = Object.freeze({
      accepted: true, httpStatus: 202, jobId, pollUrl: `/api/studio-ai/gpu-jobs/${jobId}`,
      workloadKind: request.workloadKind,
      queueLane: isLora ? "lane_2_cloud_gpu_priority_lora" : "lane_1_cloud_gpu_standard_queue",
      idempotencyKey: request.idempotencyKey, replayedFromIdempotencyCache: false,
      estimatedCostUsdCents: request.estimatedCostUsdCents, estimatedCostKrw: request.estimatedCostKrw,
      estimatedWaitSeconds: request.workloadKind === "lora_training" ? 420 : request.workloadKind === "lora_inference" ? 12 : 45,
      baseModelId: isLora ? (request.baseModelId ?? null) : null,
      zdrVramWipeEnforced: isLora, envelopeEncryptionAlgorithm: isLora ? "AES-256-GCM" : null,
      remainingFreeStandardQueueToday, createdAtIso: new Date(nowMs).toISOString(),
    });
    this.idempotencyCache.set(idempotencyScopeKey, { fingerprint, receipt });
    return receipt;
  }

  /** 완료·실패한 비동기 작업의 동시성 슬롯을 해제하고, 시작 전 취소 시 예약 지출을 환원한다. */
  completeJob(jobId: string, outcome: { readonly startedOnGpu: boolean } = { startedOnGpu: true }): boolean {
    const active = this.activeJobs.get(jobId);
    if (!active) return false;
    this.activeJobs.delete(jobId);
    if (!outcome.startedOnGpu) {
      this.addSpend(active.utcDay, active.utcMonth, -active.estimatedCostUsdCents, -active.estimatedCostKrw);
    }
    return true;
  }

  private addSpend(day: string, month: string, deltaUsdCents: number, deltaKrw: number): void {
    this.dailySpendUsdCents.set(day, Math.max(0, (this.dailySpendUsdCents.get(day) ?? 0) + deltaUsdCents));
    this.dailySpendKrw.set(day, Math.max(0, (this.dailySpendKrw.get(day) ?? 0) + deltaKrw));
    this.monthlySpendUsdCents.set(month, Math.max(0, (this.monthlySpendUsdCents.get(month) ?? 0) + deltaUsdCents));
    this.monthlySpendKrw.set(month, Math.max(0, (this.monthlySpendKrw.get(month) ?? 0) + deltaKrw));
  }

  private recordUserQuota(req: LoraGpuAdmissionRequest, userId: string, day: string, nowMs: number): number | null {
    if (req.workloadKind === "lora_training") {
      const history = this.prunedTrainingHistory(userId, nowMs);
      history.push(nowMs);
      this.userTrainingTimestamps.set(userId, history);
      return null;
    }
    if (req.workloadKind === "lora_inference") {
      const key = `${userId}:${day}`;
      this.userDailyInferenceCounts.set(key, (this.userDailyInferenceCounts.get(key) ?? 0) + 1);
      return null;
    }
    if (req.accountTier === "guest" || req.accountTier === "free") {
      const key = `${userId}:${day}`;
      const next = (this.userDailyStandardQueueCounts.get(key) ?? 0) + 1;
      this.userDailyStandardQueueCounts.set(key, next);
      return Math.max(0, this.config.maxFreeStandardQueuePerDay - next);
    }
    return null;
  }

  private validateLoraLayers(req: LoraGpuAdmissionRequest, userId: string, day: string, nowMs: number): RejectedLoraJobDecision | null {
    if (this.config.stage === "disabled" || !this.config.loraEnabledForStage) {
      return reject(503, "LORA_STAGE_DISABLED", "현재 환경에서는 전용 화풍 LoRA GPU 경로가 비활성화되어 있어요. 로컬 무료 LUT 미리보기로 전환했어요.");
    }
    if (!VERIFIED_LORA_TIERS.has(req.accountTier)) {
      return reject(403, "LORA_VERIFIED_TIER_REQUIRED", "화풍 LoRA 전용 GPU는 인증된 프로·스튜디오·엔터프라이즈 멤버십 전용이에요.");
    }
    if (this.config.stage === "verification_only" && !this.allowlist.has(userId)) {
      return reject(403, "LORA_VERIFICATION_ALLOWLIST_REQUIRED", "검증 단계에서는 사전 등록된 테스트 계정만 화풍 LoRA GPU를 실행할 수 있어요.");
    }
    if (req.workloadKind === "lora_training") {
      const elapsedMs = typeof req.upgradedAtMs === "number" && Number.isFinite(req.upgradedAtMs) ? nowMs - req.upgradedAtMs : -1;
      if (elapsedMs < 0 || elapsedMs < this.config.postUpgradeCooldownMs) {
        const waitSec = Math.ceil((elapsedMs < 0 ? this.config.postUpgradeCooldownMs : this.config.postUpgradeCooldownMs - elapsedMs) / 1_000);
        return reject(403, "LORA_POST_UPGRADE_COOLDOWN_ACTIVE", "계정 보호를 위해 유료 멤버십 승격 24시간 이후부터 화풍 LoRA 학습을 시작할 수 있어요.", { retryAfterSeconds: waitSec });
      }
    }
    if (req.userConfirmedCreditQuote !== true) {
      return reject(400, "LORA_QUOTE_CONFIRMATION_REQUIRED", "전용 화풍 GPU 실행 전 예상 크레딧 견적 확인이 필요해요.");
    }
    if (req.estimatedCostUsdCents <= 0 || req.estimatedCostKrw <= 0) {
      return reject(400, "INVALID_REQUEST_INPUT", "전용 LoRA GPU 작업 비용은 0보다 커야 해요.");
    }
    const complianceErr = this.validateCompliance(req);
    if (complianceErr) return complianceErr;
    if (req.workloadKind === "lora_training") {
      for (const active of this.activeJobs.values()) {
        if (active.userId === userId && active.workloadKind === "lora_training") {
          return reject(429, "LORA_USER_CONCURRENT_TRAINING_LIMIT", "이미 진행 중인 화풍 LoRA 학습 작업이 있어요. 완료된 뒤 새 학습을 시작해 주세요.", { retryAfterSeconds: 300 });
        }
      }
      const recent = this.prunedTrainingHistory(userId, nowMs);
      if (recent.length >= this.config.maxUserTrainingPer7Days) {
        const retryAfterSeconds = Math.max(1, Math.ceil(((recent[0] ?? nowMs) + TRAINING_ROLLING_WINDOW_MS - nowMs) / 1_000));
        return reject(429, "LORA_USER_WEEKLY_TRAINING_LIMIT", "계정당 최근 7일 기준 화풍 LoRA 학습 1회 한도에 도달했어요.", { retryAfterSeconds });
      }
    } else if ((this.userDailyInferenceCounts.get(`${userId}:${day}`) ?? 0) >= this.config.maxUserLoraInferencePerDay) {
      return reject(429, "LORA_USER_DAILY_INFERENCE_LIMIT", "오늘의 화풍 LoRA 추론 한도(50회)에 도달했어요. 로컬 무료 LUT 미리보기로 전환할 수 있어요.", { retryAfterSeconds: secondsUntilNextUtcMidnight(nowMs) });
    }
    return null;
  }

  private validateCompliance(req: LoraGpuAdmissionRequest): RejectedLoraJobDecision | null {
    if (!COMMERCIAL_CLEARED_LORA_BASE_MODELS.has(req.baseModelId?.trim() ?? "")) {
      return reject(403, "LORA_BASE_MODEL_NOT_COMMERCIALLY_CLEARED", "상업적 이용이 검증된 베이스 모델만 화풍 LoRA에 사용할 수 있어요.");
    }
    const bom = req.rightsBom;
    const minSamples = req.workloadKind === "lora_training" ? 5 : 1;
    const bomValid = Boolean(
      bom && bom.artistOwnsTrainingSamples && bom.thirdPartyUnauthorizedMaterialExcluded &&
      bom.licenseId.trim().length >= 3 && Number.isSafeInteger(bom.sampleCount) &&
      bom.sampleCount >= minSamples && SHA256_HEX_PATTERN.test(bom.manifestSha256.toLowerCase()),
    );
    if (!bomValid) {
      return reject(403, "LORA_RIGHTS_BOM_ATTESTATION_REQUIRED", "작가 본인 저작권 소유 및 제3자 무단 자료 제외(Rights BOM) 증적이 필요해요.");
    }
    const enc = req.encryption;
    const encValid = Boolean(
      enc && enc.algorithm === "AES-256-GCM" && enc.wrappedDekPresent &&
      enc.perArtistIsolatedKey && KMS_KEY_ID_PATTERN.test(enc.kmsKeyId.trim()),
    );
    if (!encValid) {
      return reject(403, "LORA_ENVELOPE_ENCRYPTION_REQUIRED", "작가별 격리 키 기반 AES-256-GCM 봉투 암호화 메타데이터가 확인되지 않았어요.");
    }
    const zdr = req.zdrPolicy;
    const zdrValid = Boolean(
      zdr && zdr.zeroDataRetentionConfirmed && zdr.gpuVramWipeOnExit &&
      zdr.ephemeralDiskPurgeOnExit && zdr.providerTrainingOptOut,
    );
    if (!zdrValid) {
      return reject(403, "LORA_ZDR_ATTESTATION_REQUIRED", "무보관(ZDR) 및 작업 종료 즉시 GPU VRAM·임시 디스크 삭제 정책 확인이 필요해요.");
    }
    return null;
  }

  private validateStandardQueue(req: LoraGpuAdmissionRequest, userId: string, day: string, nowMs: number): RejectedLoraJobDecision | null {
    if ((req.accountTier === "guest" || req.accountTier === "free") && (this.userDailyStandardQueueCounts.get(`${userId}:${day}`) ?? 0) >= this.config.maxFreeStandardQueuePerDay) {
      return reject(429, "STANDARD_QUEUE_DAILY_FREE_CAP_REACHED", "오늘의 무료 저사양 클라우드 표준 큐(5회)를 모두 사용했어요. 로컬 무료 LUT 미리보기 또는 개인 AI 키를 이용해 보세요.", {
        fallbackLane: "lane_0_local_lut_free", retryAfterSeconds: secondsUntilNextUtcMidnight(nowMs),
      });
    }
    return null;
  }

  private checkGlobalHardBudget(day: string, month: string, usd: number, krw: number, nowMs: number): RejectedLoraJobDecision | null {
    const exceeded =
      (this.dailySpendUsdCents.get(day) ?? 0) + usd > this.config.globalDailyHardCapUsdCents ||
      (this.dailySpendKrw.get(day) ?? 0) + krw > this.config.globalDailyHardCapKrw ||
      (this.monthlySpendUsdCents.get(month) ?? 0) + usd > this.config.globalMonthlyHardCapUsdCents ||
      (this.monthlySpendKrw.get(month) ?? 0) + krw > this.config.globalMonthlyHardCapKrw;
    if (exceeded) {
      return reject(503, "LORA_GLOBAL_BUDGET_CIRCUIT_OPEN", "전역 클라우드 GPU 안전 예산 상한에 도달해 추가 과금을 차단하고 로컬 무료 LUT 모드로 전환했어요.", {
        circuitBreakerTripped: true, fallbackLane: "lane_0_local_lut_free", retryAfterSeconds: secondsUntilNextUtcMidnight(nowMs),
      });
    }
    return null;
  }

  private prunedTrainingHistory(userId: string, nowMs: number): number[] {
    const filtered = (this.userTrainingTimestamps.get(userId) ?? []).filter((ts) => ts > nowMs - TRAINING_ROLLING_WINDOW_MS);
    this.userTrainingTimestamps.set(userId, filtered);
    return filtered;
  }
}

// 루트 tsconfig(표준 데코레이터)와 API tsconfig(experimentalDecorators) 양쪽에서
// 파라미터 데코레이터 문법(TS1206) 없이 동일한 NestJS 선택적 DI 메타데이터를 등록한다.
Inject(STUDIO_LORA_GPU_GUARD_CONFIG)(StudioLoraGpuQuotaGuard, undefined, 0);
Optional()(StudioLoraGpuQuotaGuard, undefined, 0);
