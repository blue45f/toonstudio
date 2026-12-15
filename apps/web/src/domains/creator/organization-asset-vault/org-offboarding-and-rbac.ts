/**
 * 역할 기반 최소 권한(RBAC Allowlist) 및 외주 종료 원클릭 회수(Zero-Residue Offboarding) 모듈.
 *
 * Fable 5.2 하드닝:
 * - `ORG_ROLE_ALLOWLIST` 깊은 동결(`deepFreeze`)로 런타임 변조 차단.
 * - `evaluateOrgRbacAccess`는 HMAC-SHA256 회수 영수증 검증(시간 비교 우회 차단), 에셋·조직 일치,
 *   외주 에셋 리스 바인딩, 타이틀 제한, 전 역할 배정 컷 검증을 Fail-Closed 강제.
 * - `executeZeroResidueOffboarding`은 `status === "active"` 리스만 전환하고 충돌 불가 해시 ID + HMAC 서명 발급.
 */

import {
  computeOrgLedgerHmacSha256,
  computeOrgLedgerSha256,
  constantTimeEqualString,
  deepFreeze,
  GENESIS_LEDGER_HASH,
  isSafePositiveTimestampMs,
  isValidChainDigest,
  isValidHmacSha256Digest,
  isValidOrgAction,
  isValidOrgRole,
  isValidSigningSecret,
  normalizeNonEmptyText,
  ORG_ASSET_VISIBILITIES,
  verifyOrgLedgerHmacSha256,
  type LedgerChainDigest,
  type OffboardingRevocationReceipt,
  type OrgAssetVaultEntry,
  type OrgPermissionAction,
  type OrgRole,
  type OrgSeatLease,
} from "./org-universe-vault-types";

const OFFBOARDING_RECEIPT_HMAC_DOMAIN = "toonstudio.org.offboarding.receipt.v2";

const ASSET_REQUIRED_ACTIONS: ReadonlySet<OrgPermissionAction> = Object.freeze(
  new Set<OrgPermissionAction>(["stream-proxy-asset", "use-vault-asset", "download-master-source"]),
);

/** 역할별 명시적 Allowlist(깊은 동결 적용, 미등록 행동은 전부 Fail-Closed 거부). */
export const ORG_ROLE_ALLOWLIST: Readonly<Record<OrgRole, readonly OrgPermissionAction[]>> = deepFreeze({
  "studio-pd": [
    "view-published-canon", "view-unreleased-canon", "propose-canon-branch",
    "merge-canon-branch", "override-canon-conflict", "stream-proxy-asset",
    "use-vault-asset", "download-master-source", "manage-vault-licenses",
    "execute-offboarding", "append-lineage-record", "view-lineage-settlement",
  ],
  "canon-steward": [
    "view-published-canon", "view-unreleased-canon", "propose-canon-branch",
    "merge-canon-branch", "stream-proxy-asset", "use-vault-asset",
    "append-lineage-record", "view-lineage-settlement",
  ],
  "lead-author": [
    "view-published-canon", "view-unreleased-canon", "propose-canon-branch",
    "edit-assigned-cuts", "stream-proxy-asset", "use-vault-asset",
    "download-master-source", "view-lineage-settlement",
  ],
  "script-writer": [
    "view-published-canon", "view-unreleased-canon", "propose-canon-branch", "stream-proxy-asset",
  ],
  assistant: [
    "view-published-canon", "edit-assigned-cuts", "stream-proxy-asset", "use-vault-asset",
  ],
  // 기간제 외주: 배정된 컷 편집과 배정 에셋 프록시 스트리밍만 허용
  "external-contractor": ["edit-assigned-cuts", "stream-proxy-asset"],
});

export type RbacReasonCode =
  | "allowed"
  | "invalid-request"
  | "missing-revocation-feed"
  | "invalid-revocation-receipt"
  | "account-offboarded"
  | "session-token-revoked"
  | "offline-lease-invalidated"
  | "role-not-allowed"
  | "asset-required-or-cross-org"
  | "unreleased-vault-blocked"
  | "title-not-assigned"
  | "no-active-lease"
  | "asset-lease-not-assigned"
  | "cut-not-assigned"
  | "proxy-unavailable";

