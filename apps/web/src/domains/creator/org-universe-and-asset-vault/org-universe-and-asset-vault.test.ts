// @vitest-environment jsdom

import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import {
  appendAssetLineageRecord,
  buildOrgAssetLineageReport,
  canonicalJsonSerialize,
  computeOrgLedgerSha256,
  createDemoOrgAssetVaultWorkspace,
  createDemoOrgCanonWorkspace,
  DEFAULT_ORG_SERVER_NOW_MS,
  DEMO_ORG_SIGNING_SECRET,
  detectCrossTitleCanonConflicts,
  evaluateAndMergeCanonBranch,
  evaluateOrgRbacAccess,
  evaluateOrgVaultExportGate,
  executeZeroResidueOffboarding,
  forkCanonBranch,
  GENESIS_LEDGER_HASH,
  isRoleAllowedAction,
  issuePdCanonOverrideDecision,
  resolvePrefabLiveLinkPlan,
  runOrgUniverseAndVaultSelfCheck,
  StudioOrgUniverseVaultPanel,
  upsertCanonEntity,
  verifyAssetLineageChain,
  verifyOffboardingReceiptSignature,
  type OrgAssetVaultEntry,
  type OrgPermissionAction,
  type OrgRole,
} from "./index";

const DAY_MS = 24 * 60 * 60 * 1000;
const NOW = DEFAULT_ORG_SERVER_NOW_MS;
const SECRET = DEMO_ORG_SIGNING_SECRET;

afterEach(() => {
  cleanup();
});

describe("보안 가드 · 서버 권위 시각 · SHA-256 정규 직렬화", () => {
  it("비유한·음수·소수 serverNowMs 입력 시 병합·RBAC·회수·출고 게이트를 모두 Fail-Closed 차단한다", () => {
    const canon = createDemoOrgCanonWorkspace(NOW);
    const vault = createDemoOrgAssetVaultWorkspace(NOW, SECRET);

    for (const badTime of [Number.NaN, Number.POSITIVE_INFINITY, -1, 0, 123.45]) {
      expect(
        evaluateAndMergeCanonBranch({
          mainBranch: canon.mainBranch,
          sourceBranch: canon.prequelBranch,
          actorAccountId: "pd-han",
          actorRole: "studio-pd",
          serverNowMs: badTime,
          signingSecret: SECRET,
          previousAuditHash: GENESIS_LEDGER_HASH,
        }).allowed,
      ).toBe(false);
      expect(
        evaluateOrgRbacAccess({
          orgId: vault.orgId,
          accountId: "pd-han",
          role: "studio-pd",
          action: "view-published-canon",
          revocationReceipts: [],
          signingSecret: SECRET,
          serverNowMs: badTime,
        }).reasonCode,
      ).toBe("invalid-request");
      expect(
        executeZeroResidueOffboarding({
          orgId: vault.orgId,
          targetAccountId: "contractor-kim",
          targetRole: "external-contractor",
          executedByAccountId: "pd-han",
          executedByRole: "studio-pd",
          reasonKo: "시각 검증",
          leases: vault.leases,
          serverNowMs: badTime,
          signingSecret: SECRET,
          previousReceiptHash: GENESIS_LEDGER_HASH,
        }).errorCode,
      ).toBe("invalid-server-time");
      expect(() =>
        evaluateOrgVaultExportGate({
          orgId: vault.orgId,
          referencedAssetIds: ["asset-prefab-spire-3d"],
          channel: "webtoon-serialization",
          vaultEntries: vault.vaultEntries,
          leases: vault.leases,
          serverNowMs: badTime,
        }),
      ).toThrow(RangeError);
    }
  });

  it("정규 JSON 직렬화는 객체 키 순서와 무관하게 동일한 SHA-256을 산출하고 비유한 숫자를 거부한다", () => {
    const hashA = computeOrgLedgerSha256("test.v1", { b: 2, a: 1, nested: { y: true, x: "ok" } });
    const hashB = computeOrgLedgerSha256("test.v1", { nested: { x: "ok", y: true }, a: 1, b: 2 });
    expect(hashA).toBe(hashB);
    expect(hashA).toMatch(/^sha256:[0-9a-f]{64}$/u);
    expect(() => canonicalJsonSerialize({ bad: Number.NaN })).toThrow(RangeError);
    expect(() => canonicalJsonSerialize({ bad: Number.POSITIVE_INFINITY })).toThrow(RangeError);
  });
});

