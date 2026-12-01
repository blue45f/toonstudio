/**
 * BigInt 기반 안전 정수 KRW 최대 잉여법(Largest Remainder) 분배 · 프로토타입 오염 방지 맵 ·
 * 사업자 등록 증명(attestation) 실결제 권한 검증기.
 */

import {
  compareCodeUnits, constantTimeEqual, deriveDomainSigningKey,
  hasUnsafeIdentifierChars, hmacSha256Hex, isForbiddenObjectKey, serializeCanonicalFields,
} from "./hmac-sha256-primitives";

export const TOTAL_SHARE_BPS = 10_000;
export const MAX_SAFE_BIGINT = BigInt(Number.MAX_SAFE_INTEGER);

export type SettlementMode = "simulation-ledger-contract" | "live-pg-adapter";
export type RoyaltyStakeholderRole = "original-creator" | "co-writer" | "assistant-artist" | "platform-ops";
export type KrwSplitFailureCode =
  | "INVALID_AMOUNT" | "EMPTY_STAKEHOLDERS" | "DUPLICATE_STAKEHOLDER" | "INVALID_SHARE_BPS" | "SHARE_SUM_NOT_10000_BPS";

export interface BusinessRegistrationAttestation {
  readonly registrationNumber: string; readonly pgMerchantId: string;
  readonly attestedAtMs: number; readonly attestationSignatureHex: string;
}

export interface PaymentRuntimePolicy {
  readonly paymentsEnabled: boolean; readonly mode: SettlementMode;
  readonly registrationAttestation?: BusinessRegistrationAttestation | null;
  readonly adapterBoundaryNoticeKo: string;
}

export const DEFAULT_PRE_REGISTRATION_PAYMENT_POLICY: PaymentRuntimePolicy = {
  paymentsEnabled: false,
  mode: "simulation-ledger-contract",
  registrationAttestation: null,
  adapterBoundaryNoticeKo:
    "사업자 등록 전 시뮬레이션·원장 계약 모드(paymentsEnabled: false)입니다. 실제 카드 결제·에스크로 계좌 이체·세무 정산은 사업자 등록 증명 검증 및 외부 공인 PG 어댑터 연동 후 활성화됩니다.",
};

export interface RoyaltyStakeholderShare {
  readonly stakeholderId: string; readonly displayName: string;
  readonly role: RoyaltyStakeholderRole; readonly shareBps: number;
}

export interface KrwSplitAllocation {
  readonly stakeholderId: string; readonly displayName: string; readonly role: RoyaltyStakeholderRole;
  readonly shareBps: number; readonly amountKrw: number; readonly remainderBonusKrw: 0 | 1;
}

export type KrwSplitResult =
  | { readonly ok: true; readonly grossAmountKrw: number; readonly allocations: readonly KrwSplitAllocation[]; readonly sumAllocatedKrw: number; readonly conservedExact: true }
  | { readonly ok: false; readonly reasonCode: KrwSplitFailureCode; readonly messageKo: string; readonly allocations: readonly [] };

export function isValidNonNegativeKrw(value: number): boolean { return Number.isSafeInteger(value) && value >= 0; }
export function isValidPositiveKrw(value: number): boolean { return Number.isSafeInteger(value) && value > 0; }
export function safeAddKrw(a: number, b: number): number | null {
  if (!isValidNonNegativeKrw(a) || !isValidNonNegativeKrw(b)) return null;
  const sum = BigInt(a) + BigInt(b);
  return sum <= MAX_SAFE_BIGINT ? Number(sum) : null;
}
export function createNullProtoRecord(): Record<string, number> { return Object.create(null) as Record<string, number>; }
export function cloneNullProtoRecord(source: Readonly<Record<string, number>>): Record<string, number> {
  const copy = createNullProtoRecord();
  for (const key of Object.keys(source)) {
    if (!isForbiddenObjectKey(key)) copy[key] = source[key];
  }
  return copy;
}

function buildAttestationCanonical(registrationNumber: string, pgMerchantId: string, attestedAtMs: number): string {
  return serializeCanonicalFields(["biz-reg-attest-v1", registrationNumber.trim(), pgMerchantId.trim(), attestedAtMs]);
}

