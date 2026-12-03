import { BadRequestException, Inject, Injectable, Optional } from "@nestjs/common";

import {
  ACTIVITY_REWARD_RULES,
  DAILY_ACTIVITY_CREDIT_CAP,
  DEFAULT_MONTHLY_PLAN_ID,
  GPU_POOL_MONTHLY_CAP_CREDITS,
  GPU_POOL_MONTHLY_CAP_KRW,
  MONTHLY_ACTIVITY_CREDIT_CAP,
  PLAN_MONTHLY_BASE_CREDITS,
  SINGLE_USER_MAX_GPU_SHARE_PCT,
  SINGLE_USER_MAX_MONTHLY_GPU_CREDITS,
  SINGLE_USER_MAX_MONTHLY_GPU_KRW,
  ZERO_COST_GPU_FALLBACK_LANES,
  computeGpuPoolSharePct,
  resolveNextUtcMonthResetIso,
  resolveUtcDayKey,
  resolveUtcMonthKey,
} from "./studio-ai-monthly-credits.policy";
import {
  InMemoryStudioAiMonthlyCreditsStore,
  STUDIO_AI_MONTHLY_CREDITS_STORE,
  type MonthlyCreditsStoreSnapshot,
  type StudioAiMonthlyCreditsStore,
} from "./studio-ai-monthly-credits.store";

import type {
  StudioAiActivityRewardInput,
  StudioAiActivityRewardResponse,
  StudioAiCheckGpuBudgetInput,
  StudioAiCheckGpuBudgetResponse,
  StudioAiGpuWorkload,
  StudioAiMonthlyCreditsStatusResponse,
} from "./studio-ai-monthly-credits.dto";
import type { MembershipPlanId } from "../../../../../packages/core/src/membership-wallet";
import type { BillingMode } from "../../server/app-config";

export const STUDIO_AI_MONTHLY_CREDITS_BILLING_MODE_READER = Symbol(
  "STUDIO_AI_MONTHLY_CREDITS_BILLING_MODE_READER",
);

export type BillingModeReader = () => Promise<BillingMode>;

export interface MonthlyCreditsOperationOptions {
  readonly planId?: MembershipPlanId;
  readonly nowMs?: number;
}

export interface ActivityRewardOperationOptions extends MonthlyCreditsOperationOptions {
  readonly idempotencyKey?: string;
}

const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9_.:/-]{1,128}$/u;

function normalizeUserId(userId: string | undefined): string | null {
  const trimmed = userId?.trim();
  return trimmed ? trimmed : null;
}

function normalizeIdempotencyKey(
  rawHeader: string | undefined,
  action: StudioAiActivityRewardInput["action"],
  referenceId: string,
): string {
  const trimmed = rawHeader?.trim();
  if (!trimmed) {
    return `activity:${action}:${referenceId}`;
  }
  if (!IDEMPOTENCY_KEY_PATTERN.test(trimmed)) {
    throw new BadRequestException(
      "idempotency-key 형식이 올바르지 않아요. 영문, 숫자, _, ., :, /, -만 최대 128자까지 사용할 수 있어요.",
    );
  }
  return trimmed;
}

function resolveNowMs(nowMs: number | undefined): number {
  if (nowMs === undefined) return Date.now();
  if (!Number.isFinite(nowMs) || nowMs <= 0) {
    throw new BadRequestException("기준 시각 값이 올바르지 않아요.");
  }
  return nowMs;
}