describe("회사 마스터 세계관(Org Canon Bible) 브랜치·충돌 감지·HMAC PD 승인 병합", () => {
  it("권한 없는 역할(기간제 외주·어시스턴트)은 세계관 브랜치를 분기할 수 없다", () => {
    const { mainBranch } = createDemoOrgCanonWorkspace(NOW);
    expect(() =>
      forkCanonBranch(mainBranch, {
        branchId: "branch-ext-attempt",
        titleId: "title-x",
        titleName: "무단 외전",
        kind: "spinoff",
        timelineStartYear: 2045,
        timelineEndYear: 2046,
        createdByAccountId: "contractor-kim",
        createdByRole: "external-contractor",
        serverNowMs: NOW,
      }),
    ).toThrow(/Fail-Closed/u);
  });

  it("스핀오프의 사망 인물 생존·연령·소속·지명·핵심 규칙 5대 critical 충돌을 모두 탐지한다", () => {
    const { mainBranch, spinoffBranch } = createDemoOrgCanonWorkspace(NOW);
    const conflicts = detectCrossTitleCanonConflicts(mainBranch, spinoffBranch);
    const kinds = new Set(conflicts.filter((c) => c.severity === "critical").map((c) => c.kind));
    expect(kinds.has("deceased-character-revived")).toBe(true);
    expect(kinds.has("age-timeline-contradiction")).toBe(true);
    expect(kinds.has("affiliation-mismatch")).toBe(true);
    expect(kinds.has("location-name-drift")).toBe(true);
    expect(kinds.has("core-rule-violation")).toBe(true);
  });

  it("정합한 프리퀄 브랜치는 사망 기록을 건드리지 않고 충돌 0건으로 HMAC 감사 해시와 함께 병합된다", () => {
    const { mainBranch, prequelBranch } = createDemoOrgCanonWorkspace(NOW);
    expect(detectCrossTitleCanonConflicts(mainBranch, prequelBranch)).toHaveLength(0);
    const res = evaluateAndMergeCanonBranch({
      mainBranch,
      sourceBranch: prequelBranch,
      actorAccountId: "steward-lee",
      actorRole: "canon-steward",
      serverNowMs: NOW,
      signingSecret: SECRET,
      previousAuditHash: GENESIS_LEDGER_HASH,
    });
    expect(res.allowed).toBe(true);
    expect(res.gate).toBe("allow");
    expect(res.mergedBranch?.baseRevision).toBe(mainBranch.baseRevision + 1);
    expect(res.auditEntryHash).toMatch(/^hmac-sha256:[0-9a-f]{64}$/u);
  });

  it("역방향 선행 사망 처리 시 critical로 탐지하고, 전환 메모가 있는 후속 소속 변경은 warning으로 분류한다", () => {
    const { mainBranch } = createDemoOrgCanonWorkspace(NOW);
    const side = upsertCanonEntity(
      forkCanonBranch(mainBranch, {
        branchId: "branch-side-check",
        titleId: "title-side",
        titleName: "사이드 스토리",
        kind: "side-story",
        timelineStartYear: 2040,
        timelineEndYear: 2044,
        createdByAccountId: "author-min",
        createdByRole: "lead-author",
        serverNowMs: NOW,
      }),
      {
        entityId: "char-seo-yujin",
        kind: "character",
        name: "서유진",
        vitalStatus: "deceased",
        timelineYear: 2040,
        deathTimelineYear: 2040,
        age: 24,
        affiliation: "청명 감찰국",
        visibility: "published",
        updatedByRole: "lead-author",
        updatedAtMs: NOW,
      },
      NOW,
      "lead-author",
    );
    expect(
      detectCrossTitleCanonConflicts(mainBranch, side).some(
        (c) => c.kind === "deceased-character-revived" && c.severity === "critical",
      ),
    ).toBe(true);

    const moved = upsertCanonEntity(
      forkCanonBranch(mainBranch, {
        branchId: "branch-sequel-move",
        titleId: "title-seq",
        titleName: "후속편",
        kind: "mainline",
        timelineStartYear: 2044,
        timelineEndYear: 2045,
        createdByAccountId: "author-min",
        createdByRole: "lead-author",
        serverNowMs: NOW,
      }),
      {
        entityId: "char-seo-yujin",
        kind: "character",
        name: "서유진",
        vitalStatus: "alive",
        timelineYear: 2044,
        age: 28,
        affiliation: "독립 감찰단",
        canonicalTransitionNote: "본편 118화 파면 이후 독립 감찰단 창설",
        visibility: "published",
        updatedByRole: "lead-author",
        updatedAtMs: NOW,
      },
      NOW,
      "lead-author",
    );
    const transitionConflicts = detectCrossTitleCanonConflicts(mainBranch, moved);
    expect(transitionConflicts).toHaveLength(1);
    expect(transitionConflicts[0].severity).toBe("warning");
  });

  it("비인가 역할·사유 부재·비PD 예외 승인·충돌 ID 누락·위조 MAC을 모두 Fail-Closed 차단한다", () => {
    const { mainBranch, spinoffBranch } = createDemoOrgCanonWorkspace(NOW);
    const criticalIds = detectCrossTitleCanonConflicts(mainBranch, spinoffBranch)
      .filter((c) => c.severity === "critical")
      .map((c) => c.conflictId);

    expect(
      evaluateAndMergeCanonBranch({
        mainBranch, sourceBranch: spinoffBranch, actorAccountId: "author-min", actorRole: "lead-author",
        serverNowMs: NOW, signingSecret: SECRET, previousAuditHash: GENESIS_LEDGER_HASH,
      }).allowed,
    ).toBe(false);
    expect(
      evaluateAndMergeCanonBranch({
        mainBranch, sourceBranch: spinoffBranch, actorAccountId: "pd-han", actorRole: "studio-pd",
        serverNowMs: NOW, signingSecret: SECRET, previousAuditHash: GENESIS_LEDGER_HASH,
      }).allowed,
    ).toBe(false);
    const validOverride = issuePdCanonOverrideDecision({
      mainBranch, sourceBranch: spinoffBranch, approvedByAccountId: "pd-han", approvedByRole: "studio-pd",
      reason: "특별 외전 평행 타임라인 편성을 총괄 PD가 정식 승인함", approvedConflictIds: criticalIds,
      serverNowMs: NOW, signingSecret: SECRET,
    });
    expect(
      evaluateAndMergeCanonBranch({
        mainBranch, sourceBranch: spinoffBranch, actorAccountId: "steward-lee", actorRole: "canon-steward",
        serverNowMs: NOW, signingSecret: SECRET, previousAuditHash: GENESIS_LEDGER_HASH, overrideDecision: validOverride,
      }).allowed,
    ).toBe(false);
    const forgedPartial = evaluateAndMergeCanonBranch({
      mainBranch, sourceBranch: spinoffBranch, actorAccountId: "pd-han", actorRole: "studio-pd",
      serverNowMs: NOW, signingSecret: SECRET, previousAuditHash: GENESIS_LEDGER_HASH,
      overrideDecision: { ...validOverride, reason: "짧은 사유", approvedConflictIds: criticalIds.slice(0, 1), approvedAtMs: NOW + 60_000 },
    });
    expect(forgedPartial.allowed).toBe(false);
    expect(forgedPartial.blockReasons.length).toBeGreaterThanOrEqual(3);
  });

  it("총괄 PD가 HMAC 서명한 전체 충돌 예외 승인서로 병합하면 allow-with-override로 통과한다", () => {
    const { mainBranch, spinoffBranch } = createDemoOrgCanonWorkspace(NOW);
    const criticalIds = detectCrossTitleCanonConflicts(mainBranch, spinoffBranch)
      .filter((c) => c.severity === "critical")
      .map((c) => c.conflictId);
    const signedOverride = issuePdCanonOverrideDecision({
      mainBranch,
      sourceBranch: spinoffBranch,
      approvedByAccountId: "pd-han",
      approvedByRole: "studio-pd",
      reason: "특별 외전 평행 타임라인 편성을 총괄 PD가 정식 승인함",
      approvedConflictIds: criticalIds,
      serverNowMs: NOW - 1_000,
      signingSecret: SECRET,
    });
    const merged = evaluateAndMergeCanonBranch({
      mainBranch,
      sourceBranch: spinoffBranch,
      actorAccountId: "pd-han",
      actorRole: "studio-pd",
      serverNowMs: NOW,
      signingSecret: SECRET,
      previousAuditHash: GENESIS_LEDGER_HASH,
      overrideDecision: signedOverride,
    });
    expect(merged.allowed).toBe(true);
    expect(merged.gate).toBe("allow-with-override");
    expect(merged.mergedBranch?.baseRevision).toBe(mainBranch.baseRevision + 1);
    expect(merged.auditEntryHash).toMatch(/^hmac-sha256:[0-9a-f]{64}$/u);
  });
});