export interface OrgRbacAccessRequest {
  readonly orgId: string;
  readonly accountId: string;
  readonly role: OrgRole;
  readonly action: OrgPermissionAction;
  readonly serverNowMs: number;
  readonly signingSecret: string;
  readonly revocationReceipts: readonly OffboardingRevocationReceipt[];
  readonly leases?: readonly OrgSeatLease[];
  readonly targetCutId?: string;
  readonly targetTitleId?: string;
  readonly targetAsset?: OrgAssetVaultEntry;
  readonly sessionTokenId?: string;
  readonly offlineCacheKey?: string;
  readonly leaseIssuedAtMs?: number;
}

export interface OrgRbacAccessDecision {
  readonly allowed: boolean;
  readonly decision: "allow" | "deny";
  readonly reasonCode: RbacReasonCode;
  readonly reasonKo: string;
  readonly evaluatedAtMs: number;
}

export interface ExecuteOffboardingParams {
  readonly orgId: string;
  readonly targetAccountId: string;
  readonly targetRole: OrgRole;
  readonly executedByAccountId: string;
  readonly executedByRole: OrgRole;
  readonly reasonKo: string;
  readonly leases: readonly OrgSeatLease[];
  readonly serverNowMs: number;
  readonly signingSecret: string;
  readonly previousReceiptHash: LedgerChainDigest;
  readonly expectedPreviousReceiptHash?: LedgerChainDigest;
}

export interface OffboardingExecutionResult {
  readonly ok: boolean;
  readonly errorCode?:
    | "invalid-server-time"
    | "invalid-signing-secret"
    | "invalid-chain-head"
    | "unauthorized-executor"
    | "invalid-target"
    | "self-revocation-blocked";
  readonly errorMessageKo?: string;
  readonly receipt: OffboardingRevocationReceipt | null;
  readonly updatedLeases: readonly OrgSeatLease[];
}

/** 역할별 Allowlist 여부를 정적으로 조회한다(알 수 없는 역할·행동은 false). */
export function isRoleAllowedAction(role: unknown, action: unknown): boolean {
  if (!isValidOrgRole(role) || !isValidOrgAction(action)) return false;
  return ORG_ROLE_ALLOWLIST[role].includes(action);
}

function denyAccess(
  reasonCode: RbacReasonCode,
  reasonKo: string,
  evaluatedAtMs: number,
): OrgRbacAccessDecision {
  return { allowed: false, decision: "deny", reasonCode, reasonKo, evaluatedAtMs };
}

