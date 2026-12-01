/**
 * 회사(Org) 단위 세계관 원장 · 프라이빗 에셋 금고 · RBAC/외주 원클릭 회수 ·
 * 마스터 프리팹 라이브 링크 · 계보 정산 원장 배럴 엔트리 및 자가 진단 함수.
 */

import {
  detectCrossTitleCanonConflicts,
  evaluateAndMergeCanonBranch,
  issuePdCanonOverrideDecision,
} from "./org-canon-bible-branching";
import {
  evaluateOrgRbacAccess,
  evaluateOrgVaultExportGate,
  executeZeroResidueOffboarding,
  verifyOffboardingReceiptSignature,
} from "./org-asset-vault-and-rbac";
import {
  buildOrgAssetLineageReport,
  resolvePrefabLiveLinkPlan,
  verifyAssetLineageChain,
} from "./org-prefab-and-lineage-ledger";
import {
  createDemoOrgAssetVaultWorkspace,
  createDemoOrgCanonWorkspace,
} from "./org-universe-demo-fixtures";
import {
  computeOrgLedgerSha256,
  DEFAULT_ORG_SERVER_NOW_MS,
  DEMO_ORG_SIGNING_SECRET,
  GENESIS_LEDGER_HASH,
  isSafePositiveTimestampMs,
  isValidSigningSecret,
  type OrgUniverseSelfCheckItem,
  type OrgUniverseSelfCheckReport,
} from "./org-universe-vault-types";

export * from "./org-universe-vault-types";
export * from "./org-canon-bible-branching";
export * from "./org-asset-vault-and-rbac";
export * from "./org-universe-demo-fixtures";
export {
  StudioOrgUniverseVaultPanel,
  type StudioOrgUniverseVaultPanelProps,
} from "./StudioOrgUniverseVaultPanel";