describe("프라이빗 에셋 금고 · 시트 풀 · D-14 경보 · Rights BOM 출고 게이트", () => {
  it("D-14 이내 만료 임박 에셋은 warn과 사내 대체 추천을, D-20 여유 에셋은 pass를 반환한다", () => {
    const vault = createDemoOrgAssetVaultWorkspace(NOW, SECRET);
    const warnReport = evaluateOrgVaultExportGate({
      orgId: vault.orgId,
      referencedAssetIds: ["asset-hanok-props-corp"],
      channel: "webtoon-serialization",
      vaultEntries: vault.vaultEntries,
      leases: vault.leases,
      serverNowMs: NOW,
    });
    expect(warnReport.gate).toBe("warn");
    expect(warnReport.items[0].code).toBe("license-expiring-d14");
    expect(warnReport.items[0].daysUntilExpiry).toBe(9);
    expect(warnReport.items[0].replacements.length).toBeGreaterThan(0);

    const safeEntry: OrgAssetVaultEntry = { ...vault.vaultEntries[1], expiresAtMs: NOW + 20 * DAY_MS };
    expect(
      evaluateOrgVaultExportGate({
        orgId: vault.orgId,
        referencedAssetIds: [safeEntry.assetId],
        channel: "webtoon-serialization",
        vaultEntries: [safeEntry],
        leases: vault.leases,
        serverNowMs: NOW,
      }).gate,
    ).toBe("pass");
  });

  it("법인 시트 초과·계약 만료 시 출고를 block하고 사내 대체 에셋과 Rights BOM SHA-256을 기록한다", () => {
    const vault = createDemoOrgAssetVaultWorkspace(NOW, SECRET);
    const expired: OrgAssetVaultEntry = {
      ...vault.vaultEntries[1],
      assetId: "asset-expired-pack",
      name: "만료된 배경 팩",
      expiresAtMs: NOW - DAY_MS,
    };
    const report = evaluateOrgVaultExportGate({
      orgId: vault.orgId,
      referencedAssetIds: ["asset-external-font-pro", "asset-expired-pack"],
      channel: "webtoon-serialization",
      vaultEntries: [...vault.vaultEntries, expired],
      leases: vault.leases,
      serverNowMs: NOW,
    });
    expect(report.gate).toBe("block");
    expect(report.blockedCount).toBe(2);
    const seatItem = report.items.find((i) => i.assetId === "asset-external-font-pro");
    expect(seatItem?.code).toBe("seat-limit-exceeded");
    expect(seatItem?.replacements.some((r) => r.assetId === "asset-inhouse-handfont-v2")).toBe(true);
    expect(report.items.find((i) => i.assetId === "asset-expired-pack")?.code).toBe("license-expired");
    expect(report.rightsBomRecords.every((r) => /^sha256:[0-9a-f]{64}$/u.test(r.bomRecordHash))).toBe(true);
  });

  it("상업 채널 권리(굿즈)가 계약 범위에 없거나 미등록 에셋 참조 시 Fail-Closed block한다", () => {
    const vault = createDemoOrgAssetVaultWorkspace(NOW, SECRET);
    const report = evaluateOrgVaultExportGate({
      orgId: vault.orgId,
      referencedAssetIds: ["asset-hanok-props-corp", "asset-ghost-missing"],
      channel: "merchandise",
      vaultEntries: vault.vaultEntries,
      leases: vault.leases,
      serverNowMs: NOW,
    });
    expect(report.gate).toBe("block");
    expect(report.items[0].code).toBe("channel-rights-missing");
    expect(report.items[1].code).toBe("asset-not-found");
  });
});

