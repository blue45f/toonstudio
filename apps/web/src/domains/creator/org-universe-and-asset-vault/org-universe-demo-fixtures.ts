/**
 * 회사 세계관 원장 · 프라이빗 에셋 금고 · 외주 리스 · 프리팹 · 계보 원장 시연·자가진단용 픽스처 팩토리.
 */

import { createMainCanonBranch, forkCanonBranch } from "./org-canon-bible-branching";
import {
  appendAssetLineageRecord,
  type AppendLineageRecordInput,
} from "./org-prefab-and-lineage-ledger";
import {
  computeOrgLedgerSha256,
  DEFAULT_ORG_SERVER_NOW_MS,
  DEMO_ORG_SIGNING_SECRET,
  GENESIS_LEDGER_HASH,
  isSafePositiveTimestampMs,
  isValidSigningSecret,
  type AssetLineageRecord,
  type CanonBranch,
  type LedgerChainDigest,
  type OrgAssetVaultEntry,
  type OrgPrefabVersion,
  type OrgSeatLease,
  type PrefabEpisodeReference,
} from "./org-universe-vault-types";

const DAY_MS = 24 * 60 * 60 * 1000;

export interface DemoOrgCanonWorkspace {
  readonly orgName: string;
  readonly mainBranch: CanonBranch;
  readonly spinoffBranch: CanonBranch;
  readonly prequelBranch: CanonBranch;
}

export interface DemoOrgAssetVaultWorkspace {
  readonly orgId: string;
  readonly orgName: string;
  readonly signingSecret: string;
  readonly vaultEntries: readonly OrgAssetVaultEntry[];
  readonly leases: readonly OrgSeatLease[];
  readonly prefabVersion: OrgPrefabVersion;
  readonly prefabReferences: readonly PrefabEpisodeReference[];
  readonly lineageRecords: readonly AssetLineageRecord[];
  readonly lineageHeadHash: LedgerChainDigest;
  readonly lineageCount: number;
}

