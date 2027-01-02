/**
 * studio-ai-credit-charge.ts — 서버 AI 1곳(StudioAiService.completeAdmitted)의
 * 크레딧 차감 오케스트레이션. Nest에 의존하지 않는 순수 모듈이다.
 *
 * 판정 (설계서 CREDIT_SYSTEM_DESIGN.md §1.2/§1.5, 조사 §4.2):
 *  - 차감 대상은 운영자 부담 경로뿐이다. 제공자 freePool=true(무료 풀)인
 *    호출은 쿼터로만 관리하고 차감하지 않는다.
 *  - BYOK 자동 채색 경로에는 차감을 붙이지 않는다. 이 모듈은 서버 AI
 *    (studio-ai chat) 경로 전용이며, 웹 BYOK 채색과는 무관하다.
 *  - 단가 키는 기존 10종 중 해당 작업에 맞는 것만 쓴다. 새 단가 키를
 *    만들지 않는다: translation 작업 -> ai.translation, 그 외 채팅 작업 ->
 *    ai.text.generate (1단위/요청).
 *  - 예약 멱등키는 studio-ai 멱등키(최대 128자)에 접두사를 붙인
 *    `studio-ai-credit:<key>`(최대 145자 < 지갑 멱등키 상한 200자)이다.
 *    동일 AI 요청의 재시도는 admission 게이트가 이미 차단하므로, 이 키는
 *    동일 AI 요청에 대한 중복 차감을 막는 두 번째 방어선이다.
 *  - 성공 시 capture / 그 외(실패·중단·모호함) 시 release가 원칙이다.
 *    단, 최종 제공자가 무료 풀일 때는 예약 자체를 해제한다 (무료 풀
 *    성공에 과금하지 않기 위해, 예약 시점에는 후보에 운영자 부담
 *    제공자가 포함돼 있으면 예약을 잡아 두었다가 최종 제공자로 판정한다).
 *    모호함(ambiguous) 결과에 capture하지 않는 것은 불확실한 결과에
 *    과금하지 않기 위한 선택이며, 운영자 부담 리스크로 기록에 남긴다.
 *
 * 상한이 없는 기존 호출은 지갑 미주입 시 차감을 건너뛴다. 명시적 상한이
 * 있는 유료 호출은 지갑이 없으면 실행을 거절한다. 운영 배선에서는
 * StudioAiModule이 MembershipWalletModule을 import해 지갑을 제공한다.
 */
import { HttpException } from "@nestjs/common";
import type { CreditFeatureKey } from "../membership-wallet/credit-pricing";
import { isStudioAiCreditLimit, type StudioAiCreditBillingReceipt } from "@toonstudio/contracts/studio-ai-credit-limit";
import {
  PAID_OPERATIONS_DISABLED,
  PAID_OPERATIONS_SETTING_STORE,
  resolvePaidOperationsEnabled,
  type PaidOperationsSettingStore,
} from "../membership-wallet/paid-operations-gate";

/** 어드민 유료 운영 스토어 토큰·타입 재노출 (호출부에서 게이트 스토어 주입 시 사용). */
export { PAID_OPERATIONS_SETTING_STORE, type PaidOperationsSettingStore };

export const STUDIO_AI_CREDIT_WALLET = Symbol("STUDIO_AI_CREDIT_WALLET");

export const STUDIO_AI_CREDIT_IDEMPOTENCY_PREFIX = "studio-ai-credit:";

export type StudioAiCreditTask =
  | "assistant"
  | "composition"
  | "scenario"
  | "translation"
  | "dialogue"
  | "palette";

export interface StudioAiCreditProviderLike {
  freePool: boolean;
  /** 운영 프리미엄 경로처럼 운영자가 비용을 내는 제공자. 사용자 크레딧을 차감하지 않는다. */
  sponsored?: boolean;
}