describe("RBAC Allowlist Fail-Closed & 외주 원클릭 회수(Zero-Residue Offboarding)", () => {
  it("기간제 외주에게 배정 컷 편집과 배정 에셋 프록시 스트리밍만 허용한다", () => {
    const vault = createDemoOrgAssetVaultWorkspace(NOW, SECRET);
    expect(
      evaluateOrgRbacAccess({
        orgId: vault.orgId, accountId: "contractor-kim", role: "external-contractor",
        action: "edit-assigned-cuts", targetCutId: "ep42-cut-08",
        leases: vault.leases, revocationReceipts: [], signingSecret: SECRET, serverNowMs: NOW,
      }).allowed,
    ).toBe(true);
    expect(
      evaluateOrgRbacAccess({
        orgId: vault.orgId, accountId: "contractor-kim", role: "external-contractor",
        action: "stream-proxy-asset", targetAsset: vault.vaultEntries[0],
        leases: vault.leases, revocationReceipts: [], signingSecret: SECRET, serverNowMs: NOW,
      }).allowed,
    ).toBe(true);
  });

  it("기간제 외주의 마스터 3D 원본 다운로드·미공개 세계관·미공개 금고·배정 외 컷을 Fail-Closed 차단한다", () => {
    const vault = createDemoOrgAssetVaultWorkspace(NOW, SECRET);
    const check = (action: OrgPermissionAction, extra: Record<string, unknown> = {}) =>
      evaluateOrgRbacAccess({
        orgId: vault.orgId, accountId: "contractor-kim", role: "external-contractor",
        action, leases: vault.leases, revocationReceipts: [], signingSecret: SECRET, serverNowMs: NOW,
        ...extra,
      });

    expect(check("download-master-source", { targetAsset: vault.vaultEntries[0] }).reasonCode).toBe("role-not-allowed");
    expect(check("view-unreleased-canon").allowed).toBe(false);
    expect(check("stream-proxy-asset", { targetAsset: vault.vaultEntries[4] }).reasonCode).toBe("unreleased-vault-blocked");
    expect(check("edit-assigned-cuts", { targetCutId: "ep42-cut-99" }).reasonCode).toBe("cut-not-assigned");
    expect(isRoleAllowedAction("unknown-role" as OrgRole, "edit-assigned-cuts")).toBe(false);
    expect(isRoleAllowedAction("studio-pd", "unknown-action" as OrgPermissionAction)).toBe(false);
  });

  it("총괄 PD 이외의 외주 회수 및 실행자 본인 회수를 Fail-Closed 차단한다", () => {
    const vault = createDemoOrgAssetVaultWorkspace(NOW, SECRET);
    expect(
      executeZeroResidueOffboarding({
        orgId: vault.orgId, targetAccountId: "contractor-kim", targetRole: "external-contractor",
        executedByAccountId: "author-min", executedByRole: "lead-author", reasonKo: "비인가 회수 시도",
        leases: vault.leases, serverNowMs: NOW, signingSecret: SECRET, previousReceiptHash: GENESIS_LEDGER_HASH,
      }).errorCode,
    ).toBe("unauthorized-executor");
    expect(
      executeZeroResidueOffboarding({
        orgId: vault.orgId, targetAccountId: "pd-han", targetRole: "studio-pd",
        executedByAccountId: "pd-han", executedByRole: "studio-pd", reasonKo: "본인 회수 시도",
        leases: vault.leases, serverNowMs: NOW, signingSecret: SECRET, previousReceiptHash: GENESIS_LEDGER_HASH,
      }).errorCode,
    ).toBe("self-revocation-blocked");
  });

  it("원클릭 회수 시 잔류 리스 0건·HMAC 영수증 서명·위변조 탐지·회수 후 접근 100% 차단을 보장한다", () => {
    const vault = createDemoOrgAssetVaultWorkspace(NOW, SECRET);
    const result = executeZeroResidueOffboarding({
      orgId: vault.orgId, targetAccountId: "contractor-kim", targetRole: "external-contractor",
      executedByAccountId: "pd-han", executedByRole: "studio-pd", reasonKo: "스핀오프 42화 외주 계약 만료",
      leases: vault.leases, serverNowMs: NOW, signingSecret: SECRET,
      previousReceiptHash: GENESIS_LEDGER_HASH, expectedPreviousReceiptHash: GENESIS_LEDGER_HASH,
    });
    const receipt = result.receipt;
    expect(result.ok).toBe(true);
    expect(receipt).not.toBeNull();
    if (!receipt) return;

    expect(receipt.residualActiveLeases).toBe(0);
    expect(receipt.revokedLeaseIds).toEqual(["lease-ext-kim-01", "lease-ext-kim-02"]);
    expect(receipt.invalidatedSessionTokenIds).toHaveLength(3);
    expect(receipt.purgedOfflineOpfsCacheKeys).toHaveLength(3);
    expect(verifyOffboardingReceiptSignature(receipt, SECRET)).toBe(true);
    expect(verifyOffboardingReceiptSignature({ ...receipt, reasonKo: "변조" }, SECRET)).toBe(false);

    expect(
      evaluateOrgRbacAccess({
        orgId: vault.orgId, accountId: "contractor-kim", role: "external-contractor",
        action: "edit-assigned-cuts", targetCutId: "ep42-cut-08",
        leases: result.updatedLeases, revocationReceipts: [receipt], signingSecret: SECRET, serverNowMs: NOW + 1_000,
      }).reasonCode,
    ).toBe("account-offboarded");
    expect(
      evaluateOrgRbacAccess({
        orgId: vault.orgId, accountId: "assistant-park", role: "assistant",
        action: "edit-assigned-cuts", targetCutId: "ep105-cut-01", sessionTokenId: "sess-ext-kim-a1",
        leases: result.updatedLeases, revocationReceipts: [receipt], signingSecret: SECRET, serverNowMs: NOW + 1_000,
      }).reasonCode,
    ).toBe("session-token-revoked");
    expect(
      evaluateOrgRbacAccess({
        orgId: vault.orgId, accountId: "assistant-park", role: "assistant",
        action: "stream-proxy-asset", targetAsset: vault.vaultEntries[0], offlineCacheKey: "opfs://seohwa/proxy/spire-cut08",
        leases: result.updatedLeases, revocationReceipts: [receipt], signingSecret: SECRET, serverNowMs: NOW + 1_000,
      }).reasonCode,
    ).toBe("offline-lease-invalidated");
  });
});