/** RBAC 최소 권한 및 HMAC 서명 회수 영수증 기반 Fail-Closed 접근 판정. */
export function evaluateOrgRbacAccess(request: OrgRbacAccessRequest): OrgRbacAccessDecision {
  const { serverNowMs } = request;
  if (!isSafePositiveTimestampMs(serverNowMs)) {
    return denyAccess("invalid-request", "서버 권위 시각(serverNowMs)이 유효하지 않아 접근을 차단했다.", 0);
  }
  const accountId = normalizeNonEmptyText(request.accountId);
  const orgId = normalizeNonEmptyText(request.orgId);
  if (
    !accountId ||
    !orgId ||
    !isValidOrgRole(request.role) ||
    !isValidOrgAction(request.action) ||
    !isValidSigningSecret(request.signingSecret)
  ) {
    return denyAccess(
      "invalid-request",
      "식별자·역할·행동·검증 키가 유효하지 않아 Fail-Closed로 차단했다.",
      serverNowMs,
    );
  }
  if (!Array.isArray(request.revocationReceipts)) {
    return denyAccess(
      "missing-revocation-feed",
      "회수 영수증 목록(revocationReceipts)이 누락되어 Fail-Closed 차단했다.",
      serverNowMs,
    );
  }

  for (const receipt of request.revocationReceipts) {
    if (!verifyOffboardingReceiptSignature(receipt, request.signingSecret)) {
      return denyAccess(
        "invalid-revocation-receipt",
        "위조되었거나 HMAC 검증에 실패한 회수 영수증이 포함되어 접근을 차단했다.",
        serverNowMs,
      );
    }
    if (receipt.orgId !== orgId) continue;
    if (receipt.targetAccountId === accountId) {
      return denyAccess(
        "account-offboarded",
        `검증된 회수 영수증(${receipt.receiptId})에 의해 권한이 종료된 계정이다.`,
        serverNowMs,
      );
    }
    if (request.sessionTokenId && receipt.invalidatedSessionTokenIds.includes(request.sessionTokenId)) {
      return denyAccess("session-token-revoked", "폐기된 세션 토큰으로 접근해 즉시 차단했다.", serverNowMs);
    }
    if (request.offlineCacheKey && receipt.purgedOfflineOpfsCacheKeys.includes(request.offlineCacheKey)) {
      return denyAccess("offline-lease-invalidated", "회수된 오프라인 OPFS 캐시 키 접근을 차단했다.", serverNowMs);
    }
    if (
      request.leaseIssuedAtMs !== undefined &&
      receipt.targetAccountId === accountId &&
      (!isSafePositiveTimestampMs(request.leaseIssuedAtMs) ||
        request.leaseIssuedAtMs <= receipt.offlineLeaseExpiryFloorMs)
    ) {
      return denyAccess("offline-lease-invalidated", "회수 시점 이전 발급된 오프라인 리스는 재사용할 수 없다.", serverNowMs);
    }
  }

  if (!ORG_ROLE_ALLOWLIST[request.role].includes(request.action)) {
    const tailored =
      request.action === "download-master-source"
        ? "기간제 외주 및 비허가 역할은 마스터 3D 원본을 내려받을 수 없다(프록시 스트리밍만 허용)."
        : request.action === "view-unreleased-canon"
          ? "미공개 세계관 열람 권한이 없는 역할이므로 Fail-Closed 차단했다."
          : `역할(${request.role})의 허용 목록에 행동(${request.action})이 없어 차단했다.`;
    return denyAccess("role-not-allowed", tailored, serverNowMs);
  }

  const targetAsset = request.targetAsset;
  if (ASSET_REQUIRED_ACTIONS.has(request.action)) {
    if (!targetAsset || targetAsset.orgId !== orgId || !ORG_ASSET_VISIBILITIES.has(targetAsset.visibility)) {
      return denyAccess(
        "asset-required-or-cross-org",
        "에셋 행동에는 동일 회사(Org) 소속의 유효한 대상 에셋(targetAsset)이 반드시 필요하다.",
        serverNowMs,
      );
    }
  } else if (targetAsset && (targetAsset.orgId !== orgId || !ORG_ASSET_VISIBILITIES.has(targetAsset.visibility))) {
    return denyAccess("asset-required-or-cross-org", "타 회사 소속이거나 공개 범위가 손상된 에셋 접근을 차단했다.", serverNowMs);
  }

  if (
    targetAsset?.visibility === "unreleased-vault" &&
    !ORG_ROLE_ALLOWLIST[request.role].includes("view-unreleased-canon")
  ) {
    return denyAccess("unreleased-vault-blocked", "미공개 금고 에셋은 권한 없는 역할에게 노출하지 않는다.", serverNowMs);
  }

  const activeLeases = (request.leases ?? []).filter(
    (lease) =>
      lease.orgId === orgId &&
      lease.accountId === accountId &&
      lease.status === "active" &&
      isSafePositiveTimestampMs(lease.expiresAtMs) &&
      lease.expiresAtMs > serverNowMs,
  );

  if (
    targetAsset?.visibility === "title-restricted" &&
    request.role !== "studio-pd" &&
    request.role !== "canon-steward"
  ) {
    const targetTitle = normalizeNonEmptyText(request.targetTitleId);
    const titleAuthorized =
      targetTitle !== null &&
      activeLeases.some(
        (lease) =>
          lease.assignedTitleIds.includes(targetTitle) &&
          (request.role !== "external-contractor" || lease.assetId === targetAsset.assetId),
      );
    if (!titleAuthorized) {
      return denyAccess(
        "title-not-assigned",
        "작품 제한(title-restricted) 에셋은 해당 작품에 배정된 활성 리스가 있는 경우에만 접근할 수 있다.",
        serverNowMs,
      );
    }
  }

  if (request.action === "edit-assigned-cuts") {
    const targetCut = normalizeNonEmptyText(request.targetCutId);
    const cutAuthorized =
      targetCut !== null && activeLeases.some((lease) => lease.assignedCutIds.includes(targetCut));
    if (!cutAuthorized) {
      return denyAccess("cut-not-assigned", "활성 리스의 배정 목록에 없는 컷은 편집할 수 없다.", serverNowMs);
    }
  }

  if (request.role === "external-contractor") {
    if (activeLeases.length === 0) {
      return denyAccess("no-active-lease", "유효한 활성 외주 시트 리스가 없어 접근을 차단했다.", serverNowMs);
    }
    if (request.targetTitleId !== undefined) {
      const targetTitle = normalizeNonEmptyText(request.targetTitleId);
      if (!targetTitle || !activeLeases.some((lease) => lease.assignedTitleIds.includes(targetTitle))) {
        return denyAccess("title-not-assigned", "배정되지 않은 작품(titleId)에 대한 외주 접근을 차단했다.", serverNowMs);
      }
    }
    if (request.action === "stream-proxy-asset" && targetAsset) {
      if (!activeLeases.some((lease) => lease.assetId === targetAsset.assetId)) {
        return denyAccess("asset-lease-not-assigned", "외주 리스에 직접 바인딩되지 않은 타 에셋 스트리밍을 차단했다.", serverNowMs);
      }
      if (!targetAsset.proxyAvailable) {
        return denyAccess("proxy-unavailable", "프록시 스트리밍이 준비되지 않은 에셋은 외주에게 제공할 수 없다.", serverNowMs);
      }
    }
  }

  return {
    allowed: true,
    decision: "allow",
    reasonCode: "allowed",
    reasonKo: "역할 허용 목록 · HMAC 회수 검증 · 에셋/컷 리스 바인딩을 모두 통과했다.",
    evaluatedAtMs: serverNowMs,
  };
}

