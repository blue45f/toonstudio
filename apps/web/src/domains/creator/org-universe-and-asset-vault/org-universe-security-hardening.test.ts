/**
 * Fable 5.2 보안 감사 19건(P0 #1~#5 · P1 #6~#11 · P2 #12~#19) 전용 적대적 회귀 테스트 스위트.
 */

import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";

import {
  admitOffboardingReceipt,
  appendAssetLineageRecord,
  buildOrgAssetLineageReport,
  computeHmacSha256Hex,
  createDemoOrgAssetVaultWorkspace,
  createDemoOrgCanonWorkspace,
  createMainCanonBranch,
  DEFAULT_ORG_SERVER_NOW_MS,
  detectCrossTitleCanonConflicts,
  evaluateAndMergeCanonBranch,
  evaluateOrgRbacAccess,
  evaluateOrgVaultExportGate,
  executeZeroResidueOffboarding,
  forkCanonBranch,
  GENESIS_LEDGER_HASH,
  issuePdCanonOverrideDecision,
  MAX_LINEAGE_USAGE_COUNT,
  ORG_PERMISSION_ACTIONS,
  ORG_ROLE_ALLOWLIST,
  ORG_ROLES,
  recommendInHouseReplacements,
  resolvePrefabLiveLinkPlan,
  upsertCanonEntity,
  verifyAssetLineageChain,
  verifyOffboardingReceiptSignature,
  type AssetLineageChannel,
  type AssetLineageRecord,
  type CanonBranch,
  type CanonEntityState,
  type OffboardingRevocationReceipt,
  type OrgAssetVaultEntry,
  type OrgSeatLease,
  type PrefabEpisodeReference,
} from "./index";

const NOW = DEFAULT_ORG_SERVER_NOW_MS;
const SERVER_SECRET = "seohwa-server-audit-hmac-key-2026";
const WRONG_SECRET = "attacker-wrong-hmac-key-2026";