export interface StudioAiCreditWallet {
  reserveStudioCredits(input: {
    userId: string;
    feature: CreditFeatureKey;
    units?: number;
    idempotencyKey: string;
    metadata?: Record<string, unknown>;
    maxCredits?: number;
    organizationId?: string;
  }): Promise<{ id: string; status: string; requestedAmount?: number }>;
  captureCreditReservation(reservationId: string): Promise<unknown>;
  releaseCreditReservation(reservationId: string): Promise<unknown>;
}

export interface StudioAiCreditCharge {
  charged: boolean;
  /** 지갑이 없어 차감 여부를 확인할 수 없는 경우. 0 청구로 표시하지 않는다. */
  settlementUnknown?: boolean;
  reservationId?: string;
  feature?: CreditFeatureKey;
  maxCredits?: number;
  reservedCredits?: number;
}

export function studioAiCreditFeatureForTask(
  task: string,
): CreditFeatureKey {
  return task === "translation" ? "ai.translation" : "ai.text.generate";
}

/** 후보 중 사용자 크레딧으로 내는 제공자(무료 풀도, 운영 후원도 아닌 경로)가 하나라도 있으면 예약 대상이다. */
export function shouldChargeStudioAiCredits(
  providers: readonly StudioAiCreditProviderLike[],
): boolean {
  return providers.some((provider) => !provider.freePool && provider.sponsored !== true);
}

export function studioAiCreditIdempotencyKey(
  studioAiIdempotencyKey: string,
): string {
  return `${STUDIO_AI_CREDIT_IDEMPOTENCY_PREFIX}${studioAiIdempotencyKey}`;
}

/** 서버 AI 크레딧 차감 오류 — 코드·HTTP 상태를 함께 담는다 (3D 차감과 동일 패턴). */
export class StudioAiCreditError extends Error {
  readonly code: string;
  readonly status: number;
  readonly details?: Record<string, unknown>;