function buildOffboardingSignaturePayload(
  receipt: Omit<OffboardingRevocationReceipt, "signatureHash">,
): Record<string, unknown> {
  return {
    receiptId: receipt.receiptId,
    orgId: receipt.orgId,
    targetAccountId: receipt.targetAccountId,
    targetRole: receipt.targetRole,
    executedByAccountId: receipt.executedByAccountId,
    executedByRole: receipt.executedByRole,
    reasonKo: receipt.reasonKo,
    revokedAtMs: receipt.revokedAtMs,
    revokedLeaseIds: receipt.revokedLeaseIds,
    invalidatedSessionTokenIds: receipt.invalidatedSessionTokenIds,
    purgedOfflineOpfsCacheKeys: receipt.purgedOfflineOpfsCacheKeys,
    offlineLeaseExpiryFloorMs: receipt.offlineLeaseExpiryFloorMs,
    residualActiveLeases: receipt.residualActiveLeases,
    previousReceiptHash: receipt.previousReceiptHash,
  };
}

function failOffboarding(
  errorCode: NonNullable<OffboardingExecutionResult["errorCode"]>,
  errorMessageKo: string,
  leases: readonly OrgSeatLease[],
): OffboardingExecutionResult {
  return { ok: false, errorCode, errorMessageKo, receipt: null, updatedLeases: leases };
}