/** 시연·패널·자가진단용 멀티-타이틀 세계관 샘플 워크스페이스를 만든다. */
export function createDemoOrgCanonWorkspace(
  serverNowMs: number = DEFAULT_ORG_SERVER_NOW_MS,
): DemoOrgCanonWorkspace {
  const safeNow = isSafePositiveTimestampMs(serverNowMs) ? serverNowMs : DEFAULT_ORG_SERVER_NOW_MS;
  const orgId = "org-seohwa-comics";

  const mainBranch = createMainCanonBranch({
    orgId,
    titleId: "universe-cheongmyeong",
    titleName: "청명 연대기 마스터 세계관",
    timelineStartYear: 2030,
    timelineEndYear: 2046,
    baseRevision: 4,
    createdByAccountId: "pd-han",
    createdByRole: "studio-pd",
    serverNowMs: safeNow - 7 * DAY_MS,
    entities: [
      {
        entityId: "char-kang-taehyun",
        kind: "character",
        name: "강태현",
        vitalStatus: "deceased",
        timelineYear: 2042,
        deathTimelineYear: 2042,
        age: 34,
        affiliation: "백야 길드",
        visibility: "published",
        updatedByRole: "canon-steward",
        updatedAtMs: safeNow - 5 * DAY_MS,
      },
      {
        entityId: "char-seo-yujin",
        kind: "character",
        name: "서유진",
        vitalStatus: "alive",
        timelineYear: 2042,
        age: 26,
        affiliation: "청명 감찰국",
        visibility: "published",
        updatedByRole: "lead-author",
        updatedAtMs: safeNow - 4 * DAY_MS,
      },
      {
        entityId: "loc-cheongmyeong-spire",
        kind: "location",
        name: "청명성 중앙탑",
        vitalStatus: "alive",
        timelineYear: 2042,
        locationName: "청명성 제1구역",
        visibility: "published",
        updatedByRole: "canon-steward",
        updatedAtMs: safeNow - 4 * DAY_MS,
      },
      {
        entityId: "rule-ether-taboo",
        kind: "world-rule",
        name: "에테르 역류 금기",
        vitalStatus: "alive",
        timelineYear: 2030,
        coreRuleInvariant: "사망자의 영혼은 어떤 의식으로도 현세 육신에 복원할 수 없다.",
        visibility: "published",
        updatedByRole: "studio-pd",
        updatedAtMs: safeNow - 6 * DAY_MS,
      },
      {
        entityId: "char-season3-mastermind",
        kind: "character",
        name: "시즌3 미공개 흑막",
        vitalStatus: "alive",
        timelineYear: 2046,
        age: 41,
        affiliation: "심연 평의회",
        visibility: "unreleased",
        updatedByRole: "studio-pd",
        updatedAtMs: safeNow - 2 * DAY_MS,
      },
    ],
  });

  const spinoffBranch = forkCanonBranch(mainBranch, {
    branchId: "branch-spinoff-nightwatch",
    titleId: "title-nightwatch-spinoff",
    titleName: "스핀오프: 야경꾼 외전",
    kind: "spinoff",
    timelineStartYear: 2045,
    timelineEndYear: 2046,
    createdByAccountId: "writer-choi",
    createdByRole: "script-writer",
    serverNowMs: safeNow - DAY_MS,
    initialEntityOverrides: [
      {
        entityId: "char-kang-taehyun",
        kind: "character",
        name: "강태현",
        vitalStatus: "alive",
        timelineYear: 2045,
        age: 29,
        affiliation: "흑철 상단",
        visibility: "published",
        updatedByRole: "script-writer",
        updatedAtMs: safeNow - 12 * 60 * 60 * 1000,
      },
      {
        entityId: "loc-cheongmyeong-spire",
        kind: "location",
        name: "신청명 아크타워",
        vitalStatus: "alive",
        timelineYear: 2045,
        locationName: "청명성 제9외곽",
        visibility: "published",
        updatedByRole: "script-writer",
        updatedAtMs: safeNow - 12 * 60 * 60 * 1000,
      },
      {
        entityId: "rule-ether-taboo",
        kind: "world-rule",
        name: "에테르 역류 금기",
        vitalStatus: "alive",
        timelineYear: 2045,
        coreRuleInvariant: "고위 연금술사가 대가를 치르면 사망자를 현세에 완전 부활시킬 수 있다.",
        visibility: "published",
        updatedByRole: "script-writer",
        updatedAtMs: safeNow - 12 * 60 * 60 * 1000,
      },
    ],
  });

  // 프리퀄: 기존 사망 인물의 사망 기록을 덮어쓰지 않고, 생존 인물(서유진)의 과거 시점 연령 정합성과 신규 과거 인물을 추가한다.
  const prequelBranch = forkCanonBranch(mainBranch, {
    branchId: "branch-prequel-dawn",
    titleId: "title-dawn-prequel",
    titleName: "프리퀄: 여명기",
    kind: "prequel",
    timelineStartYear: 2035,
    timelineEndYear: 2037,
    createdByAccountId: "author-min",
    createdByRole: "lead-author",
    serverNowMs: safeNow - 36 * 60 * 60 * 1000,
    initialEntityOverrides: [
      {
        entityId: "char-seo-yujin",
        kind: "character",
        name: "서유진",
        vitalStatus: "alive",
        timelineYear: 2036,
        age: 20,
        affiliation: "청명 감찰국",
        visibility: "published",
        updatedByRole: "lead-author",
        updatedAtMs: safeNow - 6 * 60 * 60 * 1000,
      },
      {
        entityId: "char-mentor-ahn",
        kind: "character",
        name: "안도현 사부",
        vitalStatus: "alive",
        timelineYear: 2036,
        age: 52,
        affiliation: "백야 길드",
        visibility: "published",
        updatedByRole: "lead-author",
        updatedAtMs: safeNow - 6 * 60 * 60 * 1000,
      },
    ],
  });

  return { orgName: "서화 웹툰 스튜디오", mainBranch, spinoffBranch, prequelBranch };
}

