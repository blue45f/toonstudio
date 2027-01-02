/**
 * 지갑 서비스의 입력 검증·기간 계산·행 타입 도우미.
 * 서비스 본체가 커져 책임을 나눴다. 동작은 옮기기 전과 같다.
 */
import { BadRequestException, ConflictException, ForbiddenException } from "@nestjs/common";

import {
  MEMBER_CREATOR_LEVELS,
  MEMBER_SELLER_LEVELS,
  MEMBER_TRUST_LEVELS,
  MEMBERSHIP_ECONOMY_POLICY,
  MEMBERSHIP_ENTITLEMENT_KEYS,
  type CreditFeatureKey,
  type CreditCostPolicy,
  type MemberCreatorLevel,
  type MemberSellerLevel,
  type MemberTrustLevel,
  type MembershipEntitlementKey,
  type WalletAsset,
} from "@toonstudio/contracts/membership-wallet";

export const RESERVATION_TTL_MS = 10 * 60 * 1000;
export const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
export type WalletAccountRow = {
  id: string;
  userId: string;
  asset: WalletAsset;
  availableAmount: string | number;
  reservedAmount: string | number;
  lifetimeGranted: string | number;
  lifetimeSpent: string | number;
};

export type ReservationRow = {
  id: string;
  accountId: string;
  userId: string;
  featureKey: string | null;
  requestedAmount: string | number;
  capturedAmount: string | number;
  idempotencyKey: string;
  status: "reserved" | "captured" | "released" | "expired";
  expiresAt: Date;
  metadata?: unknown;
};

export type LotRow = {
  id: string;
  accountId: string;
  remainingAmount: string | number;
  reservedAmount: string | number;
  spendPriority: number;
  expiresAt: Date | null;
};

export type AllocationRow = {
  id: string;
  lotId: string;
  allocatedAmount: string | number;
  capturedAmount: string | number;
};

export function asInt(value: string | number): number {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed)) {
    throw new Error("wallet_amount_out_of_safe_integer_range");
  }
  return parsed;
}

export function requireUserId(userId: string | undefined): string {
  const normalized = userId?.trim();
  if (!normalized) throw new ForbiddenException("로그인이 필요해요.");
  return normalized;
}

export function positiveInteger(value: unknown, label: string, max = 1_000_000_000): number {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > max) {
    throw new BadRequestException(`${label} 값이 올바르지 않아요.`);
  }
  return parsed;
}

export function nonNegativeInteger(value: unknown, label: string, max = 1_000_000_000): number {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 0 || parsed > max) {
    throw new BadRequestException(label + " 값이 올바르지 않아요.");
  }
  return parsed;
}

export function signedNonZeroInteger(
  value: unknown,
  label: string,
  max = 1_000_000_000,
): number {
  const parsed = Number(value);
  if (
    !Number.isSafeInteger(parsed)
    || parsed === 0
    || Math.abs(parsed) > max
  ) {
    throw new BadRequestException(label + " 값이 올바르지 않아요.");
  }
  return parsed;
}