describe("마스터 3D 프리팹 라이브 링크 & 에셋 계보/2차 사업화 정산 원장", () => {
  it("v1.4 -> v1.5 minor-geometry 시 출고·잠금 회차는 고정하고 제작 중·초안 회차는 자동 반영한다", () => {
    const vault = createDemoOrgAssetVaultWorkspace(NOW, SECRET);
    const plan = resolvePrefabLiveLinkPlan({
      prefabVersion: vault.prefabVersion, references: vault.prefabReferences, serverNowMs: NOW,
    });
    expect(plan.upgradeCount).toBe(2);
    expect(plan.pinnedCount).toBe(2);
    expect(plan.decisions.find((d) => d.episodeId === "ep-102")?.action).toBe("pin-current-version");
    expect(plan.decisions.find((d) => d.episodeId === "ep-104")?.action).toBe("pin-current-version");
    expect(plan.decisions.find((d) => d.episodeId === "ep-105")?.action).toBe("upgrade-to-latest");
    expect(plan.decisions.find((d) => d.episodeId === "sp-ep-03")?.action).toBe("upgrade-to-latest");
  });

  it("breaking-rig-topology 변경 시 기본은 고정 보호하고 명시적 force-upgrade 제작 회차만 반영한다", () => {
    const vault = createDemoOrgAssetVaultWorkspace(NOW, SECRET);
    const plan = resolvePrefabLiveLinkPlan({
      prefabVersion: { ...vault.prefabVersion, changeSeverity: "breaking-rig-topology" },
      references: vault.prefabReferences.map((ref) =>
        ref.episodeId === "sp-ep-03" ? { ...ref, policyOverride: "force-upgrade" as const } : ref,
      ),
      serverNowMs: NOW,
    });
    expect(plan.decisions.find((d) => d.episodeId === "ep-105")?.action).toBe("pin-current-version");
    expect(plan.decisions.find((d) => d.episodeId === "sp-ep-03")?.action).toBe("upgrade-to-latest");
    expect(plan.decisions.find((d) => d.episodeId === "ep-102")?.action).toBe("pin-current-version");
  });

  it("에셋 계보 원장은 4대 채널 집계와 BigInt 정수 KRW 정산 총합을 1원 오차 없이 보존한다", () => {
    const vault = createDemoOrgAssetVaultWorkspace(NOW, SECRET);
    const extended = appendAssetLineageRecord(
      vault.lineageRecords,
      {
        recordId: "lin-05", orgId: vault.orgId, assetId: "asset-inhouse-handfont-v2",
        assetName: "서화 사내 표준 손글씨 폰트 v2", creatorAccountId: "letter-jang",
        creatorName: "장하늘(식자·폰트)", titleId: "title-cheongmyeong-main",
        titleName: "청명 연대기 본편", episodeId: "ep-103", channel: "episode",
        usageCount: 3, contributionWeight: 40, revenuePoolKrw: 333333,
      },
      NOW,
      { actorAccountId: "pd-han", actorRole: "studio-pd", signingSecret: SECRET },
    );
    const report = buildOrgAssetLineageReport(extended, NOW, {
      signingSecret: SECRET,
      trustedHeadHash: extended[extended.length - 1].recordHash,
      trustedCount: extended.length,
    });
    expect(report.settlementStatus).toBe("verified");
    expect(report.chainVerification.valid).toBe(true);
    expect(report.channelTotals.episode).toBe(17);
    expect(report.settlementRows.reduce((s, r) => s + r.allocatedKrw, 0)).toBe(report.totalRevenueKrw);
  });

  it("계보 원장 1원 위변조 시 HMAC 해시 체인 검증 실패 및 0원/빈 분배표 blocked-tampered-chain 반환", () => {
    const vault = createDemoOrgAssetVaultWorkspace(NOW, SECRET);
    const tampered = vault.lineageRecords.map((item, idx) =>
      idx === 1 ? { ...item, revenuePoolKrw: item.revenuePoolKrw + 1 } : item,
    );
    const opts = { signingSecret: SECRET, trustedHeadHash: vault.lineageHeadHash, trustedCount: vault.lineageCount };
    const check = verifyAssetLineageChain(tampered, opts);
    expect(check.valid).toBe(false);
    expect(check.brokenIndex).toBe(1);
    const blocked = buildOrgAssetLineageReport(tampered, NOW, opts);
    expect(blocked.settlementStatus).toBe("blocked-tampered-chain");
    expect(blocked.totalRevenueKrw).toBe(0);
    expect(blocked.settlementRows).toEqual([]);
    expect(blocked.assetSummaries).toEqual([]);
  });

  it("runOrgUniverseAndVaultSelfCheck()가 6개 도메인 자가 진단을 모두 통과한다", () => {
    const selfCheck = runOrgUniverseAndVaultSelfCheck(NOW, SECRET);
    expect(selfCheck.ok).toBe(true);
    expect(selfCheck.passedCount).toBe(6);
    expect(selfCheck.reportHash).toMatch(/^sha256:[0-9a-f]{64}$/u);
  });
});