/** 사업자 등록·PG 가맹점 증명을 도메인 분리 키("biz-reg-v1") HMAC으로 서명 발급한다. */
export function createBusinessRegistrationAttestation(params: {
  readonly registrationNumber: string; readonly pgMerchantId: string;
  readonly attestedAtMs: number; readonly signingKey: string;
}): BusinessRegistrationAttestation {
  const regNo = params.registrationNumber.trim();
  const merchantId = params.pgMerchantId.trim();
  if (!regNo || !merchantId || !Number.isSafeInteger(params.attestedAtMs)) {
    throw new Error("사업자등록번호, PG 가맹점 ID, 증명 시각이 유효해야 합니다.");
  }
  const key = deriveDomainSigningKey(params.signingKey, "biz-reg-v1");
  return {
    registrationNumber: regNo, pgMerchantId: merchantId, attestedAtMs: params.attestedAtMs,
    attestationSignatureHex: hmacSha256Hex(key, buildAttestationCanonical(regNo, merchantId, params.attestedAtMs)),
  };
}

/** 실결제(live-pg-adapter) 실행 권한을 3중 검증한다(paymentsEnabled + mode + 서명된 사업자 등록 증명). */
export function isLivePgAdapterAuthorized(policy: PaymentRuntimePolicy, attestationVerificationKey?: string): boolean {
  if (policy.paymentsEnabled !== true || policy.mode !== "live-pg-adapter") return false;
  const att = policy.registrationAttestation;
  if (!att || !att.registrationNumber.trim() || !att.pgMerchantId.trim() || !Number.isSafeInteger(att.attestedAtMs)) return false;
  if (!attestationVerificationKey || !attestationVerificationKey.trim()) return false;
  const key = deriveDomainSigningKey(attestationVerificationKey, "biz-reg-v1");
  const expected = hmacSha256Hex(key, buildAttestationCanonical(att.registrationNumber, att.pgMerchantId, att.attestedAtMs));
  return constantTimeEqual(att.attestationSignatureHex, expected);
}