function buildStatusNoticeKo(input: {
  readonly authenticated: boolean;
  readonly billingMode: BillingMode;
  readonly monopolyGuardTriggered: boolean;
  readonly remainingCredits: number;
  readonly utcMonth: string;
}): string {
  if (input.monopolyGuardTriggered) {
    return `이번 달(${input.utcMonth}) 공용 GPU 풀 1인 최대 점유 한도(${SINGLE_USER_MAX_GPU_SHARE_PCT}% · ${SINGLE_USER_MAX_MONTHLY_GPU_CREDITS.toLocaleString("en-US")}크레딧)에 도달해 추가 클라우드 GPU 호출을 차단했어요. 로컬 Ollama 또는 브라우저 WebGPU로 비용 없이 계속 작업할 수 있어요.`;
  }
  if (input.billingMode === "free") {
    const scopeText = input.authenticated
      ? `현재 잔여 크레딧은 ${input.remainingCredits.toLocaleString("en-US")}크레딧이에요.`
      : `로그인하면 매월 UTC 기준 자동 리셋되는 월 기본 크레딧(${PLAN_MONTHLY_BASE_CREDITS.free.toLocaleString("en-US")}크레딧)을 사용할 수 있어요.`;
    return `무료 요금 모드(현금 충전·초과 과금 $0.00 차단)로 운영 중이에요. ${scopeText} 공용 GPU 풀은 1인 월 ${SINGLE_USER_MAX_GPU_SHARE_PCT}% 독점 방지 상한이 적용돼요.`;
  }
  return `유료 요금 모드가 활성화되어 있지만 공용 GPU 풀은 공정 분배를 위해 1인 월 ${SINGLE_USER_MAX_GPU_SHARE_PCT}% 독점 방지 상한(${SINGLE_USER_MAX_MONTHLY_GPU_CREDITS.toLocaleString("en-US")}크레딧)을 계속 적용해요.`;
}

@Injectable()
export class StudioAiMonthlyCreditsService {
  private readonly store: StudioAiMonthlyCreditsStore;
  private readonly readBillingMode: BillingModeReader;

  constructor(
    @Optional()
    @Inject(STUDIO_AI_MONTHLY_CREDITS_STORE)
    store?: StudioAiMonthlyCreditsStore,
    @Optional()
    @Inject(STUDIO_AI_MONTHLY_CREDITS_BILLING_MODE_READER)
    billingModeReader?: BillingModeReader,
  ) {
    this.store = store ?? new InMemoryStudioAiMonthlyCreditsStore();
    this.readBillingMode = billingModeReader ?? (async () => "free");
  }

  private async safeBillingMode(): Promise<BillingMode> {
    try {
      const mode = await this.readBillingMode();
      return mode === "paid" ? "paid" : "free";
    } catch {
      return "free";
    }
  }

  private buildStatusFromSnapshot(input: {
    readonly authenticated: boolean;
    readonly billingMode: BillingMode;
    readonly planId: MembershipPlanId;
    readonly baseMonthlyCredits: number;
    readonly utcMonth: string;
    readonly utcDay: string;
    readonly nextMonthlyResetUtcIso: string;
    readonly snapshot: MonthlyCreditsStoreSnapshot;
  }): StudioAiMonthlyCreditsStatusResponse {
    const ledger = input.snapshot.userLedger;
    const effectivePlanId = ledger?.planId ?? input.planId;
    const baseMonthlyCredits = ledger?.baseMonthlyCredits ?? input.baseMonthlyCredits;
    const activityEarnedCredits = ledger?.activityEarnedCredits ?? 0;
    const usedCredits = ledger?.usedCredits ?? 0;
    const singleUserUsedGpuCredits = ledger?.gpuPoolUsedCredits ?? 0;
    const remainingCredits = Math.max(0, baseMonthlyCredits + activityEarnedCredits - usedCredits);
    const singleUserUsedSharePct = computeGpuPoolSharePct(
      singleUserUsedGpuCredits,
      GPU_POOL_MONTHLY_CAP_CREDITS,
    );
    const monopolyGuardTriggered =
      singleUserUsedGpuCredits >= SINGLE_USER_MAX_MONTHLY_GPU_CREDITS;

    return {
      authenticated: input.authenticated,
      source: input.snapshot.source,
      billingMode: input.billingMode,
      paidBillingBlocked: input.billingMode === "free",
      overageChargeKrw: 0,
      overageChargeUsd: "$0.00",
      planId: effectivePlanId,
      utcMonth: input.utcMonth,
      utcDay: input.utcDay,
      nextMonthlyResetUtcIso: input.nextMonthlyResetUtcIso,
      baseMonthlyCredits,
      activityEarnedCredits,
      dailyActivityEarnedCredits: input.snapshot.dailyActivityEarnedCredits,
      dailyActivityCreditCap: DAILY_ACTIVITY_CREDIT_CAP,
      monthlyActivityCreditCap: MONTHLY_ACTIVITY_CREDIT_CAP,
      usedCredits,
      remainingCredits,
      gpuPoolMonthlyCapCredits: GPU_POOL_MONTHLY_CAP_CREDITS,
      gpuPoolMonthlyCapKrw: GPU_POOL_MONTHLY_CAP_KRW,
      gpuPoolTotalUsedCredits: input.snapshot.gpuPoolTotalUsedCredits,
      singleUserMaxSharePct: SINGLE_USER_MAX_GPU_SHARE_PCT,
      singleUserMaxGpuCredits: SINGLE_USER_MAX_MONTHLY_GPU_CREDITS,
      singleUserMaxGpuKrw: SINGLE_USER_MAX_MONTHLY_GPU_KRW,
      singleUserUsedGpuCredits,
      singleUserUsedSharePct,
      monopolyGuardTriggered,
      fallbackLanes: ZERO_COST_GPU_FALLBACK_LANES,
      activityRewardPolicy: ACTIVITY_REWARD_RULES,
      noticeKo: buildStatusNoticeKo({
        authenticated: input.authenticated,
        billingMode: input.billingMode,
        monopolyGuardTriggered,
        remainingCredits,
        utcMonth: input.utcMonth,
      }),
    };
  }