/** Track-9 전체 계약(충돌 차단 · HMAC PD 승인 · RBAC · 시트 게이트 · 외주 회수 · 프리팹 · 계보 체인)을 자가 검증한다. */
export function runOrgUniverseAndVaultSelfCheck(
  serverNowMs: number = DEFAULT_ORG_SERVER_NOW_MS,
  signingSecret: string = DEMO_ORG_SIGNING_SECRET,
): OrgUniverseSelfCheckReport {
  const safeNow = isSafePositiveTimestampMs(serverNowMs) ? serverNowMs : DEFAULT_ORG_SERVER_NOW_MS;
  const secret = isValidSigningSecret(signingSecret) ? signingSecret : DEMO_ORG_SIGNING_SECRET;
  const canon = createDemoOrgCanonWorkspace(safeNow);
  const vault = createDemoOrgAssetVaultWorkspace(safeNow, secret);

  const spinoffConflicts = detectCrossTitleCanonConflicts(canon.mainBranch, canon.spinoffBranch);
  const spinoffCriticalIds = spinoffConflicts
    .filter((item) => item.severity === "critical")
    .map((item) => item.conflictId);
  const strictBlock = evaluateAndMergeCanonBranch({
    mainBranch: canon.mainBranch,
    sourceBranch: canon.spinoffBranch,
    actorAccountId: "pd-han",
    actorRole: "studio-pd",
    serverNowMs: safeNow,
    signingSecret: secret,
    previousAuditHash: GENESIS_LEDGER_HASH,
  });
  const pdOverride = issuePdCanonOverrideDecision({
    mainBranch: canon.mainBranch,
    sourceBranch: canon.spinoffBranch,
    approvedByAccountId: "pd-han",
    approvedByRole: "studio-pd",
    reason: "스핀오프 평행 외전 편성에 따른 총괄 PD 예외 승인",
    approvedConflictIds: spinoffCriticalIds,
    serverNowMs: safeNow,
    signingSecret: secret,
  });
  const pdOverrideMerge = evaluateAndMergeCanonBranch({
    mainBranch: canon.mainBranch,
    sourceBranch: canon.spinoffBranch,
    actorAccountId: "pd-han",
    actorRole: "studio-pd",
    serverNowMs: safeNow,
    signingSecret: secret,
    previousAuditHash: GENESIS_LEDGER_HASH,
    overrideDecision: pdOverride,
  });

  const masterDownloadDeny = evaluateOrgRbacAccess({
    orgId: vault.orgId,
    accountId: "contractor-kim",
    role: "external-contractor",
    action: "download-master-source",
    targetAsset: vault.vaultEntries[0],
    leases: vault.leases,
    revocationReceipts: [],
    signingSecret: secret,
    serverNowMs: safeNow,
  });
  const unreleasedDeny = evaluateOrgRbacAccess({
    orgId: vault.orgId,
    accountId: "contractor-kim",
    role: "external-contractor",
    action: "view-unreleased-canon",
    leases: vault.leases,
    revocationReceipts: [],
    signingSecret: secret,
    serverNowMs: safeNow,
  });

  const vaultGate = evaluateOrgVaultExportGate({
    orgId: vault.orgId,
    referencedAssetIds: [
      "asset-prefab-spire-3d",
      "asset-hanok-props-corp",
      "asset-external-font-pro",
    ],
    channel: "webtoon-serialization",
    vaultEntries: vault.vaultEntries,
    leases: vault.leases,
    serverNowMs: safeNow,
  });

  const offboarding = executeZeroResidueOffboarding({
    orgId: vault.orgId,
    targetAccountId: "contractor-kim",
    targetRole: "external-contractor",
    executedByAccountId: "pd-han",
    executedByRole: "studio-pd",
    reasonKo: "자가 진단 외주 계약 종료 회수 검증",
    leases: vault.leases,
    serverNowMs: safeNow,
    signingSecret: secret,
    previousReceiptHash: GENESIS_LEDGER_HASH,
    expectedPreviousReceiptHash: GENESIS_LEDGER_HASH,
  });
  const postRevokeAccess = evaluateOrgRbacAccess({
    orgId: vault.orgId,
    accountId: "contractor-kim",
    role: "external-contractor",
    action: "edit-assigned-cuts",
    targetCutId: "ep42-cut-08",
    sessionTokenId: "sess-ext-kim-a1",
    leases: offboarding.updatedLeases,
    revocationReceipts: offboarding.receipt ? [offboarding.receipt] : [],
    signingSecret: secret,
    serverNowMs: safeNow,
  });

  const prefabPlan = resolvePrefabLiveLinkPlan({
    prefabVersion: vault.prefabVersion,
    references: vault.prefabReferences,
    serverNowMs: safeNow,
  });

  const lineageReport = buildOrgAssetLineageReport(vault.lineageRecords, safeNow, {
    signingSecret: secret,
    trustedHeadHash: vault.lineageHeadHash,
    trustedCount: vault.lineageCount,
  });
  const tamperedRecords = vault.lineageRecords.map((record, idx) =>
    idx === 1 ? { ...record, revenuePoolKrw: record.revenuePoolKrw + 1 } : record,
  );
  const tamperedCheck = verifyAssetLineageChain(tamperedRecords, {
    signingSecret: secret,
    trustedHeadHash: vault.lineageHeadHash,
    trustedCount: vault.lineageCount,
  });

  const checks: readonly OrgUniverseSelfCheckItem[] = [
    {
      id: "canon-conflict-block",
      labelKo: "크로스-타이틀 치명 충돌 감지 및 병합 차단",
      passed: spinoffCriticalIds.length >= 4 && !strictBlock.allowed && strictBlock.gate === "block",
      detailKo: `치명 충돌 ${spinoffCriticalIds.length}건 탐지, 기본 병합 차단 확인`,
    },
    {
      id: "canon-pd-override",
      labelKo: "총괄 PD HMAC 바인딩 예외 병합 및 감사 해시",
      passed:
        pdOverrideMerge.allowed &&
        pdOverrideMerge.gate === "allow-with-override" &&
        Boolean(pdOverrideMerge.auditEntryHash),
      detailKo: `예외 승인 병합 게이트=${pdOverrideMerge.gate}`,
    },
    {
      id: "rbac-contractor-fail-closed",
      labelKo: "기간제 외주 마스터 원본 다운로드·미공개 세계관 차단",
      passed: !masterDownloadDeny.allowed && !unreleasedDeny.allowed,
      detailKo: `원본=${masterDownloadDeny.reasonCode}, 미공개=${unreleasedDeny.reasonCode}`,
    },
    {
      id: "vault-rights-bom-gate",
      labelKo: "법인 시트 초과 차단·D-14 만료 경고·사내 대체 추천",
      passed:
        vaultGate.gate === "block" &&
        vaultGate.warningCount >= 1 &&
        vaultGate.items.some((item) => item.code === "seat-limit-exceeded" && item.replacements.length > 0),
      detailKo: `차단 ${vaultGate.blockedCount}건, D-14 경고 ${vaultGate.warningCount}건`,
    },
    {
      id: "zero-residue-offboarding",
      labelKo: "외주 원클릭 회수 HMAC 영수증 서명 및 잔류 접근 100% 차단",
      passed:
        offboarding.ok &&
        offboarding.receipt !== null &&
        verifyOffboardingReceiptSignature(offboarding.receipt, secret) &&
        !postRevokeAccess.allowed,
      detailKo: `잔류 리스=${offboarding.receipt?.residualActiveLeases ?? -1}, 재접근=${postRevokeAccess.reasonCode}`,
    },
    {
      id: "prefab-livelink-and-lineage-chain",
      labelKo: "프리팹 라이브 링크 정책 판정 및 계보 HMAC 체인·헤드 검증",
      passed:
        prefabPlan.upgradeCount === 2 &&
        prefabPlan.pinnedCount === 2 &&
        lineageReport.chainVerification.valid &&
        !tamperedCheck.valid,
      detailKo: `자동반영 ${prefabPlan.upgradeCount}화/고정 ${prefabPlan.pinnedCount}화, 위변조 탐지=${String(!tamperedCheck.valid)}`,
    },
  ];

  const passedCount = checks.filter((item) => item.passed).length;
  const ok = passedCount === checks.length;
  return {
    ok,
    serverNowMs: safeNow,
    passedCount,
    totalCount: checks.length,
    checks,
    reportHash: computeOrgLedgerSha256("toonstudio.org.selfcheck.v2", {
      ok,
      serverNowMs: safeNow,
      checks,
    }),
  };
}
