/**
 * team-subscription-billing.service.ts — 팀 요금제 정기결제(빌링키 구독) 서비스.
 *
 * 흐름: 빌링키 발급(authKey + customerKey) → 즉시 첫 월 요금 과금 →
 * 매월 과금(chargeMonthly, 스케줄러·수동 재시도에서 호출) → 실패 시
 * 재시도 일정(dunning) → 해지(빌링키 삭제·향후 과금 중단) → 최근 과금 환불.
 * 빌링키는 저장소에서만 다루고 응답에는 절대 포함하지 않는다.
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
  ServiceUnavailableException,
} from "@nestjs/common";

import { resolveSupporterPaymentConfig, type SupporterPaymentConfig } from "../supporter-payment/supporter-payment.config";
import {
  cancelSupporterTossPayment,
} from "../supporter-payment/supporter-toss.provider";
import { ProductionExternalHttpError } from "../production-collaboration/production-integration-http";

import {
  calculateTeamSubscriptionAmount,
  nextDunningRetryDate,
  nextMonthlyBillingDate,
  TEAM_SUBSCRIPTION_MAX_DUNNING_ATTEMPTS,
} from "./team-subscription-pricing";
import {
  chargeTossBillingKey,
  issueTossBillingKey,
  queryTossBillingPaymentByOrderId,
  type TossBillingPayment,
} from "./team-subscription-billing.toss-provider";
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
export const TEAM_SUBSCRIPTION_TOSS_CLIENT = Symbol("TEAM_SUBSCRIPTION_TOSS_CLIENT");
export const TEAM_SUBSCRIPTION_ORG_ACCESS = Symbol("TEAM_SUBSCRIPTION_ORG_ACCESS");

export interface TeamSubscriptionTossClient {
  issueBillingKey(input: {
    config: SupporterPaymentConfig;
    authKey: string;
    customerKey: string;
  }): Promise<{ billingKey: string }>;
  chargeBillingKey(input: {
    config: SupporterPaymentConfig;
    billingKey: string;
    customerKey: string;
    amount: number;
    orderId: string;
    orderName: string;
    idempotencyKey: string;
  }): Promise<TossBillingPayment>;
  queryPaymentByOrderId(input: {
    config: SupporterPaymentConfig;
    orderId: string;
  }): Promise<TossBillingPayment>;
}

export const defaultTeamSubscriptionTossClient: TeamSubscriptionTossClient = {
  issueBillingKey: (input) => issueTossBillingKey(input),
  chargeBillingKey: (input) => chargeTossBillingKey(input),
  queryPaymentByOrderId: (input) => queryTossBillingPaymentByOrderId(input),
};

export interface TeamSubscriptionPublicView {
  readonly organizationId: string;
  /** 구독 없음(none)·활성(active)·연체(past_due)·중단(suspended)·해지(cancelled). */
  readonly status: TeamSubscriptionStatus | "none";
  readonly seatCount: number | null;
  readonly monthlyAmountKrw: number | null;
  readonly failedAttempts: number;
  readonly nextBillingAt: string | null;
  readonly nextRetryAt: string | null;
  readonly lastChargeAt: string | null;
  readonly cancelledAt: string | null;
  /** 정기결제(빌링키) 과금이 실제로 가능한지. false면 단건 결제만 가능하다. */
  readonly recurringSupported: boolean;
  readonly disabledReason: string | null;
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

const ORDER_NAME = "ToonStudio 팀 요금제 월 구독료";
const ORDER_PREFIX = "TS_TEAM_SUB_";
const CUSTOMER_KEY_PATTERN = /^[A-Za-z0-9\-_=]{1,50}$/;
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

function safeReceiptUrl(value: string | null | undefined): string {
  if (!value) return "";
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password ? url.toString() : "";
  } catch {
    return "";
  }
}

function dateOrNull(value: string | null | undefined): Date | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? null : date;
}