  async getStatus(
    rawUserId: string | undefined,
    options: MonthlyCreditsOperationOptions = {},
  ): Promise<StudioAiMonthlyCreditsStatusResponse> {
    const userId = normalizeUserId(rawUserId);
    const nowMs = resolveNowMs(options.nowMs);
    const utcMonth = resolveUtcMonthKey(nowMs);
    const utcDay = resolveUtcDayKey(nowMs);
    const nextMonthlyResetUtcIso = resolveNextUtcMonthResetIso(nowMs);
    const planId = options.planId ?? DEFAULT_MONTHLY_PLAN_ID;
    const baseMonthlyCredits = PLAN_MONTHLY_BASE_CREDITS[planId];

    const [billingMode, snapshot] = await Promise.all([
      this.safeBillingMode(),
      this.store.getMonthlyState({
        userId,
        planId,
        baseMonthlyCredits,
        poolCapCredits: GPU_POOL_MONTHLY_CAP_CREDITS,
        utcMonth,
        utcDay,
      }),
    ]);

    return this.buildStatusFromSnapshot({
      authenticated: userId !== null,
      billingMode,
      planId,
      baseMonthlyCredits,
      utcMonth,
      utcDay,
      nextMonthlyResetUtcIso,
      snapshot,
    });
  }