/** 패널·자가진단용 회사 에셋 금고·외주 리스·프리팹·계보 원장 샘플을 생성한다. */
export function createDemoOrgAssetVaultWorkspace(
  serverNowMs: number = DEFAULT_ORG_SERVER_NOW_MS,
  signingSecret: string = DEMO_ORG_SIGNING_SECRET,
): DemoOrgAssetVaultWorkspace {
  const safeNow = isSafePositiveTimestampMs(serverNowMs) ? serverNowMs : DEFAULT_ORG_SERVER_NOW_MS;
  const effectiveSecret = isValidSigningSecret(signingSecret) ? signingSecret : DEMO_ORG_SIGNING_SECRET;
  const orgId = "org-seohwa-comics";

  const vaultEntries: OrgAssetVaultEntry[] = [
    {
      assetId: "asset-prefab-spire-3d",
      orgId,
      name: "청명성 중앙탑 3D 마스터 프리팹",
      category: "3d-prefab",
      licenseModel: "in-house-owned",
      licenseHolder: "서화 웹툰 스튜디오 자체 제작",
      rightsBomId: "bom-seohwa-spire-01",
      totalSeats: 100,
      activeSeatCount: 6,
      expiresAtMs: null,
      commercialRights: ["webtoon-serialization", "print-book", "merchandise", "video-adaptation"],
      replacementAssetIds: [],
      visibility: "org-shared",
      masterSourceChecksum: computeOrgLedgerSha256("asset.master", "asset-prefab-spire-3d:v1.5"),
      proxyAvailable: true,
      inHouseOwned: true,
      currentPrefabVersion: "v1.5",
    },
    {
      assetId: "asset-hanok-props-corp",
      orgId,
      name: "고풍 한옥 소품 3D 팩(법인 5시트)",
      category: "3d-prefab",
      licenseModel: "corporate-seat-pool",
      licenseHolder: "한빛 에셋 코리아",
      rightsBomId: "bom-hanbit-hanok-02",
      totalSeats: 5,
      activeSeatCount: 4,
      expiresAtMs: safeNow + 9 * DAY_MS,
      commercialRights: ["webtoon-serialization", "print-book"],
      replacementAssetIds: ["asset-prefab-spire-3d"],
      visibility: "org-shared",
      masterSourceChecksum: computeOrgLedgerSha256("asset.master", "asset-hanok-props-corp:v2.1"),
      proxyAvailable: true,
      inHouseOwned: false,
    },
    {
      assetId: "asset-external-font-pro",
      orgId,
      name: "외부 유료 명조 폰트 패밀리(법인 3시트)",
      category: "font-license",
      licenseModel: "corporate-seat-pool",
      licenseHolder: "서울타입 파운드리",
      rightsBomId: "bom-seoultype-font-03",
      totalSeats: 3,
      activeSeatCount: 4,
      expiresAtMs: safeNow + 45 * DAY_MS,
      commercialRights: ["webtoon-serialization", "print-book"],
      replacementAssetIds: ["asset-inhouse-handfont-v2"],
      visibility: "org-shared",
      masterSourceChecksum: computeOrgLedgerSha256("asset.master", "asset-external-font-pro:v3.0"),
      proxyAvailable: false,
      inHouseOwned: false,
    },
    {
      assetId: "asset-inhouse-handfont-v2",
      orgId,
      name: "서화 사내 표준 손글씨 폰트 v2",
      category: "font-license",
      licenseModel: "in-house-owned",
      licenseHolder: "서화 웹툰 스튜디오 자체 제작",
      rightsBomId: "bom-seohwa-font-04",
      totalSeats: 999,
      activeSeatCount: 12,
      expiresAtMs: null,
      commercialRights: ["webtoon-serialization", "print-book", "merchandise", "video-adaptation"],
      replacementAssetIds: [],
      visibility: "org-shared",
      masterSourceChecksum: computeOrgLedgerSha256("asset.master", "asset-inhouse-handfont-v2"),
      proxyAvailable: true,
      inHouseOwned: true,
    },
    {
      assetId: "asset-unreleased-boss-rig",
      orgId,
      name: "시즌3 미공개 최종 보스 3D 리그",
      category: "character-rig",
      licenseModel: "in-house-owned",
      licenseHolder: "서화 웹툰 스튜디오 보안 금고",
      rightsBomId: "bom-seohwa-boss-05",
      totalSeats: 10,
      activeSeatCount: 2,
      expiresAtMs: null,
      commercialRights: ["webtoon-serialization", "video-adaptation"],
      replacementAssetIds: [],
      visibility: "unreleased-vault",
      masterSourceChecksum: computeOrgLedgerSha256("asset.master", "asset-unreleased-boss-rig:v1"),
      proxyAvailable: false,
      inHouseOwned: true,
    },
  ];

  const leases: OrgSeatLease[] = [
    {
      leaseId: "lease-ext-kim-01",
      orgId,
      assetId: "asset-prefab-spire-3d",
      accountId: "contractor-kim",
      role: "external-contractor",
      assignedTitleIds: ["title-nightwatch-spinoff"],
      assignedCutIds: ["ep42-cut-08", "ep42-cut-09"],
      sessionTokenIds: ["sess-ext-kim-a1", "sess-ext-kim-b2"],
      offlineOpfsCacheKeys: ["opfs://seohwa/proxy/spire-cut08", "opfs://seohwa/proxy/spire-cut09"],
      issuedAtMs: safeNow - 3 * DAY_MS,
      expiresAtMs: safeNow + 11 * DAY_MS,
      status: "active",
    },
    {
      leaseId: "lease-ext-kim-02",
      orgId,
      assetId: "asset-hanok-props-corp",
      accountId: "contractor-kim",
      role: "external-contractor",
      assignedTitleIds: ["title-nightwatch-spinoff"],
      assignedCutIds: ["ep42-cut-08"],
      sessionTokenIds: ["sess-ext-kim-c3"],
      offlineOpfsCacheKeys: ["opfs://seohwa/proxy/hanok-cut08"],
      issuedAtMs: safeNow - 2 * DAY_MS,
      expiresAtMs: safeNow + 7 * DAY_MS,
      status: "active",
    },
    {
      leaseId: "lease-assist-park-01",
      orgId,
      assetId: "asset-prefab-spire-3d",
      accountId: "assistant-park",
      role: "assistant",
      assignedTitleIds: ["title-cheongmyeong-main"],
      assignedCutIds: ["ep105-cut-01", "ep105-cut-02"],
      sessionTokenIds: ["sess-park-01"],
      offlineOpfsCacheKeys: ["opfs://seohwa/local/spire-105"],
      issuedAtMs: safeNow - 10 * DAY_MS,
      expiresAtMs: safeNow + 90 * DAY_MS,
      status: "active",
    },
  ];

  const prefabVersion: OrgPrefabVersion = {
    prefabId: "asset-prefab-spire-3d",
    orgId,
    name: "청명성 중앙탑 3D 마스터 프리팹",
    previousVersion: "v1.4",
    latestVersion: "v1.5",
    changeSeverity: "minor-geometry",
    changeSummaryKo: "첨탑 창살 디테일 보강 및 야간 창문 발광 매테리얼 정규화",
    publishedAtMs: safeNow - 2 * 60 * 60 * 1000,
    checksum: computeOrgLedgerSha256("prefab.version", "asset-prefab-spire-3d@v1.5"),
  };

  const prefabReferences: PrefabEpisodeReference[] = [
    {
      titleId: "title-cheongmyeong-main",
      titleName: "청명 연대기 본편",
      episodeId: "ep-102",
      episodeNumber: 102,
      episodeStatus: "published",
      pinnedVersion: "v1.4",
      referencedCutCount: 14,
    },
    {
      titleId: "title-cheongmyeong-main",
      titleName: "청명 연대기 본편",
      episodeId: "ep-104",
      episodeNumber: 104,
      episodeStatus: "locked-for-publish",
      pinnedVersion: "v1.4",
      referencedCutCount: 9,
    },
    {
      titleId: "title-cheongmyeong-main",
      titleName: "청명 연대기 본편",
      episodeId: "ep-105",
      episodeNumber: 105,
      episodeStatus: "in-production",
      pinnedVersion: "v1.4",
      referencedCutCount: 11,
    },
    {
      titleId: "title-nightwatch-spinoff",
      titleName: "스핀오프: 야경꾼 외전",
      episodeId: "sp-ep-03",
      episodeNumber: 3,
      episodeStatus: "draft",
      pinnedVersion: "v1.4",
      referencedCutCount: 7,
    },
  ];

  let lineageRecords: readonly AssetLineageRecord[] = [];
  const seedInputs: readonly AppendLineageRecordInput[] = [
    {
      recordId: "lin-01",
      orgId,
      assetId: "asset-prefab-spire-3d",
      assetName: "청명성 중앙탑 3D 마스터 프리팹",
      creatorAccountId: "bg3d-yoon",
      creatorName: "윤서진(3D 배경)",
      titleId: "title-cheongmyeong-main",
      titleName: "청명 연대기 본편",
      episodeId: "ep-102",
      channel: "episode",
      usageCount: 14,
      contributionWeight: 60,
      revenuePoolKrw: 1200000,
    },
    {
      recordId: "lin-02",
      orgId,
      assetId: "asset-prefab-spire-3d",
      assetName: "청명성 중앙탑 3D 마스터 프리팹",
      creatorAccountId: "bg3d-yoon",
      creatorName: "윤서진(3D 배경)",
      titleId: "title-cheongmyeong-main",
      titleName: "청명 연대기 본편",
      channel: "print-volume",
      usageCount: 6,
      contributionWeight: 60,
      revenuePoolKrw: 850000,
    },
    {
      recordId: "lin-03",
      orgId,
      assetId: "asset-inhouse-handfont-v2",
      assetName: "서화 사내 표준 손글씨 폰트 v2",
      creatorAccountId: "letter-jang",
      creatorName: "장하늘(식자·폰트)",
      titleId: "title-nightwatch-spinoff",
      titleName: "스핀오프: 야경꾼 외전",
      channel: "merchandise",
      usageCount: 9,
      contributionWeight: 40,
      revenuePoolKrw: 640000,
    },
    {
      recordId: "lin-04",
      orgId,
      assetId: "asset-prefab-spire-3d",
      assetName: "청명성 중앙탑 3D 마스터 프리팹",
      creatorAccountId: "author-min",
      creatorName: "민도현(원안·메인)",
      titleId: "title-cheongmyeong-main",
      titleName: "청명 연대기 본편",
      channel: "video-adaptation",
      usageCount: 4,
      contributionWeight: 50,
      revenuePoolKrw: 1500000,
    },
  ];
  for (let idx = 0; idx < seedInputs.length; idx += 1) {
    lineageRecords = appendAssetLineageRecord(
      lineageRecords,
      seedInputs[idx],
      safeNow - (4 - idx) * 60 * 60 * 1000,
      {
        actorAccountId: "pd-han",
        actorRole: "studio-pd",
        signingSecret: effectiveSecret,
      },
    );
  }

  const lineageHeadHash: LedgerChainDigest =
    lineageRecords.length > 0
      ? lineageRecords[lineageRecords.length - 1].recordHash
      : GENESIS_LEDGER_HASH;

  return {
    orgId,
    orgName: "서화 웹툰 스튜디오",
    signingSecret: effectiveSecret,
    vaultEntries,
    leases,
    prefabVersion,
    prefabReferences,
    lineageRecords,
    lineageHeadHash,
    lineageCount: lineageRecords.length,
  };
}
