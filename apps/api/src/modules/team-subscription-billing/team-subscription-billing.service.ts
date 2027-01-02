/**
 * team-subscription-billing.service.ts — 팀 요금제(구독 티어·장부 정산) 서비스.
 *
 * 사업자 등록 전이라 실제 결제는 하지 않는다. Toss 연동은 보류(parked) 상태로,
 * 이 서비스는 Toss를 호출하지 않는다. Toss 빌링키 프로바이더 파일
 * (team-subscription-billing.toss-provider.ts)은 사업자 등록·Toss 빌링
 * 승인 뒤 다시 연결할 수 있도록 남겨 두었고, 이 서비스에서는 참조하지 않는다.
 *
 * 흐름: 어드민이 요금 모드(무료/유료)를 정한다(AppConfig billingMode) →
 * 조직 소유자·관리자가 사업계획서 요금제(티어)를 선택한다 →
 * 유료 모드에서만 월 이용료를 장부(ledger) 기록으로 남긴다 →
 * 정산 상태(active·past_due·suspended·cancelled)는 장부 기준으로 관리한다.
 * 무료 모드에서는 요금·한도를 적용하지 않고 장부 기록도 만들지 않는다.
 * 청구 기록은 실제 결제가 아니라 금액·기간을 적은 장부 항목이다.
 */
import { randomUUID } from "node:crypto";

import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from "@nestjs/common";

import { getAppConfig, type BillingMode } from "../../server/app-config";

import {
  getSubscriptionTier,
  nextDunningRetryDate,
  nextMonthlyBillingDate,
  SUBSCRIPTION_TIER_IDS,
  SUBSCRIPTION_TIERS,
  TEAM_SUBSCRIPTION_MAX_DUNNING_ATTEMPTS,
  validateStudioSeatCount,
  type SubscriptionTierId,
} from "./team-subscription-pricing";
import {
  dbTeamSubscriptionOrgAccess,
  dbTeamSubscriptionStore,
  type TeamSubscriptionChargeRecord,
  type TeamSubscriptionOrgAccess,
  type TeamSubscriptionRecord,
  type TeamSubscriptionStatus,
  type TeamSubscriptionStore,
} from "./team-subscription-billing.store";

export const TEAM_SUBSCRIPTION_STORE = Symbol("TEAM_SUBSCRIPTION_STORE");
export const TEAM_SUBSCRIPTION_BILLING_MODE = Symbol("TEAM_SUBSCRIPTION_BILLING_MODE");
export const TEAM_SUBSCRIPTION_ORG_ACCESS = Symbol("TEAM_SUBSCRIPTION_ORG_ACCESS");

/** 요금 모드(무료/유료) 공급원. 기본값은 관리자 설정(AppConfig billingMode)을 읽는다. */
export interface TeamSubscriptionBillingModeProvider {
  getBillingMode(): Promise<BillingMode>;
}

export const defaultTeamSubscriptionBillingModeProvider: TeamSubscriptionBillingModeProvider = {
  async getBillingMode() {
    const config = await getAppConfig();
    return config.billingMode;
  },
};

export interface TeamSubscriptionPublicView {
  readonly organizationId: string;
  /** 구독 없음(none)·활성(active)·연체(past_due)·중단(suspended)·해지(cancelled). */
  readonly status: TeamSubscriptionStatus | "none";
  /** 사업계획서 요금제 ID(personal·team5·team15·studio). 미지정이면 null이다. */
  readonly tierId: SubscriptionTierId | null;
  readonly tierName: string | null;
  readonly seatCount: number | null;
  readonly monthlyAmountKrw: number | null;
  /** 저장용량 한도(GB). 제작사처럼 사업계획서에 고정 값이 없으면 null(별도 협의)이다. */
  readonly storageGb: number | null;
  /** 좌석 수 상한. 제작사처럼 사업계획서에 고정 값이 없으면 null(별도 협의)이다. */
  readonly seatCap: number | null;
  /** 현재 요금 모드. 무료 모드에서는 요금·한도를 적용하지 않는다. */
  readonly billingMode: BillingMode;
  readonly failedAttempts: number;
  readonly nextBillingAt: string | null;
  readonly nextRetryAt: string | null;
  readonly lastChargeAt: string | null;
  readonly cancelledAt: string | null;
  /** 유료 모드에서 월 이용료 장부 기록이 가능한지. 무료 모드면 false다. */
  readonly recurringSupported: boolean;
  readonly disabledReason: string | null;
}