  async grantActivityReward(
    rawUserId: string,
    payload: StudioAiActivityRewardInput,
    options: ActivityRewardOperationOptions = {},
  ): Promise<StudioAiActivityRewardResponse> {
    const userId = normalizeUserId(rawUserId);
    if (!userId) {
      throw new BadRequestException("로그인한 사용자 식별자가 필요해요.");
    }
    const nowMs = resolveNowMs(options.nowMs);
    const utcMonth = resolveUtcMonthKey(nowMs);
    const utcDay = resolveUtcDayKey(nowMs);
    const nextMonthlyResetUtcIso = resolveNextUtcMonthResetIso(nowMs);
    const planId = options.planId ?? DEFAULT_MONTHLY_PLAN_ID;
    const baseMonthlyCredits = PLAN_MONTHLY_BASE_CREDITS[planId];
    const rule = ACTIVITY_REWARD_RULES[payload.action];
    const idempotencyKey = normalizeIdempotencyKey(
      options.idempotencyKey,
      payload.action,
      payload.referenceId,
    );

    const [billingMode, result] = await Promise.all([
      this.safeBillingMode(),
      this.store.grantActivityReward({
        userId,
        planId,
        baseMonthlyCredits,
        poolCapCredits: GPU_POOL_MONTHLY_CAP_CREDITS,
        utcMonth,
        utcDay,
        action: payload.action,
        referenceId: payload.referenceId,
        idempotencyKey,
        rewardCredits: rule.credits,
        actionDailyGrantLimit: rule.dailyGrantLimit,
        dailyActivityCreditCap: DAILY_ACTIVITY_CREDIT_CAP,
        monthlyActivityCreditCap: MONTHLY_ACTIVITY_CREDIT_CAP,
      }),
    ]);

    const status = this.buildStatusFromSnapshot({
      authenticated: true,
      billingMode,
      planId,
      baseMonthlyCredits,
      utcMonth,
      utcDay,
      nextMonthlyResetUtcIso,
      snapshot: result.snapshot,
    });

    let messageKo: string;
    switch (result.reasonCode) {
      case "REWARD_GRANTED":
        messageKo = `${rule.labelKo} 활동으로 보너스 ${result.creditsAwarded}크레딧을 적립했어요(오늘 누적 ${status.dailyActivityEarnedCredits}/${DAILY_ACTIVITY_CREDIT_CAP}크레딧).`;
        break;
      case "IDEMPOTENT_REPLAY":
        messageKo = "이미 적립 처리된 활동 요청이라 중복 지급하지 않았어요.";
        break;
      case "ACTION_DAILY_LIMIT_REACHED":
        messageKo = `${rule.labelKo} 활동 적립은 하루 최대 ${rule.dailyGrantLimit}회까지만 가능해요. 어뷰징 방지를 위해 오늘은 추가 적립을 중단했어요.`;
        break;
      case "DAILY_ACTIVITY_CREDIT_CAP_REACHED":
        messageKo = `오늘의 커뮤니티 활동 적립 상한(${DAILY_ACTIVITY_CREDIT_CAP}크레딧)에 도달했어요. 내일 UTC 00:00 이후 다시 적립할 수 있어요.`;
        break;
      case "MONTHLY_ACTIVITY_CREDIT_CAP_REACHED":
        messageKo = `이번 달(${utcMonth}) 커뮤니티 활동 적립 상한(${MONTHLY_ACTIVITY_CREDIT_CAP}크레딧)에 도달했어요. 다음 달 자동 리셋 후 다시 적립할 수 있어요.`;
        break;
    }

    return {
      granted: result.granted,
      idempotentReplay: result.idempotentReplay,
      reasonCode: result.reasonCode,
      action: payload.action,
      referenceId: payload.referenceId,
      idempotencyKey,
      creditsAwarded: result.creditsAwarded,
      originalCreditsAwarded: result.originalCreditsAwarded,
      dailyActivityEarnedCredits: status.dailyActivityEarnedCredits,
      dailyActivityCreditCap: DAILY_ACTIVITY_CREDIT_CAP,
      remainingDailyActivityCredits: Math.max(
        0,
        DAILY_ACTIVITY_CREDIT_CAP - status.dailyActivityEarnedCredits,
      ),
      status,
      messageKo,
    };
  }