  constructor(
    code: string,
    status: number,
    message: string,
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "StudioAiCreditError";
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

export function studioAiCreditHttpError(error: unknown): unknown {
  return error instanceof StudioAiCreditError
    ? new HttpException({ code: error.code, message: error.message, ...error.details }, error.status)
    : error;
}

export async function beginStudioAiCreditCharge(
  wallet: StudioAiCreditWallet | null | undefined,
  input: {
    userId: string;
    task: string;
    idempotencyKey: string;
    providers: readonly StudioAiCreditProviderLike[];
    maxCredits?: number;
    organizationId?: string;
  },
  paidOperations?: PaidOperationsSettingStore,
): Promise<StudioAiCreditCharge> {
  if (input.maxCredits !== undefined && !isStudioAiCreditLimit(input.maxCredits)) {
    throw new StudioAiCreditError("invalid_credit_limit", 400, "크레딧 상한을 확인해 주세요.");
  }
  if (!shouldChargeStudioAiCredits(input.providers)) {
    return { charged: false, ...(input.maxCredits === undefined ? {} : { maxCredits: input.maxCredits, reservedCredits: 0 }) };
  }
  if (!wallet) {
    if (input.maxCredits !== undefined) throw new StudioAiCreditError("credit_guard_unavailable", 503, "크레딧 상한을 확인할 수 없어 실행하지 않았어요.");
    return { charged: false, settlementUnknown: true };
  }
  // 유료 실행 게이트: 운영자 부담 차감 경로에서, 예약 전에 검사한다.
  // 스토어 미주입·미설정 시 false이므로 기본 OFF에서 예약하지 않는다.
  // 무료 풀만인 경로는 위에서 이미 { charged: false }로 빠져나갔으므로
  // 게이트 검사를 받지 않는다.
  if (!input.organizationId && !(await resolvePaidOperationsEnabled(paidOperations))) {
    throw new StudioAiCreditError(
      PAID_OPERATIONS_DISABLED,
      403,
      "유료 운영이 비활성화되어 있어 서버 AI 크레딧 차감을 실행할 수 없어요.",
      { feature: studioAiCreditFeatureForTask(input.task) },
    );
  }
  const feature = studioAiCreditFeatureForTask(input.task);
  const reservation = await wallet.reserveStudioCredits({
    userId: input.userId,
    feature,
    units: 1,
    idempotencyKey: studioAiCreditIdempotencyKey(input.idempotencyKey),
    ...(input.maxCredits === undefined ? {} : { maxCredits: input.maxCredits }),
    ...(input.organizationId === undefined ? {} : { organizationId: input.organizationId }),
    metadata: {
      task: input.task,
      studioAiIdempotencyKey: input.idempotencyKey,
    },
  });
  if (!isStudioAiCreditLimit(reservation.requestedAmount)) {
    await wallet.releaseCreditReservation(reservation.id);
    throw new StudioAiCreditError("credit_limit_unverified", 503, "예약 금액을 확인할 수 없어 실행하지 않았어요.");
  }
  if (input.maxCredits !== undefined) {
    if (reservation.status !== "reserved") throw new StudioAiCreditError("credit_reservation_not_active", 409, "이미 정산되거나 만료된 요청은 다시 실행하지 않았어요.");
    if (reservation.requestedAmount > input.maxCredits) {
      await wallet.releaseCreditReservation(reservation.id);
      throw new StudioAiCreditError("credit_limit_unverified", 503, "예약 금액의 상한을 확인할 수 없어 실행하지 않았어요.");
    }
    return { charged: true, reservationId: reservation.id, feature, maxCredits: input.maxCredits, reservedCredits: reservation.requestedAmount };
  }
  return { charged: true, reservationId: reservation.id, feature, reservedCredits: reservation.requestedAmount };
}

export async function settleStudioAiCreditCharge(
  wallet: StudioAiCreditWallet | null | undefined,
  charge: StudioAiCreditCharge,
  outcome: { succeeded: boolean; providerFreePool: boolean },
): Promise<StudioAiCreditBillingReceipt | undefined> {
  if (!charge.charged) {
    if (charge.settlementUnknown) return undefined;
    return {
      version: 1, maxCredits: charge.maxCredits ?? 0, reservedCredits: 0, chargedCredits: 0, status: "not_charged",
    };
  }
  if (!wallet || !charge.reservationId) throw new Error("credit-settlement-unavailable");
  const capturing = outcome.succeeded && !outcome.providerFreePool;
  const settled = capturing ? await wallet.captureCreditReservation(charge.reservationId) : await wallet.releaseCreditReservation(charge.reservationId);
  const record = settled && typeof settled === "object" ? settled as Record<string, unknown> : null;
  const expectedStatus = capturing ? "captured" : "released";
  if (record?.status !== expectedStatus || !isStudioAiCreditLimit(record.capturedAmount)
    || record.capturedAmount > (charge.reservedCredits ?? 0) || (!capturing && record.capturedAmount !== 0)) {
    throw new Error("credit-settlement-unverified");
  }
  return { version: 1, maxCredits: charge.maxCredits ?? charge.reservedCredits ?? 0,
    reservedCredits: charge.reservedCredits ?? 0,
    chargedCredits: record.capturedAmount, status: expectedStatus };
}

/** 정산 장애가 생성 결과를 가리거나 재추론을 유도하지 않도록 청구 상태만 따로 남긴다. */
export async function finalizeStudioAiCreditCharge(wallet: StudioAiCreditWallet | null | undefined,
  charge: StudioAiCreditCharge, outcome: { succeeded: boolean; providerFreePool: boolean }, onFailure: () => void,
): Promise<StudioAiCreditBillingReceipt | undefined> {
  try { return await settleStudioAiCreditCharge(wallet, charge, outcome); }
  catch {
    onFailure();
    return { version: 1, maxCredits: charge.maxCredits ?? charge.reservedCredits ?? 0,
      reservedCredits: charge.reservedCredits ?? 0, chargedCredits: null, status: "unknown", retry: "reconciliation_required" };
  }
}