describe("P0 #1~#5: HMAC-SHA256 · 정산 풀 분리 · 변조 차단 · upsert 잠금 · PD 예외 바인딩", () => {
  it("[P0 #1] 순수 TS RFC 2104 HMAC-SHA256이 RFC 4231 벡터 및 node:crypto와 비트 단위 일치하며 위조·절단을 차단한다", () => {
    // RFC 4231 Test Case 2 ("Jefe" / "what do ya want for nothing?")
    expect(computeHmacSha256Hex("Jefe", "what do ya want for nothing?")).toBe(
      "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843",
    );
    // 64바이트 초과 키 사전 해싱 경로 포함 node:crypto 동치 검증
    const longKey = "k".repeat(131);
    const msg = "toonstudio-org-ledger-hmac-parity-vector";
    expect(computeHmacSha256Hex(longKey, msg)).toBe(createHmac("sha256", longKey).update(msg).digest("hex"));

    const vault = createDemoOrgAssetVaultWorkspace(NOW, SERVER_SECRET);
    const off = executeZeroResidueOffboarding({
      orgId: vault.orgId, targetAccountId: "contractor-kim", targetRole: "external-contractor",
      executedByAccountId: "pd-han", executedByRole: "studio-pd", reasonKo: "계약 종료",
      leases: vault.leases, serverNowMs: NOW, signingSecret: SERVER_SECRET, previousReceiptHash: GENESIS_LEDGER_HASH,
    });
    expect(off.receipt).not.toBeNull();
    if (!off.receipt) return;
    expect(verifyOffboardingReceiptSignature(off.receipt, SERVER_SECRET)).toBe(true);
    expect(verifyOffboardingReceiptSignature(off.receipt, WRONG_SECRET)).toBe(false);

    // 위조된 영수증을 evaluateOrgRbacAccess에 주입하면 즉시 invalid-revocation-receipt로 차단
    const forgedReceipt: OffboardingRevocationReceipt = { ...off.receipt, targetAccountId: "pd-han" };
    expect(
      evaluateOrgRbacAccess({
        orgId: vault.orgId, accountId: "pd-han", role: "studio-pd", action: "view-published-canon",
        revocationReceipts: [forgedReceipt], signingSecret: SERVER_SECRET, serverNowMs: NOW,
      }).reasonCode,
    ).toBe("invalid-revocation-receipt");
    expect(admitOffboardingReceipt([], forgedReceipt, SERVER_SECRET).accepted).toBe(false);

    // 계보 원장 절단(마지막 1건 삭제) 및 헤드 불일치 탐지
    const truncated = vault.lineageRecords.slice(0, vault.lineageCount - 1);
    expect(
      verifyAssetLineageChain(truncated, {
        signingSecret: SERVER_SECRET,
        trustedHeadHash: vault.lineageHeadHash,
        trustedCount: vault.lineageCount,
      }).valid,
    ).toBe(false);
    expect(
      verifyAssetLineageChain(vault.lineageRecords, {
        signingSecret: WRONG_SECRET,
        trustedHeadHash: vault.lineageHeadHash,
        trustedCount: vault.lineageCount,
      }).valid,
    ).toBe(false);
  });

  it("[P0 #2] 비인가 원장 기록·중복 recordId·usageCount 폭탄을 차단하고, 풀별 독립 정산으로 풀 탈취 및 이중 집계를 막는다", () => {
    const vault = createDemoOrgAssetVaultWorkspace(NOW, SERVER_SECRET);
    // 비인가 역할(lead-author) append 거부
    expect(() =>
      appendAssetLineageRecord(
        vault.lineageRecords,
        {
          recordId: "lin-unauth", orgId: vault.orgId, assetId: "asset-prefab-spire-3d", assetName: "프리팹",
          creatorAccountId: "attacker", creatorName: "공격자", titleId: "t-atk", titleName: "공격작",
          channel: "episode", usageCount: 1, contributionWeight: 100, revenuePoolKrw: 0,
        },
        NOW,
        { actorAccountId: "author-min", actorRole: "lead-author", signingSecret: SERVER_SECRET },
      ),
    ).toThrow();
    // 중복 recordId 거부
    expect(() =>
      appendAssetLineageRecord(
        vault.lineageRecords,
        {
          recordId: "lin-01", orgId: vault.orgId, assetId: "asset-prefab-spire-3d", assetName: "프리팹",
          creatorAccountId: "bg3d-yoon", creatorName: "윤서진", titleId: "t1", titleName: "본편",
          channel: "episode", usageCount: 1, contributionWeight: 50, revenuePoolKrw: 0,
        },
        NOW,
        { actorAccountId: "pd-han", actorRole: "studio-pd", signingSecret: SERVER_SECRET },
      ),
    ).toThrow(/중복/u);
    // usageCount 상한 초과 폭탄 거부
    expect(() =>
      appendAssetLineageRecord(
        vault.lineageRecords,
        {
          recordId: "lin-bomb", orgId: vault.orgId, assetId: "asset-prefab-spire-3d", assetName: "프리팹",
          creatorAccountId: "attacker", creatorName: "공격자", titleId: "t-atk", titleName: "공격작",
          channel: "episode", usageCount: MAX_LINEAGE_USAGE_COUNT + 1, contributionWeight: 100, revenuePoolKrw: 0,
        },
        NOW,
        { actorAccountId: "pd-han", actorRole: "studio-pd", signingSecret: SERVER_SECRET },
      ),
    ).toThrow(RangeError);

    // 0원 풀에 최대 usageCount 기록해도 타 작품 풀(1,200,000원)을 1원도 빼앗지 못하며, 동일 풀 2건은 이중 집계되지 않는다
    let records: readonly AssetLineageRecord[] = [];
    const opts = { actorAccountId: "pd-han", actorRole: "studio-pd" as const, signingSecret: SERVER_SECRET };
    records = appendAssetLineageRecord(
      records,
      {
        recordId: "p-1", orgId: "org-1", assetId: "a1", assetName: "A1",
        creatorAccountId: "c-real-1", creatorName: "창작자1", titleId: "t-main", titleName: "본편",
        episodeId: "ep-1", channel: "episode", usageCount: 10, contributionWeight: 50, revenuePoolKrw: 1_000_000,
      },
      NOW,
      opts,
    );
    records = appendAssetLineageRecord(
      records,
      {
        recordId: "p-2", orgId: "org-1", assetId: "a2", assetName: "A2",
        creatorAccountId: "c-real-2", creatorName: "창작자2", titleId: "t-main", titleName: "본편",
        episodeId: "ep-1", channel: "episode", usageCount: 10, contributionWeight: 50, revenuePoolKrw: 1_000_000,
      },
      NOW + 1,
      opts,
    );
    // 동일 풀에 상충하는 금액 입력 시 Fail-Closed 거부
    expect(() =>
      appendAssetLineageRecord(
        records,
        {
          recordId: "p-conflict", orgId: "org-1", assetId: "a2", assetName: "A2",
          creatorAccountId: "c-real-2", creatorName: "창작자2", titleId: "t-main", titleName: "본편",
          episodeId: "ep-1", channel: "episode", usageCount: 1, contributionWeight: 50, revenuePoolKrw: 9_999_999,
        },
        NOW + 2,
        opts,
      ),
    ).toThrow(/상충/u);
    records = appendAssetLineageRecord(
      records,
      {
        recordId: "p-zero-whale", orgId: "org-1", assetId: "a3", assetName: "A3",
        creatorAccountId: "c-whale", creatorName: "0원풀고래", titleId: "t-zero", titleName: "무매출작",
        episodeId: "ep-1", channel: "episode", usageCount: MAX_LINEAGE_USAGE_COUNT, contributionWeight: 100, revenuePoolKrw: 0,
      },
      NOW + 3,
      opts,
    );

    const report = buildOrgAssetLineageReport(records, NOW + 10, {
      signingSecret: SERVER_SECRET,
      trustedHeadHash: records[records.length - 1].recordHash,
      trustedCount: records.length,
    });
    expect(report.totalRevenueKrw).toBe(1_000_000); // 이중 집계 없음
    expect(report.settlementRows.find((r) => r.creatorAccountId === "c-whale")?.allocatedKrw).toBe(0);
    expect(report.settlementRows.find((r) => r.creatorAccountId === "c-real-1")?.allocatedKrw).toBe(500_000);
    expect(report.settlementRows.find((r) => r.creatorAccountId === "c-real-2")?.allocatedKrw).toBe(500_000);
  });

  it("[P0 #3] 변조된 레코드(usageCount: NaN 포함)는 예외를 던지지 않고 0원·빈 분배표 blocked-tampered-chain을 반환한다", () => {
    const vault = createDemoOrgAssetVaultWorkspace(NOW, SERVER_SECRET);
    const nanTampered = vault.lineageRecords.map((rec, idx) =>
      idx === 0 ? { ...rec, usageCount: Number.NaN } : rec,
    );
    const report = buildOrgAssetLineageReport(nanTampered, NOW, {
      signingSecret: SERVER_SECRET,
      trustedHeadHash: vault.lineageHeadHash,
      trustedCount: vault.lineageCount,
    });
    expect(report.settlementStatus).toBe("blocked-tampered-chain");
    expect(report.totalRevenueKrw).toBe(0);
    expect(report.totalUsageCount).toBe(0);
    expect(report.settlementRows).toEqual([]);
    expect(report.assetSummaries).toEqual([]);
  });

  it("[P0 #4] upsertCanonEntity는 main 브랜치·비활성 브랜치 직접 수정 및 비인가 역할 호출을 즉시 거부한다", () => {
    const { mainBranch, spinoffBranch } = createDemoOrgCanonWorkspace(NOW);
    const entity = mainBranch.entities[0];
    expect(() => upsertCanonEntity(mainBranch, entity, NOW, "studio-pd")).toThrow(/main/u);
    expect(() => upsertCanonEntity({ ...spinoffBranch, status: "merged" }, entity, NOW, "studio-pd")).toThrow(/비활성/u);
    expect(() => upsertCanonEntity(spinoffBranch, entity, NOW, "external-contractor")).toThrow(/Fail-Closed/u);
  });

  it("[P0 #5] PD 예외 승인서는 내용 수정·타 브랜치 재전송·리비전 변경·비PD 대리 실행 시 즉시 무효화된다", () => {
    const { mainBranch, spinoffBranch } = createDemoOrgCanonWorkspace(NOW);
    const criticalIds = detectCrossTitleCanonConflicts(mainBranch, spinoffBranch)
      .filter((c) => c.severity === "critical")
      .map((c) => c.conflictId);
    const override = issuePdCanonOverrideDecision({
      mainBranch, sourceBranch: spinoffBranch, approvedByAccountId: "pd-han", approvedByRole: "studio-pd",
      reason: "스핀오프 42화 평행 설정을 총괄 PD가 정식 승인함", approvedConflictIds: criticalIds,
      serverNowMs: NOW, signingSecret: SERVER_SECRET,
    });

    // 승인 후 브랜치의 연령을 29 -> 99로 슬쩍 바꾸면 sourceContentHash와 conflictId 모두 불일치하여 차단
    const alteredSpinoff = upsertCanonEntity(
      spinoffBranch,
      { ...spinoffBranch.entities[0], age: 99 },
      NOW + 10,
      "script-writer",
    );
    expect(
      evaluateAndMergeCanonBranch({
        mainBranch, sourceBranch: alteredSpinoff, actorAccountId: "pd-han", actorRole: "studio-pd",
        serverNowMs: NOW + 20, signingSecret: SERVER_SECRET, previousAuditHash: GENESIS_LEDGER_HASH,
        overrideDecision: override,
      }).allowed,
    ).toBe(false);

    // 잘못된 키로 위조한 MAC 차단
    const forgedMac = issuePdCanonOverrideDecision({
      mainBranch, sourceBranch: spinoffBranch, approvedByAccountId: "pd-han", approvedByRole: "studio-pd",
      reason: "공격자가 임의 키로 위조 서명한 예외 승인서", approvedConflictIds: criticalIds,
      serverNowMs: NOW, signingSecret: WRONG_SECRET,
    });
    expect(
      evaluateAndMergeCanonBranch({
        mainBranch, sourceBranch: spinoffBranch, actorAccountId: "pd-han", actorRole: "studio-pd",
        serverNowMs: NOW, signingSecret: SERVER_SECRET, previousAuditHash: GENESIS_LEDGER_HASH,
        overrideDecision: forgedMac,
      }).allowed,
    ).toBe(false);
  });
});