  async checkGpuBudget(
    rawUserId: string | undefined,
    payload: StudioAiCheckGpuBudgetInput,
    options: MonthlyCreditsOperationOptions = {},
  ): Promise<StudioAiCheckGpuBudgetResponse> {
    const userId = normalizeUserId(rawUserId);
    const nowMs = resolveNowMs(options.nowMs);
    const utcMonth = resolveUtcMonthKey(nowMs);
    const utcDay = resolveUtcDayKey(nowMs);
    const nextMonthlyResetUtcIso = resolveNextUtcMonthResetIso(nowMs);
    const planId = options.planId ?? DEFAULT_MONTHLY_PLAN_ID;
    const baseMonthlyCredits = PLAN_MONTHLY_BASE_CREDITS[planId];
    const workload: StudioAiGpuWorkload = payload.workload ?? "general-gpu-ai";
    const consume = payload.consume === true;

    if (!userId) {
      const status = await this.getStatus(undefined, options);
      return {
        allowed: false,
        consumed: false,
        reasonCode: "GUEST_GPU_POOL_BLOCKED",
        workload,
        requestedUnits: payload.requestedUnits,
        billingMode: status.billingMode,
        paidBillingBlocked: status.paidBillingBlocked,
        overageChargeKrw: 0,
        overageChargeUsd: "$0.00",
        monopolyGuardTriggered: false,
        singleUserMaxSharePct: SINGLE_USER_MAX_GPU_SHARE_PCT,
        singleUserUsedSharePct: 0,
        projectedSingleUserSharePct: computeGpuPoolSharePct(
          payload.requestedUnits,
          GPU_POOL_MONTHLY_CAP_CREDITS,
        ),
        remainingCreditsBefore: 0,
        remainingCreditsAfter: 0,
        fallbackLane: "local-ollama",
        fallbackLanes: ZERO_COST_GPU_FALLBACK_LANES,
        status,
        messageKo:
          "비로그인 상태에서는 공용 클라우드 GPU 풀을 사용할 수 없어요. 로그인 후 월 기본 크레딧을 사용하거나 로컬 Ollama(local-ollama) · 브라우저 WebGPU(browser-webgpu)로 비용 없이 작업하세요.",
      };
    }

    const [billingMode, evaluation] = await Promise.all([
      this.safeBillingMode(),
      this.store.evaluateGpuBudget({
        userId,
        planId,
        baseMonthlyCredits,
        poolCapCredits: GPU_POOL_MONTHLY_CAP_CREDITS,
        singleUserMaxGpuCredits: SINGLE_USER_MAX_MONTHLY_GPU_CREDITS,
        utcMonth,
        utcDay,
        requestedUnits: payload.requestedUnits,
        consume,
      }),
    ]);

    const statusBefore = this.buildStatusFromSnapshot({
      authenticated: true,
      billingMode,
      planId,
      baseMonthlyCredits,
      utcMonth,
      utcDay,
      nextMonthlyResetUtcIso,
      snapshot: evaluation.snapshotBefore,
    });
    const statusAfter = this.buildStatusFromSnapshot({
      authenticated: true,
      billingMode,
      planId,
      baseMonthlyCredits,
      utcMonth,
      utcDay,
      nextMonthlyResetUtcIso,
      snapshot: evaluation.snapshotAfter,
    });

    const projectedSingleUserSharePct = computeGpuPoolSharePct(
      statusBefore.singleUserUsedGpuCredits + payload.requestedUnits,
      GPU_POOL_MONTHLY_CAP_CREDITS,
    );

    if (!evaluation.allowed) {
      if (evaluation.reasonCode === "SINGLE_USER_GPU_MONOPOLY_CAP_REACHED") {
        return {
          allowed: false,
          consumed: false,
          reasonCode: "SINGLE_USER_GPU_MONOPOLY_CAP_REACHED",
          workload,
          requestedUnits: payload.requestedUnits,
          billingMode,
          paidBillingBlocked: billingMode === "free",
          overageChargeKrw: 0,
          overageChargeUsd: "$0.00",
          monopolyGuardTriggered: true,
          singleUserMaxSharePct: SINGLE_USER_MAX_GPU_SHARE_PCT,
          singleUserUsedSharePct: statusBefore.singleUserUsedSharePct,
          projectedSingleUserSharePct,
          remainingCreditsBefore: statusBefore.remainingCredits,
          remainingCreditsAfter: statusBefore.remainingCredits,
          fallbackLane: "local-ollama",
          fallbackLanes: ZERO_COST_GPU_FALLBACK_LANES,
          status: statusBefore,
          messageKo: `단일 사용자 월간 공용 GPU 풀 독점 방지 상한(${SINGLE_USER_MAX_GPU_SHARE_PCT}% · ${SINGLE_USER_MAX_MONTHLY_GPU_CREDITS.toLocaleString("en-US")}크레딧, 현재 ${statusBefore.singleUserUsedSharePct}% → 요청 시 ${projectedSingleUserSharePct}%)을 초과해 클라우드 GPU 실행을 차단했어요. 추가 요금 없이 로컬 Ollama(local-ollama) 또는 브라우저 WebGPU(browser-webgpu)로 계속 작업하세요.`,
        };
      }

      if (evaluation.reasonCode === "SHARED_GPU_POOL_EXHAUSTED") {
        return {
          allowed: false,
          consumed: false,
          reasonCode: "SHARED_GPU_POOL_EXHAUSTED",
          workload,
          requestedUnits: payload.requestedUnits,
          billingMode,
          paidBillingBlocked: billingMode === "free",
          overageChargeKrw: 0,
          overageChargeUsd: "$0.00",
          monopolyGuardTriggered: statusBefore.monopolyGuardTriggered,
          singleUserMaxSharePct: SINGLE_USER_MAX_GPU_SHARE_PCT,
          singleUserUsedSharePct: statusBefore.singleUserUsedSharePct,
          projectedSingleUserSharePct,
          remainingCreditsBefore: statusBefore.remainingCredits,
          remainingCreditsAfter: statusBefore.remainingCredits,
          fallbackLane: "local-ollama",
          fallbackLanes: ZERO_COST_GPU_FALLBACK_LANES,
          status: statusBefore,
          messageKo: `이번 달(${utcMonth}) 전체 공용 GPU 풀 안전 예산(${GPU_POOL_MONTHLY_CAP_CREDITS.toLocaleString("en-US")}크레딧)에 도달해 추가 과금을 막기 위해 차단했어요. 로컬 Ollama(local-ollama) 또는 브라우저 WebGPU(browser-webgpu)로 비용 없이 계속 작업하세요.`,
        };
      }

      const creditsExhaustedMessage =
        billingMode === "free"
          ? `이번 달(${utcMonth}) 잔여 크레딧(${statusBefore.remainingCredits}크레딧)이 요청량(${payload.requestedUnits}크레딧)보다 부족해요. 무료 요금 모드에서는 현금 충전과 초과 과금($0.00)이 차단되며, 커뮤니티 활동 적립이나 로컬 Ollama(local-ollama) · 브라우저 WebGPU(browser-webgpu)로 무료 작업할 수 있어요.`
          : `이번 달(${utcMonth}) 잔여 기본 크레딧(${statusBefore.remainingCredits}크레딧)이 요청량(${payload.requestedUnits}크레딧)보다 부족해요. 유료 요금 모드에서 크레딧을 보충하거나 로컬 Ollama(local-ollama) · 브라우저 WebGPU(browser-webgpu)로 무료 작업할 수 있어요.`;

      return {
        allowed: false,
        consumed: false,
        reasonCode: "MONTHLY_CREDITS_EXHAUSTED",
        workload,
        requestedUnits: payload.requestedUnits,
        billingMode,
        paidBillingBlocked: billingMode === "free",
        overageChargeKrw: 0,
        overageChargeUsd: "$0.00",
        monopolyGuardTriggered: statusBefore.monopolyGuardTriggered,
        singleUserMaxSharePct: SINGLE_USER_MAX_GPU_SHARE_PCT,
        singleUserUsedSharePct: statusBefore.singleUserUsedSharePct,
        projectedSingleUserSharePct,
        remainingCreditsBefore: statusBefore.remainingCredits,
        remainingCreditsAfter: statusBefore.remainingCredits,
        fallbackLane: "browser-webgpu",
        fallbackLanes: ZERO_COST_GPU_FALLBACK_LANES,
        status: statusBefore,
        messageKo: creditsExhaustedMessage,
      };
    }

    const remainingAfter = evaluation.consumed
      ? statusAfter.remainingCredits
      : Math.max(0, statusBefore.remainingCredits - payload.requestedUnits);

    return {
      allowed: true,
      consumed: evaluation.consumed,
      reasonCode: "ALLOWED",
      workload,
      requestedUnits: payload.requestedUnits,
      billingMode,
      paidBillingBlocked: billingMode === "free",
      overageChargeKrw: 0,
      overageChargeUsd: "$0.00",
      monopolyGuardTriggered: statusAfter.monopolyGuardTriggered,
      singleUserMaxSharePct: SINGLE_USER_MAX_GPU_SHARE_PCT,
      singleUserUsedSharePct: statusAfter.singleUserUsedSharePct,
      projectedSingleUserSharePct,
      remainingCreditsBefore: statusBefore.remainingCredits,
      remainingCreditsAfter: remainingAfter,
      fallbackLane: null,
      fallbackLanes: ZERO_COST_GPU_FALLBACK_LANES,
      status: statusAfter,
      messageKo: evaluation.consumed
        ? `${payload.requestedUnits}크레딧을 차감하고 공용 GPU 실행을 승인했어요(월간 1인 점유율 ${statusAfter.singleUserUsedSharePct}% / ${SINGLE_USER_MAX_GPU_SHARE_PCT}%).`
        : `${payload.requestedUnits}크레딧 요청은 월 기본 크레딧 및 1인 ${SINGLE_USER_MAX_GPU_SHARE_PCT}% GPU 독점 방지 한도 안에서 실행할 수 있어요(예상 점유율 ${projectedSingleUserSharePct}%).`,
    };
  }
}