/** 부동소수점 오차 없는 BigInt 최대 잉여법(Largest Remainder) KRW 정수 분배(코드유닛 결정론 타이브레이커). */
export function allocateKrwLargestRemainder(
  grossAmountKrw: number,
  stakeholders: readonly RoyaltyStakeholderShare[],
): KrwSplitResult {
  if (!isValidNonNegativeKrw(grossAmountKrw)) {
    return { ok: false, reasonCode: "INVALID_AMOUNT", messageKo: "분배 금액은 0 이상의 안전한 정수(KRW)여야 합니다.", allocations: [] };
  }
  if (stakeholders.length === 0) {
    return { ok: false, reasonCode: "EMPTY_STAKEHOLDERS", messageKo: "수익을 분배할 이해관계자가 최소 1명 이상 필요합니다.", allocations: [] };
  }

  const seenIds = new Set<string>();
  let bpsSum = 0;
  const normalized: RoyaltyStakeholderShare[] = [];
  for (const item of stakeholders) {
    const id = typeof item.stakeholderId === "string" ? item.stakeholderId.trim() : "";
    if (!id || seenIds.has(id) || isForbiddenObjectKey(id) || hasUnsafeIdentifierChars(id)) {
      return { ok: false, reasonCode: "DUPLICATE_STAKEHOLDER", messageKo: "이해관계자 ID가 비어 있거나 중복·허용되지 않은 키입니다.", allocations: [] };
    }
    seenIds.add(id);
    if (!Number.isSafeInteger(item.shareBps) || item.shareBps < 0 || item.shareBps > TOTAL_SHARE_BPS) {
      return { ok: false, reasonCode: "INVALID_SHARE_BPS", messageKo: `[${item.displayName}] 지분율(${String(item.shareBps)})은 0~10000 bps 정수여야 합니다.`, allocations: [] };
    }
    bpsSum += item.shareBps;
    normalized.push({ ...item, stakeholderId: id });
  }
  if (bpsSum !== TOTAL_SHARE_BPS) {
    return { ok: false, reasonCode: "SHARE_SUM_NOT_10000_BPS", messageKo: `지분율 합계가 ${bpsSum} bps입니다. 정확히 10000 bps(100.00%)가 되어야 정산할 수 있습니다.`, allocations: [] };
  }

  const grossBig = BigInt(grossAmountKrw);
  const bpsTotalBig = BigInt(TOTAL_SHARE_BPS);
  const prelim = normalized.map((item, index) => {
    const product = grossBig * BigInt(item.shareBps);
    return { index, item, floorKrw: Number(product / bpsTotalBig), remainder: product % bpsTotalBig };
  });

  const leftoverKrw = grossAmountKrw - prelim.reduce((acc, row) => acc + row.floorKrw, 0);
  const ranked = [...prelim].sort((a, b) => {
    if (a.remainder !== b.remainder) return b.remainder > a.remainder ? 1 : -1;
    if (a.item.shareBps !== b.item.shareBps) return b.item.shareBps - a.item.shareBps;
    return compareCodeUnits(a.item.stakeholderId, b.item.stakeholderId);
  });

  const bonusSet = new Set<number>();
  for (let i = 0; i < leftoverKrw; i += 1) bonusSet.add(ranked[i].index);

  const allocations: KrwSplitAllocation[] = prelim.map((row) => {
    const bonus: 0 | 1 = bonusSet.has(row.index) ? 1 : 0;
    return {
      stakeholderId: row.item.stakeholderId, displayName: row.item.displayName,
      role: row.item.role, shareBps: row.item.shareBps, amountKrw: row.floorKrw + bonus, remainderBonusKrw: bonus,
    };
  });
  const sumAllocatedKrw = allocations.reduce((acc, row) => acc + row.amountKrw, 0);
  if (sumAllocatedKrw !== grossAmountKrw) {
    return { ok: false, reasonCode: "INVALID_AMOUNT", messageKo: "정수 합계 보존 검증에 실패했습니다.", allocations: [] };
  }
  return { ok: true, grossAmountKrw, allocations, sumAllocatedKrw, conservedExact: true };
}

export function allocateProportionalIntegerKrw(
  totalToDistributeKrw: number,
  weightedItems: readonly { readonly id: string; readonly weight: number }[],
): readonly number[] {
  if (!isValidNonNegativeKrw(totalToDistributeKrw)) {
    throw new RangeError("비례 배분 총액은 0 이상의 안전한 정수(KRW)여야 합니다.");
  }
  if (!Array.isArray(weightedItems)) {
    throw new RangeError("비례 배분 항목 목록은 배열이어야 합니다.");
  }
  for (const item of weightedItems) {
    if (
      !item ||
      typeof item.id !== "string" ||
      !Number.isSafeInteger(item.weight) ||
      item.weight < 0
    ) {
      throw new RangeError("비례 배분 가중치는 0 이상의 안전한 정수여야 합니다.");
    }
  }
  const totalWeightBig = weightedItems.reduce((acc, item) => acc + BigInt(item.weight), BigInt(0));
  if (totalWeightBig === BigInt(0) || totalToDistributeKrw === 0) return weightedItems.map(() => 0);

  const targetBig = BigInt(totalToDistributeKrw);
  const prelim = weightedItems.map((item, index) => {
    const product = targetBig * BigInt(item.weight);
    return { index, id: item.id, weight: item.weight, floorKrw: Number(product / totalWeightBig), remainder: product % totalWeightBig };
  });

  const leftover = totalToDistributeKrw - prelim.reduce((acc, row) => acc + row.floorKrw, 0);
  const ranked = [...prelim].sort((a, b) => {
    if (a.remainder !== b.remainder) return b.remainder > a.remainder ? 1 : -1;
    if (a.weight !== b.weight) return b.weight - a.weight;
    return compareCodeUnits(a.id, b.id);
  });
  const bonusSet = new Set<number>();
  for (let i = 0; i < leftover; i += 1) bonusSet.add(ranked[i].index);
  return prelim.map((row) => row.floorKrw + (bonusSet.has(row.index) ? 1 : 0));
}