describe("P1 #6~#11: 충돌 세탁 · 스테일 브랜치 · RBAC Fail-Closed · 공용 검증 · 프리팹 다운그레이드 차단", () => {
  it("[P1 #6] 사망→실종/플래시백, 필드 삭제, 미공개→공개화, 비정상 열거형 충돌 세탁을 전부 critical 차단한다", () => {
    const { mainBranch } = createDemoOrgCanonWorkspace(NOW);
    const baseFork = forkCanonBranch(mainBranch, {
      branchId: "branch-launder", titleId: "t-l", titleName: "세탁 시도", kind: "prequel",
      timelineStartYear: 2035, timelineEndYear: 2046, createdByAccountId: "author-min",
      createdByRole: "lead-author", serverNowMs: NOW,
    });
    // 1) deceased -> missing / flashback alive
    const missingTry = upsertCanonEntity(
      baseFork,
      { ...mainBranch.entities[0], vitalStatus: "missing", timelineYear: 2036, age: 28 },
      NOW,
      "lead-author",
    );
    expect(detectCrossTitleCanonConflicts(mainBranch, missingTry).some((c) => c.kind === "deceased-character-revived" && c.severity === "critical")).toBe(true);

    const flashbackTry = upsertCanonEntity(
      baseFork,
      { ...mainBranch.entities[0], vitalStatus: "alive", timelineYear: 2036, age: 28, deathTimelineYear: undefined },
      NOW,
      "lead-author",
    );
    expect(detectCrossTitleCanonConflicts(mainBranch, flashbackTry).some((c) => c.kind === "deceased-character-revived" && c.severity === "critical")).toBe(true);

    // 2) 필드 삭제(age·affiliation·locationName) 및 unreleased -> published 전환
    const strippedBranch: CanonBranch = {
      ...baseFork,
      entities: [
        { ...mainBranch.entities[1], age: undefined, affiliation: undefined },
        { ...mainBranch.entities[2], locationName: undefined },
        { ...mainBranch.entities[4], visibility: "published" },
      ],
    };
    const kinds = new Set(detectCrossTitleCanonConflicts(mainBranch, strippedBranch).filter((c) => c.severity === "critical").map((c) => c.kind));
    expect(kinds.has("age-timeline-contradiction")).toBe(true);
    expect(kinds.has("affiliation-mismatch")).toBe(true);
    expect(kinds.has("location-name-drift")).toBe(true);
    expect(kinds.has("unreleased-visibility-leak")).toBe(true);

    // 3) 허용 목록 외 열거형("ALIVE") 병합 거부
    const badEnumBranch: CanonBranch = {
      ...baseFork,
      entities: [{ ...mainBranch.entities[0], vitalStatus: "ALIVE" as CanonEntityState["vitalStatus"] }],
    };
    expect(
      evaluateAndMergeCanonBranch({
        mainBranch, sourceBranch: badEnumBranch, actorAccountId: "pd-han", actorRole: "studio-pd",
        serverNowMs: NOW, signingSecret: SERVER_SECRET, previousAuditHash: GENESIS_LEDGER_HASH,
      }).allowed,
    ).toBe(false);
  });

  it("[P1 #7 & P2 #19] 스테일·비활성·타 부모·NaN 타임라인·MAX_SAFE_INTEGER 리비전 포화 병합을 모두 차단한다", () => {
    const { mainBranch, prequelBranch } = createDemoOrgCanonWorkspace(NOW);
    const badCases: readonly { readonly main: CanonBranch; readonly src: CanonBranch }[] = [
      { main: mainBranch, src: { ...prequelBranch, baseRevision: mainBranch.baseRevision - 1 } },
      { main: mainBranch, src: { ...prequelBranch, baseRevision: Number.NaN } },
      { main: mainBranch, src: { ...prequelBranch, status: "merged" } },
      { main: mainBranch, src: { ...prequelBranch, parentBranchId: "other-branch" } },
      { main: mainBranch, src: { ...prequelBranch, timelineStartYear: Number.NaN } },
      { main: { ...mainBranch, kind: "spinoff" }, src: prequelBranch },
      {
        main: { ...mainBranch, baseRevision: Number.MAX_SAFE_INTEGER },
        src: { ...prequelBranch, baseRevision: Number.MAX_SAFE_INTEGER },
      },
    ];
    for (const pair of badCases) {
      expect(
        evaluateAndMergeCanonBranch({
          mainBranch: pair.main, sourceBranch: pair.src, actorAccountId: "pd-han", actorRole: "studio-pd",
          serverNowMs: NOW, signingSecret: SERVER_SECRET, previousAuditHash: GENESIS_LEDGER_HASH,
        }).allowed,
      ).toBe(false);
    }
    expect(() =>
      createMainCanonBranch({
        orgId: "o", titleId: "t", titleName: "T", timelineStartYear: 2020, timelineEndYear: 2030,
        entities: [], createdByAccountId: "pd", createdByRole: "studio-pd", serverNowMs: NOW,
        baseRevision: Number.MAX_SAFE_INTEGER,
      }),
    ).toThrow(RangeError);
  });

  it("[P1 #8 & #9 & P2 #13] RBAC는 targetAsset 누락·타 Org·미배정 에셋·title-restricted·시계 오차 회수·어시스턴트 배정 외 컷을 모두 차단한다", () => {
    const vault = createDemoOrgAssetVaultWorkspace(NOW, SERVER_SECRET);
    const crossOrgAsset: OrgAssetVaultEntry = { ...vault.vaultEntries[0], orgId: "org-other" };
    const titleRestricted: OrgAssetVaultEntry = { ...vault.vaultEntries[0], assetId: "asset-title-only", visibility: "title-restricted" };
    const unboundAsset: OrgAssetVaultEntry = { ...vault.vaultEntries[3] }; // contractor-kim 리스에 없는 에셋

    // targetAsset 누락 차단
    expect(
      evaluateOrgRbacAccess({
        orgId: vault.orgId, accountId: "contractor-kim", role: "external-contractor",
        action: "stream-proxy-asset", leases: vault.leases, revocationReceipts: [],
        signingSecret: SERVER_SECRET, serverNowMs: NOW,
      }).reasonCode,
    ).toBe("asset-required-or-cross-org");
    // 타 Org 에셋 차단
    expect(
      evaluateOrgRbacAccess({
        orgId: vault.orgId, accountId: "pd-han", role: "studio-pd",
        action: "download-master-source", targetAsset: crossOrgAsset, revocationReceipts: [],
        signingSecret: SERVER_SECRET, serverNowMs: NOW,
      }).reasonCode,
    ).toBe("asset-required-or-cross-org");
    // 외주가 리스 없는 타 에셋 스트리밍 시도 차단
    expect(
      evaluateOrgRbacAccess({
        orgId: vault.orgId, accountId: "contractor-kim", role: "external-contractor",
        action: "stream-proxy-asset", targetAsset: unboundAsset, leases: vault.leases,
        revocationReceipts: [], signingSecret: SERVER_SECRET, serverNowMs: NOW,
      }).reasonCode,
    ).toBe("asset-lease-not-assigned");
    // title-restricted 미배정 작품 차단
    expect(
      evaluateOrgRbacAccess({
        orgId: vault.orgId, accountId: "assistant-park", role: "assistant",
        action: "use-vault-asset", targetAsset: titleRestricted, targetTitleId: "title-unassigned",
        leases: vault.leases, revocationReceipts: [], signingSecret: SERVER_SECRET, serverNowMs: NOW,
      }).reasonCode,
    ).toBe("title-not-assigned");
    // P2 #13: assistant도 배정 목록 외 컷 편집 차단
    expect(
      evaluateOrgRbacAccess({
        orgId: vault.orgId, accountId: "assistant-park", role: "assistant",
        action: "edit-assigned-cuts", targetCutId: "ep999-cut-unassigned",
        leases: vault.leases, revocationReceipts: [], signingSecret: SERVER_SECRET, serverNowMs: NOW,
      }).reasonCode,
    ).toBe("cut-not-assigned");

    // P1 #9: revocationReceipts 누락 차단 + 시계가 회수 시각보다 앞서도(clock skew) 검증된 영수증이면 무조건 차단
    expect(
      evaluateOrgRbacAccess({
        orgId: vault.orgId, accountId: "pd-han", role: "studio-pd", action: "view-published-canon",
        revocationReceipts: undefined as unknown as readonly OffboardingRevocationReceipt[],
        signingSecret: SERVER_SECRET, serverNowMs: NOW,
      }).reasonCode,
    ).toBe("missing-revocation-feed");

    const off = executeZeroResidueOffboarding({
      orgId: vault.orgId, targetAccountId: "contractor-kim", targetRole: "external-contractor",
      executedByAccountId: "pd-han", executedByRole: "studio-pd", reasonKo: "시계 오차 회수 검증",
      leases: vault.leases, serverNowMs: NOW + 5_000, signingSecret: SERVER_SECRET, previousReceiptHash: GENESIS_LEDGER_HASH,
    });
    expect(off.receipt).not.toBeNull();
    if (!off.receipt) return;
    expect(
      evaluateOrgRbacAccess({
        orgId: vault.orgId, accountId: "contractor-kim", role: "external-contractor",
        action: "edit-assigned-cuts", targetCutId: "ep42-cut-08",
        leases: vault.leases, revocationReceipts: [off.receipt], signingSecret: SERVER_SECRET,
        serverNowMs: NOW, // 발급 시각보다 5초 이른 노드 시계에서도 무조건 차단!
      }).reasonCode,
    ).toBe("account-offboarded");
  });

  it("[P1 #10 & #11] 계보 검증은 prototype 키 채널·가중치 초과·혼합 orgId를 차단하고, 프리팹 링크는 알 수 없는 열거형·다운그레이드·체크섬 교체를 차단한다", () => {
    const vault = createDemoOrgAssetVaultWorkspace(NOW, SERVER_SECRET);
    const protoChannelTamper = vault.lineageRecords.map((r, i) =>
      i === 0 ? { ...r, channel: "constructor" as AssetLineageChannel } : r,
    );
    expect(
      verifyAssetLineageChain(protoChannelTamper, {
        signingSecret: SERVER_SECRET, trustedHeadHash: vault.lineageHeadHash, trustedCount: vault.lineageCount,
      }).valid,
    ).toBe(false);
    const hugeWeightTamper = vault.lineageRecords.map((r, i) =>
      i === 0 ? { ...r, contributionWeight: 1e300 } : r,
    );
    expect(
      verifyAssetLineageChain(hugeWeightTamper, {
        signingSecret: SERVER_SECRET, trustedHeadHash: vault.lineageHeadHash, trustedCount: vault.lineageCount,
      }).valid,
    ).toBe(false);

    // P1 #11: 알 수 없는 episodeStatus("Published"), 다운그레이드(v1.6 -> v1.5), 체크섬 변경 시 planHash 변경
    const refs: readonly PrefabEpisodeReference[] = [
      { ...vault.prefabReferences[2], episodeId: "ep-unknown-status", episodeStatus: "Published" as PrefabEpisodeReference["episodeStatus"] },
      { ...vault.prefabReferences[2], episodeId: "ep-future-v16", pinnedVersion: "v1.6" },
    ];
    const planA = resolvePrefabLiveLinkPlan({ prefabVersion: vault.prefabVersion, references: refs, serverNowMs: NOW });
    expect(planA.decisions.every((d) => d.action === "pin-current-version")).toBe(true);
    const planB = resolvePrefabLiveLinkPlan({
      prefabVersion: { ...vault.prefabVersion, checksum: `sha256:${"f".repeat(64)}` },
      references: refs,
      serverNowMs: NOW,
    });
    expect(planA.planHash).not.toBe(planB.planHash);
    expect(() =>
      resolvePrefabLiveLinkPlan({
        prefabVersion: { ...vault.prefabVersion, checksum: "sha256:bad" },
        references: refs,
        serverNowMs: NOW,
      }),
    ).toThrow(RangeError);
  });
});