export function boundedText(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

export function addUtcMonths(date: Date, months: number): Date {
  const next = new Date(date);
  const day = next.getUTCDate();
  next.setUTCDate(1);
  next.setUTCMonth(next.getUTCMonth() + months);
  const monthEnd = new Date(next);
  monthEnd.setUTCMonth(monthEnd.getUTCMonth() + 1, 0);
  next.setUTCDate(Math.min(day, monthEnd.getUTCDate()));
  return next;
}

export function sourcePriority(source: string): number {
  if (source === "promotion" || source === "event" || source === "compensation") return 10;
  if (source === "refund") return 15;
  if (source.startsWith("activity:")) return 20;
  if (source === "membership") return 30;
  if (source === "admin") return 40;
  if (source === "purchase") return 900;
  return 100;
}

export function kstDayBounds(date = new Date()): {
  dayKey: string;
  start: Date;
  end: Date;
} {
  const shifted = new Date(date.getTime() + KST_OFFSET_MS);
  const dayKey = shifted.toISOString().slice(0, 10);
  const [year, month, day] = dayKey.split("-").map(Number);
  const start = new Date(Date.UTC(year!, month! - 1, day!) - KST_OFFSET_MS);
  const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
  return { dayKey, start, end };
}

export function kstMonthBounds(date = new Date()) {
  const shifted = new Date(date.getTime() + KST_OFFSET_MS);
  const year = shifted.getUTCFullYear();
  const month = shifted.getUTCMonth();
  const cycleKey = year + "-" + String(month + 1).padStart(2, "0");
  const start = new Date(Date.UTC(year, month, 1) - KST_OFFSET_MS);
  const end = new Date(Date.UTC(year, month + 1, 1) - KST_OFFSET_MS);
  return { cycleKey, start, end };
}

export function rewardPointExpiry(from = new Date()): Date | null {
  const days = MEMBERSHIP_ECONOMY_POLICY.pointExpiryDays;
  return days === null ? null : new Date(from.getTime() + days * 86_400_000);
}

export function isCreatorLevel(value: unknown): value is MemberCreatorLevel {
  return typeof value === "string"
    && (MEMBER_CREATOR_LEVELS as readonly string[]).includes(value);
}

export function isTrustLevel(value: unknown): value is MemberTrustLevel {
  return typeof value === "string"
    && (MEMBER_TRUST_LEVELS as readonly string[]).includes(value);
}

export function isSellerLevel(value: unknown): value is MemberSellerLevel {
  return typeof value === "string"
    && (MEMBER_SELLER_LEVELS as readonly string[]).includes(value);
}

export function isEntitlementKey(value: string): value is MembershipEntitlementKey {
  return (MEMBERSHIP_ENTITLEMENT_KEYS as readonly string[]).includes(value);
}

/** 멱등키 재사용이 같은 요청인지 비교할 수 있게 metadata를 키 순서와 무관한 문자열로 만든다. */
export function canonicalWalletMetadata(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value ?? null);
  if (Array.isArray(value)) return `[${value.map(canonicalWalletMetadata).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, entry]) => entry !== undefined)
    .sort(([a], [b]) => a.localeCompare(b));
  return `{${entries.map(([key, entry]) => `${JSON.stringify(key)}:${canonicalWalletMetadata(entry)}`).join(",")}}`;
}

/**
 * 같은 멱등키로 다른 금액·기능·상품을 예약하려 하면 거부한다.
 * 키만으로 기존 예약을 돌려주면 저렴한 예약으로 비싼 상품을 capture할 수 있다.
 */
export function assertWalletReservationMatches(
  existing: ReservationRow,
  expected: { accountId: string; featureKey?: string | null; amount: number; metadata?: Record<string, unknown> },
): void {
  const matches = existing.accountId === expected.accountId
    && (existing.featureKey ?? null) === (expected.featureKey ?? null)
    && asInt(existing.requestedAmount) === expected.amount
    && canonicalWalletMetadata(existing.metadata ?? {}) === canonicalWalletMetadata(expected.metadata ?? {});
  if (!matches) {
    throw new ConflictException({
      code: "wallet_reservation_idempotency_mismatch",
      message: "같은 요청 식별자로 다른 예약이 이미 있어요. 새 요청으로 다시 시도해 주세요.",
    });
  }
}

/** 적용된 서버 정책으로 예약 견적을 반환한다. */
export function projectWalletCreditEstimate<T extends CreditCostPolicy>(featureValue: CreditFeatureKey, units: number, policy: T) {
  // 가변 가격 기능(market.purchase)은 단위 1 = 1크레딧이라 정책 상한까지 허용한다.
  // 고정 단가 기능은 기존 1,000단위 상한을 유지한다.
  const maxUnits = featureValue === "market.purchase" && policy.baseCredits > 0
    ? Math.max(1_000, Math.ceil(policy.maximumCredits / policy.baseCredits))
    : 1_000;
  if (!Number.isFinite(units) || units < 0 || units > maxUnits) {
    throw new BadRequestException("사용량 단위가 올바르지 않아요.");
  }
  const base = Math.ceil(policy.baseCredits * units);
  return {
    feature: featureValue,
    credits: Math.min(
      policy.maximumCredits,
      Math.max(policy.minimumCredits, base),
    ),
    policy,
  };
}