export interface TeamSubscriptionTierView {
  readonly id: SubscriptionTierId;
  readonly name: string;
  readonly monthlyPriceKrw: number;
  /** 저장용량 한도(GB). 제작사처럼 사업계획서에 고정 값이 없으면 null(별도 협의)이다. */
  readonly storageGb: number | null;
  /** 좌석 수 상한. 제작사처럼 사업계획서에 고정 값이 없으면 null(별도 협의)이다. */
  readonly seatCap: number | null;
}

export interface TeamSubscriptionChargeView {
  readonly orderId: string;
  readonly orderName: string;
  readonly amount: number;
  readonly currency: string;
  readonly status: string;
  readonly paymentKey: string | null;
  readonly method: string;
  readonly receiptUrl: string;
  readonly failureCode: string;
  readonly approvedAt: string | null;
  readonly refundedAt: string | null;
  readonly createdAt: string;
}

const ORDER_NAME = "ToonStudio 팀 요금제 월 이용료(장부)";
const ORDER_PREFIX = "TS_TEAM_LEDGER_";
const ORGANIZATION_ID_PATTERN = /^[A-Za-z0-9\-_]{1,100}$/;

function requireUserId(userId: string | undefined): string {
  if (!userId?.trim()) throw new ForbiddenException("로그인이 필요합니다.");
  return userId.trim();
}

function requireOrganizationId(organizationId: unknown): string {
  if (typeof organizationId !== "string" || !ORGANIZATION_ID_PATTERN.test(organizationId.trim())) {
    throw new BadRequestException("조직 ID를 확인해 주세요.");
  }
  return organizationId.trim();
}

function toPublicView(
  record: TeamSubscriptionRecord | null,
  organizationId: string,
  billingMode: BillingMode,
): TeamSubscriptionPublicView {
  const tier = record?.tierId ? getSubscriptionTier(record.tierId) : null;
  return {
    organizationId,
    status: record?.status ?? "none",
    tierId: tier?.id ?? null,
    tierName: tier?.name ?? null,
    seatCount: record?.seatCount ?? null,
    monthlyAmountKrw: record?.monthlyAmountKrw ?? null,
    storageGb: tier?.storageGb ?? null,
    seatCap: tier?.seatCap ?? null,
    billingMode,
    failedAttempts: record?.failedAttempts ?? 0,
    nextBillingAt: record?.nextBillingAt?.toISOString() ?? null,
    nextRetryAt: record?.nextRetryAt?.toISOString() ?? null,
    lastChargeAt: record?.lastChargeAt?.toISOString() ?? null,
    cancelledAt: record?.cancelledAt?.toISOString() ?? null,
    recurringSupported: billingMode === "paid",
    disabledReason: billingMode === "paid" ? null : "free-mode",
  };
}