function toPublicView(
  record: TeamSubscriptionRecord | null,
  organizationId: string,
  config: SupporterPaymentConfig,
  enabled: boolean,
): TeamSubscriptionPublicView {
  return {
    organizationId,
    status: record?.status ?? "none",
    seatCount: record?.seatCount ?? null,
    monthlyAmountKrw: record?.monthlyAmountKrw ?? null,
    failedAttempts: record?.failedAttempts ?? 0,
    nextBillingAt: record?.nextBillingAt?.toISOString() ?? null,
    nextRetryAt: record?.nextRetryAt?.toISOString() ?? null,
    lastChargeAt: record?.lastChargeAt?.toISOString() ?? null,
    cancelledAt: record?.cancelledAt?.toISOString() ?? null,
    recurringSupported: enabled && config.serverReady,
    disabledReason: enabled ? config.disabledReason : "disabled",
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
  private readonly store: TeamSubscriptionStore;
  private readonly tossClient: TeamSubscriptionTossClient;
  private readonly orgAccess: TeamSubscriptionOrgAccess;

  constructor(
    @Optional() @Inject(TEAM_SUBSCRIPTION_STORE) store?: TeamSubscriptionStore,
    @Optional() @Inject(TEAM_SUBSCRIPTION_TOSS_CLIENT) tossClient?: TeamSubscriptionTossClient,
    @Optional() @Inject(TEAM_SUBSCRIPTION_ORG_ACCESS) orgAccess?: TeamSubscriptionOrgAccess,
  ) {
    this.store = store ?? dbTeamSubscriptionStore;
    this.tossClient = tossClient ?? defaultTeamSubscriptionTossClient;
    this.orgAccess = orgAccess ?? dbTeamSubscriptionOrgAccess;
  }

  /** 정기결제 활성화 여부. Toss 키(후원 결제와 동일)와 TEAM_SUBSCRIPTIONS_ENABLED=true가 모두 필요하다. */
  getBillingConfig(env: NodeJS.ProcessEnv = process.env): {
    enabled: boolean;
    config: SupporterPaymentConfig;
  } {
    const config = resolveSupporterPaymentConfig(env);
    const enabled = env.TEAM_SUBSCRIPTIONS_ENABLED?.trim().toLowerCase() === "true";
    return { enabled, config };
  }

  private requireBillingReady(): SupporterPaymentConfig {
    const { enabled, config } = this.getBillingConfig();
    if (!enabled || !config.serverReady) {
      throw new ServiceUnavailableException("팀 정기결제가 현재 활성화되어 있지 않아요.");
    }
    return config;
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
    const { enabled, config } = this.getBillingConfig();
    return toPublicView(record, organizationId, config, enabled);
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
   * 빌링키 발급 + 즉시 첫 월 요금 과금.
   * authKey는 Toss 결제창 SDK가 발급한 1회용 키다. 발급에 성공하면 첫 과금을
   * 바로 시도하고, 첫 과금이 실패해도 구독은 연체(past_due) 상태로 남아
   * 재시도 일정에 따라 다시 과금한다.
   */
  async issueBillingKey(
    userIdValue: string | undefined,
    organizationIdValue: unknown,
    body: unknown,
  ): Promise<{ subscription: TeamSubscriptionPublicView; charge: TeamSubscriptionChargeView | null }> {
    const userId = requireUserId(userIdValue);
    const organizationId = requireOrganizationId(organizationIdValue);
    await this.requireBillingManager(userId, organizationId);
    const config = this.requireBillingReady();
    const input = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
    const authKey = typeof input.authKey === "string" ? input.authKey.trim() : "";
    const customerKey = typeof input.customerKey === "string" ? input.customerKey.trim() : "";
    if (!authKey || authKey.length > 200) {
      throw new BadRequestException("빌링키 발급 인증 키(authKey)를 확인해 주세요.");
    }
    if (!CUSTOMER_KEY_PATTERN.test(customerKey)) {
      throw new BadRequestException("고객 키(customerKey)를 확인해 주세요.");
    }
    const amount = calculateTeamSubscriptionAmount(input.seatCount);
    if (!amount) throw new BadRequestException("좌석 수를 확인해 주세요.");

    const existing = await this.store.getSubscription(organizationId);
    if (existing?.status === "active" && existing.billingKey) {
      throw new ConflictException("이미 활성화된 팀 구독이 있어요. 결제 수단을 바꾸려면 해지 후 다시 등록해 주세요.");
    }

    let billingKey: string;
    try {
      const issued = await this.tossClient.issueBillingKey({ config, authKey, customerKey });
      billingKey = issued.billingKey;
    } catch {
      throw new BadRequestException("빌링키 발급에 실패했어요. 결제 수단을 확인해 주세요.");
    }
    if (!billingKey || billingKey.length > 500) {
      throw new BadRequestException("빌링키 발급에 실패했어요. 결제 수단을 확인해 주세요.");
    }

    const now = new Date();
    const record = await this.store.upsertSubscription({
      organizationId,
      customerKey,
      billingKey,
      status: "active",
      seatCount: amount.seatCount,
      monthlyAmountKrw: amount.monthlyAmountKrw,
      failedAttempts: 0,
      nextBillingAt: nextMonthlyBillingDate(now),
      nextRetryAt: null,
      lastChargeAt: null,
      cancelledAt: null,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    });

    // 가입 시 첫 달 요금을 즉시 과금한다.
    const charge = await this.attemptCharge(record, config, now, true);
    const updated = await this.store.getSubscription(organizationId);
    const { enabled, config: viewConfig } = this.getBillingConfig();
    return {
      subscription: toPublicView(updated ?? record, organizationId, viewConfig, enabled),
      charge: charge ? toChargeView(charge) : null,
    };
  }

  /**
   * 월 정기결제 과금. 결제일이 되지 않았으면 force=true일 때만 과금한다.
   * 스케줄러는 결제일이 지난 구독에 대해 force 없이 호출하고, 소유자의
   * 수동 재시도는 force=true로 호출한다.
   */
  async chargeMonthly(
    userIdValue: string | undefined,
    organizationIdValue: unknown,
    body: unknown,
  ): Promise<{ subscription: TeamSubscriptionPublicView; charge: TeamSubscriptionChargeView }> {
    const userId = requireUserId(userIdValue);
    const organizationId = requireOrganizationId(organizationIdValue);
    await this.requireBillingManager(userId, organizationId);
    const config = this.requireBillingReady();
    const force = body && typeof body === "object"
      ? (body as Record<string, unknown>).force === true
      : false;
    const record = await this.store.getSubscription(organizationId);
    if (!record || !record.billingKey) {
      throw new NotFoundException("활성화된 팀 구독이 없어요. 먼저 결제 수단을 등록해 주세요.");
    }
    if (record.status === "cancelled") {
      throw new BadRequestException("해지된 구독은 과금할 수 없어요.");
    }
    const now = new Date();
    if (!force && record.status === "suspended") {
      throw new BadRequestException("중단된 구독은 수동 재시도로만 과금할 수 있어요.");
    }
    if (!force && record.nextBillingAt && record.nextBillingAt.valueOf() > now.valueOf()) {
      throw new BadRequestException("다음 결제일이 아직 되지 않았어요.");
    }
    const charge = await this.attemptCharge(record, config, now, false);
    const updated = await this.store.getSubscription(organizationId);
    const { enabled, config: viewConfig } = this.getBillingConfig();
    return {
      subscription: toPublicView(updated ?? record, organizationId, viewConfig, enabled),
      charge: toChargeView(charge),
    };
  }

  async updateSeats(
    userIdValue: string | undefined,
    organizationIdValue: unknown,
    body: unknown,
  ): Promise<TeamSubscriptionPublicView> {
    const userId = requireUserId(userIdValue);
    const organizationId = requireOrganizationId(organizationIdValue);
    await this.requireBillingManager(userId, organizationId);
    const input = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
    const amount = calculateTeamSubscriptionAmount(input.seatCount);
    if (!amount) throw new BadRequestException("좌석 수를 확인해 주세요.");
    const record = await this.store.getSubscription(organizationId);
    if (!record) throw new NotFoundException("팀 구독이 없어요. 먼저 결제 수단을 등록해 주세요.");
    if (record.status === "cancelled") {
      throw new BadRequestException("해지된 구독은 좌석을 바꿀 수 없어요.");
    }
    const updated = await this.store.updateSubscription(organizationId, {
      seatCount: amount.seatCount,
      monthlyAmountKrw: amount.monthlyAmountKrw,
    });
    const { enabled, config } = this.getBillingConfig();
    return toPublicView(updated ?? record, organizationId, config, enabled);
  }

  /** 구독 해지. 저장된 빌링키를 삭제해 향후 과금을 중단한다. 이미 낸 요금은 환불하지 않는다. */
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
    const { enabled, config } = this.getBillingConfig();
    return toPublicView(updated ?? record, organizationId, config, enabled);
  }

  /** 가장 최근 승인 과금 전액 환불. Toss 단건 결제 취소 API를 재사용한다. */
  async refundLatestCharge(
    userIdValue: string | undefined,
    organizationIdValue: unknown,
    body: unknown,
  ): Promise<TeamSubscriptionChargeView> {
    const userId = requireUserId(userIdValue);
    const organizationId = requireOrganizationId(organizationIdValue);
    await this.requireBillingManager(userId, organizationId);
    const config = this.requireBillingReady();
    const input = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
    const reason = typeof input.reason === "string" ? input.reason.trim() : "";
    if (reason.length < 2) throw new BadRequestException("환불 사유를 2자 이상 입력해 주세요.");
    let charge = await this.store.latestDoneCharge(organizationId);
    if (!charge) throw new NotFoundException("환불할 승인 과금이 없어요.");
    if (!charge.paymentKey) throw new BadRequestException("승인된 결제 키가 없어요.");
    const paymentKey = charge.paymentKey;
    if (charge.status === "REFUNDED") return toChargeView(charge);
    if (!charge.cancelIdempotencyKey) {
      const updated = await this.store.updateCharge(charge.id, {
        cancelIdempotencyKey: randomUUID(),
      });
      if (updated) charge = updated;
    }
    try {
      await cancelSupporterTossPayment({
        config,
        paymentKey,
        reason,
        idempotencyKey: charge.cancelIdempotencyKey ?? randomUUID(),
      });
    } catch (error) {
      if (error instanceof ProductionExternalHttpError && error.uncertain) {
        const queried = await this.tossClient.queryPaymentByOrderId({ config, orderId: charge.orderId });
        if (queried.status !== "CANCELED") {
          throw new BadRequestException("환불 결과를 확인할 수 없어요. Toss 결제 상태를 확인해 주세요.");
        }
      } else {
        throw new BadRequestException("환불에 실패했어요. Toss 결제 상태를 확인해 주세요.");
      }
    }
    const refunded = await this.store.updateCharge(charge.id, {
      status: "REFUNDED",
      cancelReason: reason,
      refundedAt: new Date(),
    });
    return toChargeView(refunded ?? charge);
  }

  /**
   * 1회 과금 시도. 성공하면 구독을 활성 상태로 되돌리고 다음 결제일을
   * 1개월 뒤로 미룬다. 실패하면 연체 상태와 재시도 일정을 기록한다.
   * 결제 거절은 예외가 아니라 실패한 청구 기록으로 반환한다.
   */
  private async attemptCharge(
    record: TeamSubscriptionRecord,
    config: SupporterPaymentConfig,
    now: Date,
    isFirstCharge: boolean,
  ): Promise<TeamSubscriptionChargeRecord> {
    if (!record.billingKey) throw new Error("team_subscription_missing_billing_key");
    const orderId = `${ORDER_PREFIX}${randomUUID().replaceAll("-", "")}`;
    const charge = await this.store.createCharge({
      id: randomUUID(),
      organizationId: record.organizationId,
      orderId,
      orderName: ORDER_NAME,
      amount: record.monthlyAmountKrw,
      currency: "KRW",
      status: "READY",
      paymentKey: null,
      method: "",
      receiptUrl: "",
      failureCode: "",
      cancelReason: "",
      cancelIdempotencyKey: null,
      approvedAt: null,
      refundedAt: null,
    });

    let payment: TossBillingPayment | null = null;
    let failureCode = "";
    try {
      payment = await this.tossClient.chargeBillingKey({
        config,
        billingKey: record.billingKey,
        customerKey: record.customerKey,
        amount: record.monthlyAmountKrw,
        orderId,
        orderName: ORDER_NAME,
        idempotencyKey: randomUUID(),
      });
    } catch (error) {
      failureCode = error instanceof ProductionExternalHttpError
        ? error.code
        : "toss_charge_failed";
      if (error instanceof ProductionExternalHttpError && error.uncertain) {
        try {
          const queried = await this.tossClient.queryPaymentByOrderId({ config, orderId });
          if (queried.paymentKey && queried.status === "DONE") payment = queried;
        } catch {
          // 조회도 실패하면 실패 기록으로 남기고 재시도 일정에 맡긴다.
        }
      }
    }

    if (payment && payment.status === "DONE" && payment.totalAmount === record.monthlyAmountKrw) {
      const done = await this.store.updateCharge(charge.id, {
        status: "DONE",
        paymentKey: payment.paymentKey,
        method: payment.method ?? "",
        receiptUrl: safeReceiptUrl(payment.receipt?.url),
        approvedAt: dateOrNull(payment.approvedAt),
      });
      await this.store.updateSubscription(record.organizationId, {
        status: "active",
        failedAttempts: 0,
        nextBillingAt: nextMonthlyBillingDate(now),
        nextRetryAt: null,
        lastChargeAt: dateOrNull(payment.approvedAt) ?? now,
      });
      return done ?? charge;
    }

    if (payment && payment.status !== "DONE") {
      failureCode = `toss_status_${payment.status}`;
    }
    const failedAttempts = record.failedAttempts + 1;
    const nextRetryAt = nextDunningRetryDate(failedAttempts, now);
    const suspended = failedAttempts >= TEAM_SUBSCRIPTION_MAX_DUNNING_ATTEMPTS;
    const failed = await this.store.updateCharge(charge.id, {
      status: "FAILED",
      failureCode: failureCode || "toss_charge_failed",
      paymentKey: payment?.paymentKey ?? null,
    });
    await this.store.updateSubscription(record.organizationId, {
      status: suspended ? "suspended" : "past_due",
      failedAttempts,
      nextRetryAt: suspended ? null : nextRetryAt,
      nextBillingAt: isFirstCharge ? nextMonthlyBillingDate(now) : record.nextBillingAt,
    });
    return failed ?? charge;
  }
}