/** 외주 종료 원클릭 회수(Zero-Residue Offboarding): active 리스만 전환하고 HMAC 서명 영수증을 발급한다. */
export function executeZeroResidueOffboarding(
  params: ExecuteOffboardingParams,
): OffboardingExecutionResult {
  const { leases, serverNowMs } = params;
  if (!isSafePositiveTimestampMs(serverNowMs)) {
    return failOffboarding("invalid-server-time", "유효한 서버 권위 시각(serverNowMs) 없이는 회수를 실행할 수 없다.", leases);
  }
  if (!isValidSigningSecret(params.signingSecret)) {
    return failOffboarding("invalid-signing-secret", "유효한 HMAC 서명 키(signingSecret)가 필요하다.", leases);
  }
  if (
    !isValidChainDigest(params.previousReceiptHash) ||
    (params.expectedPreviousReceiptHash !== undefined &&
      !constantTimeEqualString(params.previousReceiptHash, params.expectedPreviousReceiptHash))
  ) {
    return failOffboarding("invalid-chain-head", "직전 회수 영수증 해시(previousReceiptHash)가 유효하지 않거나 체인 헤드와 불일치한다.", leases);
  }
  if (!isRoleAllowedAction(params.executedByRole, "execute-offboarding")) {
    return failOffboarding("unauthorized-executor", "외주 권한 원클릭 회수는 총괄 PD(studio-pd) 권한만 실행할 수 있다.", leases);
  }
  const orgId = normalizeNonEmptyText(params.orgId);
  const targetAccountId = normalizeNonEmptyText(params.targetAccountId);
  const executedByAccountId = normalizeNonEmptyText(params.executedByAccountId);
  const reasonKo = normalizeNonEmptyText(params.reasonKo);
  if (!orgId || !targetAccountId || !executedByAccountId || !reasonKo || !isValidOrgRole(params.targetRole)) {
    return failOffboarding("invalid-target", "회수 대상 계정·조직·사유가 비어 있거나 올바르지 않다.", leases);
  }
  if (targetAccountId === executedByAccountId) {
    return failOffboarding("self-revocation-blocked", "실행자 본인의 계정은 원클릭 외주 회수 대상으로 지정할 수 없다.", leases);
  }

  const activeTargetIds: string[] = [];
  const tokenSet = new Set<string>();
  const opfsKeySet = new Set<string>();
  for (const lease of leases) {
    if (lease.orgId === orgId && lease.accountId === targetAccountId && lease.status === "active") {
      activeTargetIds.push(lease.leaseId);
      for (const token of lease.sessionTokenIds) tokenSet.add(token);
      for (const cacheKey of lease.offlineOpfsCacheKeys) opfsKeySet.add(cacheKey);
    }
  }
  activeTargetIds.sort();

  const idDigest = computeOrgLedgerSha256("toonstudio.org.offboarding.id.v2", {
    orgId,
    targetAccountId,
    executedByAccountId,
    serverNowMs,
    previousReceiptHash: params.previousReceiptHash,
    revokedLeaseIds: activeTargetIds,
  });
  const receiptId = `rcpt-${idDigest.slice(7, 31)}`;

  const activeIdSet = new Set(activeTargetIds);
  const updatedLeases = leases.map((lease) => {
    if (lease.orgId !== orgId || lease.accountId !== targetAccountId || lease.status !== "active" || !activeIdSet.has(lease.leaseId)) {
      return lease;
    }
    return { ...lease, status: "revoked" as const, revokedAtMs: serverNowMs, revocationReceiptId: receiptId };
  });

  const residualActiveLeases = updatedLeases.reduce(
    (count, lease) =>
      lease.orgId === orgId && lease.accountId === targetAccountId && lease.status === "active"
        ? count + 1
        : count,
    0,
  );

  const unsignedReceipt: Omit<OffboardingRevocationReceipt, "signatureHash"> = {
    receiptId,
    orgId,
    targetAccountId,
    targetRole: params.targetRole,
    executedByAccountId,
    executedByRole: params.executedByRole,
    reasonKo,
    revokedAtMs: serverNowMs,
    revokedLeaseIds: activeTargetIds,
    invalidatedSessionTokenIds: Array.from(tokenSet).sort(),
    purgedOfflineOpfsCacheKeys: Array.from(opfsKeySet).sort(),
    offlineLeaseExpiryFloorMs: serverNowMs,
    residualActiveLeases,
    previousReceiptHash: params.previousReceiptHash,
  };

  const signatureHash = computeOrgLedgerHmacSha256(
    params.signingSecret,
    OFFBOARDING_RECEIPT_HMAC_DOMAIN,
    buildOffboardingSignaturePayload(unsignedReceipt),
  );
  return { ok: true, receipt: { ...unsignedReceipt, signatureHash }, updatedLeases };
}