function toChargeView(row: TeamSubscriptionChargeRecord): TeamSubscriptionChargeView {
  return {
    orderId: row.orderId,
    orderName: row.orderName,
    amount: row.amount,
    currency: row.currency,
    status: row.status,
    paymentKey: row.paymentKey,
    method: row.method,
    receiptUrl: row.receiptUrl,
    failureCode: row.failureCode,
    approvedAt: row.approvedAt?.toISOString() ?? null,
    refundedAt: row.refundedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

@Injectable()
export class TeamSubscriptionBillingService {
  private readonly chargeLocks = new Map<string, Promise<unknown>>();
  private readonly store: TeamSubscriptionStore;
  private readonly modeProvider: TeamSubscriptionBillingModeProvider;
  private readonly orgAccess: TeamSubscriptionOrgAccess;

  constructor(
    @Optional() @Inject(TEAM_SUBSCRIPTION_STORE) store?: TeamSubscriptionStore,
    @Optional() @Inject(TEAM_SUBSCRIPTION_BILLING_MODE) modeProvider?: TeamSubscriptionBillingModeProvider,
    @Optional() @Inject(TEAM_SUBSCRIPTION_ORG_ACCESS) orgAccess?: TeamSubscriptionOrgAccess,
  ) {
    this.store = store ?? dbTeamSubscriptionStore;
    this.modeProvider = modeProvider ?? defaultTeamSubscriptionBillingModeProvider;
    this.orgAccess = orgAccess ?? dbTeamSubscriptionOrgAccess;
  }

  /** 현재 요금 모드(무료/유료). 관리자 설정(AppConfig billingMode)에서 읽는다. */
  async getBillingMode(): Promise<BillingMode> {
    return this.modeProvider.getBillingMode();
  }

  /**
   * 사업계획서 요금제 목록. 웹에서 요금제 선택 화면을 그릴 때 쓴다.
   * 금액·한도는 서버가 유일한 정본이라 웹에 하드코딩하지 않는다.
   * 가격표는 공개 정보(제출된 사업계획서)라 로그인이 필요 없다.
   */
  listTiers(): { tiers: TeamSubscriptionTierView[] } {
    return {
      tiers: SUBSCRIPTION_TIER_IDS.map((tierId) => SUBSCRIPTION_TIERS[tierId]),
    };
  }

  private async requireMember(userId: string, organizationId: string): Promise<string> {
    const role = await this.orgAccess.getRole(userId, organizationId);
    if (!role) throw new NotFoundException("접근 가능한 조직이 없습니다.");
    return role;
  }

  private async requireBillingManager(userId: string, organizationId: string): Promise<void> {
    const role = await this.orgAccess.getRole(userId, organizationId);
    if (!role) throw new NotFoundException("접근 가능한 조직이 없습니다.");
    if (role !== "owner" && role !== "admin") {
      throw new ForbiddenException("팀 구독 변경은 조직 소유자나 관리자만 할 수 있어요.");
    }
  }

  async getStatus(
    userIdValue: string | undefined,
    organizationIdValue: unknown,
  ): Promise<TeamSubscriptionPublicView> {
    const userId = requireUserId(userIdValue);
    const organizationId = requireOrganizationId(organizationIdValue);
    await this.requireMember(userId, organizationId);
    const record = await this.store.getSubscription(organizationId);
    const billingMode = await this.getBillingMode();
    return toPublicView(record, organizationId, billingMode);
  }

  async listCharges(
    userIdValue: string | undefined,
    organizationIdValue: unknown,
    limitValue: unknown,
  ): Promise<{ charges: TeamSubscriptionChargeView[] }> {
    const userId = requireUserId(userIdValue);
    const organizationId = requireOrganizationId(organizationIdValue);
    await this.requireMember(userId, organizationId);
    const limit = typeof limitValue === "number" && Number.isInteger(limitValue)
      ? Math.min(50, Math.max(1, limitValue))
      : 50;
    const rows = await this.store.listCharges(organizationId, limit);
    return { charges: rows.map(toChargeView) };
  }

  /**
   * 요금제(티어) 선택·변경. 조직 소유자·관리자만 할 수 있다.
   * 티어의 월 이용료와 좌석 수가 그대로 적용되고 구독은 활성 상태가 된다.
   * 무료 모드에서도 요금제를 기록할 수 있지만 한도는 적용되지 않는다.
   * 제작사 티어는 고정 좌석 수가 없어 seatCount를 함께 받는다(1~100).
   */
  async assignTier(
    userIdValue: string | undefined,
    organizationIdValue: unknown,
    body: unknown,
  ): Promise<TeamSubscriptionPublicView> {
    const userId = requireUserId(userIdValue);
    const organizationId = requireOrganizationId(organizationIdValue);
    await this.requireBillingManager(userId, organizationId);
    const input = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
    const tier = getSubscriptionTier(input.tierId);
    if (!tier) throw new BadRequestException("요금제를 확인해 주세요.");
    let seatCount: number;
    if (tier.seatCap !== null) {
      seatCount = tier.seatCap;
    } else {
      const requested = validateStudioSeatCount(input.seatCount);
      if (requested !== null) {
        seatCount = requested;
      } else {
        const existing = await this.store.getSubscription(organizationId);
        seatCount = existing?.seatCount ?? 1;
      }
    }

    const now = new Date();
    const existing = await this.store.getSubscription(organizationId);
    const record = await this.store.upsertSubscription({
      organizationId,
      customerKey: organizationId,
      billingKey: null,
      status: "active",
      tierId: tier.id,
      seatCount,
      monthlyAmountKrw: tier.monthlyPriceKrw,
      failedAttempts: 0,
      nextBillingAt: nextMonthlyBillingDate(now),
      nextRetryAt: null,
      lastChargeAt: existing?.lastChargeAt ?? null,
      cancelledAt: null,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    });
    const billingMode = await this.getBillingMode();
    return toPublicView(record, organizationId, billingMode);
  }

  /**
   * 월 이용료 장부 기록. 유료 모드에서만 만들 수 있다. 실제 결제가 아니라
   * 금액·기간을 적은 장부 항목(DONE)이다. 기록하면 정산 상태가 활성으로
   * 돌아가고 다음 정산일이 1개월 뒤로 미뤄진다.
   */
  async recordLedgerCharge(
    userIdValue: string | undefined,
    organizationIdValue: unknown,
  ): Promise<{ subscription: TeamSubscriptionPublicView; charge: TeamSubscriptionChargeView }> {
    const organizationId = requireOrganizationId(organizationIdValue);
    const previous = this.chargeLocks.get(organizationId) ?? Promise.resolve();
    const run = previous.then(
      () => this.recordLedgerChargeInner(userIdValue, organizationIdValue),
      () => this.recordLedgerChargeInner(userIdValue, organizationIdValue),
    );
    this.chargeLocks.set(organizationId, run);
    try {
      return await run;
    } finally {
      if (this.chargeLocks.get(organizationId) === run) this.chargeLocks.delete(organizationId);
    }
  }

  private async recordLedgerChargeInner(
    userIdValue: string | undefined,
    organizationIdValue: unknown,
  ): Promise<{ subscription: TeamSubscriptionPublicView; charge: TeamSubscriptionChargeView }> {
    const userId = requireUserId(userIdValue);
    const organizationId = requireOrganizationId(organizationIdValue);
    await this.requireBillingManager(userId, organizationId);
    const billingMode = await this.getBillingMode();
    if (billingMode !== "paid") {
      throw new BadRequestException("무료 모드에서는 청구 기록을 만들지 않아요.");
    }
    const record = await this.store.getSubscription(organizationId);
    if (!record) {
      throw new NotFoundException("팀 구독이 없어요. 먼저 요금제를 선택해 주세요.");
    }
    if (record.status === "cancelled") {
      throw new BadRequestException("해지된 구독은 청구 기록을 만들 수 없어요.");
    }
    if (record.status === "suspended") {
      throw new BadRequestException("중단된 구독은 상태를 활성으로 바꾼 뒤 청구 기록을 만들어 주세요.");
    }

    const now = new Date();
    if (
      record.lastChargeAt
      && record.nextBillingAt
      && record.nextBillingAt.getTime() > now.getTime()
    ) {
      throw new ConflictException(
        "이번 정산 기간의 청구 기록이 이미 있어요. 다음 정산일 이후에 기록해 주세요.",
      );
    }
    const charge = await this.store.createCharge({
      id: randomUUID(),
      organizationId,
      orderId: `${ORDER_PREFIX}${randomUUID().replaceAll("-", "")}`,
      orderName: ORDER_NAME,
      amount: record.monthlyAmountKrw,
      currency: "KRW",
      status: "DONE",
      paymentKey: null,
      method: "ledger",
      receiptUrl: "",
      failureCode: "",
      cancelReason: "",
      cancelIdempotencyKey: null,
      approvedAt: now,
      refundedAt: null,
    });
    const updated = await this.store.updateSubscription(organizationId, {
      status: "active",
      failedAttempts: 0,
      nextBillingAt: nextMonthlyBillingDate(now),
      nextRetryAt: null,
      lastChargeAt: now,
    });
    return {
      subscription: toPublicView(updated ?? record, organizationId, billingMode),
      charge: toChargeView(charge),
    };
  }

  /**
   * 정산 상태 장부 변경. 조직 소유자·관리자만 할 수 있다. 실제 결제 실패가
   * 아니라 장부 기준으로 연체·중단·활성을 기록한다.
   * - past_due: 실패 횟수 1 증가, 재시도 일정 기록. 상한에 닿으면 중단 상태가 된다.
   * - suspended: 실패 횟수를 상한으로 두고 자동 재시도를 멈춘다.
   * - active: 실패 횟수 초기화, 재시도 일정 제거.
   * 해지는 setStatus가 아니라 cancelSubscription으로 한다.
   */
  async setStatus(
    userIdValue: string | undefined,
    organizationIdValue: unknown,
    body: unknown,
  ): Promise<TeamSubscriptionPublicView> {
    const userId = requireUserId(userIdValue);
    const organizationId = requireOrganizationId(organizationIdValue);
    await this.requireBillingManager(userId, organizationId);
    const input = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
    const status = input.status;
    if (status !== "past_due" && status !== "suspended" && status !== "active") {
      throw new BadRequestException("정산 상태를 확인해 주세요.");
    }
    const record = await this.store.getSubscription(organizationId);
    if (!record) throw new NotFoundException("팀 구독이 없어요. 먼저 요금제를 선택해 주세요.");
    if (record.status === "cancelled") {
      throw new BadRequestException("해지된 구독은 상태를 바꿀 수 없어요.");
    }
    const now = new Date();
    let patch: Partial<TeamSubscriptionRecord>;
    if (status === "past_due") {
      const failedAttempts = record.failedAttempts + 1;
      if (failedAttempts >= TEAM_SUBSCRIPTION_MAX_DUNNING_ATTEMPTS) {
        patch = {
          status: "suspended",
          failedAttempts: TEAM_SUBSCRIPTION_MAX_DUNNING_ATTEMPTS,
          nextRetryAt: null,
        };
      } else {
        patch = {
          status: "past_due",
          failedAttempts,
          nextRetryAt: nextDunningRetryDate(failedAttempts, now),
        };
      }
    } else if (status === "suspended") {
      patch = {
        status: "suspended",
        failedAttempts: TEAM_SUBSCRIPTION_MAX_DUNNING_ATTEMPTS,
        nextRetryAt: null,
      };
    } else {
      patch = { status: "active", failedAttempts: 0, nextRetryAt: null };
    }
    const updated = await this.store.updateSubscription(organizationId, patch);
    const billingMode = await this.getBillingMode();
    return toPublicView(updated ?? record, organizationId, billingMode);
  }

  /** 구독 해지. 향후 정산을 중단한다. 이미 기록한 장부는 남는다. 해지는 멱등하다. */
  async cancelSubscription(
    userIdValue: string | undefined,
    organizationIdValue: unknown,
  ): Promise<TeamSubscriptionPublicView> {
    const userId = requireUserId(userIdValue);
    const organizationId = requireOrganizationId(organizationIdValue);
    await this.requireBillingManager(userId, organizationId);
    const record = await this.store.getSubscription(organizationId);
    if (!record) throw new NotFoundException("팀 구독이 없어요.");
    const now = new Date();
    const updated = record.status === "cancelled"
      ? record
      : await this.store.updateSubscription(organizationId, {
        billingKey: null,
        status: "cancelled",
        nextBillingAt: null,
        nextRetryAt: null,
        cancelledAt: now,
      });
    const billingMode = await this.getBillingMode();
    return toPublicView(updated ?? record, organizationId, billingMode);
  }
}
