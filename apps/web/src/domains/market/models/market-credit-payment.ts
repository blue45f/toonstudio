import { nativePurchaseUnavailableMessage } from "./market-quote";

import * as membershipWalletClient from "@/platform/membership-wallet-client";
import type {
  MarketplaceCreditPaymentResult,
  MembershipOverview,
} from "@/platform/membership-wallet-client";

export const DEFAULT_KRW_PER_STUDIO_CREDIT = 10;

export type MembershipWalletSyncListener = (overview?: MembershipOverview) => void;

const walletSyncListeners = new Set<MembershipWalletSyncListener>();

export function subscribeMembershipWalletSync(
  listener: MembershipWalletSyncListener,
): () => void {
  walletSyncListeners.add(listener);
  return () => {
    walletSyncListeners.delete(listener);
  };
}

function notifyMembershipWalletSync(
  listeners: ReadonlySet<MembershipWalletSyncListener>,
  overview?: MembershipOverview,
): void {
  for (const listener of listeners) {
    if (!walletSyncListeners.has(listener)) continue;
    try {
      listener(overview);
    } catch {
      // 구독자 알림 오류가 결제 후처리를 막지 않는다.
    }
  }
}

/**
 * 원화 가격을 서버 정본 스튜디오 크레딧(10원 = 1 C, 올림)으로 환산한다.
 * Rust `credits_for_krw` 규칙과 동일하게 0원 이하는 0을 돌려준다.
 */
export function creditPriceForKrw(
  krwAmount: number,
  krwPerCredit: number = DEFAULT_KRW_PER_STUDIO_CREDIT,
): number {
  if (!Number.isFinite(krwAmount) || krwAmount <= 0) return 0;
  const safeRate =
    Number.isFinite(krwPerCredit) && krwPerCredit > 0
      ? krwPerCredit
      : DEFAULT_KRW_PER_STUDIO_CREDIT;
  return Math.ceil(krwAmount / safeRate);
}

export type MarketplaceCreditPaymentAttempt =
  | {
      readonly ok: true;
      readonly alreadyEntitled: false;
      readonly result: MarketplaceCreditPaymentResult;
    }
  | {
      readonly ok: true;
      readonly alreadyEntitled: true;
    }
  | {
      readonly ok: false;
      readonly message: string;
      readonly code: string | null;
      readonly status: number | null;
    };

function readErrorCode(error: unknown): string | null {
  if (!error || typeof error !== "object") return null;
  if ("code" in error && typeof (error as { code?: unknown }).code === "string") {
    const code = (error as { code: string }).code.trim().toLowerCase();
    return code || null;
  }
  if (
    "data" in error
    && error.data
    && typeof error.data === "object"
    && "code" in error.data
    && typeof (error.data as { code?: unknown }).code === "string"
  ) {
    const code = (error.data as { code: string }).code.trim().toLowerCase();
    return code || null;
  }
  return null;
}

function readErrorStatus(error: unknown): number | null {
  if (!error || typeof error !== "object") return null;
  if ("status" in error && typeof (error as { status?: unknown }).status === "number") {
    return (error as { status: number }).status;
  }
  if (
    "response" in error
    && error.response
    && typeof error.response === "object"
    && "status" in error.response
    && typeof (error.response as { status?: unknown }).status === "number"
  ) {
    return (error.response as { status: number }).status;
  }
  return null;
}

export function createMarketplaceCreditPaymentRequestId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `mkt-credit-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

export function isMarketplaceAlreadyEntitledError(error: unknown): boolean {
  return readErrorCode(error) === "marketplace_already_entitled";
}

export function formatMarketplaceCreditPaymentError(error: unknown): string {
  const code = readErrorCode(error);
  const status = readErrorStatus(error);

  if (
    code === "wallet_balance_insufficient"
    || code === "commerce_payment_required"
    || status === 402
  ) {
    return "서버 크레딧 잔액이 부족해요. 지갑에서 보유 크레딧과 적립 방법을 확인해 주세요.";
  }
  if (code === "studio_credit_daily_limit_exceeded") {
    return "오늘 사용할 수 있는 크레딧 한도를 초과했어요. 내일 다시 시도해 주세요.";
  }
  if (code === "studio_credit_generation_cooldown") {
    return "요청이 너무 빨라 잠시 제한됐어요. 잠시 후 다시 시도해 주세요.";
  }
  if (code === "paid_operations_disabled") {
    return "현재 유료 크레딧 결제가 비활성화되어 있어요.";
  }
  if (code === "commerce_native_purchase_unavailable") {
    return nativePurchaseUnavailableMessage((ko) => ko);
  }
  if (code === "marketplace_self_purchase") {
    return "본인이 등록한 소재는 크레딧으로 구매할 수 없어요.";
  }
  if (code === "marketplace_card_order_pending") {
    return "진행 중인 결제 주문이 있어요. 주문 내역을 확인하거나 취소한 뒤 다시 시도해 주세요.";
  }
  if (code === "marketplace_free_item") {
    return "이 소재는 무료로 받을 수 있어요. 일반 추가 버튼을 이용해 주세요.";
  }
  if (code === "commerce_market_current_release_required") {
    return "새 버전이 공개됐어요. 화면을 새로고침한 뒤 최신 버전으로 다시 시도해 주세요.";
  }
  if (code === "commerce_market_resource_unavailable") {
    return "현재 구매할 수 없는 소재예요.";
  }
  if (
    code === "marketplace_settlement_ambiguous"
    || code === "marketplace_request_reused_after_release"
    || code === "marketplace_request_mismatch"
  ) {
    return "결제 요청 상태를 확인하지 못했어요. 잠시 후 다시 시도해 주세요.";
  }
  if (status === 401 || status === 403) {
    return "로그인 상태를 확인한 뒤 다시 시도해 주세요.";
  }
  if (error instanceof Error && error.message.trim()) {
    return error.message.trim();
  }
  return "크레딧 결제를 처리하지 못했어요. 네트워크와 지갑 잔액을 확인한 뒤 다시 시도해 주세요.";
}

export function syncMembershipWalletOverview(): void {
  const snapshot = new Set(walletSyncListeners);
  if (
    !Object.prototype.hasOwnProperty.call(membershipWalletClient, "getMembershipOverview")
    || typeof membershipWalletClient.getMembershipOverview !== "function"
  ) {
    notifyMembershipWalletSync(snapshot);
    return;
  }
  try {
    void Promise.resolve(membershipWalletClient.getMembershipOverview())
      .then((overview) => {
        notifyMembershipWalletSync(snapshot, overview);
      })
      .catch(() => {
        notifyMembershipWalletSync(snapshot);
      });
  } catch {
    notifyMembershipWalletSync(snapshot);
  }
}

export async function executeMarketplaceCreditPayment(
  releaseId: string,
): Promise<MarketplaceCreditPaymentAttempt> {
  const requestId = createMarketplaceCreditPaymentRequestId();
  try {
    const result = await membershipWalletClient.payMarketplaceWithCredits(releaseId, requestId);
    syncMembershipWalletOverview();
    return { ok: true, alreadyEntitled: false, result };
  } catch (caught) {
    if (isMarketplaceAlreadyEntitledError(caught)) {
      syncMembershipWalletOverview();
      return { ok: true, alreadyEntitled: true };
    }
    return {
      ok: false,
      message: formatMarketplaceCreditPaymentError(caught),
      code: readErrorCode(caught),
      status: readErrorStatus(caught),
    };
  }
}