function isStringArray(value: unknown): value is readonly string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

/** 외주 회수 영수증의 타입·잔류 리스 0건·HMAC-SHA256 서명을 Fail-Closed 검증한다(예외 시 false). */
export function verifyOffboardingReceiptSignature(receipt: unknown, signingSecret: string): boolean {
  try {
    if (receipt === null || typeof receipt !== "object" || !isValidSigningSecret(signingSecret)) {
      return false;
    }
    const cand = receipt as Partial<OffboardingRevocationReceipt>;
    if (
      !normalizeNonEmptyText(cand.receiptId) ||
      !normalizeNonEmptyText(cand.orgId) ||
      !normalizeNonEmptyText(cand.targetAccountId) ||
      !normalizeNonEmptyText(cand.executedByAccountId) ||
      !normalizeNonEmptyText(cand.reasonKo) ||
      !isValidOrgRole(cand.targetRole) ||
      !isValidOrgRole(cand.executedByRole) ||
      !isSafePositiveTimestampMs(cand.revokedAtMs) ||
      !isSafePositiveTimestampMs(cand.offlineLeaseExpiryFloorMs) ||
      cand.residualActiveLeases !== 0 ||
      !isStringArray(cand.revokedLeaseIds) ||
      !isStringArray(cand.invalidatedSessionTokenIds) ||
      !isStringArray(cand.purgedOfflineOpfsCacheKeys) ||
      !isValidChainDigest(cand.previousReceiptHash) ||
      !isValidHmacSha256Digest(cand.signatureHash)
    ) {
      return false;
    }
    const { signatureHash, ...unsigned } = cand as OffboardingRevocationReceipt;
    return verifyOrgLedgerHmacSha256(
      signingSecret,
      OFFBOARDING_RECEIPT_HMAC_DOMAIN,
      buildOffboardingSignaturePayload(unsigned),
      signatureHash,
    );
  } catch {
    return false;
  }
}

/** 회수 영수증 원장 저장소 편입 전 HMAC 서명과 직전 체인 헤드 일치를 검증한다. */
export function admitOffboardingReceipt(
  existingReceipts: readonly OffboardingRevocationReceipt[],
  candidateReceipt: unknown,
  signingSecret: string,
): { readonly accepted: boolean; readonly receipts: readonly OffboardingRevocationReceipt[]; readonly reasonKo: string } {
  if (!verifyOffboardingReceiptSignature(candidateReceipt, signingSecret)) {
    return { accepted: false, receipts: existingReceipts, reasonKo: "HMAC-SHA256 서명 또는 형식이 유효하지 않아 편입을 거부했다." };
  }
  const verified = candidateReceipt as OffboardingRevocationReceipt;
  const expectedPrev: LedgerChainDigest =
    existingReceipts.length > 0
      ? existingReceipts[existingReceipts.length - 1].signatureHash
      : GENESIS_LEDGER_HASH;
  if (!constantTimeEqualString(verified.previousReceiptHash, expectedPrev)) {
    return { accepted: false, receipts: existingReceipts, reasonKo: "직전 영수증 체인 헤드와 일치하지 않아 편입을 거부했다." };
  }
  return { accepted: true, receipts: [...existingReceipts, verified], reasonKo: "회수 영수증이 체인에 안전하게 편입되었다." };
}