describe("StudioOrgUniverseVaultPanel RTL UI & 정적 위생 가드", () => {
  it("세계관 브랜치 충돌 카드, 기본 병합 차단, 총괄 PD 예외 승인 병합 흐름이 정상 동작한다", () => {
    render(createElement(StudioOrgUniverseVaultPanel, { serverNowMs: NOW }));
    expect(screen.getByText(/회사 세계관 원장 · 프라이빗 에셋 금고 관제/u)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "기본 병합 검사 실행" }));
    expect(screen.getByRole("status").textContent).toContain("병합 차단");
    fireEvent.click(screen.getByRole("button", { name: "총괄 PD 예외 승인 병합" }));
    expect(screen.getByRole("status").textContent).toContain("병합 승인 완료");
    expect(screen.getByRole("status").textContent).toContain("hmac-sha256:");
  });

  it("에셋 금고·시트 탭과 프리팹·계보 원장 탭이 경보·대체 추천·해시 체인 배지를 표시한다", () => {
    render(createElement(StudioOrgUniverseVaultPanel, { serverNowMs: NOW }));
    fireEvent.click(screen.getByRole("tab", { name: /에셋 금고·시트/u }));
    const vaultPanel = screen.getByRole("tabpanel", { name: "에셋 금고 및 시트 경보" });
    expect(within(vaultPanel).getAllByText(/사내 대체 추천/u).length).toBeGreaterThanOrEqual(2);
    expect(within(vaultPanel).getAllByText(/만료 D-9/u).length).toBeGreaterThanOrEqual(1);

    fireEvent.click(screen.getByRole("tab", { name: /프리팹·계보 원장/u }));
    const lineagePanel = screen.getByRole("tabpanel", { name: "프리팹 라이브 링크 및 계보 원장" });
    expect(within(lineagePanel).getByText(/SHA-256 해시 체인 무결/u)).toBeTruthy();
    expect(within(lineagePanel).getByText(/v1\.4 → v1\.5/u)).toBeTruthy();
  });

  it("권한·외주 회수 탭 원클릭 시뮬레이터가 리스 0건·영수증 발급·접근 차단 및 초기화를 수행한다", () => {
    render(createElement(StudioOrgUniverseVaultPanel, { serverNowMs: NOW }));
    fireEvent.click(screen.getByRole("tab", { name: /권한·외주 회수/u }));
    const rbacPanel = screen.getByRole("tabpanel", { name: "역할별 권한 및 외주 원클릭 회수" });
    expect(within(rbacPanel).getByText("허용(계약 활성)")).toBeTruthy();
    expect(within(rbacPanel).getByText(/상시 차단\(role-not-allowed\)/u)).toBeTruthy();

    fireEvent.click(within(rbacPanel).getByRole("button", { name: "외주 권한 즉시 회수" }));
    expect(within(rbacPanel).getAllByText(/차단\(account-offboarded\)/u).length).toBeGreaterThanOrEqual(1);
    expect(within(rbacPanel).getByRole("status").textContent).toContain("잔류 활성 리스 0건");
    expect(within(rbacPanel).getByRole("status").textContent).toContain("검증 통과");

    fireEvent.click(within(rbacPanel).getByRole("button", { name: /시뮬레이션 초기화/u }));
    expect(within(rbacPanel).getByText("허용(계약 활성)")).toBeTruthy();
  });

  it("모듈 내 모든 파일이 680줄(테스트 650줄) 이하·순수 OKLCH·탈-바이올렛·Web Storage 0건 규칙을 지킨다", () => {
    const dir = path.resolve(process.cwd(), "apps/web/src/domains/creator/org-universe-and-asset-vault");
    const files = readdirSync(dir).filter((f: string) => f.endsWith(".ts") || f.endsWith(".tsx"));
    expect(files.length).toBeGreaterThanOrEqual(10);

    for (const file of files) {
      const content = readFileSync(path.join(dir, file), "utf8");
      const lines = content.split("\n").length;
      const limit = file.endsWith(".test.ts") ? 650 : 680;
      expect(lines, `${file} 줄 수(${lines})가 상한(${limit})을 초과했다`).toBeLessThanOrEqual(limit);
      if (file.endsWith(".test.ts")) continue;

      expect(content).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);
      expect(content).not.toMatch(/\b(?:rgba?|hsla?)\s*\(/u);
      expect(content).not.toContain("transition-all");
      expect(content).not.toMatch(/\b(?:localStorage|sessionStorage)\b/u);

      for (const match of content.matchAll(/oklch\(\s*[\d.]+\s+[\d.]+\s+([\d.]+)/gu)) {
        const hue = Number(match[1]);
        expect(hue < 270 || hue > 320, `${file}에 바이올렛 대역(${hue}°) 색상이 포함되었다`).toBe(true);
      }
    }
  });
});