describe("P2 #12~#18: BigInt 정수 보존 · 회수 이력 보존 · 예외 없는 검증기 · deepFreeze · 금고/감사 하드닝", () => {
  it("[P2 #12] BigInt 정산은 대규모 매출 풀과 비정수 가중치에서도 1원 오차 없이 총합을 보존한다", () => {
    let records: readonly AssetLineageRecord[] = [];
    const opts = { actorAccountId: "pd-han", actorRole: "studio-pd" as const, signingSecret: SERVER_SECRET };
    const pool = 1_000_000_000_003; // 3으로 나누어떨어지지 않는 1조 원대 풀
    for (const [idx, creator] of ["c1", "c2", "c3"].entries()) {
      records = appendAssetLineageRecord(
        records,
        {
          recordId: `big-${idx}`, orgId: "org-big", assetId: "a1", assetName: "A1",
          creatorAccountId: creator, creatorName: creator, titleId: "t1", titleName: "T1",
          episodeId: "ep1", channel: "episode", usageCount: 7, contributionWeight: 33.33, revenuePoolKrw: pool,
        },
        NOW + idx,
        opts,
      );
    }
    const report = buildOrgAssetLineageReport(records, NOW + 10, {
      signingSecret: SERVER_SECRET,
      trustedHeadHash: records[records.length - 1].recordHash,
      trustedCount: records.length,
    });
    expect(report.totalRevenueKrw).toBe(pool);
    expect(report.settlementRows.reduce((s, r) => s + r.allocatedKrw, 0)).toBe(pool);
  });

  it("[P2 #14 & #15 & #16] 회수 시 기존 만료·회수 리스 보존, 충돌 불가 receiptId, 예외 없는 검증기, Allowlist deepFreeze를 보장한다", () => {
    const vault = createDemoOrgAssetVaultWorkspace(NOW, SERVER_SECRET);
    const historicalLease: OrgSeatLease = {
      ...vault.leases[0],
      leaseId: "lease-old-revoked",
      status: "revoked",
      revokedAtMs: NOW - 10_000,
      revocationReceiptId: "rcpt-historical-original",
    };
    const res1 = executeZeroResidueOffboarding({
      orgId: "a-b", targetAccountId: "c", targetRole: "external-contractor",
      executedByAccountId: "pd-han", executedByRole: "studio-pd", reasonKo: "경계 충돌 검증 1",
      leases: [{ ...vault.leases[0], orgId: "a-b", accountId: "c" }, { ...historicalLease, orgId: "a-b", accountId: "c" }],
      serverNowMs: NOW, signingSecret: SERVER_SECRET, previousReceiptHash: GENESIS_LEDGER_HASH,
    });
    const res2 = executeZeroResidueOffboarding({
      orgId: "a", targetAccountId: "b-c", targetRole: "external-contractor",
      executedByAccountId: "pd-han", executedByRole: "studio-pd", reasonKo: "경계 충돌 검증 2",
      leases: [{ ...vault.leases[0], orgId: "a", accountId: "b-c" }],
      serverNowMs: NOW, signingSecret: SERVER_SECRET, previousReceiptHash: GENESIS_LEDGER_HASH,
    });
    expect(res1.receipt?.receiptId).not.toBe(res2.receipt?.receiptId);
    const preserved = res1.updatedLeases.find((l) => l.leaseId === "lease-old-revoked");
    expect(preserved?.revocationReceiptId).toBe("rcpt-historical-original");
    expect(preserved?.revokedAtMs).toBe(NOW - 10_000);

    // P2 #15: NaN 필드 영수증·비문자열 override.reason에서 예외 없이 Fail-Closed false/block 반환
    expect(verifyOffboardingReceiptSignature({ ...res1.receipt, revokedAtMs: Number.NaN }, SERVER_SECRET)).toBe(false);
    expect(verifyOffboardingReceiptSignature(null, SERVER_SECRET)).toBe(false);
    const { mainBranch, spinoffBranch } = createDemoOrgCanonWorkspace(NOW);
    const nonStringReason = evaluateAndMergeCanonBranch({
      mainBranch, sourceBranch: spinoffBranch, actorAccountId: "pd-han", actorRole: "studio-pd",
      serverNowMs: NOW, signingSecret: SERVER_SECRET, previousAuditHash: GENESIS_LEDGER_HASH,
      overrideDecision: { reason: 12345 } as unknown as never,
    });
    expect(nonStringReason.allowed).toBe(false);

    // P2 #16: 런타임 변조 시도 TypeError 차단
    expect(Object.isFrozen(ORG_ROLES)).toBe(true);
    expect(Object.isFrozen(ORG_PERMISSION_ACTIONS)).toBe(true);
    expect(Object.isFrozen(ORG_ROLE_ALLOWLIST)).toBe(true);
    expect(Object.isFrozen(ORG_ROLE_ALLOWLIST["external-contractor"])).toBe(true);
    expect(() => {
      (ORG_ROLE_ALLOWLIST["external-contractor"] as string[]).push("download-master-source");
    }).toThrow(TypeError);
  });

  it("[P2 #17 & #18] 출고 게이트는 prototype 키·중복 assetId·미공개 대체 후보를 차단하고, 병합 감사 해시는 병합 결과 엔티티를 커밋한다", () => {
    const vault = createDemoOrgAssetVaultWorkspace(NOW, SERVER_SECRET);
    const ctorAsset: OrgAssetVaultEntry = { ...vault.vaultEntries[0], assetId: "constructor" };
    // Object.hasOwn 적용으로 assetId="constructor"가 프로토타입 함수로 오인되지 않고 정상 통과
    const ctorReport = evaluateOrgVaultExportGate({
      orgId: vault.orgId, referencedAssetIds: ["constructor"], channel: "webtoon-serialization",
      vaultEntries: [ctorAsset], leases: [], serverNowMs: NOW,
      requestedAdditionalSeatsByAssetId: {},
    });
    expect(ctorReport.gate).toBe("pass");

    // 중복 assetId가 만료 에셋을 가리는 공격 차단
    const dupExpired: OrgAssetVaultEntry = { ...vault.vaultEntries[1], expiresAtMs: NOW - 1_000 };
    const dupFresh: OrgAssetVaultEntry = { ...vault.vaultEntries[1], expiresAtMs: NOW + 999_999_999 };
    const dupReport = evaluateOrgVaultExportGate({
      orgId: vault.orgId, referencedAssetIds: [dupExpired.assetId], channel: "webtoon-serialization",
      vaultEntries: [dupExpired, dupFresh], leases: [], serverNowMs: NOW,
    });
    expect(dupReport.gate).toBe("block");
    expect(dupReport.items[0].code).toBe("duplicate-vault-asset");

    // 미등록 에셋 ID 변경 시 reportHash가 반드시 달라진다(커밋 검증)
    const missA = evaluateOrgVaultExportGate({
      orgId: vault.orgId, referencedAssetIds: ["missing-a"], channel: "webtoon-serialization",
      vaultEntries: vault.vaultEntries, leases: [], serverNowMs: NOW,
    });
    const missB = evaluateOrgVaultExportGate({
      orgId: vault.orgId, referencedAssetIds: ["missing-b"], channel: "webtoon-serialization",
      vaultEntries: vault.vaultEntries, leases: [], serverNowMs: NOW,
    });
    expect(missA.reportHash).not.toBe(missB.reportHash);

    // 대체 에셋 추천에서 unreleased-vault 및 expiresAtMs: NaN 제외
    const nanCandidate: OrgAssetVaultEntry = { ...vault.vaultEntries[0], assetId: "cand-nan", expiresAtMs: Number.NaN };
    const unreleasedCandidate: OrgAssetVaultEntry = { ...vault.vaultEntries[4], category: "3d-prefab" };
    const recs = recommendInHouseReplacements(
      vault.vaultEntries[1],
      "webtoon-serialization",
      [vault.vaultEntries[1], nanCandidate, unreleasedCandidate],
      NOW,
    );
    expect(recs).toHaveLength(0);

    // P2 #18: 병합 엔티티가 달라지면 감사 해시가 반드시 달라지며, 잘못된 previousAuditHash는 차단
    const { mainBranch, prequelBranch } = createDemoOrgCanonWorkspace(NOW);
    const badPrev = evaluateAndMergeCanonBranch({
      mainBranch, sourceBranch: prequelBranch, actorAccountId: "pd-han", actorRole: "studio-pd",
      serverNowMs: NOW, signingSecret: SERVER_SECRET, previousAuditHash: "sha256:not-valid",
    });
    expect(badPrev.allowed).toBe(false);

    const altPrequel = upsertCanonEntity(
      prequelBranch,
      { ...prequelBranch.entities[prequelBranch.entities.length - 1], name: "안도현 대사부" },
      NOW,
      "lead-author",
    );
    const merge1 = evaluateAndMergeCanonBranch({
      mainBranch, sourceBranch: prequelBranch, actorAccountId: "pd-han", actorRole: "studio-pd",
      serverNowMs: NOW, signingSecret: SERVER_SECRET, previousAuditHash: GENESIS_LEDGER_HASH,
    });
    const merge2 = evaluateAndMergeCanonBranch({
      mainBranch, sourceBranch: altPrequel, actorAccountId: "pd-han", actorRole: "studio-pd",
      serverNowMs: NOW, signingSecret: SERVER_SECRET, previousAuditHash: GENESIS_LEDGER_HASH,
    });
    expect(merge1.allowed && merge2.allowed).toBe(true);
    expect(merge1.auditEntryHash).not.toBe(merge2.auditEntryHash);
  });
});
