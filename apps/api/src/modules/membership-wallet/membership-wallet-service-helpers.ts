/**
 * 지갑 서비스의 입력 검증·기간 계산·행 타입 도우미.
 * 서비스 본체가 커져 책임을 나눴다. 동작은 옮기기 전과 같다.
 */
import { BadRequestException, ForbiddenException } from "@nestjs/common";

import {
  MEMBER_CREATOR_LEVELS,
  MEMBER_SELLER_LEVELS,
  MEMBER_TRUST_LEVELS,
  MEMBERSHIP_ECONOMY_POLICY,
  MEMBERSHIP_ENTITLEMENT_KEYS,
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
